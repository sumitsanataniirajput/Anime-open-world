"use client";
import { useEffect, useRef, useState } from "react";
import { CHARACTERS, DEFAULT_KEYS, ELEMENTS, ITEMS, QUESTS, RARITY_CSS, SHOP, SKILL_NODES, stats, type CharId, type SaveData, type Settings } from "@/game/data";
import { ZONES, heightAt, pathDist, SEA } from "@/game/world";
import type { Game } from "@/game/game";

const Btn = (p: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...p} className={`btn ${p.className ?? ""}`} />;

export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const [binding, setBinding] = useState("");
  const [gpu] = useState(() => (typeof navigator !== "undefined" && "gpu" in navigator ? "available in this browser (not used — WebGL 2 renderer)" : "not available — WebGL 2 renderer"));
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  useEffect(() => {
    if (!binding) return;
    const fn = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== "Escape") onChange({ ...settings, keys: { ...settings.keys, [binding]: e.code } });
      setBinding("");
    };
    window.addEventListener("keydown", fn, true);
    return () => window.removeEventListener("keydown", fn, true);
  }, [binding, settings, onChange]);
  const row = "flex items-center justify-between gap-3 py-1.5";
  return (
    <div className="grid gap-x-8 text-sm md:grid-cols-2">
      <div>
        <div className={row}><span>Graphics</span><div className="flex gap-1">{(["low", "medium", "high"] as const).map((q) => <Btn key={q} className={settings.quality === q ? "btn-on" : ""} onClick={() => set("quality", q)}>{q.toUpperCase()}</Btn>)}</div></div>
        <div className={row}><span>Frame limit</span><div className="flex gap-1">{([30, 60, 0] as const).map((f) => <Btn key={f} className={settings.fpsCap === f ? "btn-on" : ""} onClick={() => set("fpsCap", f)}>{f || "Max"}</Btn>)}</div></div>
        <label className={row}><span>Adaptive resolution</span><input type="checkbox" checked={settings.adaptive} onChange={(e) => set("adaptive", e.target.checked)} /></label>
        <label className={row}><span>Performance monitor</span><input type="checkbox" checked={settings.showFps} onChange={(e) => set("showFps", e.target.checked)} /></label>
        <label className={row}><span>Camera shake</span><input type="checkbox" checked={settings.shake} onChange={(e) => set("shake", e.target.checked)} /></label>
        {([["music", "Music", 0, 1], ["sfx", "Sound effects", 0, 1], ["sensitivity", "Camera sensitivity", 0.3, 2.5], ["buttonScale", "Touch button size", 0.7, 1.4], ["buttonOpacity", "Touch opacity", 0.3, 1]] as const).map(([k, label, min, max]) => (
          <label key={k} className={row}><span>{label}</span><input type="range" min={min} max={max} step={0.05} value={settings[k]} onChange={(e) => set(k, Number(e.target.value))} /></label>
        ))}
        <div className="pt-1 text-xs text-white/50">WebGPU: {gpu}. Texture and outline detail apply fully after reloading.</div>
      </div>
      <div>
        <div className="mb-1 mt-2 font-black text-amber-200">Key bindings</div>
        <div className="grid grid-cols-2 gap-1">
          {Object.keys(DEFAULT_KEYS).map((k) => <Btn key={k} className="flex justify-between !text-xs" onClick={() => setBinding(k)}><span className="capitalize">{k}</span><span className="text-sky-300">{binding === k ? "press…" : settings.keys[k].replace("Key", "")}</span></Btn>)}
        </div>
        <div className="mt-2 flex gap-2"><Btn onClick={() => set("keys", { ...DEFAULT_KEYS })}>Reset keys</Btn><Btn onClick={() => set("layout", {})}>Reset touch layout</Btn></div>
      </div>
    </div>
  );
}

