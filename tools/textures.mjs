// Procedurally generated tileable ground/build textures (original work, CC0).
// The manifest's ambientCG sources are unreachable from this build sandbox, so
// the same eight material slots are filled by deterministic value noise instead.
import sharp from "sharp";

const SIZE = 512;

// --- deterministic noise -------------------------------------------------
function hash(x, y, seed) {
  let h = x * 374761393 + y * 668265263 + seed * 1274126177;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
const smooth = (t) => t * t * (3 - 2 * t);
function valueNoise(x, y, period, seed) {
  const s = (x / SIZE) * period;
  const t = (y / SIZE) * period;
  const x0 = Math.floor(s), y0 = Math.floor(t);
  const fx = smooth(s - x0), fy = smooth(t - y0);
  const w = (ix, iy) => hash(((ix % period) + period) % period, ((iy % period) + period) % period, seed);
  const a = w(x0, y0), b = w(x0 + 1, y0), c = w(x0, y0 + 1), d = w(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** Seamless fractal noise. */
function fbm(x, y, seed, octaves = 4, base = 4) {
  let v = 0, amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    v += valueNoise(x, y, base << o, seed + o * 131) * amp;
    total += amp;
    amp *= 0.5;
  }
  return v / total;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

// --- material definitions ------------------------------------------------
const SPECS = {
  grass: {
    height: (x, y, s) => fbm(x, y, s, 5, 6) * 0.7 + Math.pow(fbm(x, y, s + 7, 3, 24), 2) * 0.3,
    color: (h, x, y, s) => {
      const blade = valueNoise(x * 3, y * 7, 48, s + 3);
      return mix(hex("#4d7a34"), mix(hex("#79ad4c"), hex("#93c65e"), blade), Math.min(1, h * 1.2));
    },
  },
  rock: {
    height: (x, y, s) => fbm(x, y, s, 5, 5) * 0.75 + fbm(x, y, s + 21, 2, 18) * 0.25,
    color: (h) => mix(hex("#5b5a63"), mix(hex("#8b8a95"), hex("#b6b4bd"), Math.pow(h, 1.6)), 1),
  },
  wood: {
    height: (x, y, s) => {
      const g = Math.sin((y / SIZE) * Math.PI * 2 * 7 + fbm(x, y, s, 4, 4) * 7);
      return 0.5 + g * 0.35;
    },
    color: (h, x, y, s) => {
      const grain = fbm(x, y * 0.25, s + 9, 3, 10);
      return mix(hex("#6d4a28"), mix(hex("#8f6236"), hex("#b07f47"), h), grain * 0.5 + 0.5);
    },
  },
  roof: {
    height: (x, y, s) => {
      const tileX = (x / SIZE) * 8, tileY = (y / SIZE) * 6;
      const stagger = Math.floor(tileY) % 2 ? 0.5 : 0;
      const gx = Math.abs(((tileX + stagger) % 1) - 0.5) * 2;
      const gy = Math.abs((tileY % 1) - 0.5) * 2;
      return 1 - Math.min(1, Math.pow(Math.max(gx, gy), 1.5)) + fbm(x, y, s, 3, 16) * 0.12;
    },
    color: (h, x, y, s) => mix(hex("#5a3f52"), mix(hex("#8a5f74"), hex("#c08b9e"), h), fbm(x, y, s + 5, 3, 12) * 0.35 + 0.35),
  },
  stone: {
    height: (x, y, s) => {
      const cells = 6;
      const cx = Math.floor((x / SIZE) * cells), cy = Math.floor((y / SIZE) * cells);
      const jitter = (hash(cx, cy, s) - 0.5) * 0.22;
      const px = (x / SIZE) * cells - cx - 0.5 + jitter;
      const py = (y / SIZE) * cells - cy - 0.5 - jitter;
      const edge = 1 - Math.min(1, Math.max(Math.abs(px), Math.abs(py)) * 2);
      return edge * (0.6 + hash(cx, cy, s + 3) * 0.4);
    },
    color: (h, x, y, s) => mix(hex("#6a6a70"), mix(hex("#9a9aa2"), hex("#c2c2c8"), h), fbm(x, y, s + 11, 4, 14) * 0.3 + 0.5),
  },
  sand: {
    height: (x, y, s) => 0.5 + Math.sin((y / SIZE) * Math.PI * 2 * 9 + fbm(x, y, s, 4, 6) * 5) * 0.18 + fbm(x, y, s + 4, 4, 26) * 0.2,
    color: (h, x, y, s) => mix(hex("#c8ab77"), mix(hex("#e2c894"), hex("#f2e0b6"), h), fbm(x, y, s + 2, 2, 40) * 0.4 + 0.3),
  },
  planks: {
    height: (x, y, s) => {
      const board = 6, by = Math.floor((y / SIZE) * board);
      const inner = Math.abs(((y / SIZE) * board) % 1 - 0.5) * 2;
      return (1 - Math.pow(1 - inner, 3)) * (0.6 + hash(by, 3, s) * 0.4);
    },
    color: (h, x, y, s) => {
      const board = Math.floor((y / SIZE) * 6);
      const tone = hash(board, 17, s);
      return mix(hex("#7d5836"), mix(hex("#9c7145"), hex("#c19560"), tone), h);
    },
  },
  plaster: {
    height: (x, y, s) => fbm(x, y, s, 4, 8) * 0.8 + fbm(x, y, s + 31, 3, 30) * 0.2,
    color: (h, x, y, s) => mix(hex("#b9b0a4"), mix(hex("#ded6c8"), hex("#f2ece0"), h), fbm(x, y, s + 17, 2, 20) * 0.3 + 0.55),
  },
};

/** Sobel-derived tangent-space normal map from a height field. */
function normalFrom(height, size) {
  const out = Buffer.alloc(size * size * 4);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  const strength = 2.4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(-dx, -dy, 1);
      const o = (y * size + x) * 4;
      out[o] = ((-dx / len) * 0.5 + 0.5) * 255;
      out[o + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      out[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out[o + 3] = 255;
    }
  }
  return out;
}

export async function buildTextures(outDir, { size = SIZE, seed = 1337 } = {}) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  fs.mkdirSync(outDir, { recursive: true });
  const made = [];
  for (const [name, spec] of Object.entries(SPECS)) {
    const rgb = Buffer.alloc(size * size * 3);
    const height = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const h = spec.height(x, y, seed);
        height[y * size + x] = h;
        const c = spec.color(Math.max(0, Math.min(1, h)), x, y, seed);
        const o = (y * size + x) * 3;
        rgb[o] = Math.round(c[0]);
        rgb[o + 1] = Math.round(c[1]);
        rgb[o + 2] = Math.round(c[2]);
      }
    }
    const colorFile = path.join(outDir, `${name}_color.jpg`);
    await sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: 82, chromaSubsampling: "4:2:0" }).toFile(colorFile);
    made.push(colorFile);
    // grass and sand are scattered/flat ground that never show relief in this game
    if (name !== "grass" && name !== "sand") {
      const nrm = normalFrom(height, size);
      const normalFile = path.join(outDir, `${name}_normal.jpg`);
      await sharp(nrm, { raw: { width: size, height: size, channels: 4 } }).jpeg({ quality: 80, chromaSubsampling: "4:4:4" }).toFile(normalFile);
      made.push(normalFile);
    }
    const st = fs.statSync(colorFile);
    console.log(`  texture ${name.padEnd(8)} ${(st.size / 1024).toFixed(0)} KB color${name !== "grass" && name !== "sand" ? " + normal" : ""}`);
  }
  return made;
}
