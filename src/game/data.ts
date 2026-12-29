export type Element = "fire" | "water" | "ice" | "lightning" | "wind" | "earth" | "light" | "dark";
export type CharId = "aiko" | "ren" | "yuki" | "hana";

export const ELEMENTS: Record<Element, { name: string; color: number; css: string; icon: string; skill: string; ult: string; desc: string }> = {
  fire: { name: "Fire", color: 0xff6a2a, css: "#ff7a3a", icon: "🔥", skill: "Ember Burst", ult: "Crimson Meteor Rain", desc: "Burns over time" },
  water: { name: "Water", color: 0x2aa8ff, css: "#3ab4ff", icon: "💧", skill: "Tidal Ring", ult: "Abyssal Maelstrom", desc: "Soaks foes and heals you" },
  ice: { name: "Ice", color: 0x9ae8ff, css: "#a8ecff", icon: "❄️", skill: "Frost Lance", ult: "Absolute Blizzard", desc: "Chills and slows" },
  lightning: { name: "Electricity", color: 0xb57cff, css: "#c08cff", icon: "⚡", skill: "Thunder Flash", ult: "Heaven's Tempest", desc: "Arcs to nearby foes" },
  wind: { name: "Wind", color: 0x5affb0, css: "#6affbc", icon: "🌪️", skill: "Gale Vortex", ult: "Sky Cyclone", desc: "Pulls and launches" },
  earth: { name: "Earth", color: 0xe0a83a, css: "#e8b44a", icon: "⛰️", skill: "Stone Fang", ult: "World Breaker", desc: "Heavy stagger, grants shield" },
  light: { name: "Light", color: 0xfff0a0, css: "#fff0a0", icon: "✨", skill: "Radiant Arc", ult: "Judgement Pillar", desc: "Pierces defense, restores HP" },
  dark: { name: "Darkness", color: 0x8a3aff, css: "#a060ff", icon: "🌑", skill: "Void Orb", ult: "Event Horizon", desc: "Steals life" },
};

export interface CharDef {
  id: CharId; name: string; title: string; gender: "female" | "male"; elements: [Element, Element];
  weapon: "katana" | "greatsword" | "rapier" | "staff"; hp: number; atk: number; def: number; speed: number; model: string;
}
export const CHARACTERS: Record<CharId, CharDef> = {
  aiko: { id: "aiko", name: "Aiko", title: "Blade of the Sakura Flame", gender: "female", elements: ["fire", "light"], weapon: "katana", hp: 620, atk: 46, def: 18, speed: 1.05, model: "Victoria Rubin" },
  ren: { id: "ren", name: "Ren", title: "Stormbound Swordsman", gender: "male", elements: ["lightning", "earth"], weapon: "greatsword", hp: 760, atk: 54, def: 26, speed: 0.96, model: "Sakurada Fumiriya" },
  yuki: { id: "yuki", name: "Yuki", title: "Frost Oracle of the Temple", gender: "female", elements: ["ice", "dark"], weapon: "rapier", hp: 560, atk: 52, def: 16, speed: 1.08, model: "Vita" },
  hana: { id: "hana", name: "Hana", title: "Shrine Keeper of the Tides", gender: "female", elements: ["water", "wind"], weapon: "staff", hp: 640, atk: 42, def: 22, speed: 1.0, model: "Vivi" },
};

