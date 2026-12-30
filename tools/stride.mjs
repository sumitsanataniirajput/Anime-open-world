import "./dom-stub.mjs";
import fs from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import { Avatar } from "../src/game/avatar.ts";
const ROOT = new URL("..", import.meta.url).pathname;
const json = JSON.parse(await fs.readFile(ROOT + "public/assets/anim/humanoid.json", "utf8"));
const bin = await fs.readFile(ROOT + "public/assets/anim/humanoid.bin");
const anim = { ...json, data: new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)) };
const b = await fs.readFile(ROOT + "public/assets/characters/aiko.vrm");
const l = new GLTFLoader(); l.register((p) => new VRMLoaderPlugin(p, { migrateV0Surprised: true }));
const vrm = (await l.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "")).userData.vrm;
const av = new Avatar(vrm, anim, {});
const H = (n) => vrm.humanoid.getNormalizedBoneNode(n);

console.log("clip      cycDur  stanceBack(m)  stanceT(s)  => ground speed for no slide (m/s)");
for (const clip of ["walk", "run", "sprint"]) {
  const c = anim.clips[clip];
  const dt = c.duration / (c.frames - 1);
  const per = ["leftFoot", "rightFoot"].map((jn) => {
    const foot = H(jn), hips = H("hips");
    av.play(clip, { restart: true, fade: 0, start: 0 });
    const ys = [], zs = [];
    for (let i = 0; i < c.frames; i++) {
      av.update(dt); vrm.scene.updateMatrixWorld(true);
      const fy = foot.getWorldPosition(new THREE.Vector3()).y;
      const rel = foot.getWorldPosition(new THREE.Vector3()).sub(hips.getWorldPosition(new THREE.Vector3()));
      ys.push(fy); zs.push(rel.applyQuaternion(hips.getWorldQuaternion(new THREE.Quaternion()).invert()).z);
    }
    const yMin = Math.min(...ys), yMax = Math.max(...ys);
    // stance = foot near its lowest point; measure net rearward travel there
    const idx = ys.map((y, i) => (y < yMin + 0.18 * (yMax - yMin) ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 3) return null;
    const back = zs[idx[0]] - zs[idx[idx.length - 1]];
    return { back, t: idx.length * dt };
  }).filter(Boolean);
  const est = per.map((p) => p.back / p.t);
  console.log(`${clip.padEnd(9)} ${c.duration.toFixed(2)}  ` + per.map((p) => p.back.toFixed(2).padStart(8)).join("/") + "   " + per.map((p) => p.t.toFixed(2)).join("/") + `     ${est.reduce((a, v) => a + v, 0) / est.length} m/s (engine divides by ${clip === "walk" ? 1.8 : clip === "run" ? 4.6 : 8})`);
}
