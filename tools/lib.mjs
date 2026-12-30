// Shared helpers for the asset pipeline. Real files only: everything here is
// derived from CC0/licensed sources listed in ASSETS.md.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import * as THREE from "three";

export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

export async function readGLB(path) {
  const doc = await io.read(path);
  return { doc, root: doc.getRoot() };
}

/** Build a name -> {node, parent, rest TRS} index for a glTF node hierarchy. */
export function skeleton(root) {
  const byName = new Map();
  const visit = (node, parent) => {
    byName.set(node.getName(), { node, parent, children: node.listChildren() });
    for (const c of node.listChildren()) visit(c, node);
  };
  for (const scene of root.listScenes()) for (const n of scene.listChildren()) visit(n, null);
  for (const skin of root.listSkins()) for (const j of skin.listJoints()) if (!byName.has(j.getName())) visit(j, j.getParent());
  return byName;
}

/** Cached, flat views over the keyframe data so sampling is a typed-array read. */
const cache = new WeakMap();
function prepared(accessor) {
  let e = cache.get(accessor);
  if (!e) {
    e = { array: Array.from(accessor.getArray()), size: accessor.getElementSize() };
    cache.set(accessor, e);
  }
  return e;
}

const get = (acc, i) => {
  const { array, size } = prepared(acc);
  return array.slice(i * size, i * size + size);
};

/** Interpolate all animated paths of one node at time t. */
function sampleChannel(channels, t, hint) {
  const out = {};
  for (const ch of channels) {
    const path = ch.getTargetPath();
    const sampler = ch.getSampler();
    const input = sampler.getInput();
    const output = sampler.getOutput();
    const n = input.getCount();
    let i = Math.min(hint?.get(ch) ?? 0, n - 1);
    while (i > 0 && input.getScalar(i) > t) i--;
    while (i < n - 1 && input.getScalar(i + 1) <= t) i++;
    hint?.set(ch, i);
    const t0 = input.getScalar(i);
    const t1 = input.getScalar(Math.min(i + 1, n - 1));
    const a = get(output, i);
    if (t1 === t0) {
      out[path] = a;
    } else if (path === "rotation") {
      const b = get(output, Math.min(i + 1, n - 1));
      const qa = new THREE.Quaternion(a[0], a[1], a[2], a[3]).slerp(new THREE.Quaternion(b[0], b[1], b[2], b[3]), (t - t0) / (t1 - t0));
      out[path] = [qa.x, qa.y, qa.z, qa.w];
    } else {
      const b = get(output, Math.min(i + 1, n - 1));
      const f = (t - t0) / (t1 - t0);
      out[path] = a.map((v, k) => v + (b[k] - v) * f);
    }
  }
  return out;
}

const IDENT_T = [0, 0, 0];
const IDENT_R = [0, 0, 0, 1];
const IDENT_S = [1, 1, 1];

/** Group an animation's channels by target node (computed once per clip). */
const channelIndex = new WeakMap();
function channelsByNode(anim) {
  let byNode = channelIndex.get(anim);
  if (!byNode) {
    byNode = new Map();
    for (const ch of anim.listChannels()) {
      const key = ch.getTargetNode().getName();
      if (!byNode.has(key)) byNode.set(key, []);
      byNode.get(key).push(ch);
    }
    channelIndex.set(anim, byNode);
  }
  return byNode;
}

/** World-space matrices for every node in the skeleton at time t of `anim`. */
export function worldAt(anim, index, t, hint) {
  const byNode = channelsByNode(anim);
  const localMatrix = (name) => {
    const entry = index.get(name);
    const ch = byNode.get(name);
    const sampled = ch ? sampleChannel(ch, t, hint) : null;
    const tr = sampled?.translation ?? entry?.node.getTranslation() ?? IDENT_T;
    const ro = sampled?.rotation ?? entry?.node.getRotation() ?? IDENT_R;
    const sc = sampled?.scale ?? entry?.node.getScale() ?? IDENT_S;
    return new THREE.Matrix4().compose(
      new THREE.Vector3(tr[0], tr[1], tr[2]),
      new THREE.Quaternion(ro[0], ro[1], ro[2], ro[3]),
      new THREE.Vector3(sc[0], sc[1], sc[2])
    );
  };
  // Walk parents-before-children so every world matrix costs one multiply.
  const world = new Map();
  for (const name of order(index)) {
    const parent = index.get(name).parent;
    const local = localMatrix(name);
    world.set(name, parent ? world.get(parent.getName()).clone().multiply(local) : local);
  }
  return world;
}

/** Breadth-first node order: every node appears after its parent. */
export function order(index) {
  const roots = [...index.values()].filter((e) => !e.parent);
  const out = [];
  const queue = roots.map((e) => e.node.getName());
  const seen = new Set(queue);
  while (queue.length) {
    const name = queue.shift();
    out.push(name);
    for (const c of index.get(name).children) {
      if (!seen.has(c.getName())) {
        seen.add(c.getName());
        queue.push(c.getName());
      }
    }
  }
  for (const name of index.keys()) if (!seen.has(name)) out.push(name);
  return out;
}

export const restWorlds = (index) => {
  const out = new Map();
  for (const [name, e] of index) {
    let m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(e.node.getTranslation() ?? IDENT_T)),
      new THREE.Quaternion(...(e.node.getRotation() ?? IDENT_R)),
      new THREE.Vector3(...(e.node.getScale() ?? IDENT_S))
    );
    let p = e.parent;
    while (p) {
      const pe = index.get(p.getName());
      m = new THREE.Matrix4()
        .compose(
          new THREE.Vector3(...(pe?.node.getTranslation() ?? IDENT_T)),
          new THREE.Quaternion(...(pe?.node.getRotation() ?? IDENT_R)),
          new THREE.Vector3(...(pe?.node.getScale() ?? IDENT_S))
        )
        .multiply(m);
      p = p.parent;
    }
    out.set(name, m);
  }
  return out;
};