export type Rarity = "common" | "rare" | "epic" | "legendary";
export const RARITY_CSS: Record<Rarity, string> = { common: "#cbd5e1", rare: "#60a5fa", epic: "#c084fc", legendary: "#fbbf24" };
export interface ItemDef { id: string; name: string; type: "weapon" | "accessory" | "consumable" | "material"; rarity: Rarity; atk?: number; def?: number; hp?: number; crit?: number; energy?: number; heal?: number; desc: string; price?: number }
export const ITEMS: Record<string, ItemDef> = {
  steel: { id: "steel", name: "Traveler's Steel", type: "weapon", rarity: "common", atk: 6, desc: "Reliable and plain.", price: 120 },
  sakura: { id: "sakura", name: "Sakura Edge", type: "weapon", rarity: "rare", atk: 16, crit: 0.04, desc: "Petals follow its path.", price: 520 },
  storm: { id: "storm", name: "Raijin's Fang", type: "weapon", rarity: "epic", atk: 30, crit: 0.08, desc: "Hums with trapped thunder." },
  dragon: { id: "dragon", name: "Wyrmheart Relic", type: "weapon", rarity: "legendary", atk: 55, crit: 0.15, hp: 120, desc: "Forged from the dragon's core." },
  charm: { id: "charm", name: "Omamori Charm", type: "accessory", rarity: "common", hp: 70, desc: "A shrine's blessing.", price: 150 },
  magatama: { id: "magatama", name: "Jade Magatama", type: "accessory", rarity: "rare", def: 14, hp: 90, desc: "Ancient curved jewel.", price: 480 },
  fox: { id: "fox", name: "Kitsune Mask", type: "accessory", rarity: "epic", crit: 0.14, energy: 0.2, desc: "Fox spirit's cunning." },
  mirror: { id: "mirror", name: "Yata Mirror", type: "accessory", rarity: "legendary", def: 26, hp: 200, energy: 0.3, desc: "Reflects the heavens." },
  onigiri: { id: "onigiri", name: "Onigiri", type: "consumable", rarity: "common", heal: 0.35, desc: "Restores 35% HP to the active hero.", price: 40 },
  ramen: { id: "ramen", name: "Spirit Ramen", type: "consumable", rarity: "rare", heal: 1, desc: "Restores all HP and revives the party.", price: 160 },
  essence: { id: "essence", name: "Spirit Essence", type: "material", rarity: "rare", desc: "Used for character upgrades." },
};
export const SHOP = ["onigiri", "ramen", "steel", "sakura", "charm", "magatama"];

export const SKILL_NODES = [
  { id: "atk1", name: "Keen Edge", desc: "+10% attack", cost: 1 },
  { id: "hp1", name: "Vital Spirit", desc: "+15% max HP", cost: 1 },
  { id: "combo", name: "Flowing Blade", desc: "Combo finisher releases an elemental wave", cost: 1, req: "atk1" },
  { id: "skill", name: "Element Mastery", desc: "+30% skill damage, -20% cooldown", cost: 2, req: "atk1" },
  { id: "second", name: "Dual Attunement", desc: "Unlock second element (press R to swap)", cost: 1 },
  { id: "crit", name: "Killing Intent", desc: "+10% critical rate", cost: 2, req: "combo" },
  { id: "guard", name: "Iron Stance", desc: "+20% defense, longer parry window", cost: 1, req: "hp1" },
  { id: "ult", name: "Limit Break", desc: "+35% ultimate damage, faster energy", cost: 3, req: "skill" },
] as { id: string; name: string; desc: string; cost: number; req?: string }[];

export interface Quest { id: string; title: string; text: string; goal: number; marker: [number, number]; xp: number; gold: number; item?: string; unlock?: CharId }
export const QUESTS: Quest[] = [
  { id: "greet", title: "A Shrine Keeper's Plea", text: "Speak with Hana beside the great torii in Sakura Village.", goal: 1, marker: [6, -12], xp: 80, gold: 100, item: "charm" },
  { id: "forest", title: "Shadows in the Forest", text: "Defeat the yokai prowling the western forest.", goal: 6, marker: [-125, 10], xp: 320, gold: 260, item: "sakura" },
  { id: "temple", title: "The Frozen Oracle", text: "Climb to the Ancient Temple and defeat the Skull Warlord holding Yuki.", goal: 1, marker: [-118, -128], xp: 500, gold: 400, unlock: "yuki" },
  { id: "dungeon", title: "Beneath the Temple", text: "Enter the underground dungeon and slay the Oni Lord.", goal: 1, marker: [-92, -150], xp: 800, gold: 600, item: "fox", unlock: "hana" },
  { id: "dragon", title: "Calamity of the Sky", text: "Face the Calamity Dragon in the southern Combat Arena.", goal: 1, marker: [120, 110], xp: 2000, gold: 1500, item: "dragon" },
];

