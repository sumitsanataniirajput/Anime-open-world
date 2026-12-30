# Asset manifest

Every file under `public/assets/` is either a CC0 / permissively licensed third-party pack or original work produced by
this repository's own pipeline. No ripped or franchise content is used.

`tools/build-assets.mjs` regenerates the whole directory from the untouched sources in `vendor/`:

```bash
npm run assets     # build everything
npm run verify     # structural + semantic validation of every generated file
```

## Network policy for this build environment

The sandbox can only reach `github.com`, `codeload.github.com`, `api.github.com`, `registry.npmjs.org`, `pypi.org` and
`files.pythonhosted.org`. Everything below was therefore taken from GitHub-hosted mirrors. The original sites were
checked and are reported rather than bypassed:

| Source | Status from this sandbox |
|---|---|
| quaternius.com, ambientcg.com, opengameart.org | **unreachable** (connection refused) — replaced by GitHub mirrors / generated |
| Sketchfab, VRoid Hub, BOOTH, CGTrader, Fab, Mixamo, Freesound | require a signed-in account, and in places payment or manual approval — **not bypassed** |
| `github.com/.../releases/download/...` | redirects to `release-assets.githubusercontent.com`, also unreachable — repo trees were used instead |

## Character manifest

VRoid Studio sample avatars from `https://github.com/madjin/vrm-samples` (`vroid/beta/`, fetched through the Git Blob API).
The licence embedded in each file reads `CC0` (user: everyone, commercial use: allow).

| Game character | Source file | Role | Shipped files |
|---|---|---|---|
| Aiko | Victoria_Rubin.vrm | Playable (female), Fire / Light, katana | `characters/aiko.vrm` (3.18 MB), `aiko.low.vrm` (2.99 MB) |
| Ren | Sakurada_Fumiriya.vrm | Playable (male), Electricity / Earth, greatsword | `characters/ren.vrm` (3.73 MB), `ren.low.vrm` (3.52 MB) |
| Yuki | Vita.vrm | Unlockable, Ice / Darkness, rapier | `characters/yuki.vrm`, `yuki.low.vrm` |
| Hana | Vivi.vrm | NPC, then unlockable, Water / Wind, staff | `characters/hana.vrm`, `hana.low.vrm` |

Processing, per file: body / face / hair / eye textures resized to 1024 px (512 px for `.low`) and re-encoded to WebP,
morph-target **normals** dropped (blendshape positions kept), unreferenced binary chunks removed, `extensions.VRM`
preserved byte-for-byte by editing the GLB container directly. 15–19 MB → 3.0–3.7 MB (≈79 %).
Portraits in `ui/` are the VRM thumbnails, re-encoded at 320 px.

`vendor/vrm/*.vrm` holds the originals and is git-ignored; re-fetch with `node tools/fetch-vendor.mjs`.

## Animation manifest

Quaternius, *Universal Animation Library* 1 and 2 (Standard), **CC0**
(`https://quaternius.com/packs/universalanimationlibrary.html`). Files taken from the GitHub mirror
`https://github.com/a2315758011/game-assets` (`packs/quaternius-universal-animation-library[-2]`).

`tools/build-anim.mjs` retargets the 67-joint Quaternius rig onto the 52-bone VRM humanoid and bakes
`anim/humanoid.bin`: per frame, 52 world-space quaternions plus a hips offset, quantised to Int16 (30 fps, stride 211,
242 439 values). `tools/verify-anim.mjs` reproduces the shipped metadata (source clip, duration, frame count, offset)
exactly and asserts pose semantics — idle stays grounded, jump crouches to 0.57× hip height, land compresses to 0.47×,
death collapses to 0.06×, roll travels, and no two clips share a signal.

### Neutral reference (`rest`, `dirs`)

`anim/humanoid.json` also carries two arrays that `src/game/avatar.ts` depends on. Both are measured from the
animation data itself, because the Quaternius **node TRS is not the pose its clips consider neutral** — comparing
`Idle_Loop` against the bind pose reports 180° on the ankle and 156° on the forearm, which is an axis-convention
difference, not motion. Using the bind pose as the reference made characters animate as handstands: the thighs
pointed up and the feet sat at head height.

