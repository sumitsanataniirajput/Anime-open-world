"use client";
import { useEffect, useRef } from "react";
import type { Hud } from "@/game/game";
import { ELEMENTS } from "@/game/data";

function Bar({ v, max, color, h = 10, label }: { v: number; max: number; color: string; h?: number; label?: string }) {
  return (
    <div className="relative w-full overflow-hidden rounded-full border border-white/25 bg-black/55" style={{ height: h }}>
      <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.max(0, Math.min(100, (v / max) * 100))}%`, background: color }} />
      {label && <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold leading-none drop-shadow">{label}</span>}
    </div>
  );
}

function MiniMap({ map }: { map: Hud["map"] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    const S = 132, R = 60;
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = "rgba(15,20,45,0.72)"; c.fillRect(0, 0, S, S);
    c.translate(S / 2, S / 2); c.rotate(map.yaw);
    const k = S / 2 / R;
    const dot = (x: number, z: number, color: string, r: number, clamp = false) => {
      let dx = (x - map.x) * k, dz = (z - map.z) * k;
      const d = Math.hypot(dx, dz);
      if (clamp && d > S / 2 - 8) { dx *= (S / 2 - 8) / d; dz *= (S / 2 - 8) / d; }
      c.fillStyle = color; c.beginPath(); c.arc(dx, dz, r, 0, Math.PI * 2); c.fill();
    };
    for (const [x, z, boss] of map.enemies) dot(x, z, boss ? "#d946ef" : "#fb4b5f", boss ? 5.5 : 3);
    if (map.marker) dot(map.marker[0], map.marker[1], "#fde047", 5.5, true);
    c.rotate(-map.yaw);
    c.fillStyle = "#fff"; c.beginPath(); c.moveTo(0, -8); c.lineTo(5, 6); c.lineTo(0, 3); c.lineTo(-5, 6); c.fill();
    c.restore();
    c.strokeStyle = "rgba(255,255,255,0.7)"; c.lineWidth = 2; c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); c.stroke();
  }, [map]);
  return <canvas ref={ref} width={132} height={132} className="h-24 w-24 sm:h-[132px] sm:w-[132px]" />;
}

export function HudView({ hud, showFps, touch, onSwitch, onMenu }: { hud: Hud; showFps: boolean; touch: boolean; onSwitch: (i: number) => void; onMenu: (p: string) => void }) {
  const el = ELEMENTS[hud.element];
  const party = hud.party.map((p, i) => (
    <button key={p.id} aria-label={`Switch to ${p.id}`} onClick={() => onSwitch(i)} className={`pointer-events-auto flex items-center gap-1 rounded-full bg-black/45 p-0.5 pr-2 ${p.id === hud.id ? "ring-2 ring-amber-300" : "opacity-80"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/assets/ui/${p.id}.webp`} alt={p.id} className={`h-8 w-8 rounded-full ${p.hp <= 0 ? "grayscale" : ""}`} />
      <div className="w-8 sm:w-10"><Bar v={p.hp} max={p.max} color="#4ade80" h={5} /></div>
      {!touch && <span className="text-[10px]">{i + 1}</span>}
    </button>
  ));
  return (
    <div className="pointer-events-none absolute inset-0 z-[31] select-none text-white [text-shadow:0_1px_3px_rgba(0,0,0,.8)]">
      <div className="absolute left-3 top-3 w-52 sm:w-72">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/assets/ui/${hud.id}.webp`} alt={hud.name} className="h-12 w-12 rounded-full border-2 sm:h-16 sm:w-16" style={{ borderColor: el.css }} />
          <div className="flex-1">
            <div className="flex items-baseline justify-between text-sm font-black"><span>{hud.name} <span style={{ color: el.css }}>{el.icon}</span></span><span className="text-xs">Lv {hud.level}</span></div>
            <Bar v={hud.hp} max={hud.maxHp} color="linear-gradient(90deg,#ff4d6d,#ff8fa3)" h={13} label={`${hud.hp} / ${hud.maxHp}`} />
            <div className="mt-1"><Bar v={hud.stamina} max={100} color="#86efac" h={6} /></div>
            <div className="mt-1"><Bar v={hud.energy} max={100} color={el.css} h={6} /></div>
          </div>
        </div>
        <div className="mt-1"><Bar v={hud.xp} max={hud.xpNext} color="#7dd3fc" h={3} /></div>
        <div className="mt-0.5 text-[11px] font-bold text-amber-300">◈ {hud.gold.toLocaleString()} {hud.sp > 0 && <span className="ml-2 text-sky-300">★ {hud.sp} SP</span>}</div>
        {hud.quest && (
          <button onClick={() => onMenu("quests")} className="pointer-events-auto mt-2 block w-full rounded-r-lg border-l-4 border-amber-300 bg-black/40 px-2 py-1 text-left">
            <div className="text-xs font-black text-amber-200">◆ {hud.quest.title} {hud.quest.progress}</div>
            <div className="hidden text-[11px] leading-tight text-white/85 sm:block">{hud.quest.text}</div>
            <div className="text-[10px] text-white/60">{hud.quest.dist} m</div>
          </button>
        )}
      </div>

      <div className="absolute right-3 top-3 flex flex-col items-end gap-1">
        <div className="flex items-start gap-2">
          <button aria-label="Menu" onClick={() => onMenu("pause")} className="pointer-events-auto h-10 w-10 rounded-full border border-white/50 bg-black/50 text-lg">☰</button>
          <button aria-label="Open map" onClick={() => onMenu("map")} className="pointer-events-auto"><MiniMap map={hud.map} /></button>
        </div>
        <div className="text-right text-[11px] font-bold">{hud.zone}<br />{hud.clock} {hud.weather === "rain" ? "🌧" : hud.weather === "sakura" ? "🌸" : "☀"}</div>
        {showFps && (touch ? (
          <div className="rounded bg-black/55 px-1.5 font-mono text-[10px] text-lime-300">{hud.fps} FPS · {hud.frameMs.toFixed(0)}ms · {Math.round(hud.scale * 100)}%</div>
        ) : (
          <div className="rounded bg-black/55 px-2 py-1 text-right font-mono text-[10px] leading-tight text-lime-300">
            {hud.fps} FPS · {hud.frameMs.toFixed(1)}ms<br />CPU {hud.cpuMs.toFixed(1)}ms{hud.gpuMs != null && ` · GPU ${hud.gpuMs.toFixed(1)}ms`}<br />
            {hud.drawCalls} calls · {(hud.tris / 1000).toFixed(0)}k tris<br />res {Math.round(hud.scale * 100)}% · {hud.textures} tex · {hud.geometries} geo
          </div>
        ))}
        {!touch && <div className="mt-1 flex flex-col gap-1.5">{party}</div>}
      </div>
      {touch && <div className="absolute bottom-1 left-1/2 flex -translate-x-1/2 gap-1.5">{party}</div>}

      {hud.boss && (
        <div className="absolute left-1/2 top-3 w-[38vw] max-w-xl -translate-x-1/2 text-center">
          <div className="text-sm font-black tracking-wide text-rose-200">{hud.boss.name} {hud.boss.phase > 1 && `· Phase ${hud.boss.phase}`}</div>
          <Bar v={hud.boss.hp} max={hud.boss.max} color="linear-gradient(90deg,#9f1239,#fb7185,#fbbf24)" h={14} />
        </div>
      )}
      {hud.target && (
        <div className="absolute left-1/2 top-16 w-52 -translate-x-1/2 text-center text-xs font-bold">
          ◎ {hud.target.name} {hud.target.status && ELEMENTS[hud.target.status].icon}
          <Bar v={hud.target.hp} max={hud.target.max} color="#fb4b5f" h={7} />
        </div>
      )}
      {hud.combo > 1 && <div className="absolute right-[14%] top-[34%] text-3xl font-black italic text-amber-300">{hud.combo} <span className="text-base">HITS</span></div>}
      {hud.prompt && !touch && <div className="absolute bottom-28 left-1/2 -translate-x-1/2 rounded-full border border-white/50 bg-black/60 px-4 py-2 text-sm font-bold"><kbd className="mr-2 rounded bg-white px-1.5 text-black [text-shadow:none]">G</kbd>{hud.prompt}</div>}
      {hud.dead && <div className="absolute inset-0 flex items-center justify-center bg-rose-950/40 text-4xl font-black tracking-widest">FALLEN</div>}

      {!touch && (
        <div className="absolute bottom-3 right-3 flex items-end gap-3">
          <div className="text-center">
            <div className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 bg-black/55 text-2xl" style={{ borderColor: el.css }}>
              {el.icon}
              {hud.skillCd > 0 && <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-lg font-black">{hud.skillCd.toFixed(1)}</div>}
            </div>
            <div className="text-[10px] font-bold">E · {el.skill}</div>
          </div>
          <div className="text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 text-xl font-black" style={{ borderColor: el.css, background: `conic-gradient(${el.css} ${hud.energy * 3.6}deg, rgba(0,0,0,.6) 0)`, boxShadow: hud.energy >= 100 ? `0 0 22px ${el.css}` : "none" }}>ULT</div>
            <div className="text-[10px] font-bold">Q · Ultimate</div>
          </div>
        </div>
      )}
      {!touch && <div className="absolute bottom-3 left-3 hidden text-[10px] leading-4 text-white/70 lg:block">WASD move · Mouse look · LMB attack · RMB block/parry · Space jump<br />Shift dodge / hold sprint · F heavy (hold) · E skill · Q ultimate · Tab lock-on<br />1-4 switch · R element · G interact · H heal · Esc menu</div>}
    </div>
  );
}