export type EnemyKind = "orc" | "ninja" | "yeti" | "cactus" | "wizard" | "warlord" | "oni" | "dragon";
export interface EnemyDef { name: string; model: string; hp: number; atk: number; speed: number; range: number; height: number; xp: number; gold: number; poise: number; role: "melee" | "fast" | "heavy" | "ranged" | "magic" | "elite" | "miniboss" | "boss"; cooldown: number }
export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  orc: { name: "Marauder Orc", model: "Orc", hp: 260, atk: 38, speed: 3.6, range: 2.1, height: 1.9, xp: 35, gold: 18, poise: 90, role: "melee", cooldown: 2.1 },
  ninja: { name: "Shadow Shinobi", model: "Ninja", hp: 190, atk: 30, speed: 6.4, range: 1.9, height: 1.7, xp: 40, gold: 22, poise: 60, role: "fast", cooldown: 1.3 },
  yeti: { name: "Mountain Yeti", model: "Yeti", hp: 640, atk: 68, speed: 2.6, range: 2.8, height: 2.8, xp: 90, gold: 45, poise: 260, role: "heavy", cooldown: 3 },
  cactus: { name: "Needle Sprite", model: "Cactoro", hp: 200, atk: 28, speed: 3, range: 15, height: 1.6, xp: 40, gold: 22, poise: 60, role: "ranged", cooldown: 2.4 },
  wizard: { name: "Hex Onmyoji", model: "Wizard", hp: 230, atk: 52, speed: 2.6, range: 14, height: 1.9, xp: 55, gold: 30, poise: 70, role: "magic", cooldown: 3.6 },
  warlord: { name: "Skull Warlord", model: "Orc_Skull", hp: 2100, atk: 62, speed: 4.2, range: 2.9, height: 2.9, xp: 350, gold: 200, poise: 420, role: "elite", cooldown: 2 },
  oni: { name: "Oni Lord Shuten", model: "Demon", hp: 3600, atk: 75, speed: 4.4, range: 3.4, height: 3.8, xp: 600, gold: 350, poise: 600, role: "miniboss", cooldown: 2 },
  dragon: { name: "Calamity Dragon Yamata", model: "Dragon_Evolved", hp: 9500, atk: 88, speed: 5, range: 5, height: 6.5, xp: 1500, gold: 1000, poise: 1100, role: "boss", cooldown: 2.2 },
};

export interface HeroSave { hp: number; upgrades: number; skills: string[]; weapon: string | null; accessory: string | null; element: 0 | 1; energy: number }
export interface SaveData {
  v: 1; level: number; xp: number; gold: number; sp: number; inventory: Record<string, number>;
  party: CharId[]; active: CharId; heroes: Record<CharId, HeroSave>;
  quest: number; questProgress: number; chests: string[]; pos: [number, number]; time: number; savedAt: number;
}
const hero = (id: CharId): HeroSave => ({ hp: CHARACTERS[id].hp, upgrades: 0, skills: [], weapon: null, accessory: null, element: 0, energy: 40 });
export function newSave(starter: CharId = "aiko"): SaveData {
  return {
    v: 1, level: 1, xp: 0, gold: 200, sp: 2, inventory: { onigiri: 3, steel: 1, essence: 2 },
    party: ["aiko", "ren"], active: starter === "ren" ? "ren" : "aiko",
    heroes: { aiko: hero("aiko"), ren: hero("ren"), yuki: hero("yuki"), hana: hero("hana") },
    quest: 0, questProgress: 0, chests: [], pos: [0, 14], time: 9, savedAt: Date.now(),
  };
}
export const xpForLevel = (lv: number) => Math.round(90 * Math.pow(lv, 1.55));

export function stats(s: SaveData, id: CharId) {
  const c = CHARACTERS[id];
  const h = s.heroes[id];
  const items = [h.weapon, h.accessory].map((i) => (i ? ITEMS[i] : undefined));
  const sum = (k: "atk" | "def" | "hp" | "crit" | "energy") => items.reduce((a, i) => a + (i?.[k] ?? 0), 0);
  const growth = 1 + (s.level - 1) * 0.09 + h.upgrades * 0.08;
  const has = (k: string) => h.skills.includes(k);
  return {
    maxHp: Math.round((c.hp * growth + sum("hp")) * (has("hp1") ? 1.15 : 1)),
    atk: Math.round((c.atk * growth + sum("atk")) * (has("atk1") ? 1.1 : 1)),
    def: Math.round((c.def * growth + sum("def")) * (has("guard") ? 1.2 : 1)),
    crit: 0.1 + sum("crit") + (has("crit") ? 0.1 : 0),
    energyRate: 1 + sum("energy") + (has("ult") ? 0.25 : 0),
  };
}

export type Quality = "low" | "medium" | "high";
export interface Settings {
  quality: Quality; fpsCap: 30 | 60 | 0; adaptive: boolean; showFps: boolean; music: number; sfx: number;
  sensitivity: number; shake: boolean; buttonScale: number; buttonOpacity: number;
  layout: Record<string, [number, number]>; keys: Record<string, string>;
}
export const DEFAULT_KEYS: Record<string, string> = {
  forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", jump: "Space", dodge: "ShiftLeft", attack: "KeyJ", heavy: "KeyF",
  block: "KeyK", skill: "KeyE", ult: "KeyQ", lock: "Tab", interact: "KeyG", element: "KeyR", heal: "KeyH",
};
