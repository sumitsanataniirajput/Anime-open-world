// Open world: deterministic terrain, chunk streaming + LOD, instanced vegetation and buildings,
// water, waterfall, sky, weather, day/night, dungeon.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Assets, ramp } from "./assets";

export const CHUNK = 48;
export const LIMIT = 288;
export const SEA = -0.6;
export const DUNGEON = { x: 900, z: 900, half: 34, entrance: { x: -92, z: -150 }, spawn: { x: 900, z: 928 } };
export const ARENA = { x: 125, z: 120, r: 30, h: 2 };
export const TEMPLE = { x: -118, z: -138, r: 34, h: 16 };
export const FALLS = { x: 36, z: -176 };

export const ZONES: { name: string; x: number; z: number; r: number }[] = [
  { name: "Sakura Village", x: 0, z: 0, r: 55 }, { name: "Hoshimi City", x: 175, z: -15, r: 75 },
  { name: "Whisperwood Forest", x: -145, z: 25, r: 90 }, { name: "Ancient Temple", x: TEMPLE.x, z: TEMPLE.z, r: 45 },
  { name: "Kirifuri Falls", x: FALLS.x, z: FALLS.z, r: 40 }, { name: "Skyreach Mountains", x: 30, z: -240, r: 110 },
  { name: "Combat Arena", x: ARENA.x, z: ARENA.z, r: 40 }, { name: "Shiosai Beach", x: 0, z: 190, r: 80 },
  { name: "Underground Dungeon", x: DUNGEON.x, z: DUNGEON.z, r: 60 },
];

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(ix, iz), hash(ix + 1, iz), u), THREE.MathUtils.lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}
const fbm = (x: number, z: number) => noise(x, z) * 0.6 + noise(x * 2.3, z * 2.3) * 0.28 + noise(x * 5.1, z * 5.1) * 0.12;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const flat = (h: number, x: number, z: number, cx: number, cz: number, r: number, level: number) =>
  THREE.MathUtils.lerp(level, h, smooth(r, r + 22, Math.hypot(x - cx, z - cz)));

const PATHS: [number, number][][] = [
  [[0, 40], [0, 0], [40, -2], [100, -12], [175, -15], [240, -15]],
  [[0, 0], [-40, 6], [-90, 14], [-150, 20]],
  [[-40, 6], [-78, -50], [-106, -100], [-118, -128], [-92, -150]],
  [[0, 0], [8, -60], [30, -130], [34, -160]],
  [[0, 40], [50, 80], [105, 108], [125, 120]],
  [[0, 40], [-4, 120], [0, 170]],
  [[175, -80], [175, 45]],
];
export function pathDist(x: number, z: number) {
  let best = 1e9;
  for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) {
    const [ax, az] = p[i], [bx, bz] = p[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export function heightAt(x: number, z: number): number {
  if (x > 600) return 0;
  let h = (fbm(x * 0.018 + 11, z * 0.018 + 7) - 0.42) * 9 + 1.6;
  h += smooth(-150, -270, z) * (18 + fbm(x * 0.03, z * 0.03) * 36);
  h += smooth(230, 285, Math.abs(x)) * (1 - smooth(120, 170, z)) * 24 * fbm(x * 0.04, z * 0.05);
  h = flat(h, x, z, 0, 0, 48, 1);
  h = flat(h, x, z, 175, -15, 68, 1);
  h = flat(h, x, z, ARENA.x, ARENA.z, ARENA.r, ARENA.h);
  h = THREE.MathUtils.lerp(TEMPLE.h, h, smooth(TEMPLE.r, TEMPLE.r + 46, Math.hypot(x - TEMPLE.x, z - TEMPLE.z)));
  // roads carve gentle grades
  const pd = pathDist(x, z);
  if (pd < 9 && z > -150) h = THREE.MathUtils.lerp(h * 0.9 + 0.1, h, smooth(3, 9, pd));
  // waterfall pool and river
  const pool = Math.hypot(x - FALLS.x, z - FALLS.z - 4);
  h = THREE.MathUtils.lerp(-2.6, h, smooth(8, 16, pool));
  // coastline
  const coast = smooth(150, 215, z + Math.sin(x * 0.03) * 10);
  return THREE.MathUtils.lerp(h, -5, coast);
}

export interface Collider { x: number; z: number; r?: number; hw?: number; hd?: number }

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

type MatName = "plaster" | "wood" | "roof" | "stone" | "red" | "shoji" | "glow" | "window" | "window2" | "gold" | "dark" | "sign1" | "sign2" | "sign3" | "planks" | "white" | "teal";
type Part = [MatName, THREE.BufferGeometry];
export interface Placement { prefab: string; x: number; z: number; rot: number; y?: number }

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, uv = 0.5) => {
  const g = new THREE.BoxGeometry(w, h, d);
  const a = g.getAttribute("uv");
  const n = g.getAttribute("normal");
  for (let i = 0; i < a.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    a.setXY(i, a.getX(i) * (nx > 0.5 ? d : w) * uv, a.getY(i) * (ny > 0.5 ? d : h) * uv);
  }
  g.rotateY(ry);
  g.translate(x, y, z);
  return g;
};
const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z);

/** Curved Japanese hip roof with upturned eaves. */
function roof(w: number, d: number, h: number, y: number) {
  const g = new THREE.PlaneGeometry(2, 2, 12, 12);
  const p = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i);
    const ridge = Math.max(0, (w - d) / w);
    const k = Math.max((Math.abs(u) - ridge) / (1 - ridge), Math.abs(v));
    const t = 1 - Math.max(0, k);
    const lift = Math.pow(Math.abs(u * v), 3) * h * 0.35;
    p.setXYZ(i, (u * w) / 2, y + Math.pow(t, 1.45) * h + lift, (-v * d) / 2);
    uv.setXY(i, (u * w) / 5, (v * d) / 5);
  }
  g.computeVertexNormals();
  return g;
}

