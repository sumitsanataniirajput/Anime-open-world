// GLB surgery: swap the embedded PNG/JPEG images for resized WebP while keeping
// every other byte of the file — node hierarchy, morph targets, materials and the
// custom `extensions.VRM` block that three-vrm needs — untouched.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

export function parseGLB(file) {
  const buf = fs.readFileSync(file);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  let bin = Buffer.alloc(0);
  if (buf.length > 20 + jsonLen) {
    const binLen = dv.getUint32(20 + jsonLen, true);
    bin = buf.subarray(20 + jsonLen + 8, 20 + jsonLen + 8 + binLen);
  }
  return { json, bin };
}

export function writeGLB(file, json, bin) {
  const padded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const jsonBuf = Buffer.from(JSON.stringify(json));
  const jsonPad = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const out = Buffer.alloc(12 + 8 + jsonPad.length + 8 + padded.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, jsonPad.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  jsonPad.copy(out, 20);
  dv.setUint32(20 + jsonPad.length, padded.length, true);
  dv.setUint32(24 + jsonPad.length, 0x004e4942, true);
  padded.copy(out, 28 + jsonPad.length);
  fs.writeFileSync(file, out);
}

const isThumbnail = (img) => /thumbnail/i.test(img.name ?? "");

/**
 * Drop the NORMAL/TANGENT attributes of every morph target. Expressions still move
 * vertices, but blendshape normals are the single biggest cost in a VRoid file and
 * MToon shading survives fine without per-morph normals.
 */
export function dropMorphNormals(json) {
  let dropped = 0;
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (!prim.targets) continue;
      prim.targets = prim.targets.map((t) => {
        const next = {};
        for (const [k, v] of Object.entries(t)) {
          if (k === "NORMAL" || k === "TANGENT") dropped++;
          else next[k] = v;
        }
        return next;
      });
    }
  }
  return dropped;
}

/**
 * Rewrite the binary chunk so only bufferViews that some live accessor or image
 * still points at are kept. BufferView *indices* are preserved because VRM 0.x
 * stores node indices in extensions.VRM and renumbering anything would desync the
 * rig; unreferenced views simply become zero-length.
 */
export function compactBin(json, bin) {
  const usedViews = new Set();
  const liveAccessors = new Set();
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      for (const idx of Object.values(prim.attributes ?? {})) liveAccessors.add(idx);
      if (prim.indices !== undefined) liveAccessors.add(prim.indices);
      for (const t of prim.targets ?? []) for (const idx of Object.values(t)) liveAccessors.add(idx);
      const opt = prim.extensions?.EXT_meshopt_compression;
      if (opt) usedViews.add(opt.bufferView);
    }
  }
  // Skins reference accessors that live outside the mesh graph, so their
  // inverse-bind matrices must be marked live or the rig loses its bind pose.
  for (const skin of json.skins ?? []) if (skin.inverseBindMatrices !== undefined) liveAccessors.add(skin.inverseBindMatrices);
  for (const acc of json.accessors ?? []) {
    if (!acc.sparse) continue;
    usedViews.add(acc.sparse.indices.bufferView);
    usedViews.add(acc.sparse.values.bufferView);
  }
  for (const anim of json.animations ?? []) {
    for (const ch of anim.channels ?? []) if (ch.sampler !== undefined) {
      const s = json.samplers?.[ch.sampler];
      if (s) { liveAccessors.add(s.input); liveAccessors.add(s.output); }
    }
  }
  for (const img of json.images ?? []) if (img.bufferView !== undefined) usedViews.add(img.bufferView);
  for (const [i, acc] of (json.accessors ?? []).entries()) if (liveAccessors.has(i) && acc.bufferView !== undefined) usedViews.add(acc.bufferView);

  const parts = [];
  let offset = 0;
  let before = bin.length;
  for (let i = 0; i < (json.bufferViews ?? []).length; i++) {
    const v = json.bufferViews[i];
    if (!usedViews.has(i)) {
      v.byteOffset = offset;
      v.byteLength = 0;
      continue;
    }
    const data = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    v.byteOffset = offset;
    v.byteLength = data.length;
    const pad = (4 - (data.length % 4)) % 4;
    parts.push(Buffer.from(data), Buffer.alloc(pad));
    offset += data.length + pad;
  }
  json.buffers[0].byteLength = offset;
  return { bin: Buffer.concat(parts), saved: before - offset };
}

