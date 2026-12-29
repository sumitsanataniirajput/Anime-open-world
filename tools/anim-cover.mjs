import fs from "node:fs";
const want = { Idle:["Idle","Flying_Idle"], Walk:["Walk","Flying_Idle"], Run:["Run","Fast_Flying","Walk"], Attack:["Punch","Weapon","Bite_Front","Headbutt"], Hit:["HitReact","HitRecieve"], Death:["Death"] };
const names = (f) => { const b = fs.readFileSync(f); const ln = b.readUInt32LE(12); const j = JSON.parse(b.subarray(20, 20+ln).toString()); return (j.animations||[]).map(a => a.name || `clip${j.animations.indexOf(a)}`); };
let bad = 0;
for (const f of fs.readdirSync("public/assets/monsters").filter(x=>x.endsWith(".glb"))) {
  const ns = names("public/assets/monsters/"+f).map(n => n.split("|").pop());
  const miss = Object.entries(want).filter(([,c]) => !c.some(x => ns.includes(x))).map(([k]) => k);
  if (miss.length) bad++;
  console.log(`${f.replace(".glb","").padEnd(15)} ${ns.length.toString().padStart(2)} clips | ${miss.length ? "MISSING " + miss.join(",") : "all 6 states covered"}`);
  if (f.includes("Dragon")) console.log("     ->", ns.join(", "));
}
console.log(bad ? `\n${bad} models have animation gaps` : "\nall monsters cover all 6 enemy states");