function house(w: number, d: number, h: number): Part[] {
  const parts: Part[] = [
    ["stone", box(w + 0.6, 0.5, d + 0.6, 0, 0.25)],
    ["plaster", box(w, h, d, 0, 0.5 + h / 2)],
    ["roof", roof(w + 2.4, d + 2.4, h * 0.75, h + 0.45)],
    ["wood", box(w + 2.3, 0.12, d + 2.3, 0, h + 0.44)],
    ["dark", box(w * 0.45, 0.22, 0.35, 0, h * 1.75 + 0.5)],
    ["planks", box(w + 0.2, 0.18, 1.3, 0, 0.55, d / 2 + 0.65)],
    ["shoji", box(2.6, 2.1, 0.08, 0, 1.6, d / 2 + 0.03, 0, 1 / 2.6)],
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) parts.push(["wood", box(0.24, h + 0.1, 0.24, (sx * w) / 2, 0.5 + h / 2, (sz * d) / 2)]);
    parts.push(["shoji", box(1.2, 1, 0.08, (sx * w) / 2.9, 1.9, d / 2 + 0.03)]);
    parts.push(["wood", box(1.36, 0.1, 0.2, (sx * w) / 2.9, 1.34, d / 2 + 0.08)]);
    parts.push(["wood", box(0.1, h, 0.1, sx * 1.4, 0.5 + h / 2, d / 2 + 0.04)]);
  }
  parts.push(["wood", box(w + 0.08, 0.18, d + 0.08, 0, 0.5 + h * 0.82)]);
  parts.push(["glow", cyl(0.22, 0.22, 0.45, 1.75, 2.5, d / 2 + 0.55, 8)]);
  return parts;
}

function prefabParts(name: string): Part[] {
  switch (name) {
    case "house": return house(7, 5.4, 3);
    case "house2": return house(10, 6.4, 3.4);
    case "stall": return [["wood", box(3, 1, 1.2, 0, 0.5)], ["wood", box(0.12, 2.4, 0.12, -1.45, 1.2, -0.5)], ["wood", box(0.12, 2.4, 0.12, 1.45, 1.2, -0.5)], ["red", roof(3.8, 2.4, 0.7, 2.3)], ["glow", cyl(0.18, 0.18, 0.4, -1.3, 2, 0.6, 8)], ["glow", cyl(0.18, 0.18, 0.4, 1.3, 2, 0.6, 8)], ["planks", box(2.8, 0.1, 1.1, 0, 1.05)]];
    case "torii": return [["red", cyl(0.28, 0.34, 6, -3, 3, 0)], ["red", cyl(0.28, 0.34, 6, 3, 3, 0)], ["red", box(7.2, 0.35, 0.4, 0, 4.9)], ["red", box(8.4, 0.45, 0.6, 0, 6)], ["dark", box(8.8, 0.22, 0.8, 0, 6.32)], ["gold", box(0.9, 0.9, 0.2, 0, 5.45)], ["stone", cyl(0.55, 0.6, 0.4, -3, 0.2, 0)], ["stone", cyl(0.55, 0.6, 0.4, 3, 0.2, 0)]];
    case "lantern": return [["stone", cyl(0.3, 0.4, 0.25, 0, 0.12, 0, 6)], ["stone", cyl(0.12, 0.14, 1, 0, 0.7, 0, 6)], ["glow", box(0.42, 0.38, 0.42, 0, 1.4)], ["stone", cyl(0.05, 0.55, 0.35, 0, 1.76, 0, 6)]];
    case "pagoda": {
      const p: Part[] = [["stone", box(9, 1, 9, 0, 0.5)]];
      for (let i = 0; i < 5; i++) {
        const s = 6 - i * 0.75, y = 1 + i * 3;
        p.push(["plaster", box(s, 2.2, s, 0, y + 1.1)], ["red", box(s + 0.1, 0.22, s + 0.1, 0, y + 1.9)], ["shoji", box(1.4, 1.4, 0.06, 0, y + 0.8, s / 2 + 0.02, 0, 1 / 1.4)], ["roof", roof(s + 3, s + 3, 1.3, y + 2)]);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(["red", box(0.22, 2.2, 0.22, (sx * s) / 2, y + 1.1, (sz * s) / 2)]);
      }
      p.push(["gold", cyl(0.06, 0.12, 3.4, 0, 17.6, 0)], ["gold", new THREE.TorusGeometry(0.45, 0.07, 6, 16).rotateX(Math.PI / 2).translate(0, 17.4, 0)], ["gold", new THREE.TorusGeometry(0.34, 0.06, 6, 16).rotateX(Math.PI / 2).translate(0, 18, 0)]);
      return p;
    }
    case "temple": {
      const p: Part[] = [["stone", box(20, 1.2, 12, 0, 0.6)], ["stone", box(6, 0.6, 2, 0, 0.3, 7)], ["plaster", box(15, 4.4, 6.5, 0, 3.4, -1.5)], ["roof", roof(21, 14, 4, 6.2)], ["wood", box(20.8, 0.2, 13.8, 0, 6.18)], ["gold", box(8, 0.35, 0.5, 0, 10.3)], ["shoji", box(5, 3.4, 0.08, 0, 2.9, 1.8, 0, 1 / 2.5)]];
      for (let i = -4; i <= 4; i += 2) p.push(["red", cyl(0.32, 0.32, 5, i * 2.2, 3.6, 4.6)]);
      p.push(["red", box(18.4, 0.45, 0.45, 0, 5.8, 4.6)]);
      return p;
    }
    case "tower": case "tower2": case "tower3": {
      const [w, d, h] = name === "tower" ? [10, 10, 24] : name === "tower2" ? [12, 9, 15] : [9, 9, 34];
      const mat: MatName = name === "tower2" ? "window2" : "window";
      return [[mat, box(w, h, d, 0, h / 2 + 3.6, 0, 0, 1 / 8)], ["white", box(w + 0.6, 0.5, d + 0.6, 0, h + 3.8)], ["dark", box(w - 0.8, 3.6, d - 0.8, 0, 1.8)], ["glow", box(w - 2, 2.2, 0.1, 0, 1.6, d / 2 - 0.35)], ["teal", box(w + 0.4, 0.4, d + 0.8, 0, 3.4)], ["white", box(3, 2, 3, 1, h + 4.8)], ["dark", cyl(0.08, 0.08, 5, -2, h + 6, 0, 5)], [name === "tower" ? "sign1" : name === "tower2" ? "sign2" : "sign3", box(1.4, 7, 0.25, w / 2 - 0.4, 10, d / 2 + 0.3, 0, 0)]];
    }
    case "streetlamp": return [["dark", cyl(0.08, 0.12, 5, 0, 2.5, 0, 6)], ["dark", box(1.2, 0.1, 0.1, 0.55, 5)], ["glow", box(0.5, 0.18, 0.3, 1.05, 4.9)]];
    case "vending": return [["red", box(1.1, 1.9, 0.75, 0, 0.95)], ["glow", box(0.85, 0.9, 0.06, 0, 1.25, 0.39)], ["dark", box(0.7, 0.2, 0.06, 0, 0.35, 0.39)]];
    case "fence": return [["wood", box(4, 0.1, 0.1, 0, 0.9)], ["wood", box(4, 0.1, 0.1, 0, 0.5)], ["wood", box(0.16, 1.1, 0.16, -1.9, 0.55)], ["wood", box(0.16, 1.1, 0.16, 0, 0.55)]];
    case "well": return [["stone", cyl(1, 1.1, 0.9, 0, 0.45, 0, 12)], ["dark", cyl(0.8, 0.8, 0.05, 0, 0.92, 0, 12)], ["wood", box(0.14, 2.2, 0.14, -1, 1.1)], ["wood", box(0.14, 2.2, 0.14, 1, 1.1)], ["roof", roof(3, 2.2, 0.8, 2.1)]];
    case "pillar": return [["stone", cyl(0.7, 0.85, 7, 0, 3.5, 0, 8)], ["stone", box(2, 0.5, 2, 0, 7.2)], ["stone", box(2.2, 0.5, 2.2, 0, 0.25)]];
    case "brazier": return [["dark", cyl(0.55, 0.3, 0.6, 0, 1.3, 0, 8)], ["dark", cyl(0.08, 0.2, 1, 0, 0.5, 0, 6)], ["glow", new THREE.ConeGeometry(0.42, 0.9, 7).translate(0, 2, 0)]];
    default: return [];
  }
}