function WorldMap({ game, onTravel }: { game: Game; onTravel: (x: number, z: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!.getContext("2d")!;
    const N = 288;
    const img = c.createImageData(N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i / N) * 576 - 288, z = (j / N) * 500 - 280;
      const h = heightAt(x, z);
      let col = h < SEA ? [58, 140, 214] : h < 0.6 ? [240, 220, 165] : h > 34 ? [240, 244, 255] : h > 15 ? [140, 134, 160] : [118, 188, 84];
      if (h >= SEA && Math.hypot(x + 145, z - 25) < 90) col = [56, 130, 72];
      if (h >= SEA && (pathDist(x, z) < 3.5 || Math.hypot(x - 175, z + 15) < 68) && z < 172) col = [190, 180, 175];
      const shade = 1 + Math.max(-0.25, Math.min(0.25, (heightAt(x - 2, z - 2) - h) * -0.06));
      img.data.set([col[0] * shade, col[1] * shade, col[2] * shade, 255], (j * N + i) * 4);
    }
    c.putImageData(img, 0, 0);
    const P = (x: number, z: number) => [((x + 288) / 576) * N, ((z + 280) / 500) * N] as const;
    c.font = "bold 9px sans-serif"; c.textAlign = "center"; c.lineWidth = 3; c.strokeStyle = "#111b";
    for (const z of ZONES) if (z.x < 600) { const [x, y] = P(z.x, z.z); c.strokeText(z.name, x, y); c.fillStyle = "#fff"; c.fillText(z.name, x, y); }
    const q = QUESTS[game.save.quest];
    if (q) { const [x, y] = P(...q.marker); c.fillStyle = "#fde047"; c.beginPath(); c.arc(x, y + 7, 5, 0, 7); c.fill(); c.stroke(); }
    if (game.pos.x < 600) { const [x, y] = P(game.pos.x, game.pos.z); c.fillStyle = "#ff3b6b"; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
  }, [game]);
  const travel: [string, number, number][] = [["Village", 0, 36], ["City", 118, -15], ["Forest", -60, 10], ["Falls", 34, -155], ["Temple", -112, -112], ["Arena", 98, 100], ["Beach", 0, 150]];
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
      <canvas ref={ref} width={288} height={288} className="w-full max-w-md rounded-xl border-2 border-white/30" />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-1">
        <div className="col-span-3 text-xs font-black text-amber-200 sm:col-span-1">Fast travel</div>
        {travel.map(([n, x, z]) => <Btn key={n} onClick={() => onTravel(x, z)}>{n}</Btn>)}
      </div>
    </div>
  );
}

const itemLine = (id: string) => {
  const i = ITEMS[id];
  return [i.atk && `ATK +${i.atk}`, i.def && `DEF +${i.def}`, i.hp && `HP +${i.hp}`, i.crit && `CRIT +${Math.round(i.crit * 100)}%`, i.energy && `Energy +${Math.round(i.energy * 100)}%`].filter(Boolean).join(" · ") || i.desc;
};

export const TABS = ["inventory", "equipment", "upgrade", "skills", "party", "quests", "map", "settings", "save"] as const;

