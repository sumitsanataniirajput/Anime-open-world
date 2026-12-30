import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(process.argv[2]);
const root = doc.getRoot();
const nodes = root.listNodes();
console.log("nodes:", nodes.length, "anims:", root.listAnimations().length, "skins:", root.listSkins().length);
const skin = root.listSkins()[0];
if (skin) console.log("JOINTS:", skin.listJoints().map((j) => j.getName()).join(" "));
const an = root.listAnimations();
console.log("CLIPS:", an.map((a) => a.getName()).join(" | "));
const a = an.find((x) => x.getName() === (process.argv[3] ?? "Idle_Loop")) ?? an[0];
console.log("\nclip", a.getName(), "channels", a.listChannels().length);
const byPath = {};
for (const c of a.listChannels()) {
  const n = c.getTargetNode().getName();
  byPath[n] = byPath[n] || [];
  byPath[n].push(`${c.getTargetPath()}:${c.getSampler().getInput().getCount()}`);
}
console.log(Object.entries(byPath).slice(0, 8).map(([k, v]) => k + " -> " + v.join(",")).join("\n"));
const hips = nodes.find((n) => /hip/i.test(n.getName()));
if (hips) console.log("\nhips rest T:", hips.getTranslation(), "parent:", hips.getParent()?.getName() ?? "none", "children:", hips.listChildren().map((c) => c.getName()).join(","));