const FOOTPRINT: Record<string, [number, number]> = { house: [3.7, 3], house2: [5.2, 3.5], stall: [1.6, 0.8], pagoda: [4.5, 4.5], temple: [10, 5], tower: [5.2, 5.2], tower2: [6.2, 4.7], tower3: [4.7, 4.7], vending: [0.6, 0.4], well: [1.1, 1.1] };
const RADIUS: Record<string, number> = { lantern: 0.4, streetlamp: 0.2, pillar: 0.9, brazier: 0.5 };

function placements(): Placement[] {
  const l: Placement[] = [];
  const add = (prefab: string, x: number, z: number, rot = 0) => l.push({ prefab, x, z, rot });
  // Sakura Village
  add("torii", 0, -20); add("torii", 0, 44);
  [[-18, -16, 0], [18, -18, 0], [-24, 16, Math.PI / 2], [24, 16, -Math.PI / 2], [-20, 34, Math.PI * 0.8], [22, 36, -Math.PI * 0.8], [-40, -8, Math.PI / 2], [40, -18, -Math.PI / 2], [-14, -36, 0], [34, 22, -Math.PI / 2]].forEach(([x, z, r], i) => add(i % 3 === 0 ? "house2" : "house", x, z, r));
  add("pagoda", 26, -40); add("well", -8, 16);
  add("stall", -10, -8, Math.PI / 2); add("stall", 11, 8, -Math.PI / 2); add("stall", 11, 18, -Math.PI / 2);
  for (const z of [-30, -12, 8, 26, 38]) { add("lantern", -4.2, z); add("lantern", 4.2, z); }
  for (let x = -44; x <= -12; x += 4) add("fence", x, 47);
  for (let x = 12; x <= 44; x += 4) add("fence", x, 47);
  // Hoshimi City
  const r = rng(7);
  for (let x = 122; x <= 236; x += 19) for (const z of [-62, -37, 9, 34]) {
    if (Math.abs(x - 175) < 10) continue;
    add(["tower", "tower2", "tower3"][Math.floor(r() * 3)], x, z, z === -37 || z === 34 ? Math.PI : 0);
  }
  for (let x = 118; x <= 238; x += 14) { add("streetlamp", x, -22, -Math.PI / 2); add("streetlamp", x, -8, Math.PI / 2); }
  for (const x of [131, 150, 194, 213]) { add("vending", x, -23.5); add("vending", x + 1.3, -23.5); add("stall", x, -3, Math.PI); }
  add("torii", 112, -13, Math.PI / 2 + 0.17);
  // Ancient Temple
  add("temple", TEMPLE.x, TEMPLE.z - 14); add("torii", TEMPLE.x + 6, TEMPLE.z + 26, -0.45);
  add("pagoda", TEMPLE.x - 24, TEMPLE.z - 4);
  for (let i = 0; i < 4; i++) { add("lantern", TEMPLE.x - 8, TEMPLE.z - 4 + i * 6); add("lantern", TEMPLE.x + 8, TEMPLE.z - 4 + i * 6); }
  add("torii", DUNGEON.entrance.x, DUNGEON.entrance.z - 3, 0.3);
  add("brazier", DUNGEON.entrance.x - 3.5, DUNGEON.entrance.z); add("brazier", DUNGEON.entrance.x + 3.5, DUNGEON.entrance.z);
  // Arena ring
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    if (Math.abs(a - Math.PI * 1.25) > 0.3) add("pillar", ARENA.x + Math.cos(a) * ARENA.r, ARENA.z + Math.sin(a) * ARENA.r);
    if (i % 4 === 0) add("brazier", ARENA.x + Math.cos(a + 0.2) * (ARENA.r - 3), ARENA.z + Math.sin(a + 0.2) * (ARENA.r - 3));
  }
  // Beach
  add("house", -24, 140, 0.2); add("stall", 14, 156); add("torii", 0, 196);
  // Dungeon interior
  for (const x of [-18, -6, 6, 18]) for (const z of [-20, -2, 16]) l.push({ prefab: "pillar", x: DUNGEON.x + x, z: DUNGEON.z + z, rot: 0 });
  for (const x of [-30, 30]) for (const z of [-28, -10, 8, 26]) add("brazier", DUNGEON.x + x, DUNGEON.z + z);
  return l;
}

interface Chunk { group: THREE.Group; lod: number; colliders: Collider[] }

