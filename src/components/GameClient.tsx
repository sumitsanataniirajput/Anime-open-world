"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Game, detectQuality, type Hud } from "@/game/game";
import { CHARACTERS, DEFAULT_KEYS, ELEMENTS, newSave, type CharId, type SaveData, type Settings } from "@/game/data";
import { HudView } from "./Hud";
import { TouchControls } from "./Touch";
import { GamePanel, SettingsPanel } from "./Panels";

const SAVE_KEY = "sakura-rift-save";
const SETTINGS_KEY = "sakura-rift-settings";
const CODE_KEY = "sakura-rift-cloud-code";

const read = <T,>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T; } catch { return null; }
};
const write = (key: string, v: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage full or blocked */ }
};
const defaultSettings = (): Settings => {
  const quality = detectQuality();
  return { quality, fpsCap: quality === "low" ? 30 : 60, adaptive: true, showFps: true, music: 0.5, sfx: 0.7, sensitivity: 1, shake: true, buttonScale: window.innerHeight < 420 ? 0.85 : 1, buttonOpacity: 0.85, layout: {}, keys: { ...DEFAULT_KEYS } };
};
const validSave = (s: unknown): s is SaveData => !!s && (s as SaveData).v === 1 && Array.isArray((s as SaveData).party);

type Screen = "title" | "select" | "settings" | "cloud" | "loading" | "playing" | "error";

