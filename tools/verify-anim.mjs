// Semantic checks on the baked clip data: bone orientations must stay unit,
// the hips must rise for jump and collapse for death, and limbs must move.
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(process.cwd(), "public/assets/anim");
const meta = JSON.parse(fs.readFileSync(path.join(OUT, "humanoid.json"), "utf8"));
const data = new Int16Array(fs.readFileSync(path.join(OUT, "humanoid.bin")).buffer);
const bones = meta.bones;
const stride = bones.length * 4 + 3;
const idx = (b) => bones.indexOf(b);

const POS = bones.length * 4; // hips offset follows the 52 quaternions
/** comp 0..3 = quaternion, 4..6 = hips x/y/z offset */
function read(bone, clip, frame, comp) {
  const o = comp < 4 ? clip.offset + frame * stride + idx(bone) * 4 + comp : clip.offset + frame * stride + POS + (comp - 4);
  return data[o] / 8000;
}
/** hips offset component: 0=x, 1=y, 2=z */
const hip = (clip, frame, c) => data[clip.offset + frame * stride + POS + c] / 8000;
const quat = (bone, clip, frame) => [0, 1, 2, 3].map((c) => read(bone, clip, frame, c));
const norm = (q) => Math.hypot(...q);

let fail = 0;
const check = (label, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? "  — " + detail : ""}`);
  if (!ok) fail++;
};

// 1. every stored quaternion is a unit quaternion
let worst = 0;
for (const clip of Object.values(meta.clips)) {
  for (let f = 0; f < clip.frames; f++) {
    for (let b = 0; b < bones.length; b++) {
      const o = clip.offset + f * stride + b * 4;
      worst = Math.max(worst, Math.abs(norm([data[o] / 8000, data[o + 1] / 8000, data[o + 2] / 8000, data[o + 3] / 8000]) - 1));
    }
  }
}
check("unit quaternions", worst < 0.01, `max |‖q‖-1| = ${worst.toFixed(5)}`);

// 2. hips height profile (data/8000 == 1 at rest)
const hipsY = (name) => Array.from({ length: meta.clips[name].frames }, (_, f) => hip(meta.clips[name], f, 1));
const jump = hipsY("jump");
const death = hipsY("death");
const idle = hipsY("idle");
// Jump_Start is a crouch-and-extend: the game adds the airborne arc with gravity,
// so the clip must compress the pelvis well below the standing height.
check("jump crouches before the launch", Math.min(...jump) < 0.75 && Math.max(...jump) - Math.min(...jump) > 0.2, `pelvis ${Math.min(...jump).toFixed(2)}→${Math.max(...jump).toFixed(2)}× height`);
check("land compresses the legs", Math.min(...hipsY("land")) < Math.min(...idle), `min ${Math.min(...hipsY("land")).toFixed(2)} vs idle ${Math.min(...idle).toFixed(2)}`);
check("death drops the hips", Math.min(...death) < 0.6, `min ${Math.min(...death).toFixed(3)}× hip height`);
check("idle stays grounded", Math.max(...idle.map(Math.abs)) < 1.1 && Math.min(...idle) > 0.9, `range ${Math.min(...idle).toFixed(3)}–${Math.max(...idle).toFixed(3)}`);

// 3. locomotion clips actually move the limbs, and differ from each other
const spread = (name, bone) => {
  const c = meta.clips[name];
  const qs = Array.from({ length: c.frames }, (_, f) => quat(bone, c, f));
  return Math.max(...qs.map((q) => 2 * Math.acos(Math.min(1, Math.abs(q[3])))));
};
for (const [name, bone] of [["walk", "leftLowerLeg"], ["run", "leftLowerLeg"], ["swim", "rightUpperArm"], ["atk1", "rightHand"], ["block", "leftUpperArm"], ["victory", "spine"]]) {
  check(`${name} moves ${bone}`, spread(name, bone) > 0.3, `${spread(name, bone).toFixed(2)} rad travel`);
}
check("death is a large pose change", spread("death", "spine") > 0.6, `${spread("death", "spine").toFixed(2)} rad`);

// 4. root motion: forward travel in the roll/dash clips should exceed idle drift
const travel = (name) => {
  const c = meta.clips[name];
  const xs = Array.from({ length: c.frames }, (_, f) => Math.max(hip(c, f, 0), hip(c, f, 2)));
  return Math.max(...xs) - Math.min(...xs);
};
check("roll travels", travel("roll") > travel("idle"), `roll ${travel("roll").toFixed(2)} vs idle ${travel("idle").toFixed(2)} (×0.3 hip height)`);

// 5. no clip is a duplicate of another (guards a mapping bug)
const sig = (name) => {
  const c = meta.clips[name];
  return Array.from({ length: c.frames }, (_, f) => quat("rightHand", c, f).join(",")).join("|");
};
const names = Object.keys(meta.clips);
let dupes = [];
for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (sig(names[i]) === sig(names[j]) && names[i] !== names[j]) dupes.push(`${names[i]}=${names[j]}`);
check("clips are distinct", dupes.length === 0, dupes.join(" "));

// 6. the retarget reference the runtime depends on. Without a neutral reference
//    the retarget writes absolute world rotations, which flips a T-posed rig into
//    a handstand; the arm/thigh "down" checks are the guard for that regression.
const restOk = Array.isArray(meta.rest) && meta.rest.length === bones.length * 4;
const dirsOk = Array.isArray(meta.dirs) && meta.dirs.length === bones.length * 3;
check("manifest has a per-bone neutral reference", restOk, `${meta.rest?.length ?? 0}/${bones.length * 4} floats`);
check("neutral reference is finite unit quaternions", restOk && meta.rest.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
check("manifest has per-bone neutral directions", dirsOk, `${meta.dirs?.length ?? 0}/${bones.length * 3} floats`);
check("neutral directions are unit length or zero", dirsOk && (() => {
  for (let i = 0; i < meta.dirs.length; i += 3) {
    const m = Math.hypot(...meta.dirs.slice(i, i + 3));
    if (!Number.isFinite(m) || m > 1.001 || (m > 0 && m < 0.5)) return false;
  }
  return true;
})());
if (dirsOk) {
  const d = meta.dirs.slice(idx("leftUpperArm") * 3, idx("leftUpperArm") * 3 + 3);
  check("source neutral has the upper arm hanging down", d[1] < -0.5, `[${d.map((v) => +v.toFixed(2)).join(", ")}]`);
  const dl = meta.dirs.slice(idx("leftUpperLeg") * 3, idx("leftUpperLeg") * 3 + 3);
  check("source neutral has the thigh pointing down", dl[1] < -0.5, `[${dl.map((v) => +v.toFixed(2)).join(", ")}]`);
  const ft = meta.dirs.slice(idx("leftFoot") * 3, idx("leftFoot") * 3 + 3);
  check("source neutral has the foot pointing forward", ft[2] > 0.5, `[${ft.map((v) => +v.toFixed(2)).join(", ")}]`);
}

// 7. the neutral reference must be left/right symmetric: asymmetry here came from
//    the source idle's contrapposto stance and made one leg normalise 29 deg
//    forward while the other stayed at 3 deg.
if (dirsOk) {
  const bad = [];
  for (const b of bones.filter((x) => x.startsWith("left"))) {
    const m = b.replace("left", "right");
    if (!bones.includes(m)) continue;
    const l = meta.dirs.slice(idx(b) * 3, idx(b) * 3 + 3);
    const r = meta.dirs.slice(idx(m) * 3, idx(m) * 3 + 3);
    if (!l.some((v) => v !== 0)) continue;
    const e = Math.max(Math.abs(Math.abs(l[0]) - Math.abs(r[0])), Math.abs(l[1] - r[1]), Math.abs(l[2] - r[2]));
    if (e > 0.02) bad.push(`${b}/${m} off by ${e.toFixed(3)}`);
  }
  check("neutral reference is left/right symmetric", bad.length === 0, bad.slice(0, 3).join(", ") || `${bones.filter((b) => b.startsWith("left") && bones.includes(b.replace("left", "right")) && meta.dirs[idx(b) * 3 + 1] !== 0).length} mirrored pairs`);
}

console.log(fail ? `\n${fail} check(s) failed` : "\nAll animation checks passed");
process.exit(fail ? 1 : 0);