export class World {
  group = new THREE.Group();
  private chunks = new Map<string, Chunk>();
  private queue: [number, number, number][] = [];
  private placements = placements();
  private prefabs = new Map<string, [THREE.Material, THREE.BufferGeometry][]>();
  private mats: Record<MatName, THREE.Material>;
  private terrainMat: THREE.MeshLambertMaterial;
  staticColliders: Collider[] = [];
  sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
  hemi = new THREE.HemisphereLight(0xbcd8ff, 0x6a5a4a, 1.1);
  private sky: THREE.Mesh;
  private skyU;
  private waterU;
  private water: THREE.Mesh;
  private fallU = { time: { value: 0 } };
  private rain: THREE.LineSegments;
  private petals: THREE.Points;
  private splash: THREE.Points;
  weather: "clear" | "rain" | "sakura" = "sakura";
  private weatherTimer = 90;
  radius = 3;
  density = 1;
  shadows = true;
  time = 9;
  night = false;

  constructor(private scene: THREE.Scene, private assets: Assets) {
    const tex = assets.textures;
    const toon = (p: THREE.MeshToonMaterialParameters) => new THREE.MeshToonMaterial({ gradientMap: ramp(), ...p });
    const sign = (text: string, color: string) => new THREE.MeshBasicMaterial({ map: canvasTexture(64, 320, (c) => {
      c.fillStyle = "#14102a"; c.fillRect(0, 0, 64, 320); c.strokeStyle = color; c.lineWidth = 5; c.strokeRect(4, 4, 56, 312);
      c.fillStyle = color; c.font = "bold 40px sans-serif"; c.textAlign = "center";
      [...text].forEach((ch, i) => c.fillText(ch, 32, 62 + i * 62));
    }) });
    const windows = (base: string, lit: string) => {
      const map = canvasTexture(256, 256, (c) => {
        c.fillStyle = base; c.fillRect(0, 0, 256, 256);
        const r = rng(base.length * 97 + lit.charCodeAt(1));
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
          c.fillStyle = r() > 0.55 ? lit : "#4a6b98";
          c.fillRect(x * 64 + 10, y * 64 + 12, 44, 38);
          c.fillStyle = "rgba(255,255,255,0.25)"; c.fillRect(x * 64 + 10, y * 64 + 12, 16, 38);
          c.fillStyle = base; c.fillRect(x * 64 + 31, y * 64 + 12, 3, 38);
        }
      });
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      return new THREE.MeshToonMaterial({ map, gradientMap: ramp(), emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.1 });
    };
    const shoji = canvasTexture(128, 128, (c) => {
      c.fillStyle = "#f8edd0"; c.fillRect(0, 0, 128, 128); c.fillStyle = "#5a3a28";
      for (let i = 0; i <= 4; i++) { c.fillRect(i * 31, 0, 4, 128); c.fillRect(0, i * 31, 128, 4); }
    });
    shoji.wrapS = shoji.wrapT = THREE.RepeatWrapping;
    this.mats = {
      plaster: toon({ map: tex.plaster_color, color: 0xfff3e0 }), wood: toon({ map: tex.wood_color, color: 0x9a6a50 }),
      planks: toon({ map: tex.planks_color }), roof: toon({ map: tex.roof_color, color: 0x6c7fae, side: THREE.DoubleSide }),
      stone: toon({ map: tex.stone_color, color: 0xd8d4cc }), red: toon({ color: 0xd8432f, side: THREE.DoubleSide }),
      shoji: toon({ map: shoji, emissive: 0xffc870, emissiveMap: shoji, emissiveIntensity: 0.1 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), window: windows("#d9d3e6", "#ffe9a8"), window2: windows("#8a6f86", "#bff4ff"),
      gold: toon({ color: 0xf0c050, emissive: 0x403000 }), dark: toon({ color: 0x2e2a3c }), white: toon({ color: 0xe8e8f0 }), teal: toon({ color: 0x2aa6a0 }),
      sign1: sign("らーめん", "#ff5aa0"), sign2: sign("星見書店", "#5ae0ff"), sign3: sign("カラオケ", "#ffd24a"),
    };

    // Terrain: splat-blended grass / rock / sand / road with a painterly tint.
    this.terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.terrainMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { tGrass: { value: tex.grass_color }, tRock: { value: tex.rock_color }, tSand: { value: tex.sand_color }, tRoad: { value: tex.stone_color } });
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 splat; varying vec4 vSplat; varying vec2 vW;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = splat; vW = (modelMatrix * vec4(position,1.0)).xz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D tGrass, tRock, tSand, tRoad; varying vec4 vSplat; varying vec2 vW;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          float lg = dot(texture2D(tGrass, vW * 0.16).rgb, vec3(0.6)) + dot(texture2D(tGrass, vW * 0.031).rgb, vec3(0.5));
          float lr = dot(texture2D(tRock, vW * 0.09).rgb, vec3(0.9));
          float ls = dot(texture2D(tSand, vW * 0.12).rgb, vec3(0.5));
          vec3 road = texture2D(tRoad, vW * 0.22).rgb * 1.5;
          float detail = vSplat.x * (0.62 + lg * 1.9) + vSplat.y * (0.45 + lr * 1.5) + vSplat.z * (0.75 + ls * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb * detail / max(0.001, vSplat.x + vSplat.y + vSplat.z), road, vSplat.w);`);
    };

    this.skyU = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, time: { value: 0 }, night: { value: 0 }, cloud: { value: 0.5 } };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(420, 24, 16), new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `uniform vec3 top, horizon, sunDir; uniform float time, night, cloud; varying vec3 vD;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec3 d = normalize(vD);
          vec3 col = mix(horizon, top, pow(clamp(d.y,0.0,1.0), 0.55));
          float s = max(dot(d, sunDir), 0.0);
          col += vec3(1.0,0.85,0.6) * (pow(s, 600.0) * 2.0 + pow(s, 12.0) * 0.22) * (1.0 - night);
          col += vec3(0.8,0.85,1.0) * smoothstep(0.9993, 0.9996, dot(d, -sunDir)) * night;
          col += vec3(step(0.9975, h(floor(d.xz * 260.0 / (d.y + 0.35))))) * night * smoothstep(0.05, 0.4, d.y);
          if (d.y > 0.0) {
            vec2 p = d.xz / (d.y + 0.18) * 1.6 + time * 0.008;
            float c = n(p) * 0.55 + n(p * 2.6) * 0.3 + n(p * 6.5) * 0.15;
            float m = smoothstep(1.0 - cloud, 1.0 - cloud + 0.12, c) * smoothstep(0.0, 0.18, d.y);
            vec3 cc = mix(vec3(1.0), horizon, 0.25) * mix(1.0, 0.25, night) * (0.86 + 0.24 * smoothstep(0.55, 0.85, n(p * 2.6 + 0.2)));
            col = mix(col, cc, m * 0.92);
          }
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;