* `rest` — 52 × 4 floats: the mean world orientation of every joint over 24 samples of one full `Idle_Loop` cycle.
  A breathing idle averages to the neutral standing pose by construction, in the same space as every other clip.
* `dirs` — 52 × 3 floats: the unit bone direction (joint → first mapped child) in that neutral pose, expressed in
  the hips' frame so the file's world orientation does not matter. Averaged over the **same** 24 samples as `rest`
  (reading them from one frame was a bug: frame 0 of an idle is mid-stride) and then **mirror-averaged across each
  left/right pair**, because `Idle_Loop` has a contrapposto stance — before that the left thigh normalised to 29°
  forward while the right sat at 3°, which reads on screen as a broken leg.

`avatar.ts` then does two things:

1. **Bind normalisation.** These VRoids are bound in a T-pose while the library's neutral pose has the arms hanging
   down (`dirs[leftUpperArm]` ≈ `[0.31, -0.94, -0.14]`). Any law that preserves the rig's rest therefore keeps a
   T-pose on screen, so each major joint is first rotated to match the source's neutral direction. Shoulders and
   hands are excluded — the clavicle's axis is near-perpendicular to the arm's, so aligning it swings the whole
   chain on an arbitrary axis and throws the hands above the head.
2. **Axis-mismatch retargeting.** With `A = inv(T_rest) · S_rest` (the mismatch between the two rigs at that joint)
   and `D = inv(S_rest) · S_world` (the delta the clip asks for, in source bone axes):

   ```
   T_world = T_rest · A · D · inv(A)
   ```

   The conjugation is the important part. `A` re-expresses the source joint's rotation about **this** rig's bone
   axes, which is what makes mirrored limbs behave the same on both sides. `T_world == T_rest` when the source is at
   its neutral, so the pose survives, and the VRM 0.x sign hack is unnecessary.

   Measured with `tools/motion-plane.mjs`, which projects each limb's travel onto the hips' own axes and reports
   whether the dominant plane is sagittal. Before conjugation, walking moved the **left** foot fore/aft
   (`X 0.19 / Z 0.66`) but the **right** foot sideways (`X 0.57 / Z 0.41`); running was worse (`X 0.86 / Z 0.63`),
   and the hands swung out to the sides instead of front-to-back. That asymmetry is precisely what reads as
   "the bones and walking look abnormal". After: walk `X 0.05 / Z 0.64` and `X 0.24 / Z 0.62`, run
   `X 0.23 / Z 1.19` and `X 0.23 / Z 1.17`, and every sampled clip is sagittal-dominant. `tools/playtest.mjs`
   asserts the plane and the left/right symmetry per character so it cannot regress silently.

   Two simpler laws were tested and rejected: a bare post-multiply (`S_world · inv(S_rest) · T_rest`) let a
   near-still idle point the thighs forward, and a world-displacement law (`S_world · inv(S_rest) · T_rest` applied
   left-multiplied) fixed the walk but left the run asymmetric (`X 0.41` left vs `X 0.16` right).

| In game | Source | Library | In game | Source | Library |
|---|---|---|---|---|---|
| idle | Idle_Loop | UAL1 | atk1 / atk2 / atk3 | Sword_Regular_A / B / C | UAL2 |
| walk | Walk_Loop | UAL1 | heavy | Sword_Heavy_Combo | UAL2 |
| run | Jog_Fwd_Loop | UAL1 | block | Sword_Block | UAL2 |
| sprint | Sprint_Loop | UAL1 | dashAtk | Sword_Dash | UAL2 |
| jump / fall / land | Jump_Start / Jump_Loop / Jump_Land | UAL1 | knock | Hit_Knockback | UAL2 |
| dodge | Roll | UAL1 | ult | OverhandThrow | UAL2 |
| swordIdle | Sword_Idle | UAL1 | cast / charge | Spell_Simple_Shoot / Enter | UAL1 |
| hit | Hit_Chest | UAL1 | victory | Dance_Loop | UAL1 |
| death | Death01 | UAL1 | talk / fold | Idle_Talking_Loop / Idle_FoldArms_Loop | UAL1 / UAL2 |
| swim | Swim_Fwd_Loop | UAL1 | | | |

## Enemy models