/**
 * Re-encode every image in a VRM as WebP at `maxSize`.
 * Returns the extracted thumbnail so the UI can use it as a portrait.
 */
export async function compressVRM(src, dest, { maxSize = 1024, thumbSize = 320, quality = 82, morphNormals = true } = {}) {
  let { json, bin } = parseGLB(src);
  const original = bin.length;
  if (morphNormals) json.meshes && dropMorphNormals(json);
  ({ bin } = compactBin(json, bin));
  const views = json.bufferViews ?? [];
  const images = json.images ?? [];
  const bufferIndex = json.buffers?.[0]?.byteLength !== undefined ? 0 : undefined;
  if (bufferIndex === undefined) throw new Error(`${src}: expected an embedded GLB buffer`);

  const kept = []; // bufferViews we are not changing
  const replacement = new Map(); // view index -> new bytes
  let thumb = null;
  let inlined = 0;

  for (const img of images) {
    if (img.bufferView === undefined) continue; // data: URI image
    const view = views[img.bufferView];
    if (view.buffer !== bufferIndex) continue;
    const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const thumb_ = isThumbnail(img);
    const target = thumb_ ? thumbSize : maxSize;
    let imgSharp = sharp(bytes, { failOn: "none" });
    const meta = await imgSharp.metadata();
    if (meta.width > target || meta.height > target) imgSharp = imgSharp.resize({ width: target, height: target, fit: "inside" });
    // normal maps and masks survive lower quality than albedo; thumbnails are UI art
    const q = thumb_ ? 78 : /_nml|normal/i.test(img.name ?? "") ? quality + 6 : quality;
    const out = await imgSharp.webp({ quality: q, effort: 6 }).toBuffer();
    replacement.set(img.bufferView, out);
    img.mimeType = "image/webp";
    inlined += out.length;
    if (thumb_ && !thumb) thumb = out;
  }

  // Rebuild the binary chunk, preserving every non-image bufferView verbatim.
  const parts = [];
  let offset = 0;
  for (let i = 0; i < views.length; i++) {
    const data = replacement.has(i) ? replacement.get(i) : bin.subarray(views[i].byteOffset ?? 0, (views[i].byteOffset ?? 0) + views[i].byteLength);
    if (!replacement.has(i)) kept.push(i);
    const pad = (4 - (data.length % 4)) % 4;
    views[i].byteOffset = offset;
    views[i].byteLength = data.length;
    // byteStride is relative to the view start, which the exact-range copy preserves,
    // so interleaved vertex data stays valid with the new offsets.
    parts.push(Buffer.from(data), Buffer.alloc(pad));
    offset += data.length + pad;
  }
  json.buffers[0].byteLength = offset;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  writeGLB(dest, json, Buffer.concat(parts));
  return { bytes: offset, images: inlined, thumbnail: thumb, kept: kept.length, geometrySaved: original - bin.length };
}

export async function savePortrait(file, webp, width = 320) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await sharp(webp).resize({ width, height: Math.round(width * 1.25), fit: "cover" }).webp({ quality: 80, effort: 6 }).toFile(file);
}

/**
 * Merge single-buffer, unanimated GLB files into one GLB whose default scene has
 * one named holder node per input. Index spaces are rebased explicitly, which is
 * why this is done at the JSON level rather than with a document merge.
 */
