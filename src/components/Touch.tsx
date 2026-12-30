"use client";
import { useRef, useState } from "react";
import type { Action, Input } from "@/game/input";

// default positions: [distance from right, distance from bottom] in px at scale 1, plus diameter
export const TOUCH_BUTTONS: { id: Action; label: string; pos: [number, number]; size: number }[] = [
  { id: "attack", label: "⚔", pos: [26, 34], size: 78 },
  { id: "heavy", label: "💥", pos: [118, 24], size: 56 },
  { id: "jump", label: "⤴", pos: [28, 126], size: 56 },
  { id: "dodge", label: "💨", pos: [106, 92], size: 58 },
  { id: "block", label: "🛡", pos: [186, 24], size: 54 },
  { id: "skill", label: "✦", pos: [178, 90], size: 58 },
  { id: "ult", label: "ULT", pos: [104, 164], size: 60 },
  { id: "lock", label: "◎", pos: [176, 162], size: 46 },
];

export function TouchControls({ input, scale, opacity, layout, prompt, skillCd, energy, editing, onLayout }: {
  input: Input; scale: number; opacity: number; layout: Record<string, [number, number]>; prompt: string; skillCd: number; energy: number;
  editing?: boolean; onLayout?: (id: string, pos: [number, number]) => void;
}) {
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const [sprint, setSprint] = useState(false);
  const move = useRef<number | null>(null);
  const look = useRef<{ id: number; x: number; y: number } | null>(null);
  const drag = useRef<{ id: string; x: number; y: number; pos: [number, number] } | null>(null);

  const endMove = () => {
    move.current = null;
    input.setStick(0, 0);
    setStick(null);
  };

  return (
    <div className="absolute inset-0 z-30 touch-none select-none" style={{ opacity }}>
      <div
        className="absolute bottom-0 left-0 h-[62%] w-[40%]"
        onPointerDown={(e) => {
          if (move.current !== null || editing) return;
          move.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
        }}
        onPointerMove={(e) => {
          if (move.current !== e.pointerId) return;
          setStick((s) => {
            if (!s) return s;
            let dx = e.clientX - s.x, dy = e.clientY - s.y;
            const d = Math.hypot(dx, dy), max = 52;
            if (d > max) { dx *= max / d; dy *= max / d; }
            input.setStick(dx / max, -dy / max);
            return { ...s, dx, dy };
          });
        }}
        onPointerUp={endMove}
        onPointerCancel={endMove}
      />
      <div
        className="absolute right-0 top-0 h-full w-[60%]"
        onPointerDown={(e) => { if (look.current || editing) return; look.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          const l = look.current;
          if (!l || l.id !== e.pointerId) return;
          input.addLook((e.clientX - l.x) * 1.8, (e.clientY - l.y) * 1.8);
          l.x = e.clientX;
          l.y = e.clientY;
        }}
        onPointerUp={() => (look.current = null)}
        onPointerCancel={() => (look.current = null)}
      />
      <div className="pointer-events-none fixed h-28 w-28 rounded-full border-2 border-white/60 bg-white/10" style={stick ? { left: stick.x - 56, top: stick.y - 56 } : { left: 44, bottom: 34 }}>
        <div className="absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-white/70" style={{ transform: `translate(calc(-50% + ${stick?.dx ?? 0}px), calc(-50% + ${stick?.dy ?? 0}px))` }} />
      </div>
      <button
        className={`absolute bottom-40 left-4 h-11 w-11 rounded-full border border-white/60 text-[10px] font-black text-white ${sprint ? "bg-amber-400/80" : "bg-black/45"}`}
        onPointerDown={() => { input.setSprint(!sprint); setSprint(!sprint); }}
      >RUN</button>
      {TOUCH_BUTTONS.map((b) => {
        const [r, bt] = layout[b.id] ?? [b.pos[0] * scale, b.pos[1] * scale];
        const size = b.size * scale;
        return (
          <button
            key={b.id}
            aria-label={b.id}
            className={`absolute flex items-center justify-center rounded-full border-2 border-white/60 bg-slate-900/55 font-black text-white active:scale-90 active:bg-sky-500/70 ${editing ? "border-dashed border-amber-300" : ""} ${b.id === "ult" && energy >= 100 ? "animate-pulse !bg-fuchsia-600/80" : ""}`}
            style={{ right: `calc(${r}px + env(safe-area-inset-right))`, bottom: `calc(${bt}px + env(safe-area-inset-bottom))`, width: size, height: size, fontSize: b.label.length > 2 ? size * 0.24 : size * 0.42 }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              if (editing) drag.current = { id: b.id, x: e.clientX, y: e.clientY, pos: [r, bt] };
              else input.press(b.id);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (editing && d?.id === b.id) onLayout?.(b.id, [Math.max(0, d.pos[0] - (e.clientX - d.x)), Math.max(0, d.pos[1] - (e.clientY - d.y))]);
            }}
            onPointerUp={() => { drag.current = null; if (!editing) input.release(b.id); }}
            onPointerCancel={() => input.release(b.id)}
          >
            {b.id === "skill" && skillCd > 0 ? Math.ceil(skillCd) : b.label}
          </button>
        );
      })}
      {prompt && !editing && (
        <button className="absolute bottom-52 left-1/2 -translate-x-1/2 rounded-full border border-white/70 bg-amber-500/85 px-5 py-3 text-sm font-black text-white" onPointerDown={() => input.press("interact")} onPointerUp={() => input.release("interact")}>{prompt}</button>
      )}
    </div>
  );
}
