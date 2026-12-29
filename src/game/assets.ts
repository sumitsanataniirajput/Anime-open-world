import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";

export interface AnimData {
  bones: string[];
  /** rest world quaternion (x,y,z,w) per baked bone; the retarget applies motion as a delta from it */
  rest?: number[];
  /** unit bone direction (x,y,z) per baked bone, in the hips frame, used to normalise a T-pose bind */
  dirs?: number[];
  clips: Record<string, { duration: number; frames: number; offset: number; rest?: number[] }>;
  data: Int16Array;
}
export interface NaturePart { geometry: THREE.BufferGeometry; material: THREE.Material }

let toonRamp: THREE.DataTexture | null = null;
export function ramp() {
  if (!toonRamp) {
    toonRamp = new THREE.DataTexture(new Uint8Array([110, 170, 255, 255]), 4, 1, THREE.RedFormat);
    toonRamp.needsUpdate = true;
  }
  return toonRamp;
}

export class Assets {
  private gltf = new GLTFLoader();
  private vrmLoader = new GLTFLoader();
  private draco = new DRACOLoader();
  textures: Record<string, THREE.Texture> = {};
  nature = new Map<string, NaturePart[]>();
  anim!: AnimData;
  private monsters = new Map<string, Promise<GLTF>>();

  constructor() {
    this.draco.setDecoderPath("/assets/draco/");
    this.gltf.setDRACOLoader(this.draco);
    this.gltf.setMeshoptDecoder(MeshoptDecoder);
    this.vrmLoader.setMeshoptDecoder(MeshoptDecoder);
    // migrateV0Surprised: VRoid ships the VRM 0.x "Surprised" preset, which three-vrm
      // otherwise keeps as an unknown expression, so Avatar.express("surprised") would no-op.
      this.vrmLoader.register((p) => new VRMLoaderPlugin(p, { migrateV0Surprised: true }));
  }

  async init(progress: (p: number, label: string) => void) {
    progress(0.05, "Loading animations");
    const [meta, bin] = await Promise.all([
      fetch("/assets/anim/humanoid.json").then((r) => { if (!r.ok) throw new Error("Animation data failed to load"); return r.json(); }),
      fetch("/assets/anim/humanoid.bin").then((r) => r.arrayBuffer()),
    ]);
    this.anim = { ...meta, data: new Int16Array(bin) };
    progress(0.12, "Loading textures");
    const loader = new THREE.TextureLoader();
    await Promise.all(["grass", "rock", "wood", "roof", "stone", "sand", "planks", "plaster"].flatMap((n) => ["color", "normal"].map(async (k) => {
      if (k === "normal" && (n === "grass" || n === "sand")) return;
      const t = await loader.loadAsync(`/assets/textures/${n}_${k}.jpg`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      if (k === "color") t.colorSpace = THREE.SRGBColorSpace;
      this.textures[`${n}_${k}`] = t;
    })));
    progress(0.25, "Growing the forests");
    const n = await this.gltf.loadAsync("/assets/nature/nature.glb");
    n.scene.updateMatrixWorld(true);
    for (const holder of n.scene.children) {
      const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
      const inv = holder.matrixWorld.clone().invert();
      holder.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // De-quantize meshopt attributes into plain floats so they can be merged and instanced.
        const src = m.geometry;
        const g = new THREE.BufferGeometry();
        for (const name of ["position", "normal", "uv"]) {
          const a = src.getAttribute(name);
          if (!a) continue;
          const arr = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
          g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
        }
        g.setIndex(src.index ? Array.from(src.index.array) : null);
        g.applyMatrix4(inv.clone().multiply(m.matrixWorld));
        const list = byMat.get(m.material as THREE.Material) ?? [];
        list.push(g);
        byMat.set(m.material as THREE.Material, list);
      });
      const parts: NaturePart[] = [];
      for (const [mat, geos] of byMat) {
        const std = mat as THREE.MeshStandardMaterial;
        const cutout = std.alphaTest > 0 || std.transparent || /leaf|leaves|grass|flower|fern|petal/i.test(std.name);
        const toon = new THREE.MeshToonMaterial({
          map: std.map, color: std.color, gradientMap: ramp(), alphaTest: cutout ? 0.45 : 0,
          side: cutout ? THREE.DoubleSide : THREE.FrontSide,
          emissive: cutout ? new THREE.Color(0xffffff) : new THREE.Color(0), emissiveMap: cutout ? std.map : null, emissiveIntensity: cutout ? 0.18 : 0,
        });
        toon.name = std.name;
        const merged = mergeGeometries(geos);
        if (merged) parts.push({ geometry: merged, material: toon });
      }
      this.nature.set(holder.name, parts);
    }
    progress(0.4, "Loaded world assets");
  }

  async vrm(id: string, low: boolean): Promise<VRM> {
    const g = await this.vrmLoader.loadAsync(`/assets/characters/${id}${low ? ".low" : ""}.vrm`);
    const vrm = g.userData.vrm as VRM;
    VRMUtils.removeUnnecessaryVertices(g.scene);
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((o) => { o.frustumCulled = false; });
    return vrm;
  }

  monster(name: string) {
    let p = this.monsters.get(name);
    if (!p) {
      p = this.gltf.loadAsync(`/assets/monsters/${name}.glb`).then((g) => {
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const std = m.material as THREE.MeshStandardMaterial;
          m.material = new THREE.MeshToonMaterial({ map: std.map, color: std.color, gradientMap: ramp() });
          m.castShadow = true;
        });
        return g;
      });
      // A rejected promise must not stay in the cache: enemies.ts retries by
      // distance, but a memoised failure would blacklist that enemy type for the
      // rest of the session after a single network blip.
      p.catch(() => this.monsters.delete(name));
      this.monsters.set(name, p);
    }
    return p;
  }

  dispose() { this.draco.dispose(); }
}