export function GamePanel({ game, panel, settings, cloudCode, onPanel, onSettings, onCloudSave, onExit, onEditLayout, touch }: {
  game: Game; panel: string; settings: Settings; cloudCode: string; touch: boolean;
  onPanel: (p: string) => void; onSettings: (s: Settings) => void; onCloudSave: () => Promise<string>; onExit: () => void; onEditLayout: () => void;
}) {
  const [, setTick] = useState(0);
  const [hero, setHero] = useState<CharId>(game.save.active);
  const [status, setStatus] = useState("");
  const s: SaveData = game.save;
  const act = (fn: () => void) => { fn(); setTick((t) => t + 1); };
  const st = stats(s, hero);
  const h = s.heroes[hero];
  const owned = Object.entries(s.inventory).filter(([, n]) => n > 0);
  const heroPicker = (
    <div className="mb-3 flex gap-2">{s.party.map((id) => <button key={id} onClick={() => setHero(id)} className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm font-bold ${hero === id ? "border-amber-300 bg-amber-300/20" : "border-white/20"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/assets/ui/${id}.webp`} alt="" className="h-8 w-8 rounded-full" />{CHARACTERS[id].name}</button>)}</div>
  );
  const statLine = <div className="mb-3 text-xs text-sky-200">HP {st.maxHp} · ATK {st.atk} · DEF {st.def} · CRIT {Math.round(st.crit * 100)}%</div>;

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-2 text-white backdrop-blur-sm">
      <div className="panel flex max-h-full w-full max-w-4xl flex-col">
        <div className="flex items-center gap-1 overflow-x-auto border-b border-white/15 p-2">
          {panel !== "shop" && TABS.map((t) => <Btn key={t} className={`capitalize ${panel === t ? "btn-on" : ""}`} onClick={() => onPanel(t)}>{t}</Btn>)}
          {panel === "shop" && <span className="px-2 font-black">Village Shop · ◈ {s.gold}</span>}
          <Btn className="sticky right-0 ml-auto !bg-rose-600" onClick={() => onPanel("")}>✕ Resume</Btn>
        </div>
        <div className="overflow-y-auto p-4">
          {panel === "pause" && (
            <div className="mx-auto flex max-w-xs flex-col gap-2 text-center">
              <h2 className="text-2xl font-black">Paused</h2>
              <Btn onClick={() => onPanel("")}>Resume</Btn>
              <Btn onClick={() => { void document.documentElement.requestFullscreen?.().catch(() => {}); }}>Fullscreen</Btn>
              {touch && <Btn onClick={onEditLayout}>Customize touch layout</Btn>}
              <Btn onClick={onExit}>Save & return to title</Btn>
            </div>
          )}
          {panel === "inventory" && (
            <div className="grid gap-2 sm:grid-cols-2">
              {owned.map(([id, n]) => (
                <div key={id} className="card flex items-center justify-between gap-2" style={{ borderColor: RARITY_CSS[ITEMS[id].rarity] }}>
                  <div><div className="font-bold" style={{ color: RARITY_CSS[ITEMS[id].rarity] }}>{ITEMS[id].name} ×{n}</div><div className="text-xs text-white/70">{itemLine(id)}</div></div>
                  {ITEMS[id].type === "consumable" && <Btn onClick={() => act(() => game.useItem(id))}>Use</Btn>}
                </div>
              ))}
            </div>
          )}
          {panel === "equipment" && (
            <div>{heroPicker}{statLine}
              <div className="grid gap-2 sm:grid-cols-2">
                {owned.filter(([id]) => ITEMS[id].type === "weapon" || ITEMS[id].type === "accessory").map(([id]) => {
                  const on = h.weapon === id || h.accessory === id;
                  return <div key={id} className="card flex items-center justify-between gap-2" style={{ borderColor: RARITY_CSS[ITEMS[id].rarity] }}>
                    <div><div className="font-bold" style={{ color: RARITY_CSS[ITEMS[id].rarity] }}>{ITEMS[id].name}</div><div className="text-xs text-white/70">{ITEMS[id].type} · {itemLine(id)}</div></div>
                    <Btn className={on ? "btn-on" : ""} onClick={() => act(() => game.equip(hero, id, !on))}>{on ? "Equipped" : "Equip"}</Btn>
                  </div>;
                })}
              </div>
            </div>
          )}
          {panel === "upgrade" && (
            <div>{heroPicker}{statLine}
              <div className="card"><div className="font-black">{CHARACTERS[hero].title}</div><div className="text-sm">Ascension rank {h.upgrades} (+8% base stats per rank)</div>
                <div className="my-2 text-xs text-white/70">Cost: ◈ {150 * (h.upgrades + 1)} and {1 + Math.floor(h.upgrades / 2)} Spirit Essence · You have ◈ {s.gold}, {s.inventory.essence ?? 0} essence</div>
                <Btn onClick={() => act(() => game.upgrade(hero))}>Ascend</Btn></div>
            </div>
          )}
          {panel === "skills" && (
            <div>{heroPicker}
              <div className="mb-2 text-sm font-bold text-sky-300">Skill points: {s.sp}</div>
              <div className="grid gap-2 sm:grid-cols-3">
                {["atk1", "hp1", "second"].map((root) => (
                  <div key={root} className="flex flex-col gap-2">
                    {SKILL_NODES.filter((n) => { let r = n; while (r.req) r = SKILL_NODES.find((x) => x.id === r.req)!; return r.id === root; }).map((n) => {
                      const got = h.skills.includes(n.id), locked = !!n.req && !h.skills.includes(n.req);
                      return <button key={n.id} disabled={got || locked} onClick={() => act(() => game.learn(hero, n.id))} className={`card text-left ${got ? "!border-amber-300 bg-amber-300/20" : locked ? "opacity-40" : ""}`}>
                        <div className="text-sm font-black">{n.req ? "↳ " : ""}{n.name} <span className="text-xs text-sky-300">{got ? "✓" : `${n.cost} SP`}</span></div>
                        <div className="text-xs text-white/70">{n.desc}{n.id === "second" && ` (${ELEMENTS[CHARACTERS[hero].elements[1]].name})`}</div>
                      </button>;
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          {panel === "party" && (
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
              {(Object.keys(CHARACTERS) as CharId[]).map((id) => {
                const c = CHARACTERS[id], joined = s.party.includes(id);
                return <button key={id} disabled={!joined} onClick={() => { game.switchTo(id); onPanel(""); }} className={`card text-center ${s.active === id ? "!border-amber-300" : ""} ${joined ? "" : "opacity-45 grayscale"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/assets/ui/${id}.webp`} alt={c.name} className="mx-auto w-full max-w-32 rounded-lg" />
                  <div className="font-black">{c.name}</div><div className="text-[11px] text-white/70">{joined ? c.title : "Joins through the story"}</div>
                  <div className="text-xs">{c.elements.map((e) => ELEMENTS[e].icon).join(" ")} · {c.weapon}</div>
                </button>;
              })}
            </div>
          )}
          {panel === "quests" && (
            <div className="flex flex-col gap-2">
              {QUESTS.map((q, i) => <div key={q.id} className={`card ${i === s.quest ? "!border-amber-300" : i > s.quest ? "opacity-40" : "opacity-70"}`}>
                <div className="font-black">{i < s.quest ? "✓ " : "◆ "}{i > s.quest ? "???" : q.title}</div>
                {i <= s.quest && <div className="text-xs text-white/75">{q.text} {i === s.quest && q.goal > 1 && `(${s.questProgress}/${q.goal})`}<br />Reward: {q.xp} XP · ◈ {q.gold}{q.item && ` · ${ITEMS[q.item].name}`}{q.unlock && ` · ${CHARACTERS[q.unlock].name} joins`}</div>}
              </div>)}
              <div className="card text-sm">Side quest — Hidden treasures: {s.chests.filter((c) => c.startsWith("c_")).length}/8</div>
            </div>
          )}
          {panel === "map" && <WorldMap game={game} onTravel={(x, z) => { game.teleport(x, z); onPanel(""); }} />}
          {panel === "settings" && <SettingsPanel settings={settings} onChange={onSettings} />}
          {panel === "save" && (
            <div className="flex max-w-md flex-col gap-3 text-sm">
              <p>Your progress autosaves to this device every 20 seconds.</p>
              <Btn onClick={() => act(() => { game.autosave(); setStatus("Saved on this device."); })}>Save now</Btn>
              <Btn onClick={async () => { game.autosave(); setStatus("Uploading…"); setStatus(await onCloudSave()); }}>Upload cloud save</Btn>
              {cloudCode && <div className="card">Your cloud save code: <b className="select-all font-mono text-lg text-amber-300">{cloudCode}</b><div className="text-xs text-white/60">Enter it on another device from the title screen. Keep it private.</div></div>}
              <div className="text-sky-300">{status}</div>
            </div>
          )}
          {panel === "shop" && (
            <div className="grid gap-2 sm:grid-cols-2">
              {SHOP.map((id) => <div key={id} className="card flex items-center justify-between gap-2" style={{ borderColor: RARITY_CSS[ITEMS[id].rarity] }}>
                <div><div className="font-bold">{ITEMS[id].name} <span className="text-xs text-white/50">owned {s.inventory[id] ?? 0}</span></div><div className="text-xs text-white/70">{itemLine(id)}</div></div>
                <Btn onClick={() => act(() => game.buy(id))}>◈ {ITEMS[id].price}</Btn>
              </div>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