Quaternius *Ultimate Monsters*, **CC0** (`https://quaternius.com/packs/ultimatemonsters.html`), via the same GitHub
mirror, shipped unmodified (`monsters/*.glb`, 2.50 MB total).

| Enemy | Model | Size | Type |
|---|---|---|---|
| Marauder Orc | Orc.glb | 361 KB | normal |
| Shadow Shinobi | Ninja.glb | 350 KB | fast |
| Mountain Yeti | Yeti.glb | 358 KB | heavy |
| Needle Sprite | Cactoro.glb | 360 KB | ranged |
| Hex Onmyoji | Wizard.glb | 38 KB | magic |
| Skull Warlord | Orc_Skull.glb | 358 KB | elite |
| Oni Lord Shuten | Demon.glb | 348 KB | mini-boss |
| Calamity Dragon Yamata | Dragon_Evolved.glb | 267 KB | world boss |

### Draco decoding

All eight models are **`KHR_draco_mesh_compression`** packed and are shipped byte-for-byte unmodified from the CC0
source, so the payload itself is as authored. `assets.ts` points the loader at `/assets/draco/`, which must contain
**three** files:

| File | Needed by |
|---|---|
| `draco_decoder.wasm` | every browser — `typeof WebAssembly === "object"`, so three takes the wasm branch |
| `draco_wasm_wrapper.js` | same path |
| `draco_decoder.js` | fallback only, when WebAssembly is unavailable |

The wasm was missing from the shipped folder: three's `DRACOLoader._initDecoder()` then 404s, no decoder ever
initialises, and **every enemy silently fails to appear** — the whole combat loop disappears with no visible error.
`tools/playtest.mjs` now asserts all three files exist and that the loader still points at that folder.

Node cannot run this decode path (the loader builds a Blob URL and a DOM `Worker`), so the decode itself is only
exercised by a browser. What is verified here is the file/extension contract, and each model's animation coverage:
`enemies.ts` picks a state from a candidate list (`Idle`/`Flying_Idle`, `Attack` → `Punch`/`Weapon`/`Bite_Front`/
`Headbutt`, …) and all eight models satisfy all six states.



## Environment manifest

The manifest previously cited the Quaternius *Stylized Nature MegaKit*. That pack is distributed from quaternius.com
and opengameart.org, neither reachable here, and no GitHub mirror in the rig's exact asset naming could be found, so
vegetation is built from **Kenney `Nature Kit` (CC0**, `https://kenney.nl/assets/nature-kit`, license file kept at
`vendor/kenney-license.txt`) and assembled into a single `nature/nature.glb` (160 KB) whose holder nodes carry the
names `src/game/world.ts` scatters by.

| In-game key | Kenney model | Baked scale | Resulting height |
|---|---|---|---|
| CommonTree_1 / CommonTree_3 | tree_default / tree_detailed | 3.4× / 3.0× | ~5.8 m / ~4.0 m |
| Pine_1 | tree_pineDefaultA | 3.6× | ~5.6 m |
| Sakura_TwistedTree_3 / Sakura_CommonTree_5 | tree_fat / tree_oak | 3.2× / 3.0× | ~3.7 m, green materials recoloured to blossom pink |
| Rock_Medium_1 / Rock_Medium_2 | rock_largeB / rock_largeD | 1.8× | ~1.8 m |
| Bush_Common / Bush_Common_Flowers | plant_bush / plant_bushDetailed | 2.2× | ~0.5 m |
| Fern_1 | grass_leafs | 2.4× | ~0.35 m |
| Mushroom_Common | mushroom_red | 2.2× | ~0.45 m |
| Grass_Wispy_Tall / Grass_Common_Short | grass_large / grass | 1.8× / 1.6× | ~0.45 m |
| Flower_3_Group / Flower_4_Group | flower_redC / flower_purpleC | 2.0× | ~0.45 m |

| Asset | Source | License |
|---|---|---|
| Houses, pagoda, torii, temple, city towers, lanterns, arena, dungeon, weapons, chests | Original, generated in code (`src/game/world.ts`, `avatar.ts`) | Project code |
| Sky, water, waterfall, particles and spell effects | Original shaders and code | Project code |

## Texture manifest

