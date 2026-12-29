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
