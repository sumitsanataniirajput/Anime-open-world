# Asset manifest

All third-party assets are CC0 (public domain). No ripped or franchise content is used.
Processing is reproducible with `tools/build-assets.mjs`.

## Character manifest

VRoid Studio sample avatars. The license field embedded in each VRM file reads `CC0` (user: everyone, commercial use: allow).
Downloaded from https://github.com/madjin/vrm-samples (`vroid/beta/`).

| Game character | Source file | Role | Shipped files |
|---|---|---|---|
| Aiko | Victoria_Rubin.vrm | Playable (female), Fire / Light, katana | `characters/aiko.vrm`, `aiko.low.vrm` |
| Ren | Sakurada_Fumiriya.vrm | Playable (male), Electricity / Earth, greatsword | `characters/ren.vrm`, `ren.low.vrm` |
| Yuki | Vita.vrm | Unlockable, Ice / Darkness, rapier | `characters/yuki.vrm`, `yuki.low.vrm` |
| Hana | Vivi.vrm | NPC, then unlockable, Water / Wind, staff | `characters/hana.vrm`, `hana.low.vrm` |

Changes: textures resized (1024 px, or 512 px for `.low`) and re-encoded to WebP, morph-target normals removed, geometry meshopt-compressed.
VRM metadata, MToon materials, spring bones and expressions are kept. Portraits in `ui/` come from the VRM thumbnails.

## Animation manifest

Quaternius, *Universal Animation Library* 1 and 2 (Standard), CC0. https://quaternius.com/packs/universalanimationlibrary.html
(GLB mirror: https://github.com/bvbahr/mork/releases/tag/ual-source-1). Retargeted to the VRM humanoid and baked to `anim/humanoid.bin`.

| In game | Source clip | In game | Source clip |
|---|---|---|---|
| idle | Idle_Loop | atk1 / atk2 / atk3 | Sword_Regular_A / B / C |
| walk | Walk_Loop | heavy / charged | Sword_Heavy_Combo |
| run | Jog_Fwd_Loop | block / parry | Sword_Block |
| sprint | Sprint_Loop | dash attack | Sword_Dash |
| jump / fall / land | Jump_Start / Loop / Land | damage / knockback | Hit_Chest / Hit_Knockback |
| dodge | Roll | death | Death01 |
| combat idle | Sword_Idle | skill / charge | Spell_Simple_Shoot / Enter |
| ultimate | OverhandThrow | victory | Dance_Loop |
| NPC | Idle_FoldArms_Loop, Idle_Talking_Loop | swim | Swim_Fwd_Loop |

## Enemy models

Quaternius *Ultimate Monsters*, CC0 (https://quaternius.com/packs/ultimatemonsters.html), Draco-compressed GLBs with their own clips,
taken from the mirror https://github.com/a2315758011/game-assets.

| Enemy | Model | Type |
|---|---|---|
| Marauder Orc | Orc | normal |
| Shadow Shinobi | Ninja | fast |
| Mountain Yeti | Yeti | heavy |
| Needle Sprite | Cactoro | ranged |
| Hex Onmyoji | Wizard | magic |
| Skull Warlord | Orc_Skull | elite |
| Oni Lord Shuten | Demon | mini-boss |
| Calamity Dragon Yamata | Dragon_Evolved | world boss |

## Environment manifest

| Asset | Source | License |
|---|---|---|
| Trees, sakura (recoloured), pines, bushes, grass, rocks, ferns, flowers, mushrooms (`nature/nature.glb`) | Quaternius *Stylized Nature MegaKit*, https://opengameart.org/sites/default/files/stylized_nature_megakitstandard.zip | CC0 |
| `textures/grass, rock, wood, roof, stone, sand, planks, plaster` | ambientCG: Grass004, Rock030, WoodFloor051, RoofingTiles013A, PavingStones138, Ground054, Planks021, Plaster001 (https://ambientcg.com) | CC0 |
| Houses, pagoda, torii, temple, city towers, lanterns, arena, dungeon, weapons, chests | Original, generated in code (`src/game/world.ts`, `avatar.ts`) | Project code |
| Sky, water, waterfall, particles and spell effects | Original shaders and code | Project code |

## Audio manifest

| File | Source | Author | License |
|---|---|---|---|
| `audio/town.mp3` | https://opengameart.org/content/hot-springs-town | kistol | CC0 |
| `audio/battle.mp3` | https://opengameart.org/content/looping-japanese-fight-track | pepsidog | CC0 |
| `audio/boss.mp3` | https://opengameart.org/content/determination-anime-style-music | hydrogene | CC0 |
| Sound effects and ambience | Synthesised at runtime with Web Audio (`src/game/audio.ts`) | — | Project code |

`assets/draco/` is Google's Draco decoder (Apache-2.0), as distributed with three.js (MIT).

## Sources not used

Sketchfab, VRoid Hub, BOOTH, CGTrader, Fab, Mixamo and Freesound need a signed-in account (and in some cases payment or manual
approval) to download. Those restrictions were not bypassed.