export default function GameClient() {
  const [screen, setScreen] = useState<Screen>("title");
  const [boot] = useState(() => ({
    settings: { ...defaultSettings(), ...(read<Settings>(SETTINGS_KEY) ?? {}) },
    hasSave: validSave(read(SAVE_KEY)),
    touch: window.matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints > 0 && window.innerWidth < 1100),
  }));
  const [settings, setSettings] = useState<Settings>(boot.settings);
  const [hasSave, setHasSave] = useState(boot.hasSave);
  const [progress, setProgress] = useState<[number, string]>([0, "Starting"]);
  const [error, setError] = useState("");
  const [hud, setHud] = useState<Hud | null>(null);
  const [panel, setPanel] = useState("");
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [lost, setLost] = useState(false);
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState("");
  const [cloudCode, setCloudCode] = useState(() => read<string>(CODE_KEY) ?? "");
  const [portrait, setPortrait] = useState(false);
  const [game, setGame] = useState<Game | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<{ save: SaveData; key: number } | null>(null);
  const toastId = useRef(0);
  const settingsRef = useRef(settings);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js").catch(() => {});
    const mq = window.matchMedia("(orientation: portrait)");
    const on = () => setPortrait(mq.matches && window.innerWidth < 900);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const toast = useCallback((text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  useEffect(() => {
    if (!session || !canvas.current || !overlay.current) return;
    let g: Game | null = null;
    let cancelled = false;
    const fail = (e: unknown) => {
      console.error(e);
      if (cancelled) return;
      setError(e instanceof Error ? e.message : "The game failed to load. Check your connection and try again.");
      setScreen("error");
    };
    try {
      g = new Game(canvas.current, overlay.current, session.save, { ...settingsRef.current }, {
        hud: setHud, toast, lost: setLost,
        save: (s) => { write(SAVE_KEY, s); setHasSave(true); },
        menu: (p) => { g?.setPaused(!!p); setPanel(p); },
      });
      const current = g;
      current.audio.resume();
      current.init((p, label) => setProgress([p, label])).then(() => {
        if (cancelled) return;
        current.start();
        setGame(current);
        setScreen("playing");
        toast(current.save.quest === 0 ? "Welcome to Sakura Village. Find Hana by the torii gate." : "Welcome back.");
      }).catch(fail);
    } catch (e) {
      queueMicrotask(() => fail(e));
    }
    const onHide = () => { if (document.hidden) g?.autosave(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      g?.dispose();
      setGame(null);
    };
  }, [session, toast]);

  const applySettings = useCallback((s: Settings) => {
    const qualityChanged = s.quality !== settingsRef.current.quality;
    settingsRef.current = s;
    setSettings(s);
    write(SETTINGS_KEY, s);
    if (game) {
      Object.assign(game.settings, s);
      if (qualityChanged) game.applyQuality();
      else game.audio.setVolumes(s.music, s.sfx);
    }
  }, [game]);

  const play = (save: SaveData) => {
    setPanel("");
    setHud(null);
    setProgress([0, "Starting"]);
    setScreen("loading");
    if (window.matchMedia("(pointer: coarse)").matches) {
      void document.documentElement.requestFullscreen?.().then(() => (window.screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape")).catch(() => {});
    }
    setSession({ save, key: Date.now() });
  };

  const openPanel = (p: string) => { game?.setPaused(!!p); setPanel(p); };
  const exit = () => { game?.autosave(); setSession(null); setPanel(""); setHud(null); setScreen("title"); };

  const cloudSave = async () => {
    if (!game) return "";
    try {
      const res = await fetch("/api/saves", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: cloudCode || undefined, data: game.save }) });
      const body = (await res.json()) as { code?: string; error?: string };
      if (!res.ok || !body.code) return body.error ?? "Upload failed";
      setCloudCode(body.code);
      write(CODE_KEY, body.code);
      return "Cloud save uploaded.";
    } catch {
      return "You appear to be offline. Local save is safe.";
    }
  };
  const cloudLoad = async () => {
    setError("");
    try {
      const res = await fetch(`/api/saves?code=${encodeURIComponent(code.trim().toUpperCase())}`);
      const body = (await res.json()) as { data?: SaveData; error?: string };
      if (!res.ok || !validSave(body.data)) return setError(body.error ?? "Save not found");
      write(SAVE_KEY, body.data);
      write(CODE_KEY, code.trim().toUpperCase());
      setCloudCode(code.trim().toUpperCase());
      setHasSave(true);
      play(body.data);
    } catch {
      setError("Could not reach the server.");
    }
  };

  const inGame = screen === "playing" && game && hud;

  return (
    <main className="game-root">
      {session && <canvas key={session.key} ref={canvas} className="absolute inset-0 h-full w-full touch-none" />}
      <div ref={overlay} className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />

      {inGame && <HudView hud={hud} showFps={settings.showFps} touch={boot.touch} onSwitch={(i) => game.switchTo(game.save.party[i])} onMenu={openPanel} />}
      {inGame && boot.touch && !panel && (
        <TouchControls input={game.input} scale={settings.buttonScale} opacity={settings.buttonOpacity} layout={settings.layout} prompt={hud.prompt} skillCd={hud.skillCd} energy={hud.energy}
          editing={editing} onLayout={(id, pos) => applySettings({ ...settingsRef.current, layout: { ...settingsRef.current.layout, [id]: pos } })} />
      )}
      {editing && <button className="btn btn-on absolute left-1/2 top-24 z-40 -translate-x-1/2" onClick={() => { setEditing(false); game?.setPaused(false); }}>Drag buttons, then tap here when done</button>}
      {inGame && panel && (
        <GamePanel game={game} panel={panel} settings={settings} cloudCode={cloudCode} touch={boot.touch} onPanel={openPanel} onSettings={applySettings} onCloudSave={cloudSave} onExit={exit}
          onEditLayout={() => { setPanel(""); setEditing(true); }} />
      )}

      <div className="pointer-events-none absolute left-1/2 top-[18%] z-30 flex w-[min(90vw,32rem)] -translate-x-1/2 flex-col items-center gap-1">
        {screen === "playing" && toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}
      </div>

      {(screen === "title" || screen === "select" || screen === "settings" || screen === "cloud") && (
        <div className="title-bg absolute inset-0 z-40 overflow-y-auto text-white">
          <div className="mx-auto flex min-h-full max-w-4xl flex-col items-center justify-center gap-4 p-4">
            <h1 className="logo">SAKURA RIFT</h1>
            {screen === "title" && (
              <div className="flex w-64 flex-col gap-2">
                {hasSave && <button className="menu-btn" onClick={() => { const s = read<SaveData>(SAVE_KEY); if (validSave(s)) play(s); }}>Continue</button>}
                <button className="menu-btn" onClick={() => setScreen("select")}>New Game</button>
                <button className="menu-btn" onClick={() => setScreen("cloud")}>Load Cloud Save</button>
                <button className="menu-btn" onClick={() => setScreen("settings")}>Settings</button>
                <Link className="menu-btn text-center" href="/">Home</Link>
              </div>
            )}
            {screen === "select" && (
              <>
                <div className="text-sm font-bold">Choose your leading hero — both travel with you.</div>
                {hasSave && <div className="text-xs text-amber-200">Starting a new game replaces the save on this device.</div>}
                <div className="flex gap-4">
                  {(["aiko", "ren"] as CharId[]).map((id) => (
                    <button key={id} className="panel w-40 p-3 text-center transition hover:scale-105 sm:w-52" onClick={() => { const s = newSave(id); write(SAVE_KEY, s); play(s); }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/assets/ui/${id}.webp`} alt={CHARACTERS[id].name} className="w-full rounded-xl" />
                      <div className="mt-1 text-xl font-black">{CHARACTERS[id].name}</div>
                      <div className="text-xs text-white/70">{CHARACTERS[id].title}</div>
                      <div className="text-xs">{ELEMENTS[CHARACTERS[id].elements[0]].icon} {ELEMENTS[CHARACTERS[id].elements[0]].name} · {CHARACTERS[id].weapon}</div>
                    </button>
                  ))}
                </div>
                <button className="btn" onClick={() => setScreen("title")}>Back</button>
              </>
            )}
            {screen === "settings" && <div className="panel w-full p-4"><SettingsPanel settings={settings} onChange={applySettings} /><button className="btn mt-3" onClick={() => setScreen("title")}>Back</button></div>}
            {screen === "cloud" && (
              <div className="panel flex w-72 flex-col gap-2 p-4">
                <label className="text-sm font-bold" htmlFor="code">Cloud save code</label>
                <input id="code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={16} className="rounded-lg border border-white/30 bg-black/40 p-2 text-center font-mono uppercase" />
                <button className="btn btn-on" onClick={cloudLoad}>Load</button>
                <button className="btn" onClick={() => setScreen("title")}>Back</button>
                {error && <div className="text-sm text-rose-300">{error}</div>}
              </div>
            )}
          </div>
        </div>
      )}

      {screen === "loading" && (
        <div className="title-bg absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6 text-white">
          <h1 className="logo">SAKURA RIFT</h1>
          <div className="h-3 w-full max-w-md overflow-hidden rounded-full border border-white/40 bg-black/50"><div className="h-full bg-gradient-to-r from-pink-500 to-sky-400 transition-all" style={{ width: `${progress[0] * 100}%` }} /></div>
          <div className="text-sm">{progress[1]}… {Math.round(progress[0] * 100)}%</div>
          <button className="btn" onClick={exit}>Cancel</button>
        </div>
      )}
      {screen === "error" && (
        <div className="title-bg absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6 text-center text-white">
          <h2 className="text-2xl font-black">Something went wrong</h2>
          <p className="max-w-md text-sm text-rose-200">{error}</p>
          <button className="btn btn-on" onClick={() => window.location.reload()}>Reload</button>
        </div>
      )}
      {lost && <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/85 p-6 text-center text-white">The graphics context was lost. Waiting for the browser to restore it… If nothing happens, reload the page — your progress is saved.</div>}
      {portrait && screen === "playing" && (
        <div className="absolute inset-x-0 bottom-1/2 z-50 mx-auto w-fit rounded-xl bg-black/80 p-4 text-center text-white">
          ⟳ Rotate your device to landscape
          <button className="btn mt-2 block w-full" onClick={() => setPortrait(false)}>Continue anyway</button>
        </div>
      )}
    </main>
  );
}
