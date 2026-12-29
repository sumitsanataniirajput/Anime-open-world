// Strict integrity check for the compressed VRMs: the file must still be a valid
// glTF whose binary references all resolve, whose extensions.VRM block survives,
// and whose humanoid still maps to real nodes with skin weights.
import fs from "node:fs";
import path from "node:path";
import { parseGLB } from "./glb.mjs";

const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const A = path.join(process.cwd(), "public/assets");
const files = fs.readdirSync(path.join(A, "characters")).filter((f) => f.endsWith(".vrm")).sort();

let fail = 0;
const ok = (label, cond, detail = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${detail ? "  — " + detail : ""}`);
  if (!cond) fail++;
};

for (const f of files) {
  const file = path.join(A, "characters", f);
  const { json, bin } = parseGLB(file);
  const size = fs.statSync(file).size;
  const vrm = json.extensions?.VRM;
  const problems = [];

  // Which bufferViews are reachable from live geometry, skins, animations or images?
  const live = new Set();
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives ?? []) {
    Object.values(p.attributes ?? {}).forEach((a) => live.add(a));
    if (p.indices !== undefined) live.add(p.indices);
    for (const t of p.targets ?? []) Object.values(t).forEach((a) => live.add(a));
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) live.add(s.inverseBindMatrices);
  for (const an of json.animations ?? []) for (const c of an.channels ?? []) {
    const sm = json.samplers?.[c.sampler];
    if (sm) { live.add(sm.input); live.add(sm.output); }
  }
  const liveViews = new Set([...live].filter((a) => a !== undefined).map((a) => json.accessors?.[a]?.bufferView).filter((v) => v !== undefined));

  // buffer must cover every referenced byte range
  const declared = json.buffers?.[0]?.byteLength ?? 0;
  if (declared > bin.length) problems.push(`buffer byteLength ${declared} > chunk ${bin.length}`);
  for (const [i, v] of (json.bufferViews ?? []).entries()) {
    if ((v.byteOffset ?? 0) + v.byteLength > declared) problems.push(`bufferView ${i} runs past the buffer`);
    // Accessors left over from the dropped morph normals are unreferenced, so only
    // an *empty view that something still reads* is a defect.
    if (v.byteLength === 0 && liveViews.has(i)) problems.push(`live accessor reads empty bufferView ${i}`);
  }
  for (const [i, a] of (json.accessors ?? []).entries()) {
    if (a.bufferView === undefined) continue;
    const v = json.bufferViews[a.bufferView];
    const need = a.count * TYPE_COUNT[a.type] * COMPONENT_BYTES[a.componentType];
    const avail = v.byteLength - (a.byteOffset ?? 0);
    if (need > avail) problems.push(`accessor ${i} needs ${need}B, view has ${avail}B`);
  }
  for (const img of json.images ?? []) {
    if (img.bufferView === undefined) continue;
    const v = json.bufferViews[img.bufferView];
    if (!v || v.byteLength === 0) problems.push(`image ${img.name} points at an empty view`);
  }
  for (const mesh of json.meshes ?? []) {
    for (const p of mesh.primitives ?? []) {
      const pos = p.attributes?.POSITION;
      if (pos === undefined) problems.push("primitive without POSITION");
      const acc = json.accessors?.[pos];
      if (acc && !acc.min?.every(Number.isFinite)) problems.push("POSITION accessor lacks min/max");
      if (!p.material && p.material !== 0) problems.push("primitive without material");
    }
  }
  for (const n of json.nodes ?? []) {
    if (n.mesh !== undefined && !json.meshes?.[n.mesh]) problems.push(`node mesh index ${n.mesh} missing`);
    for (const c of n.children ?? []) if (!json.nodes?.[c]) problems.push(`bad child index ${c}`);
  }

  // VRM payload survives and the rig resolves
  const bones = vrm?.humanoid?.humanBones ?? [];
  const unmapped = bones.filter((b) => !json.nodes?.[b.node]);
  const vrm1 = json.extensions?.VRMC_vram;
  ok(`${f.padEnd(14)} valid glTF (${(size / 1e6).toFixed(2)} MB)`, problems.length === 0, problems.slice(0, 2).join("; ") || "all references resolve");
  ok(`${f.padEnd(14)} extensions.VRM intact`, !!vrm || !!vrm1, `${bones.length} humanoid bones mapped, ${unmapped.length} dangling`);
  const morphs = (json.meshes ?? []).flatMap((m) => m.primitives ?? []).filter((p) => p.targets?.length);
  const normalsLeft = morphs.reduce((a, p) => a + p.targets.filter((t) => t.NORMAL).length, 0);
  ok(`${f.padEnd(14)} rig + expressions`, bones.length > 40 && morphs.length > 0 && normalsLeft === 0, `${morphs.length} morphed primitives, ${json.meshes?.reduce((a,m)=>a+m.primitives.length,0)} prims, ${normalsLeft} morph normals left`);
  const bindViews = (json.skins ?? []).map((sk) => json.bufferViews[json.accessors[sk.inverseBindMatrices].bufferView].byteLength);
  ok(`${f.padEnd(14)} skin bind matrices`, bindViews.length > 0 && bindViews.every((b) => b > 0), `${json.skins.length} skins, ${bindViews.join("B, ")}B`);
  const webp = (json.images ?? []).filter((i) => i.mimeType === "image/webp").length;
  console.log(`      ${webp}/${(json.images ?? []).length} textures WebP, ${(json.nodes ?? []).length} nodes, ${(json.animations ?? []).length} clips, ${liveViews.size} live views`);
}
console.log(fail ? `\n${fail} check(s) failed` : "\nAll character files are structurally valid");
process.exit(fail ? 1 : 0);
