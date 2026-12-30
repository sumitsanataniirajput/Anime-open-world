/* eslint-disable @next/next/no-img-element */
import Link from "next/link";

const heroes = [
  ["aiko", "Aiko", "Fire · Light", "Katana"],
  ["ren", "Ren", "Electricity · Earth", "Greatsword"],
  ["yuki", "Yuki", "Ice · Darkness", "Rapier"],
  ["hana", "Hana", "Water · Wind", "Staff"],
];
const features = [
  ["⚔️", "Action combat", "Combos, air strings, charged heavies, parries, perfect dodges, lock-on and finishing strikes."],
  ["🌸", "One continuous world", "Sakura village, neon city, forest, mountains, waterfall, temple, beach, arena and a dungeon."],
  ["✨", "Eight elements", "Skills, ultimates and reactions such as Vaporize, Freeze, Overload and Swirl."],
  ["📱", "Phone to desktop", "Customizable touch controls or keyboard and mouse, three graphics presets, adaptive resolution."],
];

export default function Home() {
  return (
    <main className="title-bg min-h-screen text-white">
      <div className="mx-auto max-w-5xl px-4 py-14 text-center">
        <p className="text-xs font-bold tracking-[0.4em] text-pink-200">ANIME ACTION RPG · PLAYS IN YOUR BROWSER</p>
        <h1 className="logo mt-2">SAKURA RIFT</h1>
        <p className="mx-auto mt-3 max-w-xl text-white/80">Yokai are pouring through the rift. Gather your party, free the frozen oracle and bring down the Calamity Dragon.</p>
        <Link href="/play" className="mt-7 inline-block rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-12 py-4 text-xl font-black shadow-lg shadow-pink-500/40 transition hover:scale-105">▶ Play Game</Link>
        <p className="mt-2 text-xs text-white/60">No install. About 12 MB on first visit. Landscape recommended.</p>
        <div className="mt-12 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {heroes.map(([id, name, el, weapon]) => (
            <div key={id} className="panel p-3">
              <img src={`/assets/ui/${id}.webp`} alt={name} width={320} height={320} className="w-full rounded-xl" />
              <div className="mt-2 text-lg font-black">{name}</div>
              <div className="text-xs text-white/70">{el}<br />{weapon}</div>
            </div>
          ))}
        </div>
        <div className="mt-6 grid gap-3 text-left sm:grid-cols-2">
          {features.map(([icon, title, text]) => (
            <div key={title} className="panel p-4"><div className="text-2xl">{icon}</div><div className="font-black">{title}</div><div className="text-sm text-white/70">{text}</div></div>
          ))}
        </div>
        <p className="mt-10 text-xs text-white/50">Characters: VRoid sample avatars (CC0). Animations and monsters: Quaternius (CC0). Vegetation: Kenney Nature Kit (CC0). Ground textures and sound effects: generated in this project. Full manifest: ASSETS.md.</p>
      </div>
    </main>
  );
}
