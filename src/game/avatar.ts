// A VRM anime character with retargeted humanoid animation, expressions, spring-bone physics and weapon.
import * as THREE from "three";
import { MToonMaterial, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import type { AnimData } from "./assets";
import { ramp } from "./assets";

const LOOPS = new Set(["idle", "walk", "run", "sprint", "fall", "swordIdle", "victory", "talk", "fold", "swim"]);

// Build THREE.AnimationClips by retargeting the baked humanoid motion onto this
// rig. The bake stores each joint's WORLD quaternion in the source (Quaternius)
// skeleton. Those must never be written to a VRM bone directly: a VRM bone's
// .quaternion is LOCAL, so absolute world data overwrites the rig's rest pose and
// a near-still clip like idle leaves the character standing with its legs raised.
//
// Instead, for every joint:
// With A = inv(Trest) * Srest (the axis mismatch between the two rigs at this
// joint) and D = inv(Srest) * Sworld (the joint delta the animation asks for, in
// source bone axes), the target's world orientation is
//
//     Tworld = Trest * A * D * inv(A)
//
// i.e. the same physical joint rotation, re-expressed about this rig's axes. Three
// properties matter, all verified with tools/motion-plane.mjs:
//   * Tworld == Trest when Sworld == Srest, so the rig's rest pose survives;
//   * the conjugation is what makes left and right behave the same. Without it the
//     walk cycle drove the left foot fore/aft (X0.19/Z0.66) but the right foot
//     sideways (X0.57/Z0.41) - mirrored rigs flip their local axes differently, and
//     an unmapped delta swings one leg forward and the other out to the side. That
//     is exactly the "bones and walking look abnormal" failure. With it: L 0.04 /
//     R 0.24 lateral against 0.63 / 0.61 fore/aft walking, and 0.23 / 0.22 against
//     1.18 / 1.07 running; arms swing front-to-back (X0.24/Z0.49, X0.26/Z0.46).
//   * a bare pre- or post-multiply is not equivalent: post-multiplying let a
//     near-still idle point the thighs forward, and dropping the conjugation left
//     the run asymmetric.
// Converting Tworld back to a local value through the target's own hierarchy then
// makes the result independent of bone order and of VRM 0.x vs 1.0 handedness.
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
  const hipHeight = h.normalizedRestPose?.hips?.position?.[1] ?? hips.position.y;
  const stride = anim.bones.length * 4 + 3;
  const clips: Record<string, THREE.AnimationClip> = {};
  const q = new THREE.Quaternion(), pw = new THREE.Quaternion(), local = new THREE.Quaternion();
  const A = new THREE.Quaternion(), d = new THREE.Quaternion(), Ainv = new THREE.Quaternion();

  // walk parents before children so a bone's retargeted world pose exists when
  // its children decompose theirs
  const depth = nodes.map((_, i) => {
    let d = 0, p = parents[i];
    const seen = new Set<number>();
    while (p >= 0 && !seen.has(p)) { seen.add(p); d++; p = parents[p]; }
    return d;
  });
  const order = nodes.map((_, i) => i).sort((a, b) => depth[a] - depth[b]);

  // --- bind normalisation -----------------------------------------------------
  // These VRoids are bound in a T-pose, but the animation library's neutral pose
  // has the arms hanging down. Any law that preserves the rig's rest therefore
  // keeps a T-pose on screen (verified: idle left the hands above the shoulders).
  // So first rotate each major joint so its bone direction matches the source's
  // neutral direction, expressed in the hips' frame to stay independent of how the
  // file was oriented in world space. Parent-first, refreshing the subtree each
  // time, so a corrected shoulder moves the elbow it is measured against.
  // Shoulders and hands are deliberately excluded: the clavicle's own axis is
  // short and near-perpendicular to the arm's, so aligning it swings the whole
  // chain on an arbitrary axis and throws the hands above the head. Aligning the
  // upper arm and forearm is enough to bring the arms down.
  const BIND_ALIGN = new Set(["spine", "chest", "upperChest", "neck", "head",
    "leftUpperArm", "leftLowerArm", "rightUpperArm", "rightLowerArm",
    "leftUpperLeg", "leftLowerLeg", "leftFoot",
    "rightUpperLeg", "rightLowerLeg", "rightFoot"]);
  const dirs = anim.dirs;
  if (dirs && dirs.length === anim.bones.length * 3) {
    const childOf = anim.bones.map((_, i) => parents.findIndex((p) => p === i));
    const hipsW = hips.getWorldQuaternion(new THREE.Quaternion());
    const invHips = hipsW.clone().invert();
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), d = new THREE.Vector3();
    const ident = new THREE.Quaternion();
    for (const b of order) {
      const n = nodes[b];
      if (!n || !BIND_ALIGN.has(anim.bones[b])) continue;
      const ci = childOf[b];
      if (ci < 0 || !nodes[ci]) continue;
      const dx = dirs[b * 3], dy = dirs[b * 3 + 1], dz = dirs[b * 3 + 2];
      if (!dx && !dy && !dz) continue;
      n.getWorldPosition(va); nodes[ci].getWorldPosition(vb);
      d.copy(vb).sub(va).normalize().applyQuaternion(invHips);
      const want = new THREE.Vector3(dx, dy, dz).normalize();
      const swing = new THREE.Quaternion().setFromUnitVectors(d, want);
      if (swing.angleTo(ident) < 0.02) continue;
      const sw = hipsW.clone().multiply(swing).multiply(invHips);
      n.quaternion.premultiply(sw);
      n.updateMatrixWorld(true);
    }
  }

  // target rest: world orientation of each bone and of its graph parent
  vrm.scene.updateMatrixWorld(true);
  const tRest = nodes.map((n) => (n ? n.getWorldQuaternion(new THREE.Quaternion()) : null));
  const pRest = nodes.map((n) => (n && n.parent ? n.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion()));
  // constant transform chain between the nearest animated ancestor and this bone's
  // parent node (identity in practice; the humanoid tree is flat)
  const staticOff = nodes.map((_, i) => {
    const p = parents[i];
    if (p < 0 || !tRest[p]) return pRest[i];
    return tRest[p]!.clone().invert().multiply(pRest[i]);
  });

  const restArr = anim.rest;
  const sourceRest: THREE.Quaternion[] | null = restArr && restArr.length === anim.bones.length * 4
    ? anim.bones.map((_, i) => new THREE.Quaternion(restArr[i * 4], restArr[i * 4 + 1], restArr[i * 4 + 2], restArr[i * 4 + 3]).normalize())
    : null;

  for (const [key, c] of Object.entries(anim.clips)) {
    const times = new Float32Array(c.frames).map((_, i) => (i / (c.frames - 1)) * c.duration);
    const values = nodes.map((n) => (n ? new Float32Array(c.frames * 4) : null));
    const pos = new Float32Array(c.frames * 3);
    const world = nodes.map(() => new THREE.Quaternion());

    // Fallback for a manifest baked without the rest block: treat the clip's own
    // first frame as neutral, which still keeps the rig near its rest pose.
    let sRest = sourceRest;
    if (!sRest) {
      sRest = nodes.map((_, b) => {
        const o = c.offset + b * 4;
        return new THREE.Quaternion(anim.data[o], anim.data[o + 1], anim.data[o + 2], anim.data[o + 3]).normalize();
      });
    }
    const invSRest = sRest.map((s) => s.clone().invert());

    for (let f = 0; f < c.frames; f++) {
      const at = c.offset + f * stride;
      // 1. source world -> this rig's world (rest-preserving delta)
      for (let b = 0; b < nodes.length; b++) {
        if (!values[b]) continue;
        const o = at + b * 4;
        q.set(anim.data[o], anim.data[o + 1], anim.data[o + 2], anim.data[o + 3]).normalize();
        // A = the axis mismatch between this rig's rest frame and the source's, so
        // the source's joint delta is re-expressed about the target joint's axes.
        // Conjugation (not a bare pre/post multiply) is what makes left and right
        // behave identically: mirrored rigs flip their local axes differently, and
        // an unmapped delta swings one leg forward and the other out sideways.
        A.copy(tRest[b]!).multiply(invSRest[b]);
        d.copy(invSRest[b]).multiply(q);
        world[b].copy(tRest[b]!).multiply(A).multiply(d).multiply(Ainv.copy(A).invert());
      }
      // 2. world -> local, parent first
      for (const b of order) {
        const out = values[b];
        if (!out) continue;
        const p = parents[b];
        if (p >= 0 && world[p]) pw.copy(world[p]).multiply(staticOff[b]);
        else pw.copy(pRest[b]);
        local.copy(pw).invert().multiply(world[b]);
        out[f * 4] = local.x; out[f * 4 + 1] = local.y; out[f * 4 + 2] = local.z; out[f * 4 + 3] = local.w;
      }
      // 3. hips height/travel, normalised against the rig's own hip height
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
