"use client";
import dynamic from "next/dynamic";

const GameClient = dynamic(() => import("@/components/GameClient"), {
  ssr: false,
  loading: () => <div className="title-bg fixed inset-0 flex items-center justify-center text-white">Loading Sakura Rift…</div>,
});

export default function PlayPage() {
  return <GameClient />;
}
