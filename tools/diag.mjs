import { parseGLB } from "./glb.mjs";
const { json } = parseGLB("vendor/vrm/Victoria_Rubin.vrm");
for (const target of [43, 45]) {
  const accs = json.accessors.map((a, i) => [a, i]).filter(([a]) => a.bufferView === target);
  console.log(`view ${target} len ${json.bufferViews[target].byteLength} -> accessors`, accs.map(([a, i]) => `${i}:${a.type}/${a.componentType}/c${a.count}${a.sparse ? " SPARSE" : ""}`).join(" "));
  for (const [, ai] of accs) {
    const refs = [];
    for (const [mi, m] of (json.meshes ?? []).entries()) for (const [pi, p] of m.primitives.entries()) {
      for (const [k, v] of Object.entries(p.attributes ?? {})) if (v === ai) refs.push(`mesh${mi}.prim${pi}.attr.${k}`);
      if (p.indices === ai) refs.push(`mesh${mi}.prim${pi}.indices`);
      (p.targets ?? []).forEach((t, ti) => Object.entries(t).forEach(([k, v]) => v === ai && refs.push(`mesh${mi}.prim${pi}.target${ti}.${k}`)));
    }
    (json.images ?? []).forEach((im, i) => im.bufferView === target && refs.push(`image${i}:${im.name}`));
    (json.skins ?? []).forEach((s, i) => s.inverseBindMatrices === ai && refs.push(`skin${i}.inverseBindMatrices`));
    (json.samplers ?? []).forEach((s, i) => (s.input === ai || s.output === ai) && refs.push(`animSampler${i}`));
    (json.accessors ?? []).forEach((a, i) => a.sparse && (a.sparse.indices.bufferView === target || a.sparse.values.bufferView === target) && refs.push(`accessor${i}.sparse`));
    console.log(`   accessor ${ai} referenced by: ${refs.length ? refs.slice(0, 6).join(", ") : "**NOTHING**"}`);
  }
}
const usedViews = new Set();
for (const m of json.meshes ?? []) for (const p of m.primitives ?? []) { Object.values(p.attributes ?? {}).forEach((a) => usedViews.add(json.accessors[a]?.bufferView)); if (p.indices !== undefined) usedViews.add(json.accessors[p.indices]?.bufferView); for (const t of p.targets ?? []) Object.values(t).forEach((a) => usedViews.add(json.accessors[a]?.bufferView)); }
json.images?.forEach((i) => i.bufferView !== undefined && usedViews.add(i.bufferView));
json.skins?.forEach((s) => s.inverseBindMatrices !== undefined && usedViews.add(json.accessors[s.inverseBindMatrices]?.bufferView));
console.log("\ntotal views", json.bufferViews.length, "referenced by known users", usedViews.size, "unaccounted:", [...json.bufferViews.keys()].filter((i) => !usedViews.has(i)).slice(0, 12).join(","));
for (const i of [...json.bufferViews.keys()].filter((k) => !usedViews.has(k)).slice(0, 6)) {
  const accs = json.accessors.map((a, x) => [a, x]).filter(([a]) => a.bufferView === i);
  console.log(`  view ${i} (${json.bufferViews[i].byteLength}B) accessors:`, accs.map(([a, x]) => `${x}:${a.type}c${a.count}${a.sparse ? "+sparse" : ""}`).join(" ") || "none", "| named:", accs.map(([, x]) => json.accessors[x].name).filter(Boolean).join(",") || "-");
}