    this.waterU = { time: { value: 0 }, sky: { value: new THREE.Color() }, fogColor: { value: new THREE.Color() }, light: { value: 1 } };
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 96, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: this.waterU, transparent: true,
      vertexShader: `uniform float time; varying vec3 vW;
        void main(){ vec4 w = modelMatrix * vec4(position,1.0);
          w.y += sin(w.x*0.21 + time*1.2)*0.14 + cos(w.z*0.27 + time*0.9)*0.14;
          vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float time, light; uniform vec3 sky, fogColor; varying vec3 vW;
        void main(){
          vec2 p = vW.xz;
          vec3 n = normalize(vec3(sin(p.x*0.7+time*1.6)*0.1 + sin(p.y*1.3-time)*0.06, 1.0, cos(p.y*0.8+time*1.3)*0.1 + cos((p.x+p.y)*1.1)*0.05));
          vec3 v = normalize(cameraPosition - vW);
          float f = pow(1.0 - max(dot(n,v),0.0), 3.0);
          vec3 col = mix(vec3(0.03,0.36,0.52)*light, sky, 0.15 + f*0.75);
          float ripple = sin(p.x*0.9 + sin(p.y*0.6+time)*2.0 + time) * sin(p.y*0.8 + sin(p.x*0.5-time)*2.0);
          col += smoothstep(0.82, 1.0, ripple) * 0.28 * light;
          float fog = smoothstep(90.0, 320.0, length(cameraPosition - vW));
          gl_FragColor = vec4(mix(col, fogColor, fog), 0.84);
          #include <colorspace_fragment>
        }`,
    }));
    this.water.position.y = SEA;

    const rainPos = new Float32Array(1400 * 6);
    for (let i = 0; i < 1400; i++) {
      const x = (Math.random() - 0.5) * 50, y = Math.random() * 25, z = (Math.random() - 0.5) * 50;
      rainPos.set([x, y, z, x + 0.05, y + 0.8, z], i * 6);
    }
    this.rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(rainPos, 3)), new THREE.LineBasicMaterial({ color: 0xaac8ff, transparent: true, opacity: 0.45 }));
    const petalPos = new Float32Array(500 * 3).map((_, i) => (i % 3 === 1 ? Math.random() * 14 : (Math.random() - 0.5) * 50));
    const petalTex = canvasTexture(32, 32, (c) => { c.fillStyle = "#ffb7d0"; c.beginPath(); c.ellipse(16, 16, 13, 8, 0.6, 0, 7); c.fill(); });
    this.petals = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(petalPos, 3)), new THREE.PointsMaterial({ map: petalTex, size: 0.2, transparent: true, alphaTest: 0.3 }));
    this.rain.frustumCulled = this.petals.frustumCulled = false;

    const splashPos = new Float32Array(260 * 3);
    for (let i = 0; i < 260; i++) splashPos.set([(Math.random() - 0.5) * 13, Math.random() * 3, (Math.random() - 0.5) * 5], i * 3);
    this.splash = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(splashPos, 3)), new THREE.PointsMaterial({ color: 0xe8f6ff, size: 0.35, transparent: true, opacity: 0.5, depthWrite: false }));
    this.splash.position.set(FALLS.x, SEA, FALLS.z - 5);

    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -26;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 26;
    this.sun.shadow.camera.far = 120;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.fog = new THREE.Fog(0xbfd8ff, 60, 210);
    scene.add(this.group, this.sky, this.water, this.sun, this.sun.target, this.hemi, this.rain, this.petals, this.splash);
    this.buildLandmarks();
    for (const p of this.placements) {
      const f = FOOTPRINT[p.prefab];
      if (f) {
        const side = Math.abs(Math.sin(p.rot)) > 0.7;
        this.staticColliders.push({ x: p.x, z: p.z, hw: side ? f[1] : f[0], hd: side ? f[0] : f[1] });
      } else if (RADIUS[p.prefab]) this.staticColliders.push({ x: p.x, z: p.z, r: RADIUS[p.prefab] });
      else if (p.prefab === "torii") for (const s of [-3, 3]) this.staticColliders.push({ x: p.x + Math.cos(p.rot) * s, z: p.z - Math.sin(p.rot) * s, r: 0.45 });
    }
  }

  private buildLandmarks() {
    const tex = this.assets.textures;
    // Waterfall cliff
    const rock = new THREE.MeshToonMaterial({ map: tex.rock_color, color: 0xa8a6b8, gradientMap: ramp() });
    const r = rng(31);
    const cliff: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 18; i++) {
      const side = i % 2 ? 1 : -1;
      const g = new THREE.IcosahedronGeometry(1, 1);
      g.scale(5 + r() * 4, 6 + r() * 6, 4 + r() * 3);
      g.translate(FALLS.x + side * (7 + r() * 9) * (i < 14 ? 1 : 0.1), i < 14 ? 2 + r() * 9 : 4 + r() * 4, FALLS.z - 11 - r() * 4);
      cliff.push(g);
    }
    cliff.push(new THREE.BoxGeometry(16, 20, 5).translate(FALLS.x, 9, FALLS.z - 13));
    this.group.add(new THREE.Mesh(mergeGeometries(cliff.map((g) => (g.index ? g.toNonIndexed() : g)))!, rock));
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(7, 21, 1, 1), new THREE.ShaderMaterial({
      uniforms: this.fallU, transparent: true, side: THREE.DoubleSide, depthWrite: false,
      vertexShader: "varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: `uniform float time; varying vec2 vU;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9,78.2))) * 43758.5); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){ float s = n(vec2(vU.x*28.0, vU.y*5.0 + time*7.0))*0.6 + n(vec2(vU.x*60.0, vU.y*14.0 + time*11.0))*0.4;
          float edge = smoothstep(0.0,0.15,vU.x)*smoothstep(1.0,0.85,vU.x);
          gl_FragColor = vec4(mix(vec3(0.35,0.7,0.95), vec3(1.0), smoothstep(0.4,0.75,s) + smoothstep(0.2,0.0,vU.y)), (0.6+s*0.4)*edge); }`,
    }));
    fall.position.set(FALLS.x, 9.4, FALLS.z - 9);
    this.group.add(fall);
    // Arena floor
    const stoneMap = tex.stone_color.clone();
    stoneMap.repeat.set(10, 10);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA.r - 1, 48).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ map: stoneMap, color: 0xcfc6c0, gradientMap: ramp() }));
    floor.position.set(ARENA.x, ARENA.h + 0.03, ARENA.z);
    floor.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(10, 10.6, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd8432f }));
    ring.position.set(ARENA.x, ARENA.h + 0.06, ARENA.z);
    this.group.add(floor, ring);
    // Dungeon room
    const dm = stoneMap.clone();
    dm.repeat.set(14, 14);
    const dFloor = new THREE.Mesh(new THREE.PlaneGeometry(72, 72).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ map: dm, color: 0x7a7096, gradientMap: ramp() }));
    dFloor.position.set(DUNGEON.x, 0, DUNGEON.z);
    dFloor.receiveShadow = true;
    const wallMap = tex.rock_color.clone();
    wallMap.repeat.set(8, 2);
    const wallMat = new THREE.MeshToonMaterial({ map: wallMap, color: 0x6a5a8a, gradientMap: ramp() });
    this.group.add(dFloor);
    for (const [x, z, w, d] of [[0, -36, 74, 2], [0, 36, 74, 2], [-36, 0, 2, 74], [36, 0, 2, 74]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 14, d), wallMat);
      wall.position.set(DUNGEON.x + x, 7, DUNGEON.z + z);
      this.group.add(wall);
    }
  }

  private prefab(name: string) {
    let p = this.prefabs.get(name);
    if (!p) {
      const by = new Map<MatName, THREE.BufferGeometry[]>();
      for (const [m, g] of prefabParts(name)) by.set(m, [...(by.get(m) ?? []), g.index ? g.toNonIndexed() : g]);
      p = [...by].map(([m, gs]) => [this.mats[m], mergeGeometries(gs)!] as [THREE.Material, THREE.BufferGeometry]);
      this.prefabs.set(name, p);
    }
    return p;
  }

  private terrain(cx: number, cz: number, seg: number) {
    const g = new THREE.PlaneGeometry(CHUNK, CHUNK, seg + 2, seg + 2).rotateX(-Math.PI / 2);
    const p = g.getAttribute("position");
    const normals = g.getAttribute("normal");
    const colors = new Float32Array(p.count * 3);
    const splat = new Float32Array(p.count * 4);
    const col = new THREE.Color();
    const n = new THREE.Vector3();
    const step = CHUNK / seg;
    const row = seg + 3;
    for (let i = 0; i < p.count; i++) {
      // outer ring of vertices becomes a downward skirt that hides LOD seams
      const gx = i % row, gz = Math.floor(i / row);
      const edge = gx === 0 || gz === 0 || gx === row - 1 || gz === row - 1;
      const x = cx * CHUNK + Math.min(Math.max(gx - 1, 0), seg) * step;
      const z = cz * CHUNK + Math.min(Math.max(gz - 1, 0), seg) * step;
      const h = heightAt(x, z);
      p.setXYZ(i, x, edge ? h - 2.5 : h, z);
      n.set(heightAt(x - 1, z) - heightAt(x + 1, z), 2, heightAt(x, z - 1) - heightAt(x, z + 1)).normalize();
      normals.setXYZ(i, n.x, n.y, n.z);
      const rock = Math.max(smooth(0.86, 0.68, n.y), smooth(18, 30, h) * (h > 30 ? 1 : 0.6));
      const sand = smooth(1.2, 0, h) * (1 - rock);
      const inCity = smooth(78, 66, Math.hypot(x - 175, z + 15));
      const road = Math.max(smooth(3.4, 2, pathDist(x, z)) * (z < 172 ? 1 : 0), inCity * 0.9);
      const forest = smooth(120, 70, Math.hypot(x + 145, z - 25));
      const mix = noise(x * 0.08, z * 0.08);
      col.set(0x86c84a).lerp(new THREE.Color(0xb6d85a), mix).lerp(new THREE.Color(0x3f8f4a), forest * 0.8);
      col.lerp(new THREE.Color(0x9a94a8), rock).lerp(new THREE.Color(0xf4dfae), sand);
      col.lerp(new THREE.Color(0xf4f8ff), smooth(34, 42, h));
      colors.set([col.r, col.g, col.b], i * 3);
      splat.set([(1 - rock - sand) * (1 - road), rock * (1 - road), sand * (1 - road), road], i * 4);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.setAttribute("splat", new THREE.BufferAttribute(splat, 4));
    const mesh = new THREE.Mesh(g, this.terrainMat);
    mesh.receiveShadow = true;
    return mesh;
  }

  private vegetation(cx: number, cz: number, lod: number, group: THREE.Group, colliders: Collider[]) {
    const r = rng(((cx + 50) * 7919 + (cz + 50) * 104729) >>> 0);
    const lists = new Map<string, THREE.Matrix4[]>();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const scatter = (count: number, pick: (x: number, z: number, h: number) => [string, number, number] | null) => {
      for (let i = 0; i < count; i++) {
        const x = (cx + r()) * CHUNK, z = (cz + r()) * CHUNK, a = r() * Math.PI * 2, s = 0.75 + r() * 0.6;
        const h = heightAt(x, z);
        if (h < 0.25 || pathDist(x, z) < 4.2) continue;
        const res = pick(x, z, h);
        if (!res) continue;
        if (this.staticColliders.some((c) => Math.abs(c.x - x) < (c.hw ?? c.r ?? 0) + 2 && Math.abs(c.z - z) < (c.hd ?? c.r ?? 0) + 2)) continue;
        const [name, scale, radius] = res;
        m.compose(new THREE.Vector3(x, h - 0.05, z), q.setFromAxisAngle(up, a), new THREE.Vector3(1, 1, 1).multiplyScalar(s * scale));
        const list = lists.get(name) ?? [];
        list.push(m.clone());
        lists.set(name, list);
        if (radius) colliders.push({ x, z, r: radius * s });
      }
    };
    const clear = (x: number, z: number) => Math.hypot(x, z) < 50 || Math.hypot(x - 175, z + 15) < 76 || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 5 || Math.hypot(x - TEMPLE.x, z - TEMPLE.z) < 30 || Math.hypot(x - FALLS.x, z - FALLS.z) < 18;
    scatter(Math.round(34 * (0.3 + 0.7 * this.density)), (x, z, h) => {
      if (clear(x, z) || z > 135) return null;
      const forest = Math.hypot(x + 145, z - 25) < 100;
      if (!forest && r() > 0.3) return null;
      if (h > 13 || z < -120) return [r() > 0.5 ? "Pine_1" : "Pine_3", 0.85, 0.5];
      if (forest) return [["CommonTree_1", "CommonTree_3", "Pine_1", "CommonTree_1"][Math.floor(r() * 4)], 0.85, 0.5];
      const k = r();
      return k < 0.35 && this.density > 0.5 ? ["Sakura_TwistedTree_3", 0.45, 0.6] : k < 0.5 ? ["Sakura_CommonTree_5", 0.8, 0.5] : ["CommonTree_3", 0.75, 0.45];
    });
    // cherry blossoms lining the village and roads
    scatter(26, (x, z) => (Math.hypot(x, z) < 52 && Math.hypot(x, z) > 27 && r() > 0.45 ? [r() > 0.5 && this.density > 0.5 ? "Sakura_TwistedTree_3" : "Sakura_CommonTree_5", r() > 0.5 ? 0.4 : 0.7, 0.55] : null));
    scatter(5, (x, z) => (clear(x, z) ? null : [r() > 0.5 ? "Rock_Medium_1" : "Rock_Medium_2", 0.8, 1]));
    scatter(lod > 0 ? 0 : Math.round(16 * this.density), (x, z) => (Math.hypot(x - 175, z + 15) < 74 || z > 140 || Math.hypot(x, z) < 30 || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 2 ? null : [["Bush_Common", "Bush_Common_Flowers", "Fern_1", "Mushroom_Common"][Math.floor(r() * 4)], 0.8, 0]));
    if (lod === 0) {
      scatter(Math.round(150 * this.density), (x, z, h) => (h < 1.3 && z > 130 ? null : Math.hypot(x - 175, z + 15) < 74 || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r ? null : [r() > 0.85 ? "Grass_Wispy_Tall" : "Grass_Common_Short", 0.75, 0]));
      scatter(Math.round(22 * this.density), (x, z) => (Math.hypot(x - 175, z + 15) < 74 || z > 140 || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r ? null : [r() > 0.5 ? "Flower_3_Group" : "Flower_4_Group", 0.7, 0]));
    }
    for (const [name, matrices] of lists) {
      const small = /Grass|Flower|Fern|Mushroom/.test(name);
      for (const part of this.assets.nature.get(name) ?? []) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, matrices.length);
        matrices.forEach((mat, i) => inst.setMatrixAt(i, mat));
        inst.castShadow = !small && lod === 0;
        inst.receiveShadow = !small;
        inst.computeBoundingSphere();
        group.add(inst);
      }
    }
  }

  private buildChunk(cx: number, cz: number, lod: number): Chunk {
    const group = new THREE.Group();
    const colliders: Collider[] = [];
    const inMap = Math.abs(cx * CHUNK + CHUNK / 2) < LIMIT + CHUNK && Math.abs(cz * CHUNK + CHUNK / 2) < LIMIT + CHUNK;
    const dungeon = cx * CHUNK > 600;
    if (inMap && !dungeon) {
      group.add(this.terrain(cx, cz, lod === 0 ? 32 : lod === 1 ? 16 : 8));
      if (lod < 2) this.vegetation(cx, cz, lod, group, colliders);
    }
    const here = this.placements.filter((p) => Math.floor(p.x / CHUNK) === cx && Math.floor(p.z / CHUNK) === cz);
    const byPrefab = new Map<string, Placement[]>();
    for (const p of here) byPrefab.set(p.prefab, [...(byPrefab.get(p.prefab) ?? []), p]);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (const [name, list] of byPrefab) {
      if (lod === 2 && /lantern|fence|vending|streetlamp|brazier/.test(name)) continue;
      for (const [mat, geo] of this.prefab(name)) {
        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((p, i) => {
          m.compose(new THREE.Vector3(p.x, heightAt(p.x, p.z) - 0.05, p.z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot), new THREE.Vector3(1, 1, 1));
          inst.setMatrixAt(i, m);
        });
        inst.castShadow = lod === 0;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        group.add(inst);
      }
    }
    return { group, lod, colliders };
  }

  private drop(key: string) {
    const c = this.chunks.get(key);
    if (!c) return;
    c.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      else if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.group.remove(c.group);
    this.chunks.delete(key);
  }

  reset() {
    for (const key of [...this.chunks.keys()]) this.drop(key);
    this.queue = [];
  }

  /** Stream chunks around the player; builds at most `budget` chunks per call. */
  stream(px: number, pz: number, budget = 1) {
    const cx = Math.floor(px / CHUNK), cz = Math.floor(pz / CHUNK);
    const wanted = new Map<string, number>();
    this.queue = [];
    for (let x = cx - this.radius; x <= cx + this.radius; x++) for (let z = cz - this.radius; z <= cz + this.radius; z++) {
      const d = Math.hypot(x - cx, z - cz);
      if (d > this.radius + 0.5) continue;
      const lod = d < 1.5 ? 0 : d < 2.5 ? 1 : 2;
      const key = `${x},${z}`;
      wanted.set(key, lod);
      const c = this.chunks.get(key);
      if (!c || c.lod !== lod) this.queue.push([x, z, lod]);
    }
    for (const key of [...this.chunks.keys()]) if (!wanted.has(key)) this.drop(key);
    this.queue.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
    for (const [x, z, lod] of this.queue.slice(0, budget)) {
      const key = `${x},${z}`;
      this.drop(key);
      const chunk = this.buildChunk(x, z, lod);
      this.chunks.set(key, chunk);
      this.group.add(chunk.group);
    }
    return this.queue.length;
  }

  /** Push a circle of radius r out of all solid props. */
  collide(pos: THREE.Vector3, r: number) {
    const apply = (c: Collider) => {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      if (c.r !== undefined) {
        const d = Math.hypot(dx, dz), min = c.r + r;
        if (d < min && d > 0.0001) { pos.x += (dx / d) * (min - d); pos.z += (dz / d) * (min - d); }
      } else {
        const ox = c.hw! + r - Math.abs(dx), oz = c.hd! + r - Math.abs(dz);
        if (ox > 0 && oz > 0) {
          if (ox < oz) pos.x += Math.sign(dx) * ox;
          else pos.z += Math.sign(dz) * oz;
        }
      }
    };
    for (const c of this.staticColliders) if (Math.abs(c.x - pos.x) < 14 && Math.abs(c.z - pos.z) < 14) apply(c);
    const cx = Math.floor(pos.x / CHUNK), cz = Math.floor(pos.z / CHUNK);
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) for (const c of this.chunks.get(`${x},${z}`)?.colliders ?? []) apply(c);
    if (pos.x > 600) {
      pos.x = THREE.MathUtils.clamp(pos.x, DUNGEON.x - 34, DUNGEON.x + 34);
      pos.z = THREE.MathUtils.clamp(pos.z, DUNGEON.z - 34, DUNGEON.z + 34);
    } else {
      pos.x = THREE.MathUtils.clamp(pos.x, -LIMIT, LIMIT);
      pos.z = THREE.MathUtils.clamp(pos.z, -LIMIT + 20, 200);
    }
  }

  update(dt: number, focus: THREE.Vector3, camera: THREE.Camera, elapsed: number) {
    this.time = (this.time + dt / 40) % 24; // 16 real minutes per day
    const dungeon = focus.x > 600;
    const angle = ((this.time - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(angle);
    const day = smooth(-0.15, 0.3, elev);
    const dusk = Math.max(0, 1 - Math.abs(elev) * 2.6);
    this.night = day < 0.3;
    this.weatherTimer -= dt;
    if (this.weatherTimer < 0) {
      this.weatherTimer = 70 + Math.random() * 80;
      const k = Math.random();
      this.weather = k < 0.2 ? "rain" : k < 0.65 ? "sakura" : "clear";
    }
    const rainy = this.weather === "rain" && !dungeon;
    const top = this.skyU.top.value.set(0x0a1036).lerp(new THREE.Color(0x3a8ae8), day);
    const hor = this.skyU.horizon.value.set(0x24305e).lerp(new THREE.Color(0xcfe8ff), day).lerp(new THREE.Color(0xff9a76), dusk * 0.75);
    if (rainy) { top.lerp(new THREE.Color(0x55607a), 0.7 * day + 0.1); hor.lerp(new THREE.Color(0x8a94a8), 0.7 * day + 0.1); }
    this.skyU.cloud.value = THREE.MathUtils.damp(this.skyU.cloud.value, rainy ? 0.78 : 0.46, 0.5, dt);
    this.skyU.night.value = 1 - day;
    this.skyU.time.value = elapsed;
    const dir = this.skyU.sunDir.value.set(Math.cos(angle) * 0.8, elev, 0.45).normalize();
    const lightDir = elev > -0.05 ? dir.clone() : dir.clone().negate();
    lightDir.y = Math.max(0.3, lightDir.y);
    this.sun.position.copy(focus).addScaledVector(lightDir.normalize(), 50);
    this.sun.target.position.copy(focus);
    this.sun.castShadow = this.shadows;
    this.sun.color.set(0x8fa8ff).lerp(new THREE.Color(0xfff0d8), day).lerp(new THREE.Color(0xffa060), dusk * 0.6);
    this.sun.intensity = dungeon ? 0.9 : (0.9 + day * 1.1) * (rainy ? 0.6 : 1);
    this.hemi.intensity = dungeon ? 0.9 : 0.95 + day * 0.2;
    this.hemi.color.set(dungeon ? 0x9a80d0 : 0x6070b0).lerp(new THREE.Color(0xd8e8ff), dungeon ? 0 : day);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(hor);
    fog.near = dungeon ? 20 : rainy ? 30 : 55;
    fog.far = dungeon ? 90 : this.radius * CHUNK * (rainy ? 0.85 : 1.15) + 40;
    if (dungeon) fog.color.set(0x120c22);
    this.sky.position.copy(camera.position);
    this.sky.visible = !dungeon;
    this.water.visible = !dungeon;
    this.water.position.set(Math.round(focus.x / 9.375) * 9.375, SEA, Math.round(focus.z / 9.375) * 9.375);
    this.waterU.time.value = this.fallU.time.value = elapsed;
    this.waterU.sky.value.copy(top).lerp(hor, 0.6);
    this.waterU.fogColor.value.copy(fog.color);
    this.waterU.light.value = 0.3 + day * 0.7;
    // window and lantern glow at night
    for (const k of ["window", "window2", "shoji"] as MatName[]) (this.mats[k] as THREE.MeshToonMaterial).emissiveIntensity = 0.08 + (1 - day) * 0.75;
    this.rain.visible = rainy;
    this.petals.visible = this.weather === "sakura" && !dungeon;
    for (const [obj, fall, sway, height] of [[this.rain, 22, 0, 25], [this.petals, 1.1, 1, 14]] as [THREE.Points | THREE.LineSegments, number, number, number][]) {
      if (!obj.visible) continue;
      obj.position.set(focus.x, focus.y - 2, focus.z);
      const a = obj.geometry.getAttribute("position") as THREE.BufferAttribute;
      const pair = obj === this.rain ? 2 : 1;
      for (let i = 0; i < a.count; i += pair) {
        let y = a.getY(i) - fall * dt;
        if (y < 0) y += height;
        a.setY(i, y);
        if (pair === 2) a.setY(i + 1, y + 0.8);
        else if (sway) a.setX(i, a.getX(i) + Math.sin(elapsed * 1.5 + i) * dt * 0.8);
      }
      a.needsUpdate = true;
    }
    this.splash.visible = Math.hypot(focus.x - FALLS.x, focus.z - FALLS.z) < 90;
    if (this.splash.visible) {
      const a = this.splash.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) a.setY(i, (a.getY(i) + dt * (1 + (i % 5) * 0.4)) % 3.2);
      a.needsUpdate = true;
    }
  }

  dispose() { this.reset(); }
}
