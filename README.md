# Sakura Rift

A third-person anime action RPG that runs in the browser. `/` is the landing page, `/play` is the game.

## Stack

- **Three.js + @pixiv/three-vrm** rather than Babylon.js: three-vrm is the reference web renderer for VRM avatars
  (MToon cel shading, outlines, rim light, spring-bone hair and cloth, facial expressions).
- Next.js (App Router), React UI, Web Audio.
- PostgreSQL + Drizzle for optional cloud saves (`/api/saves`).

## Build and deploy

```bash
npm install
echo 'DATABASE_URL=postgresql://USER:PASS@HOST:5432/DB' > .env
npx drizzle-kit push      # creates the cloud_saves table
npm run build && npm start
```

For permanent hosting, import the repository into Vercel (or another Node host) and set `DATABASE_URL` to a hosted
PostgreSQL database. HTTPS is required for the service worker. Without a database everything works except cloud saves.

## Assets

`public/assets/` is generated, not hand-placed. `npm run assets:fetch` pulls the untouched CC0 sources into `vendor/`
(GitHub only — see the network policy table in `ASSETS.md`), and `npm run assets` runs `tools/build-assets.mjs`, which

- retargets Quaternius UAL 1 + 2 onto the VRM humanoid and bakes `anim/humanoid.bin` (`tools/build-anim.mjs`),
- resizes and WebP-encodes VRoid textures and drops morph-target normals, editing the GLB container directly so
  `extensions.VRM` survives (`tools/glb.mjs`),
- merges the Kenney Nature Kit into `nature/nature.glb` under the names `world.ts` scatters by,
- generates the eight ground/build textures procedurally (`tools/textures.mjs`).

`npm run verify` checks all of it: clip semantics and quantisation error on the animation bake, that `nature.glb` parses
in three.js with finite geometry for all 15 holders, and that every VRM keeps a valid rig, skin bind matrices and
expressions. Bump `VERSION` in `public/sw.js` whenever assets change.

## Controls

| | Desktop (keys rebindable) | Touch |
|---|---|---|
| Move / camera | WASD / mouse (click to capture) | left joystick / swipe right side |
| Attack, heavy (hold to charge) | LMB or J, F | ⚔, 💥 |
| Block / parry | RMB or K | 🛡 |
| Jump, dodge / sprint | Space, Shift | ⤴, 💨, RUN |
| Skill, ultimate | E, Q | ✦, ULT |
| Lock-on, switch hero | Tab or middle click, 1–4 | ◎, portraits |
| Element, interact, heal, menu | R, G, H, Esc | menu, prompt button |

Touch buttons can be dragged to new positions (Menu → Customize touch layout).

## Code map

| Area | File |
|---|---|
| Combat, elements and reactions, progression, quests, camera, quality | `src/game/game.ts` |
| World streaming, LOD, buildings, water, sky, weather, day/night | `src/game/world.ts` |
| Enemy and boss AI | `src/game/enemies.ts` |
| VRM characters and animation retargeting | `src/game/avatar.ts` |
| Data tables (heroes, items, skills, quests, enemies) and save format | `src/game/data.ts` |
| UI | `src/components/` |

**Streaming:** the world is split into 48 m chunks built around the player, one per frame, with three terrain detail
levels, instanced vegetation and buildings, and disposal of chunks that fall out of range. Enemies load and update by
distance. Frustum culling applies per instanced batch.

## Performance

| Preset | Resolution | Shadows | Chunk radius | Vegetation / particles | Extras |
|---|---|---|---|---|---|
| Low | ≤1.5× device ratio × 0.75 | blob only | 2 | 30% / 40% | 512 px heroes, no outlines, 30 FPS cap |
| Medium | ≤1.25× | 1024 | 3 | 65% / 80% | outlines |
| High | ≤2× | 2048 | 4 | 100% / 100% | bloom, MSAA |

The adaptive scaler lowers resolution (then view distance) when frame time stays above target, which also covers
thermal throttling; browsers expose no temperature sensor. The in-game monitor shows FPS, frame, CPU and (where the
browser allows) GPU time, draw calls, triangles and resource counts.

Measured scene load at 960×540 (geometry submitted per frame, including shadow passes):

| Scene | Low | Medium | High |
|---|---|---|---|
| Village | 331 calls / 288k tris | 643 / 792k | 675 / 1.02M |
| Forest | 288 / 717k | 525 / 2.09M | 545 / 2.61M |
| City | 202 / 177k | 364 / 308k | 388 / 400k |

**No FPS benchmark is claimed.** Testing used headless Chromium with a software (CPU) renderer, whose frame rates say
nothing about real hardware. The forest on Medium/High is the heaviest scene and is the first thing to check on devices.

## Browser compatibility report

| Browser | Status |
|---|---|
| Chromium desktop (headless, software WebGL 2) | Tested: load, movement, combat, quests, saves, menus |
| Chromium with Android phone emulation, 844×390 touch | Tested: joystick, attack button, menus, cloud save |
| Physical Android (Chrome, Samsung Internet) | Not tested |
| iPhone / iPad Safari | Not tested |
| Firefox, Edge, desktop Safari | Not tested |

WebGL 2 is required and feature-checked; a clear error is shown without it. Context loss shows a notice and resumes.

## Offline behaviour

The service worker caches assets and pages **as they are used**. After a visit, previously loaded content can open
without a connection, but anything never loaded (for example a hero not yet unlocked) will not. This is caching, not a
guaranteed offline mode. Combat never needs the network. Saves are local; cloud saves need a connection.

## Known limitations

- **WebGPU** is not used. The renderer is WebGL 2 only.
- Textures are WebP, not KTX2/Basis, so they are uncompressed in GPU memory. Geometry uses meshopt and Draco.
- No occlusion culling and no custom Web Workers (only the Draco decoder's).
- Lighting is real-time toon lighting; there is no baked lighting.
- Buildings and city are procedural and simpler than the characters and nature models. Interiors exist only for the dungeon.
- NPCs stand in place, and there is one dungeon.
- Weapons are procedural, and finger grip on them is approximate. Retargeted animations can clip with skirts and hair.
- Accounts are not implemented; cloud saves are protected only by their random 12-character code.
- Changing graphics preset mid-game applies character texture, outline and anti-aliasing changes after a reload.
- No gamepad support.
- Balance has not been human play-tested.