export function mergeGLBs(entries, sceneName = "Merged") {
  const out = {
    asset: { version: "2.0", generator: "tools/build-assets.mjs (Sakura Rift asset pipeline)" },
    buffers: [], bufferViews: [], accessors: [], meshes: [], materials: [],
    textures: [], images: [], samplers: [], nodes: [], scenes: [],
    extensionsUsed: new Set(), extensionsRequired: new Set(),
  };
  const parts = [];
  let binLen = 0;
  const base = { bufferView: 0, accessor: 0, mesh: 0, material: 0, texture: 0, image: 0, sampler: 0, node: 0 };
  const roots = [];

  for (const { name, json, bin, scale } of entries) {
    const pad = (4 - (binLen % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); binLen += pad; }
    const binBase = binLen;
    parts.push(Buffer.from(bin));
    binLen += bin.length;

    for (const v of json.bufferViews ?? []) out.bufferViews.push({ ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + binBase });
    for (const a of json.accessors ?? []) out.accessors.push({ ...a, bufferView: a.bufferView === undefined ? undefined : a.bufferView + base.bufferView });
    for (const s of json.samplers ?? []) out.samplers.push({ ...s });
    for (const img of json.images ?? []) out.images.push({ ...img, bufferView: img.bufferView === undefined ? undefined : img.bufferView + base.bufferView });
    for (const t of json.textures ?? []) out.textures.push({ ...t, source: t.source + base.image, sampler: t.sampler === undefined ? undefined : t.sampler + base.sampler });

    const rebaseTex = (slot) => (slot ? { ...slot, index: slot.index + base.texture } : slot);
    for (const m of json.materials ?? []) {
      const next = { ...m };
      if (m.pbrMetallicRoughness) {
        next.pbrMetallicRoughness = { ...m.pbrMetallicRoughness };
        next.pbrMetallicRoughness.baseColorTexture = rebaseTex(m.pbrMetallicRoughness.baseColorTexture);
        next.pbrMetallicRoughness.metallicRoughnessTexture = rebaseTex(m.pbrMetallicRoughness.metallicRoughnessTexture);
      }
      for (const key of ["normalTexture", "occlusionTexture", "emissiveTexture"]) next[key] = rebaseTex(m[key]);
      out.materials.push(next);
    }

    for (const mesh of json.meshes ?? []) {
      out.meshes.push({
        ...mesh,
        primitives: (mesh.primitives ?? []).map((p) => {
          const attributes = {};
          for (const [k, v] of Object.entries(p.attributes ?? {})) attributes[k] = v + base.accessor;
          const targets = p.targets?.map((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v + base.accessor])));
          const ext = p.extensions ? { ...p.extensions } : undefined;
          if (ext?.EXT_meshopt_compression) ext.EXT_meshopt_compression = { ...ext.EXT_meshopt_compression, bufferView: ext.EXT_meshopt_compression.bufferView + base.bufferView };
          return { ...p, attributes, indices: p.indices === undefined ? undefined : p.indices + base.accessor, material: p.material === undefined ? undefined : p.material + base.material, targets, ...(ext ? { extensions: ext } : {}) };
        }),
      });
    }

    for (const n of json.nodes ?? []) {
      out.nodes.push({
        ...n,
        mesh: n.mesh === undefined ? undefined : n.mesh + base.mesh,
        children: n.children?.map((c) => c + base.node),
      });
    }
    for (const e of json.extensionsUsed ?? []) out.extensionsUsed.add(e);
    for (const e of json.extensionsRequired ?? []) out.extensionsRequired.add(e);

    const sceneNodes = (json.scenes?.[json.scene ?? 0]?.nodes ?? []).map((i) => i + base.node);
    const holder = out.nodes.length;
    const node = { name, children: sceneNodes };
    if (scale) node.scale = [scale, scale, scale];
    out.nodes.push(node);
    roots.push(holder);

    base.bufferView += (json.bufferViews ?? []).length;
    base.accessor += (json.accessors ?? []).length;
    base.mesh += (json.meshes ?? []).length;
    base.material += (json.materials ?? []).length;
    base.texture += (json.textures ?? []).length;
    base.image += (json.images ?? []).length;
    base.sampler += (json.samplers ?? []).length;
    base.node += (json.nodes ?? []).length + 1; // +1 for the holder node appended above
  }

  out.buffers.push({ byteLength: binLen });
  out.scenes.push({ name: sceneName, nodes: roots });
  out.scene = 0;
  out.extensionsUsed = [...out.extensionsUsed];
  if (out.extensionsRequired.length) out.extensionsRequired = [...out.extensionsRequired]; else delete out.extensionsRequired;
  return { json: out, bin: Buffer.concat(parts) };
}

