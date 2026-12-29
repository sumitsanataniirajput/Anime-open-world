// A VRM anime character with retargeted humanoid animation, expressions, spring-bone physics and weapon.
import * as THREE from "three";
import { MToonMaterial, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import type { AnimData } from "./assets";
import { ramp } from "./assets";

const LOOPS = new Set(["idle", "walk", "run", "sprint", "fall", "swordIdle", "victory", "talk", "fold", "swim"]);

function buildClips(vrm: VRM, anim: AnimData) {
  const h = vrm.humanoid;
  const v0 = vrm.meta.metaVersion === "0";
  const nodes = anim.bones.map((b) => h.getNormalizedBoneNode(b as VRMHumanBoneName));
  // parent = nearest ancestor that is itself an animated humanoid bone
  const parents = nodes.map((n) => {
    let p = n?.parent ?? null;
    while (p) {
      const i = nodes.indexOf(p);
      if (i >= 0) return i;
      p = p.parent;
    }
    return -1;
  });
  const hipsIndex = anim.bones.indexOf("hips");
  const hips = nodes[hipsIndex]!;
  const hipRest = hips.position.clone();
  const hipHeight = h.normalizedRestPose.hips?.position?.[1] ?? hips.position.y;
  const stride = anim.bones.length * 4 + 3;
  const clips: Record<string, THREE.AnimationClip> = {};
  const q = new THREE.Quaternion(), pq = new THREE.Quaternion();
  for (const [key, c] of Object.entries(anim.clips)) {
    const times = new Float32Array(c.frames).map((_, i) => (i / (c.frames - 1)) * c.duration);
    const values = nodes.map((n) => (n ? new Float32Array(c.frames * 4) : null));
    const pos = new Float32Array(c.frames * 3);
    for (let f = 0; f < c.frames; f++) {
      const at = c.offset + f * stride;
      for (let b = 0; b < nodes.length; b++) {
        const out = values[b];
        if (!out) continue;
        const o = at + b * 4;
        q.set(anim.data[o], anim.data[o + 1], anim.data[o + 2], anim.data[o + 3]).normalize();
        const p = parents[b];
        if (p >= 0) {
          const po = at + p * 4;
          pq.set(anim.data[po], anim.data[po + 1], anim.data[po + 2], anim.data[po + 3]).normalize();
          q.premultiply(pq.invert());
        }
        out.set(v0 ? [-q.x, q.y, -q.z, q.w] : [q.x, q.y, q.z, q.w], f * 4);
      }
      const po = at + nodes.length * 4;
      const sx = v0 ? -1 : 1;
      pos[f * 3] = hipRest.x + (anim.data[po] / 8000) * hipHeight * sx * 0.3;
      pos[f * 3 + 1] = hipRest.y + (anim.data[po + 1] / 8000 - 1) * hipHeight;
      pos[f * 3 + 2] = hipRest.z + (anim.data[po + 2] / 8000) * hipHeight * sx * 0.3;
    }
    const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack(`${hips.name}.position`, times as unknown as number[], pos as unknown as number[])];
    nodes.forEach((n, b) => {
      if (n) tracks.push(new THREE.QuaternionKeyframeTrack(`${n.name}.quaternion`, times as unknown as number[], values[b] as unknown as number[]));
    });
    clips[key] = new THREE.AnimationClip(key, c.duration, tracks);
  }
  return clips;
}

export function makeWeapon(kind: string, color: number) {
  const g = new THREE.Group();
  const metal = new THREE.MeshToonMaterial({ color: 0xe8eefc, gradientMap: ramp(), emissive: color, emissiveIntensity: 0.25 });
  const dark = new THREE.MeshToonMaterial({ color: 0x2b2340, gradientMap: ramp() });
  const gold = new THREE.MeshToonMaterial({ color: 0xe9b949, gradientMap: ramp() });
  const glow = new THREE.MeshBasicMaterial({ color });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, x = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, 0);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  let length = 0.95;
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8), dark, 0);
  add(new THREE.SphereGeometry(0.028, 8, 6), gold, -0.13);
  if (kind === "katana") {
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 12), gold, 0.13);
    add(new THREE.BoxGeometry(0.038, 0.85, 0.01), metal, 0.565);
    add(new THREE.ConeGeometry(0.019, 0.09, 4), metal, 1.03);
    add(new THREE.BoxGeometry(0.006, 0.8, 0.012), glow, 0.56, 0.017);
  } else if (kind === "greatsword") {
    length = 1.25;
    add(new THREE.BoxGeometry(0.3, 0.05, 0.06), gold, 0.14);
    add(new THREE.BoxGeometry(0.14, 1.05, 0.022), metal, 0.69);
    add(new THREE.ConeGeometry(0.099, 0.17, 4), metal, 1.3).scale.z = 0.22;
    add(new THREE.BoxGeometry(0.025, 0.95, 0.028), glow, 0.66);
  } else if (kind === "rapier") {
    add(new THREE.TorusGeometry(0.065, 0.012, 6, 16), gold, 0.14).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.006, 0.016, 0.92, 6), metal, 0.6);
    add(new THREE.OctahedronGeometry(0.04), glow, 0.15);
  } else {
    length = 1.1;
    add(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 8), dark, 0.45);
    add(new THREE.TorusGeometry(0.11, 0.016, 8, 24), gold, 1.05);
    add(new THREE.IcosahedronGeometry(0.06, 1), glow, 1.05);
  }
  const tip = new THREE.Object3D();
  tip.position.y = length;
  const base = new THREE.Object3D();
  base.position.y = 0.2;
  g.add(tip, base);
  return { group: g, tip, base };
}