The eight ground/build materials cited ambientCG (Grass004, Rock030, WoodFloor051, RoofingTiles013A, PavingStones138,
Ground054, Planks021, Plaster001). ambientCG is not reachable from this build sandbox, so `tools/textures.mjs` now
generates the same eight slots **procedurally** — seamless value-noise / FBM fields with Sobel-derived normal maps at
512 px. These are original work under the project licence, not copies of the ambientCG photographs, and the visual
result is a flatter, more stylised ground than the photographed originals.

Files: `textures/{grass,rock,wood,roof,stone,sand,planks,plaster}_color.jpg` plus `_normal.jpg` for every material
except grass and sand (60 KB total).

## Audio manifest

Not shipped. The three music beds came from opengameart.org, which is unreachable here, so `public/assets/audio/` is
absent and `/assets/audio/${track}.mp3` fails gracefully (`src/game/audio.ts` catches it). All combat feedback,
footsteps, UI, weather and environmental ambience continue to be synthesised at runtime with the Web Audio API in
`src/game/audio.ts`, so the game is not silent — it simply has no composed soundtrack.

`assets/draco/` is Google's Draco decoder (Apache-2.0), as distributed with three.js (MIT).

## Shipping a change to these files

`public/sw.js` serves `/assets/*` **cache-first and forever**, and the bake reuses the same
paths — so a new `humanoid.json`/`humanoid.bin` is invisible to every returning visitor unless
`VERSION` in `sw.js` is bumped in the same commit. `npm run verify:cache` compares the last
commit touching `public/assets` with the last one touching `public/sw.js` and fails if the
assets are newer. It is intentionally *not* part of `prebuild`: a stale cache header should
never block a deploy, and it needs git history a shallow CI clone may not have.

## Verification

Three tools, all runnable offline from a checkout:

```bash
npm run assets:fetch   # vendor/ sources (GitHub only)
npm run assets         # regenerate public/assets
npm run verify         # 14 anim + glb/vrm structural checks
npx tsx tools/playtest.mjs        # 87 headless play-test assertions
npx tsx tools/motion-plane.mjs    # gait plane + knee-hinge diagnostic
```

`tools/playtest.mjs` loads the shipped VRMs and GLBs with the same loader configuration the game uses (`tools/dom-stub.mjs`
supplies just enough DOM for three.js; no WebGL context is faked) and then runs the **real** `src/game/avatar.ts`
retarget against them. It asserts, per character:

* every clip the game asks for exists in the bake, and every baked clip resolves through `Avatar.play`
* the binary layout matches the runtime's stride, and no clip reads past the end of the buffer
* all 52 bone names exist in the rig, and every generated track binds to the *normalised* bone (a name that resolves
  to a raw bone, or to nothing, silently freezes that limb)
* playing a clip visibly rotates the skeleton, and the **raw** bones follow the animated normalised bones
  (`autoUpdateHumanBones` copies normalised → raw, which is what the skinned mesh actually reads)
* anatomy: hip > knee > ankle, hand below shoulder, sole within 0.5 m of the floor across idle/walk/swordIdle/block
* **gait plane**: each limb's travel is projected onto the hips' axes and must be sagittal-dominant (fore/aft, not
  lateral) for walk/run/sprint, with left and right within tolerance of each other
* root motion: hips leave the rest height for jump/land/death/roll
* no NaN in any world matrix over 100 clip/frame samples
* the expression set the game sets, spring joints present, skinned meshes bound, MToon materials live
* draco decoder files present for the extension the models actually require

### What this does not prove

There is no browser in this build environment, so nothing here has executed a draw call. Specifically **unmeasured**:

* **frame rate and GPU cost** — no FPS figure exists for this project; the profiler overlay in the build is the first
  way to get one
* the Draco decode of the eight monster GLBs (Node has no DOM `Worker`); only the file/extension contract is checked
* shader compilation, MToon lighting, shadow quality, and any visual art direction
* touch/keyboard input, and the full `Game` loop (`game.ts` constructs a `WebGLRenderer`, which needs a real context)

Known cosmetic limit: the source clips are authored without ground collision, so the ankles dip below the floor plane
in `roll` (≈0.6 m) and `death` (≈0.26 m). The engine roots characters at `heightAt(x, z)`, so this reads as a brief
clip-through during those two moves rather than a permanent offset.
