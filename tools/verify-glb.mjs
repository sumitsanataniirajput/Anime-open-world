// Validate the merged nature.glb with the same parser the game uses at runtime
// (three's GLTFLoader.parse), instead of trusting the writer.
import fs from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";

const WANT = ["CommonTree_1","CommonTree_3","Pine_1","Sakura_TwistedTree_3","Sakura_CommonTree_5","Rock_Medium_1","Rock_Medium_2","Bush_Common","Bush_Common_Flowers","Fern_1","Mushroom_Common","Grass_Wispy_Tall","Grass_Common_Short","Flower_3_Group","Flower_4_Group"];

const buf = fs.readFileSync("public/assets/nature/nature.glb");
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, "", res, rej));

let fail = 0;
const ok = (l, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${l}${d ? "  — " + d : ""}`); if (!c) fail++; };

const holders = gltf.scene.children.map((c) => c.name);
ok("15 named holders loaded", holders.length === 15 && WANT.every((w) => holders.includes(w)), holders.length + " children");

const summary = [];
let meshes = 0, verts = 0, tris = 0, mats = new Set(), named = 0;
for (const h of gltf.scene.children) {
  const box = new THREE.Box3();
  let localVerts = 0, localTris = 0, found = false;
  h.traverse((o) => {
    if (!o.isMesh) return;
    found = true;
    meshes++;
    localVerts += o.geometry.getAttribute("position")?.count ?? 0;
    localTris += (o.geometry.index?.count ?? o.geometry.getAttribute("position")?.count ?? 0) / 3;
    box.expandByObject(o);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m.type + ":" + m.name);
    verts += o.geometry.getAttribute("position")?.count ?? 0;
    tris += (o.geometry.index?.count ?? 0) / 3;
  });
  const size = box.getSize(new THREE.Vector3());
  if (found && Number.isFinite(size.x) && size.length() > 0.01) named++;
  summary.push(`  ${h.name.padEnd(22)} ${localVerts.toString().padStart(5)} verts ${Math.round(localTris).toString().padStart(5)} tris  size ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)} m`);
}
ok("every holder has finite geometry", named === 15, `${named}/15`);
ok("positions present", verts > 500, `${verts} vertices, ${Math.round(tris)} triangles, ${meshes} draw calls`);
console.log("\n" + summary.join("\n"));
console.log(`\nmaterial kinds: ${[...mats].slice(0, 6).join(", ")}`);
console.log(fail ? `\n${fail} check(s) failed` : "\nnature.glb loads correctly in three.js");
process.exit(fail ? 1 : 0);