export class Avatar {
  root = new THREE.Group();
  mixer: THREE.AnimationMixer;
  private clips: Record<string, THREE.AnimationClip>;
  current = "";
  private action: THREE.AnimationAction | null = null;
  weapon: ReturnType<typeof makeWeapon> | null = null;
  private blinkAt = 2;
  private t = 0;
  private emotion = "";
  private emotionUntil = 0;
  talking = false;

  constructor(public vrm: VRM, anim: AnimData, opts: { weapon?: string; color?: number; outlines?: boolean } = {}) {
    this.clips = buildClips(vrm, anim);
    this.root.add(vrm.scene);
    this.mixer = new THREE.AnimationMixer(vrm.scene);
    vrm.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.Material[];
      for (const m of mats) {
        if (!(m instanceof MToonMaterial)) continue;
        // soft anime rim light; outlines disabled on the low preset
        m.parametricRimColorFactor = new THREE.Color(0x4a5a8a);
        m.parametricRimFresnelPowerFactor = 4;
        m.rimLightingMixFactor = 0.6;
        if (opts.outlines === false && m.isOutline) m.visible = false;
      }
    });
    if (opts.weapon) {
      this.weapon = makeWeapon(opts.weapon, opts.color ?? 0xffffff);
      const hand = vrm.humanoid.getRawBoneNode("rightHand");
      const middle = vrm.humanoid.getRawBoneNode("rightMiddleProximal");
      if (hand) {
        vrm.scene.updateMatrixWorld(true);
        const handPos = hand.getWorldPosition(new THREE.Vector3());
        const q = hand.getWorldQuaternion(new THREE.Quaternion()).invert();
        const along = middle ? middle.getWorldPosition(new THREE.Vector3()).sub(handPos) : new THREE.Vector3(-0.07, 0, 0);
        const fwd = new THREE.Vector3(0, 0, 1); // T-pose: blade points forward out of the fist
        const holder = new THREE.Group();
        holder.position.copy(along.clone().multiplyScalar(0.7).applyQuaternion(q));
        holder.position.y -= 0.01;
        holder.quaternion.copy(q.multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), fwd)));
        const scale = hand.getWorldScale(new THREE.Vector3()).x || 1;
        holder.scale.setScalar(1 / scale);
        holder.add(this.weapon.group);
        hand.add(holder);
      }
    }
    this.play("idle");
  }

  duration(name: string) { return this.clips[name]?.duration ?? 1; }

  play(name: string, opts: { speed?: number; fade?: number; restart?: boolean; start?: number } = {}) {
    const clip = this.clips[name];
    if (!clip) return;
    if (this.current === name && !opts.restart) {
      if (this.action) this.action.timeScale = opts.speed ?? 1;
      return;
    }
    const next = this.mixer.clipAction(clip);
    const fade = opts.fade ?? 0.16;
    next.reset();
    next.setLoop(LOOPS.has(name) ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = true;
    next.timeScale = opts.speed ?? 1;
    next.time = opts.start ?? 0;
    next.play();
    if (this.action && this.action !== next) this.action.crossFadeTo(next, fade, false);
    this.action = next;
    this.current = name;
  }

  express(name: "happy" | "angry" | "sad" | "relaxed" | "surprised", seconds: number) {
    this.emotion = name;
    this.emotionUntil = this.t + seconds;
  }

  update(dt: number, physics = true) {
    this.t += dt;
    this.mixer.update(dt);
    const e = this.vrm.expressionManager;
    if (e) {
      let blink = 0;
      if (this.t > this.blinkAt) {
        const k = (this.t - this.blinkAt) / 0.14;
        blink = k < 1 ? Math.sin(k * Math.PI) : 0;
        if (k >= 1) this.blinkAt = this.t + 1.5 + Math.random() * 3.5;
      }
      const emotion = this.t < this.emotionUntil ? this.emotion : "";
      for (const n of ["happy", "angry", "sad", "relaxed", "surprised"]) e.setValue(n, emotion === n ? 0.85 : 0);
      e.setValue("blink", emotion === "happy" ? 0 : blink);
      e.setValue("aa", this.talking ? Math.abs(Math.sin(this.t * 9)) * 0.6 : 0);
    }
    if (physics) this.vrm.update(dt);
    else {
      this.vrm.humanoid.update();
      e?.update();
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    });
  }
}
