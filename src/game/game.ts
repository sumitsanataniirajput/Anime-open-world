import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Assets } from "./assets";
import { Avatar } from "./avatar";
import { GameAudio } from "./audio";
import { CHARACTERS, ELEMENTS, ENEMIES, ITEMS, QUESTS, SKILL_NODES, stats, xpForLevel, type CharId, type Element, type EnemyKind, type Quality, type SaveData, type Settings } from "./data";
import { Effects } from "./fx";
import { Input } from "./input";
import { Enemy, EnemyManager } from "./enemies";
import { ARENA, DUNGEON, FALLS, SEA, TEMPLE, World, ZONES, heightAt } from "./world";

export interface Hud {
  name: string; id: CharId; hp: number; maxHp: number; stamina: number; energy: number; level: number; xp: number; xpNext: number; gold: number; sp: number;
  element: Element; skillCd: number; skillMax: number; party: { id: CharId; hp: number; max: number }[];
  quest: { title: string; text: string; progress: string; dist: number } | null;
  boss: { name: string; hp: number; max: number; phase: number } | null;
  target: { name: string; hp: number; max: number; status: Element | null } | null;
  prompt: string; zone: string; combo: number; clock: string; weather: string; dead: boolean;
  fps: number; frameMs: number; cpuMs: number; gpuMs: number | null; drawCalls: number; tris: number; scale: number; textures: number; geometries: number;
  map: { x: number; z: number; yaw: number; enemies: [number, number, boolean][]; marker: [number, number] | null };
}
export interface GameEvents { hud: (h: Hud) => void; toast: (m: string) => void; menu: (panel: string) => void; save: (s: SaveData) => void; lost: (lost: boolean) => void }

const PROFILES: Record<Quality, { dpr: number; shadow: number; radius: number; density: number; particles: number; bloom: boolean }> = {
  low: { dpr: 0.75, shadow: 0, radius: 2, density: 0.3, particles: 0.4, bloom: false },
  medium: { dpr: 1.25, shadow: 1024, radius: 3, density: 0.65, particles: 0.8, bloom: false },
  high: { dpr: 2, shadow: 2048, radius: 4, density: 1, particles: 1, bloom: true },
};

export function detectQuality(): Quality {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent) || (nav.maxTouchPoints > 1 && window.innerWidth < 1200);
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory ?? 4;
  if (mobile) return cores >= 8 && mem >= 6 ? "medium" : "low";
  return cores >= 8 ? "high" : "medium";
}

const CHESTS: [string, number, number][] = [
  ["c_pagoda", 33, -46], ["c_forest", -196, 40], ["c_falls", FALLS.x - 14, FALLS.z + 8], ["c_beach", -52, 164],
  ["c_city", 232, 20], ["c_peak", 66, -205], ["c_temple", TEMPLE.x + 4, TEMPLE.z - 26], ["c_dungeon", DUNGEON.x + 30, DUNGEON.z - 30],
];
interface Interactable { id: string; label: () => string | null; x: number; z: number; r: number; use: () => void }
type PState = "free" | "attack" | "charge" | "dodge" | "block" | "hit" | "skill" | "ult" | "dead";
interface Attack { anim: string; speed: number; hits: number[]; chain: number; end: number; mult: number; reach: number; lunge: number; knock: number; lift?: number }

const COMBO: Attack[] = [
  { anim: "atk1", speed: 1.15, hits: [0.14], chain: 0.25, end: 0.48, mult: 1, reach: 2.6, lunge: 4, knock: 2 },
  { anim: "atk2", speed: 1.15, hits: [0.16], chain: 0.28, end: 0.55, mult: 1.15, reach: 2.6, lunge: 4, knock: 2.5 },
  { anim: "atk3", speed: 1.7, hits: [0.22, 0.38], chain: 0.55, end: 0.82, mult: 1.05, reach: 2.9, lunge: 5, knock: 6 },
];
const HEAVY: Attack = { anim: "heavy", speed: 2.3, hits: [0.38, 0.8, 1.25], chain: 1.45, end: 1.65, mult: 1.15, reach: 3.2, lunge: 3, knock: 7, lift: 6 };
const DASH: Attack = { anim: "dashAtk", speed: 1.7, hits: [0.22, 0.42], chain: 0.55, end: 0.8, mult: 1.3, reach: 3.2, lunge: 15, knock: 6 };

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
  private composer: EffectComposer | null = null;
  assets = new Assets();
  world!: World;
  fx: Effects;
  audio = new GameAudio();
  input: Input;
  enemies!: EnemyManager;
  private avatars = new Map<CharId, Avatar>();
  private npcs = new Map<CharId, Avatar>();
  private chests = new Map<string, THREE.Group>();
  private interactables: Interactable[] = [];
  private blob: THREE.Mesh;
  private orbs: { mesh: THREE.Mesh; t: number }[] = [];

  pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private vy = 0;
  private grounded = true;
  private yaw = Math.PI;
  private camYaw = 0;
  private camPitch = 0.22;
  private camDist = 5.2;
  private state: PState = "free";
  private stateTime = 0;
  private attack: Attack = COMBO[0];
  private comboIndex = 0;
  private hitIndex = 0;
  private queued = false;
  private chargeMult = 1;
  private airHits = 0;
  private stamina = 100;
  private skillCd = 0;
  private switchCd = 0;
  private invuln = 0;
  private combo = 0;
  private comboTimer = 0;
  private hitstop = 0;
  private slowmo = 0;
  private shake = 0;
  private cinematic = 0;
  private cinematicMax = 1;
  private lock: Enemy | null = null;
  private pending: { t: number; fn: () => void }[] = [];
  private prompt: Interactable | null = null;

  private raf = 0;
  private last = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private saveTimer = 20;
  private frames = 0;
  private fpsTime = 0;
  private fps = 60;
  private cpuMs = 0;
  private gpuMs: number | null = null;
  private scale = 1;
  private goodChecks = 0;
  private badChecks = 0;
  private gpuQuery: WebGLQuery | null = null;
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  paused = false;
  private disposed = false;
  private lost = false;
  private resizeHandler = () => this.resize();

  constructor(private canvas: HTMLCanvasElement, private overlay: HTMLDivElement, public save: SaveData, public settings: Settings, private events: GameEvents) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.quality !== "low", powerPreference: "high-performance" });
    if (!this.renderer.capabilities.isWebGL2) throw new Error("WebGL 2 is required to play this game.");
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.timerExt = this.renderer.getContext().getExtension("EXT_disjoint_timer_query_webgl2");
    this.fx = new Effects(this.scene, overlay);
    this.input = new Input(canvas, () => this.settings.keys);
    this.blob = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
    this.scene.add(this.blob);
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; this.events.lost(true); });
    canvas.addEventListener("webglcontextrestored", () => { this.lost = false; this.events.lost(false); });
    window.addEventListener("resize", this.resizeHandler);
  }

  async init(progress: (p: number, label: string) => void) {
    await this.assets.init(progress);
    if (this.disposed) return;
    this.world = new World(this.scene, this.assets);
    this.world.time = this.save.time;
    this.enemies = new EnemyManager({
      playerPos: this.pos, playerAttacking: false, world: this.world, fx: this.fx, audio: this.audio, assets: this.assets, scene: this.scene,
      hurtPlayer: (a, from, e, k) => this.hurt(a, from, e, k),
    });
    this.enemies.toast = (m) => this.events.toast(m);
    this.enemies.spawnAll((k) => this.save.chests.includes(`boss:${k}`));
    for (let i = 0; i < this.save.party.length; i++) {
      progress(0.45 + (i / this.save.party.length) * 0.4, `Summoning ${CHARACTERS[this.save.party[i]].name}`);
      await this.loadHero(this.save.party[i]);
    }
    progress(0.86, "Waking the villagers");
    await this.loadNpcs();
    this.buildInteractables();
    this.pos.set(this.save.pos[0], 0, this.save.pos[1]);
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.camYaw = 0;
    this.applyQuality();
    progress(0.92, "Building the world");
    this.avatars.get(this.save.active)!.root.visible = true;
    let guard = 0;
    while (this.world.stream(this.pos.x, this.pos.z, 4) > 4 && guard++ < 40) await new Promise((r) => setTimeout(r, 0));
    progress(1, "Ready");
    this.cinematic = this.cinematicMax = 2.4;
  }

  private async loadHero(id: CharId) {
    if (this.avatars.has(id)) return;
    const def = CHARACTERS[id];
    const vrm = await this.assets.vrm(id, this.settings.quality === "low");
    const a = new Avatar(vrm, this.assets.anim, { weapon: def.weapon, color: ELEMENTS[this.elementOf(id)].color, outlines: this.settings.quality !== "low" });
    a.root.visible = false;
    this.avatars.set(id, a);
    this.scene.add(a.root);
  }

  private async loadNpcs() {
    const spots: [CharId, number, number][] = [["hana", 6, -12], ["yuki", TEMPLE.x - 3, TEMPLE.z - 4]];
    for (const [id, x, z] of spots) {
      if (this.save.party.includes(id)) continue;
      const a = new Avatar(await this.assets.vrm(id, true), this.assets.anim, {});
      a.root.position.set(x, heightAt(x, z), z);
      a.root.rotation.y = id === "hana" ? 0.3 : 0.2;
      a.play(id === "hana" ? "fold" : "idle");
      this.npcs.set(id, a);
      this.scene.add(a.root);
    }
  }

  private buildInteractables() {
    const wood = new THREE.MeshToonMaterial({ map: this.assets.textures.planks_color, color: 0xc08050 });
    const gold = new THREE.MeshToonMaterial({ color: 0xf0c050, emissive: 0x604800 });
    for (const [id, x, z] of CHESTS) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.7), wood);
      body.position.y = 0.3;
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), wood);
      lid.name = "lid";
      lid.position.y = 0.6;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.74), gold);
      band.position.y = 0.4;
      g.add(body, lid, band);
      g.position.set(x, heightAt(x, z), z);
      if (this.save.chests.includes(id)) lid.position.set(0, 0.95, -0.4);
      this.chests.set(id, g);
      this.scene.add(g);
      this.interactables.push({ id, x, z, r: 2.2, label: () => (this.save.chests.includes(id) ? null : "Open treasure chest"), use: () => this.openChest(id) });
    }
    const add = (i: Interactable) => this.interactables.push(i);
    add({ id: "hana", x: 6, z: -12, r: 3, label: () => (this.npcs.has("hana") ? "Talk to Hana" : null), use: () => {
      this.npcs.get("hana")!.express("happy", 3);
      if (this.save.quest === 0) { this.events.toast("Hana: “Yokai swarm the western forest. Please, drive them out!”"); this.progressQuest(1); }
      else this.events.toast(["", "Hana: “Follow the west road into Whisperwood.”", "Hana: “The oracle Yuki is held at the northern temple.”", "Hana: “Beneath the temple sleeps an Oni. Be careful.”", "Hana: “The dragon waits at the arena, south-east.”"][this.save.quest] ?? "Hana: “The shrine is at peace thanks to you.”");
    } });
    add({ id: "shop", x: -10, z: -8, r: 2.8, label: () => "Browse the village shop", use: () => this.events.menu("shop") });
    add({ id: "shrine", x: 0, z: 44, r: 3, label: () => "Pray at the shrine gate (heal & save)", use: () => { this.healParty(); this.autosave(); this.events.toast("Party restored. Progress saved."); this.fx.pillar(this.pos, 0xfff0a0, 1.6, 8, 1); this.audio.level(); } });
    add({ id: "enter", x: DUNGEON.entrance.x, z: DUNGEON.entrance.z, r: 3, label: () => "Descend into the dungeon", use: () => this.teleport(DUNGEON.spawn.x, DUNGEON.spawn.z) });
    add({ id: "exit", x: DUNGEON.x, z: DUNGEON.z + 33, r: 3.5, label: () => "Return to the surface", use: () => this.teleport(DUNGEON.entrance.x + 2, DUNGEON.entrance.z + 4) });
    add({ id: "arena", x: ARENA.x, z: ARENA.z - 14, r: 3, label: () => (this.enemies.list.some((e) => e.kind === "dragon" && e.alive) ? null : "Arena challenge: summon the dragon again"), use: () => {
      const e = this.enemies.spawn("dragon", new THREE.Vector3(ARENA.x + 6, ARENA.h, ARENA.z + 6), 6 + Math.floor(this.save.level / 4));
      void e;
      this.audio.roar();
    } });
    const altar = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshBasicMaterial({ color: 0xff5a8a }));
    altar.position.set(ARENA.x, ARENA.h + 1.4, ARENA.z - 14);
    const exit = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.14, 8, 32), new THREE.MeshBasicMaterial({ color: 0x60e0ff }));
    exit.position.set(DUNGEON.x, 1.8, DUNGEON.z + 33);
    this.scene.add(altar, exit);
  }

  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const cap = this.settings.fpsCap;
      if (cap && now - this.last < 1000 / cap - 2) return;
      const real = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (this.lost || document.hidden) return;
      const t0 = performance.now();
      this.tick(real);
      this.cpuMs = this.cpuMs * 0.9 + (performance.now() - t0) * 0.1;
      this.draw();
      this.measure(real);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private draw() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    let timing = false;
    if (this.timerExt && this.settings.showFps) {
      if (this.gpuQuery && gl.getQueryParameter(this.gpuQuery, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(this.timerExt.GPU_DISJOINT_EXT)) this.gpuMs = gl.getQueryParameter(this.gpuQuery, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(this.gpuQuery);
        this.gpuQuery = null;
      }
      if (!this.gpuQuery) {
        this.gpuQuery = gl.createQuery();
        gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, this.gpuQuery!);
        timing = true;
      }
    }
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    if (timing) gl.endQuery(this.timerExt!.TIME_ELAPSED_EXT);
  }

  /** Frame-time monitor driving adaptive resolution (also absorbs thermal throttling). */
  private measure(dt: number) {
    this.frames++;
    this.fpsTime += dt;
    if (this.fpsTime < 2) return;
    this.fps = this.frames / this.fpsTime;
    this.frames = 0;
    this.fpsTime = 0;
    if (!this.settings.adaptive || this.paused) return;
    const target = this.settings.quality === "low" ? 30 : Math.min(this.settings.fpsCap || 60, this.settings.quality === "medium" ? 45 : 60);
    if (this.fps < target * 0.88) {
      this.goodChecks = 0;
      if (this.scale > 0.55) { this.scale -= 0.1; this.resize(); }
      else if (++this.badChecks > 4 && this.world.radius > 1) { this.world.radius--; this.world.density *= 0.7; this.badChecks = 0; }
    } else if (this.fps > target * 0.97 && ++this.goodChecks >= 4 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.08);
      this.goodChecks = 0;
      this.resize();
    }
  }

  applyQuality() {
    const p = PROFILES[this.settings.quality];
    this.scale = 1;
    this.renderer.shadowMap.enabled = p.shadow > 0;
    this.world.shadows = p.shadow > 0;
    this.world.radius = p.radius;
    this.world.density = p.density;
    this.fx.density = p.particles;
    if (p.shadow && this.world.sun.shadow.mapSize.x !== p.shadow) {
      this.world.sun.shadow.mapSize.set(p.shadow, p.shadow);
      this.world.sun.shadow.map?.dispose();
      this.world.sun.shadow.map = null;
    }
    this.world.reset();
    this.composer?.dispose();
    this.composer = null;
    if (p.bloom) {
      this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }));
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.35, 0.92));
      this.composer.addPass(new OutputPass());
    }
    this.audio.setVolumes(this.settings.music, this.settings.sfx);
    this.resize();
  }

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    const p = PROFILES[this.settings.quality];
    const ratio = (this.settings.quality === "low" ? Math.min(window.devicePixelRatio, 1.5) * p.dpr : Math.min(window.devicePixelRatio, p.dpr)) * this.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 70 : 55;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ simulation
  private get hero() { return this.save.heroes[this.save.active]; }
  private get avatar() { return this.avatars.get(this.save.active)!; }
  private elementOf(id: CharId): Element { return CHARACTERS[id].elements[this.save.heroes[id].element]; }
  private has(skill: string) { return this.hero.skills.includes(skill); }

  private tick(real: number) {
    const inp = this.input;
    if (inp.was("menu")) this.events.menu(this.paused ? "" : "pause");
    if (this.paused) { inp.endFrame(); return; }
    this.elapsed += real;
    this.shake = Math.max(0, this.shake - real * 1.8);
    let scale = 1;
    if (this.hitstop > 0) { this.hitstop -= real; scale = 0.06; }
    const dt = real * scale;
    if (this.slowmo > 0) this.slowmo -= real;
    const enemyDt = dt * (this.slowmo > 0 ? 0.3 : 1);
    this.cinematic = Math.max(0, this.cinematic - real);

    this.control(dt);
    this.enemies.host.playerAttacking = this.state === "attack";
    this.enemies.update(enemyDt);
    for (const e of this.enemies.list) {
      if (!e.alive || e.dot <= 0) continue;
      e.dot -= enemyDt;
      if ((e.dotTick -= enemyDt) <= 0) {
        e.dotTick = 0.5;
        const d = Math.round(stats(this.save, this.save.active).atk * 0.18);
        this.applyDamage(e, d, ELEMENTS[e.status ?? "fire"].css, false);
      }
    }
    for (let i = this.pending.length - 1; i >= 0; i--) if ((this.pending[i].t -= dt) <= 0) this.pending.splice(i, 1)[0].fn();

    const a = this.avatar;
    a.root.position.copy(this.pos);
    let diff = this.yaw - a.root.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    a.root.rotation.y += diff * Math.min(1, dt * 16);
    a.update(dt, true);
    if (this.state === "attack" && a.weapon && this.hitIndex <= this.attack.hits.length && this.stateTime < this.attack.end * 0.8) {
      a.root.updateMatrixWorld(true);
      this.fx.swipe(a.weapon.base.getWorldPosition(new THREE.Vector3()), a.weapon.tip.getWorldPosition(new THREE.Vector3()), ELEMENTS[this.elementOf(this.save.active)].color);
    }
    for (const n of this.npcs.values()) {
      const d = n.root.position.distanceTo(this.pos);
      n.root.visible = d < 60;
      if (d < 40) { n.talking = d < 3; n.update(dt, d < 15); }
    }
    this.blob.position.set(this.pos.x, heightAt(this.pos.x, this.pos.z) + 0.05, this.pos.z);
    this.blob.visible = !this.world.shadows;

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.t += dt;
      const target = this.pos.clone().setY(this.pos.y + 1);
      if (o.t > 0.5) o.mesh.position.lerp(target, Math.min(1, dt * 7));
      o.mesh.rotation.y += dt * 5;
      if (o.mesh.position.distanceTo(target) < 0.6 || o.t > 6) {
        this.scene.remove(o.mesh);
        this.orbs.splice(i, 1);
        this.audio.pickup();
      }
    }

    this.world.update(dt, this.pos, this.camera, this.elapsed);
    this.world.stream(this.pos.x, this.pos.z, 1);
    this.updateCamera(real);
    this.fx.update(dt || 0.001, this.camera, this.canvas.clientWidth, this.canvas.clientHeight);
    this.ambient();

    if ((this.saveTimer -= real) <= 0) this.autosave();
    if ((this.hudTimer -= real) <= 0) { this.hudTimer = 0.1; this.pushHud(); }
    inp.endFrame();
  }

  private ambient() {
    const near = THREE.MathUtils.clamp((this.pos.z - 100) / 80, 0, 1);
    const falls = THREE.MathUtils.clamp(1 - Math.hypot(this.pos.x - FALLS.x, this.pos.z - FALLS.z) / 60, 0, 1);
    this.audio.ambience(this.world.weather === "rain" && this.pos.x < 600, Math.max(near, falls * 1.5), this.world.night);
    const bossFight = this.enemies.list.some((e) => e.boss && e.alive && e.state !== "patrol");
    const fight = this.enemies.list.some((e) => e.alive && e.state !== "patrol" && e.root.position.distanceTo(this.pos) < 30);
    void this.audio.play(bossFight ? "boss" : fight ? "battle" : "town");
  }

  private setState(s: PState) { this.state = s; this.stateTime = 0; }

  private control(dt: number) {
    const inp = this.input;
    const hero = this.hero;
    const a = this.avatar;
    const st = stats(this.save, this.save.active);
    const def = CHARACTERS[this.save.active];
    this.stateTime += dt;
    this.skillCd = Math.max(0, this.skillCd - dt);
    this.switchCd = Math.max(0, this.switchCd - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    if ((this.comboTimer -= dt) <= 0) this.combo = 0;

    // camera look
    const sens = this.settings.sensitivity * 0.0032;
    this.camYaw -= inp.lookX * sens;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + inp.lookY * sens * 0.7, -0.35, 1.15);
    this.camDist = THREE.MathUtils.clamp(this.camDist + inp.zoom * 0.5, 2, 10);

    if (this.state === "dead") return;

    const m = inp.move();
    const forward = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const dir = forward.multiplyScalar(m.y).addScaledVector(right, m.x);
    if (dir.lengthSq() > 0) dir.normalize();

    const ground = heightAt(this.pos.x, this.pos.z);
    const swimming = this.pos.x < 600 && ground < SEA - 1.1 && this.pos.y <= SEA - 0.9;

    // lock-on
    if (inp.was("lock")) this.lock = this.lock ? null : this.nearest(24);
    if (this.lock && (!this.lock.alive || this.lock.root.position.distanceTo(this.pos) > 34)) this.lock = null;

    for (let i = 1; i <= 4; i++) if (inp.was(`switch${i}` as "switch1")) this.switchTo(this.save.party[i - 1]);
    if (inp.was("element") && this.has("second")) {
      hero.element = hero.element ? 0 : 1;
      const e = this.elementOf(this.save.active);
      this.fx.ring(this.pos, ELEMENTS[e].color, 3);
      this.audio.element(e);
      this.events.toast(`Attuned to ${ELEMENTS[e].name}`);
    }
    if (inp.was("heal")) this.useItem(this.save.inventory.onigiri > 0 ? "onigiri" : "ramen");

    // interaction prompt
    this.prompt = this.interactables.find((i) => Math.hypot(i.x - this.pos.x, i.z - this.pos.z) < i.r && i.label()) ?? null;
    if (inp.was("interact") && this.prompt) this.prompt.use();

    const busy = this.state === "skill" || this.state === "ult" || this.state === "hit";
    const canAct = !busy && !swimming && this.state !== "dodge";

    if (inp.was("ult") && canAct && hero.energy >= 100) this.ultimate();
    else if (inp.was("skill") && canAct && this.skillCd <= 0) this.skill();
    else if (inp.was("dodge") && !swimming && this.state !== "dodge" && this.state !== "ult" && this.stamina >= 18) {
      this.setState("dodge");
      this.stamina -= 18;
      const d = dir.lengthSq() ? dir : new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this.yaw = Math.atan2(d.x, d.z);
      this.vel.copy(d).multiplyScalar(13);
      a.play("roll", { speed: 2.3, restart: true, fade: 0.08, start: 0.1 });
      this.audio.dodge();
    } else if (canAct) {
      if (inp.was("attack")) {
        if (this.state === "attack") this.queued = true;
        else if (!this.grounded) this.beginAttack(COMBO[Math.min(2, this.airHits++ % 3)], 0);
        else if (inp.isHeld("dodge") && m.len > 0.5) this.beginAttack(DASH, 0);
        else { this.beginAttack(COMBO[0], 0); this.comboIndex = 0; }
      }
      if (inp.was("heavy") && this.state !== "charge" && this.state !== "attack" && this.grounded) {
        this.setState("charge");
        a.play("charge", { restart: true, speed: 0.6 });
      }
    }

    if (this.state === "charge") {
      this.faceTarget(8);
      if (Math.random() < dt * 30) this.fx.emit(this.pos.clone().setY(this.pos.y + 1), ELEMENTS[this.elementOf(this.save.active)].color, 2, { speed: 1.5, up: 1.5, gravity: -2 });
      if (inp.up("heavy") || !inp.isHeld("heavy") || this.stateTime > 1.6) {
        this.chargeMult = 1 + Math.min(1.2, this.stateTime) * 0.9;
        this.beginAttack(HEAVY, this.chargeMult);
      }
    }

    const blocking = inp.isHeld("block") && this.grounded && !swimming && (this.state === "free" || this.state === "block") && this.stamina > 0;
    if (blocking && this.state !== "block") { this.setState("block"); a.play("block", { restart: true, speed: 1.4 }); }
    else if (!blocking && this.state === "block") this.setState("free");

    // movement
    let speed = 0;
    const sprinting = (inp.isHeld("dodge") || inp.sprintToggle) && m.len > 0.6 && this.stamina > 0;
    if (this.state === "free") {
      speed = swimming ? 3.5 : (sprinting ? 9.6 : m.len > 0.65 ? 6 : 2.4) * def.speed;
      if (m.len < 0.05) speed = 0;
      else this.yaw = Math.atan2(dir.x, dir.z);
      if (sprinting) this.stamina = Math.max(0, this.stamina - dt * 9);
    } else if (this.state === "block" && m.len > 0.05) speed = 1.8;
    if (this.state !== "dodge" && this.state !== "attack") this.stamina = Math.min(100, this.stamina + dt * (this.state === "block" ? 6 : sprinting ? 0 : 20));
    if (this.lock && (this.state === "block" || this.state === "free" && speed === 0)) this.faceTarget(30);
    if (speed) this.pos.addScaledVector(dir, speed * dt);
    this.pos.addScaledVector(this.vel, dt);
    this.vel.multiplyScalar(Math.exp(-(this.state === "dodge" ? 3 : 9) * dt));

    if (inp.was("jump") && (this.grounded || swimming) && canAct && this.state !== "block") {
      this.vy = 8.6;
      this.grounded = false;
      this.setState("free");
      a.play("jump", { restart: true, speed: 1.6, start: 0.25 });
      this.audio.jump();
    }

    // state exits and hit frames
    if (this.state === "attack") {
      const at = this.attack;
      if (this.hitIndex < at.hits.length && this.stateTime >= at.hits[this.hitIndex]) {
        this.hitIndex++;
        this.meleeHit(at);
      }
      if (this.queued && this.stateTime >= at.chain) {
        this.queued = false;
        if (!this.grounded) this.beginAttack(COMBO[this.airHits++ % 3], 0);
        else { this.comboIndex = (this.comboIndex + 1) % 3; this.beginAttack(COMBO[this.comboIndex], 0); }
      } else if (this.stateTime >= at.end) this.setState("free");
    } else if (this.state === "dodge" && this.stateTime > 0.52) this.setState("free");
    else if (this.state === "hit" && this.stateTime > 0.4) this.setState("free");
    else if (this.state === "skill" && this.stateTime > 0.55) this.setState("free");
    else if (this.state === "ult" && this.stateTime > 1.3) this.setState("free");

    // gravity; air combos float
    const floating = this.state === "attack" && !this.grounded;
    this.vy -= (floating ? 5 : 22) * dt;
    if (floating && this.vy < -1) this.vy = -1;
    this.pos.y += this.vy * dt;
    this.world.collide(this.pos, 0.4);
    const floor = this.pos.x < 600 ? Math.max(heightAt(this.pos.x, this.pos.z), SEA - 1.1) : 0;
    if (this.pos.y <= floor + 0.02 || (this.grounded && this.vy < 0 && this.pos.y - floor < 0.5)) {
      if (!this.grounded && this.vy < -9 && this.state === "free") { this.fx.emit(this.pos, 0xddccaa, 10, { speed: 3, size: 0.2 }); this.setState("free"); }
      this.pos.y = floor;
      this.vy = 0;
      this.grounded = true;
      this.airHits = 0;
    } else this.grounded = false;

    // locomotion animation
    if (this.state === "free") {
      if (this.cinematic > 0 && this.cinematicMax === 3.2) a.play("victory");
      else if (swimming) a.play("swim");
      else if (!this.grounded) { if (this.vy < 1) a.play("fall", { fade: 0.25 }); }
      else if (speed === 0) a.play(this.enemies.list.some((e) => e.alive && e.state !== "patrol") ? "swordIdle" : "idle", { fade: 0.22 });
      else if (speed < 3) a.play("walk", { speed: speed / 1.8 });
      else if (speed < 7.5) a.play("run", { speed: speed / 4.6 });
      else a.play("sprint", { speed: speed / 8 });
    } else if (this.state === "block" && a.current !== "block") a.play("block");
    if (a.weapon) a.weapon.group.visible = !swimming;
    void st;
  }

  private nearest(range: number) {
    let best: Enemy | null = null, score = range;
    const fwd = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    for (const e of this.enemies.list) {
      if (!e.alive || !e.loaded) continue;
      const d = e.root.position.clone().sub(this.pos);
      const dist = d.length();
      if (dist > range) continue;
      const s = dist * (1.6 - Math.max(0, d.normalize().dot(fwd)));
      if (s < score) { score = s; best = e; }
    }
    return best;
  }

  private faceTarget(range: number) {
    const t = this.lock ?? this.nearest(range);
    if (t) this.yaw = Math.atan2(t.root.position.x - this.pos.x, t.root.position.z - this.pos.z);
    return t;
  }

  private beginAttack(at: Attack, charge: number) {
    this.attack = at;
    this.chargeMult = charge || 1;
    this.hitIndex = 0;
    this.queued = false;
    this.setState("attack");
    const t = this.faceTarget(at === DASH ? 10 : 7);
    const gap = t ? t.root.position.distanceTo(this.pos) - t.radius - 1.2 : 1;
    const lunge = gap <= 0 ? 0 : Math.min(at.lunge * 2, gap * 9);
    this.vel.set(Math.sin(this.yaw) * (t ? lunge : at.lunge), 0, Math.cos(this.yaw) * (t ? lunge : at.lunge));
    if (!this.grounded) this.vy = 2.2;
    this.avatar.play(at.anim, { restart: true, speed: at.speed, fade: 0.07 });
    this.avatar.express("angry", at.end);
    this.audio.swing(at === HEAVY || at === DASH);
  }

  private meleeHit(at: Attack) {
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const element = this.elementOf(this.save.active);
    const charged = at === HEAVY && this.chargeMult > 1.6;
    let landed = 0;
    for (const e of this.enemies.list) {
      if (!e.alive || !e.loaded) continue;
      const d = e.root.position.clone().sub(this.pos);
      const flatDist = Math.hypot(d.x, d.z);
      if (flatDist > at.reach + e.radius || Math.abs(d.y) > 3 + e.def.height * 0.4) continue;
      if (flatDist > e.radius + 0.8 && d.setY(0).normalize().dot(fwd) < 0.2) continue;
      // elemental infusion on combo finisher and heavy hits
      const infuse = at === HEAVY || at === COMBO[2] || at === DASH;
      const finisher = e.state === "stagger" && e.boss && e.poise <= 0;
      this.damage(e, at.mult * this.chargeMult * (finisher ? 3 : 1), infuse ? element : null, {
        knock: at.knock, lift: charged || (at === HEAVY && this.hitIndex === at.hits.length) ? at.lift : !this.grounded ? 4 : 0,
      });
      if (finisher) {
        e.poise = e.def.poise;
        this.events.toast("FINISHING STRIKE!");
        this.fx.pillar(e.root.position, ELEMENTS[element].color, 2, 10, 0.8);
        this.slowmo = 0.8;
        this.cinematic = this.cinematicMax = 0.9;
      }
      landed++;
    }
    if (at === COMBO[2] && this.has("combo") && this.hitIndex === 1) {
      const c = this.pos.clone().addScaledVector(fwd, 3.5);
      this.fx.ring(c, ELEMENTS[element].color, 4);
      this.area(c, 3.6, 0.8, element, { knock: 4 });
    }
    if (charged && this.hitIndex === at.hits.length) {
      this.fx.ring(this.pos, ELEMENTS[element].color, 6);
      this.fx.emit(this.pos, ELEMENTS[element].color, 50, { speed: 10, up: 3, size: 0.35 });
      this.audio.element(element);
    }
    if (landed) {
      this.hitstop = at === HEAVY || at === COMBO[2] ? 0.09 : 0.045;
      this.shake = Math.max(this.shake, at === HEAVY ? 0.45 : 0.18);
    }
  }

  private area(center: THREE.Vector3, radius: number, mult: number, element: Element, o: { knock?: number; lift?: number; pull?: number } = {}) {
    let n = 0;
    for (const e of this.enemies.list) {
      if (!e.alive || !e.loaded) continue;
      if (Math.hypot(e.root.position.x - center.x, e.root.position.z - center.z) > radius + e.radius || Math.abs(e.root.position.y - center.y) > 8) continue;
      this.damage(e, mult, element, o, center);
      n++;
    }
    return n;
  }

  private damage(e: Enemy, mult: number, element: Element | null, o: { knock?: number; lift?: number; pull?: number }, source?: THREE.Vector3) {
    const st = stats(this.save, this.save.active);
    const crit = Math.random() < st.crit;
    let m = mult;
    let reaction = "";
    if (e.state === "block" && mult < 1.5 && element === null) {
      m *= 0.2;
      this.audio.parry();
      this.fx.number(e.center, "BLOCK", "#cbd5e1");
    }
    if (element) {
      const prev = e.status;
      const pair = prev && prev !== element ? [prev, element].sort().join("+") : "";
      if (pair === "fire+water") { m *= 1.8; reaction = "VAPORIZE"; }
      else if (pair === "fire+ice") { m *= 1.6; reaction = "MELT"; }
      else if (pair === "fire+lightning") { reaction = "OVERLOAD"; o = { ...o, knock: 14, lift: 5 }; m *= 1.4; this.fx.sphere(e.center, 0xff70c0, 4); }
      else if (pair === "ice+water") { reaction = "FREEZE"; e.frozen = e.boss ? 0.8 : 3; this.fx.sphere(e.center, 0xbff4ff, e.def.height * 0.7, 1); }
      else if (pair === "lightning+water") { reaction = "ELECTRO-CHARGED"; e.dot = 4; m *= 1.3; }
      else if (pair === "dark+light") { reaction = "ECLIPSE"; m *= 2; this.fx.sphere(e.center, 0x7040ff, 3); }
      else if (prev && element === "wind" && prev !== "wind") {
        reaction = "SWIRL";
        for (const other of this.enemies.list) if (other !== e && other.alive && other.root.position.distanceTo(e.root.position) < 6) { other.setStatus(prev, 6); this.applyDamage(other, Math.round(st.atk * 0.6), ELEMENTS[prev].css, false); }
        this.fx.ring(e.root.position, ELEMENTS[prev].color, 6);
      } else if (prev && element === "earth" && prev !== "earth") { reaction = "CRYSTALLIZE"; this.invuln = Math.max(this.invuln, 1.5); m *= 1.3; }

      if (reaction) e.setStatus(null, 0);
      else e.setStatus(element, 7);
      if (element === "fire") e.dot = Math.max(e.dot, 3);
      if (element === "ice") e.slow = 4;
      if (element === "lightning") {
        const other = this.enemies.list.find((x) => x !== e && x.alive && x.loaded && x.root.position.distanceTo(e.root.position) < 7);
        if (other) { this.fx.bolt(e.center, other.center, ELEMENTS.lightning.color); this.applyDamage(other, Math.round(st.atk * 0.45), ELEMENTS.lightning.css, false); }
      }
      if (element === "dark") this.heal(st.maxHp * 0.012);
      if (element === "light") this.heal(st.maxHp * 0.008);
      if (element === "water") this.heal(st.maxHp * 0.006);
    }
    const defense = element === "light" ? 1 : 0.95;
    const amount = Math.max(1, Math.round(st.atk * m * defense * (crit ? 1.75 : 1) * (0.92 + Math.random() * 0.16)));
    const from = source ?? this.pos;
    const push = e.root.position.clone().sub(from).setY(0).normalize();
    const weight = e.def.role === "boss" ? 0.08 : e.boss || e.def.role === "heavy" ? 0.35 : 1;
    if (o.pull) e.vel.addScaledVector(push, -o.pull * weight);
    else e.vel.addScaledVector(push, (o.knock ?? 0) * 1.6 * weight);
    if (o.lift && weight === 1) { e.vy = o.lift; e.lift = Math.max(e.lift, 0.05); }
    else if (!this.grounded && weight === 1) { e.vy = 3; e.lift = Math.max(e.lift, 0.05); }
    e.poise -= amount * (element === "earth" ? 0.9 : 0.35);
    if (e.state === "patrol") e.state = "chase";
    this.fx.emit(e.center, element ? ELEMENTS[element].color : 0xfff2c0, crit ? 18 : 9, { speed: 7, life: 0.35, size: 0.2 });
    this.audio.hit(crit);
    this.applyDamage(e, amount, crit ? "#ffd23a" : element ? ELEMENTS[element].css : "#ffffff", crit);
    if (reaction) this.fx.number(e.center.add(new THREE.Vector3(0, 0.6, 0)), reaction, "#ff9ad5", true);
    if (e.alive) {
      if (e.poise <= 0 && e.state !== "stagger") { e.stagger(e.boss ? 3 : 1.6); if (e.boss) this.events.toast("Stagger! Strike now for a finisher"); else e.poise = e.def.poise; }
      else if (!e.boss && e.def.role !== "heavy" && e.state !== "block") e.stagger(0.35);
    }
    this.hero.energy = Math.min(100, this.hero.energy + 2.6 * st.energyRate);
    this.combo++;
    this.comboTimer = 3;
  }

  private applyDamage(e: Enemy, amount: number, color: string, big: boolean) {
    if (!e.alive) return;
    e.hp -= amount;
    this.fx.number(e.center, String(amount), color, big);
    if (e.hp <= 0) this.kill(e);
  }

  private kill(e: Enemy) {
    e.die();
    if (this.lock === e) this.lock = null;
    const def = ENEMIES[e.kind];
    const mult = 1 + (e.level - 1) * 0.15;
    this.gain(Math.round(def.xp * mult), Math.round(def.gold * mult));
    const drop = (id: string) => {
      this.save.inventory[id] = (this.save.inventory[id] ?? 0) + 1;
      this.events.toast(`Loot: ${ITEMS[id].name} (${ITEMS[id].rarity})`);
      this.orb(e.center, ITEMS[id].rarity === "legendary" ? 0xfbbf24 : ITEMS[id].rarity === "epic" ? 0xc084fc : 0x60a5fa);
    };
    this.orb(e.center, 0xffe060);
    if (Math.random() < 0.18) drop("onigiri");
    if (Math.random() < 0.14 || e.boss) drop("essence");
    if (e.kind === "warlord") { drop("magatama"); drop("storm"); }
    if (e.kind === "oni") { drop("mirror"); drop("essence"); }
    if (e.kind === "dragon" && !this.save.inventory.dragon) drop("dragon");
    if (e.boss) {
      this.save.chests.includes(`boss:${e.kind}`) || this.save.chests.push(`boss:${e.kind}`);
      this.slowmo = 1.4;
      this.events.toast(`${def.name} has been vanquished!`);
      this.cinematic = this.cinematicMax = 3.2;
      this.avatar.express("happy", 4);
    }
    const q = QUESTS[this.save.quest];
    if (q?.id === "forest" && e.home.x < -60 && e.home.x > -250 && e.home.z > -50) this.progressQuest(1);
    this.checkBossQuests();
  }

  private checkBossQuests() {
    const need: Record<string, EnemyKind> = { temple: "warlord", dungeon: "oni", dragon: "dragon" };
    const q = QUESTS[this.save.quest];
    if (q && need[q.id] && this.save.chests.includes(`boss:${need[q.id]}`)) this.progressQuest(q.goal);
  }

  private orb(pos: THREE.Vector3, color: number) {
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color }));
    mesh.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 2, 0.6, (Math.random() - 0.5) * 2));
    this.scene.add(mesh);
    this.orbs.push({ mesh, t: 0 });
  }

  private gain(xp: number, gold: number) {
    const s = this.save;
    s.xp += xp;
    s.gold += gold;
    this.fx.number(this.pos.clone().setY(this.pos.y + 2.2), `+${xp} XP  +${gold}g`, "#a5f3fc");
    while (s.xp >= xpForLevel(s.level)) {
      s.xp -= xpForLevel(s.level);
      s.level++;
      s.sp += 1;
      this.healParty();
      this.audio.level();
      this.fx.pillar(this.pos, 0x80e0ff, 1.5, 9, 1);
      this.events.toast(`Level up! Party is now level ${s.level} (+1 skill point)`);
    }
  }

  private progressQuest(n: number) {
    const q = QUESTS[this.save.quest];
    if (!q) return;
    this.save.questProgress += n;
    if (this.save.questProgress < q.goal) return;
    this.save.quest++;
    this.save.questProgress = 0;
    this.gain(q.xp, q.gold);
    if (q.item) this.save.inventory[q.item] = (this.save.inventory[q.item] ?? 0) + 1;
    this.events.toast(`Quest complete: ${q.title}${q.item ? ` — received ${ITEMS[q.item].name}` : ""}`);
    this.audio.level();
    if (q.unlock) void this.unlock(q.unlock);
    if (!QUESTS[this.save.quest]) this.events.toast("Story complete! The world remains open to explore.");
    this.autosave();
    this.checkBossQuests();
  }

  private async unlock(id: CharId) {
    if (this.save.party.includes(id)) return;
    this.save.party.push(id);
    this.save.heroes[id].hp = stats(this.save, id).maxHp;
    const npc = this.npcs.get(id);
    if (npc) { this.npcs.delete(id); npc.dispose(); }
    await this.loadHero(id);
    this.events.toast(`${CHARACTERS[id].name} joined your party! Press ${this.save.party.length} to switch`);
  }

  private hurt(amount: number, from: THREE.Vector3, attacker: Enemy | null, knock: number) {
    if (this.state === "dead" || this.invuln > 0 || this.cinematic > 0 && this.cinematicMax !== 0.9) return;
    if (this.state === "dodge" && this.stateTime < 0.38) {
      if (this.stateTime < 0.22 && this.slowmo <= 0) { this.slowmo = 1.2; this.fx.number(this.pos.clone().setY(this.pos.y + 2), "PERFECT DODGE", "#7dd3fc", true); this.hero.energy = Math.min(100, this.hero.energy + 12); }
      return;
    }
    const st = stats(this.save, this.save.active);
    let dmg = Math.max(1, Math.round((amount * 100) / (100 + st.def * 2)));
    const away = this.pos.clone().sub(from).setY(0).normalize();
    if (this.state === "block") {
      if (this.stateTime < (this.has("guard") ? 0.34 : 0.22)) {
        this.audio.parry();
        this.fx.ring(this.pos, 0xfff0a0, 3.5);
        this.fx.number(this.pos.clone().setY(this.pos.y + 2), "PARRY!", "#fde047", true);
        this.hitstop = 0.14;
        this.hero.energy = Math.min(100, this.hero.energy + 16);
        this.invuln = 0.4;
        if (attacker) { attacker.poise -= attacker.def.poise * 0.35; attacker.stagger(attacker.boss ? 1 : 2); }
        return;
      }
      this.stamina = Math.max(0, this.stamina - 16);
      dmg = Math.round(dmg * 0.2);
      knock *= 0.3;
      this.audio.hit();
    } else {
      this.audio.hurt();
      if (this.state !== "ult" && (knock >= 4 || this.state === "free")) {
        this.setState("hit");
        this.avatar.play(knock >= 7 ? "knock" : "hit", { restart: true, speed: knock >= 7 ? 1.6 : 1, fade: 0.06 });
      }
      this.avatar.express("sad", 1);
    }
    this.vel.addScaledVector(away, knock * 1.4);
    this.hero.hp -= dmg;
    this.invuln = 0.35;
    this.combo = 0;
    if (this.settings.shake) this.shake = Math.max(this.shake, 0.35);
    this.fx.number(this.pos.clone().setY(this.pos.y + 1.8), `-${dmg}`, "#ff5a6a");
    if (this.hero.hp <= 0) this.fall();
  }

  private fall() {
    this.hero.hp = 0;
    this.setState("dead");
    this.avatar.play("death", { restart: true });
    this.pending.push({ t: 1.6, fn: () => {
      const next = this.save.party.find((id) => this.save.heroes[id].hp > 0 && this.avatars.has(id));
      this.setState("free");
      if (next) { this.switchCd = 0; this.switchTo(next); this.invuln = 2; }
      else {
        this.healParty();
        this.lock = null;
        this.teleport(0, 40);
        for (const e of this.enemies.list) if (e.alive) { e.root.position.copy(e.home); e.state = "patrol"; e.hp = e.maxHp; e.phase = 1; }
        this.events.toast("The party fell… and awoke at the village shrine.");
        this.avatar.play("idle", { restart: true });
      }
    } });
  }

  private heal(amount: number) {
    this.hero.hp = Math.min(stats(this.save, this.save.active).maxHp, this.hero.hp + amount);
  }
  private healParty() {
    for (const id of this.save.party) this.save.heroes[id].hp = stats(this.save, id).maxHp;
    this.stamina = 100;
  }

  switchTo(id: CharId | undefined) {
    if (!id || id === this.save.active || !this.avatars.has(id) || this.switchCd > 0 || this.save.heroes[id].hp <= 0) return;
    const old = this.avatar;
    old.root.visible = false;
    this.save.active = id;
    const next = this.avatar;
    next.root.visible = true;
    next.root.position.copy(this.pos);
    next.root.rotation.y = this.yaw;
    next.current = "";
    next.play("idle", { fade: 0 });
    this.setState("free");
    this.switchCd = 1;
    this.skillCd = Math.min(this.skillCd, 1);
    const e = this.elementOf(id);
    this.fx.ring(this.pos, ELEMENTS[e].color, 4);
    this.fx.emit(this.pos.clone().setY(this.pos.y + 1), ELEMENTS[e].color, 30, { speed: 6 });
    this.audio.element(e);
    this.area(this.pos, 3, 0.8, e, { knock: 5 });
  }

  private skill() {
    const e = this.elementOf(this.save.active);
    const info = ELEMENTS[e];
    this.setState("skill");
    this.faceTarget(14);
    this.avatar.play("cast", { restart: true, speed: 1.1 });
    this.avatar.express("angry", 0.8);
    this.skillCd = 7 * (this.has("skill") ? 0.8 : 1);
    this.invuln = 0.4;
    const boost = this.has("skill") ? 1.3 : 1;
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const target = this.lock ?? this.nearest(14);
    const spot = target ? target.root.position.clone() : this.pos.clone().addScaledVector(fwd, 6);
    const later = (t: number, fn: () => void) => this.pending.push({ t, fn });
    this.fx.number(this.pos.clone().setY(this.pos.y + 2.3), info.skill, info.css, true);
    this.audio.element(e);
    later(0.18, () => {
      if (e === "fire") { this.fx.sphere(spot, info.color, 5); this.fx.emit(spot, info.color, 80, { speed: 10, up: 4, size: 0.5 }); this.area(spot, 5, 2.6 * boost, e, { knock: 8, lift: 5 }); }
      else if (e === "water") { this.fx.ring(this.pos, info.color, 8, 0.7); this.fx.emit(this.pos, info.color, 70, { speed: 9, up: 3, size: 0.35 }); this.area(this.pos, 7.5, 2 * boost, e, { knock: 9 }); this.heal(stats(this.save, this.save.active).maxHp * 0.18); }
      else if (e === "ice") for (let i = 1; i <= 5; i++) later(i * 0.07, () => { const p = this.pos.clone().addScaledVector(fwd, i * 2.2); p.y = heightAt(p.x, p.z); this.fx.spikes(p, info.color); this.fx.emit(p, info.color, 12, { speed: 4 }); this.area(p, 2.2, 0.9 * boost, e, { knock: 2 }); });
      else if (e === "lightning") {
        const from = this.pos.clone();
        for (let i = 0; i < 8; i++) { this.pos.addScaledVector(fwd, 1); this.world.collide(this.pos, 0.4); this.pos.y = Math.max(this.pos.y, heightAt(this.pos.x, this.pos.z)); }
        for (let i = 0; i < 3; i++) this.fx.bolt(from.clone().setY(from.y + 1), this.pos.clone().setY(this.pos.y + 1), info.color, 0.35);
        for (let i = 0; i <= 4; i++) this.area(from.clone().lerp(this.pos, i / 4), 2.2, 0.8 * boost, e, { knock: 2 });
        this.invuln = 0.5;
      } else if (e === "wind") for (let i = 0; i < 5; i++) later(i * 0.22, () => { this.fx.ring(spot, info.color, 5, 0.3); this.fx.pillar(spot, info.color, 1.8, 7, 0.3); this.fx.emit(spot, info.color, 20, { speed: 5, up: 6, gravity: -2 }); this.area(spot, 6, 0.55 * boost, e, { pull: 6, lift: i === 4 ? 9 : 2 }); });
      else if (e === "earth") for (let i = 0; i < 3; i++) later(i * 0.14, () => { const r = 2.5 + i * 2.2; for (let k = 0; k < 6 + i * 3; k++) { const a = (k / (6 + i * 3)) * Math.PI * 2; this.fx.spikes(this.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)), info.color); } this.area(this.pos, r + 1, 0.9 * boost, e, { lift: 5 }); this.shake = 0.5; this.invuln = 2.5; });
      else if (e === "light") { for (let i = 1; i <= 7; i++) { const p = this.pos.clone().addScaledVector(fwd, i * 2); this.fx.pillar(p, info.color, 1.2, 6, 0.5); this.area(p, 2, 0.62 * boost, e, { knock: 2 }); } this.heal(stats(this.save, this.save.active).maxHp * 0.08); }
      else { for (let i = 0; i < 4; i++) later(i * 0.25, () => { this.fx.sphere(spot.clone().setY(spot.y + 1.5), info.color, 3.5 - i * 0.4, 0.4); this.fx.emit(spot, info.color, 20, { speed: 3, gravity: -4 }); this.area(spot, 4.5, 0.7 * boost, e, { pull: 5 }); }); }
      this.shake = Math.max(this.shake, 0.3);
    });
  }

  private ultimate() {
    const e = this.elementOf(this.save.active);
    const info = ELEMENTS[e];
    this.hero.energy = 0;
    this.setState("ult");
    this.faceTarget(20);
    this.avatar.play("ult", { restart: true });
    this.avatar.express("angry", 2);
    this.invuln = 3;
    this.slowmo = 2.2;
    this.cinematic = this.cinematicMax = 1.1;
    this.events.toast(`✦ ${info.ult} ✦`);
    this.audio.element(e, true);
    this.fx.pillar(this.pos, info.color, 0.55, 12, 0.7);
    this.fx.ring(this.pos, info.color, 5, 0.8);
    this.fx.emit(this.pos.clone().setY(this.pos.y + 1), info.color, 60, { speed: 3, up: 4, gravity: -3 });
    const boost = this.has("ult") ? 1.35 : 1;
    const target = this.lock ?? this.nearest(20);
    const center = target ? target.root.position.clone() : this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw) * 7, 0, Math.cos(this.yaw) * 7));
    for (let i = 0; i < 9; i++) {
      const p = center.clone().add(i === 0 ? new THREE.Vector3() : new THREE.Vector3((Math.random() - 0.5) * 12, 0, (Math.random() - 0.5) * 12));
      p.y = Math.max(heightAt(p.x, p.z), center.y - 1);
      const impact = () => {
        this.fx.ring(p, info.color, 6);
        this.fx.emit(p, info.color, 30, { speed: 9, up: 4, size: 0.45 });
        if (e === "lightning" || e === "light") { this.fx.bolt(p.clone().setY(p.y + 18), p, info.color, 0.4); this.fx.pillar(p, info.color, e === "light" ? 2.5 : 1, 18); }
        else if (e === "ice" || e === "earth") this.fx.spikes(p, info.color, 1.2);
        else if (e === "wind" || e === "water") this.fx.pillar(p, info.color, 2.2, 9, 0.8);
        else this.fx.sphere(p, info.color, 4);
        this.area(i === 0 ? center : p, i === 0 ? 9 : 4, (i === 0 ? 3 : 0.9) * boost, e, { knock: e === "dark" || e === "wind" || e === "water" ? 0 : 5, pull: e === "dark" || e === "wind" || e === "water" ? 7 : 0, lift: e === "earth" || e === "wind" ? 7 : 0 });
        if (e === "light" || e === "water") this.heal(stats(this.save, this.save.active).maxHp * 0.04);
        this.audio.element(e);
        this.shake = 0.6;
      };
      this.pending.push({ t: 0.65 + i * 0.14, fn: () => (e === "fire" || e === "earth" ? this.fx.meteor(p, info.color, 0, impact) : impact()) });
    }
  }

  private updateCamera(dt: number) {
    const head = this.pos.clone().add(new THREE.Vector3(0, 1.35, 0));
    if (this.lock) {
      const t = this.lock.center;
      const want = Math.atan2(this.pos.x - t.x, this.pos.z - t.z);
      let d = want - this.camYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.camYaw += d * Math.min(1, dt * 6);
      head.lerp(t, 0.18);
    }
    let yaw = this.camYaw, pitch = this.camPitch, dist = this.camDist;
    if (this.lock?.boss) dist += this.lock.def.height * 0.6;
    if (this.cinematic > 0) {
      const k = this.cinematic / this.cinematicMax;
      const w = Math.sin(Math.min(1, k) * Math.PI * 0.5);
      if (this.cinematicMax === 1.1) { yaw = this.yaw + Math.PI * 0.12 + (1 - k) * 1.2 - 0.6; dist = 3.8; pitch = 0.08; }
      else { yaw += w * 2.4; dist += w * (this.cinematicMax > 2 ? 4 : -1.8); pitch += w * 0.18; }
    }
    const offset = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const target = head.clone().addScaledVector(offset, dist);
    const min = (this.pos.x < 600 ? Math.max(heightAt(target.x, target.z), SEA) : 0) + 0.35;
    if (target.y < min) target.y = min;
    if (this.pos.x > 600) {
      target.x = THREE.MathUtils.clamp(target.x, DUNGEON.x - 34.5, DUNGEON.x + 34.5);
      target.z = THREE.MathUtils.clamp(target.z, DUNGEON.z - 34.5, DUNGEON.z + 34.5);
    }
    this.camera.position.lerp(target, Math.min(1, dt * (this.cinematic > 0 ? 6 : 18)));
    if (this.camera.position.distanceTo(target) > 30) this.camera.position.copy(target);
    if (this.shake > 0 && this.settings.shake) this.camera.position.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(this.shake * 0.25));
    this.camera.lookAt(head);
  }

  private pushHud() {
    const s = this.save;
    const h = this.hero;
    const st = stats(s, s.active);
    const q = QUESTS[s.quest];
    const boss = this.enemies.list.find((e) => e.boss && e.alive && e.state !== "patrol" && e.root.position.distanceTo(this.pos) < 45);
    const t = this.lock ?? null;
    const zone = ZONES.find((z) => Math.hypot(this.pos.x - z.x, this.pos.z - z.z) < z.r)?.name ?? "Wilderness";
    const info = this.renderer.info;
    const hour = Math.floor(this.world.time), min = Math.floor((this.world.time % 1) * 60);
    const inDungeon = this.pos.x > 600;
    let marker = q?.marker ?? null;
    if (q?.id === "dungeon" && inDungeon) marker = [DUNGEON.x, DUNGEON.z - 24];
    this.events.hud({
      name: CHARACTERS[s.active].name, id: s.active, hp: Math.ceil(h.hp), maxHp: st.maxHp, stamina: this.stamina, energy: h.energy,
      level: s.level, xp: s.xp, xpNext: xpForLevel(s.level), gold: s.gold, sp: s.sp,
      element: this.elementOf(s.active), skillCd: this.skillCd, skillMax: 7,
      party: s.party.map((id) => ({ id, hp: s.heroes[id].hp, max: stats(s, id).maxHp })),
      quest: q ? { title: q.title, text: q.text, progress: q.goal > 1 ? `${s.questProgress}/${q.goal}` : "", dist: marker ? Math.round(Math.hypot(marker[0] - this.pos.x, marker[1] - this.pos.z)) : 0 } : null,
      boss: boss ? { name: boss.def.name, hp: boss.hp, max: boss.maxHp, phase: boss.phase } : null,
      target: t && t !== boss ? { name: t.def.name, hp: t.hp, max: t.maxHp, status: t.status } : null,
      prompt: this.prompt?.label() ?? "", zone, combo: this.combo,
      clock: `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
      weather: this.world.weather, dead: this.state === "dead",
      fps: Math.round(this.fps), frameMs: 1000 / Math.max(1, this.fps), cpuMs: this.cpuMs, gpuMs: this.gpuMs,
      drawCalls: info.render.calls, tris: info.render.triangles, scale: this.scale, textures: info.memory.textures, geometries: info.memory.geometries,
      map: { x: this.pos.x, z: this.pos.z, yaw: this.camYaw, marker, enemies: this.enemies.list.filter((e) => e.alive && e.loaded && e.root.position.distanceTo(this.pos) < 55).map((e) => [e.root.position.x, e.root.position.z, e.boss]) },
    });
  }

  // ------------------------------------------------------------------ menu actions
  teleport(x: number, z: number) {
    this.pos.set(x, x > 600 ? 0 : heightAt(x, z), z);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.lock = null;
    this.camYaw = 0;
    this.world.reset();
    for (let i = 0; i < 3; i++) this.world.stream(x, z, 5);
    this.camera.position.set(x, this.pos.y + 3, z + 5);
  }

  openChest(id: string) {
    if (this.save.chests.includes(id)) return;
    this.save.chests.push(id);
    this.chests.get(id)!.getObjectByName("lid")!.position.set(0, 0.95, -0.4);
    const loot: Record<string, string> = { c_pagoda: "charm", c_forest: "magatama", c_falls: "fox", c_beach: "sakura", c_city: "ramen", c_peak: "storm", c_temple: "essence", c_dungeon: "mirror" };
    const item = loot[id];
    this.save.inventory[item] = (this.save.inventory[item] ?? 0) + 1;
    this.save.inventory.essence = (this.save.inventory.essence ?? 0) + 1;
    const p = this.chests.get(id)!.position;
    this.fx.pillar(p, 0xffd060, 0.8, 6, 1);
    this.orb(p.clone().setY(p.y + 1), 0xfbbf24);
    this.events.toast(`Treasure! ${ITEMS[item].name} and Spirit Essence`);
    this.gain(60, 90);
    this.autosave();
  }

  useItem(id: string) {
    const item = ITEMS[id];
    if (!item?.heal || !(this.save.inventory[id] > 0)) return;
    this.save.inventory[id]--;
    if (id === "ramen") this.healParty();
    else this.heal(stats(this.save, this.save.active).maxHp * item.heal);
    this.fx.emit(this.pos.clone().setY(this.pos.y + 1), 0x70ff90, 25, { speed: 2, up: 2, gravity: -2 });
    this.audio.pickup();
    this.pushHud();
  }

  equip(hero: CharId, item: string, on: boolean) {
    const def = ITEMS[item];
    if (def.type !== "weapon" && def.type !== "accessory") return;
    const slot = def.type;
    const h = this.save.heroes[hero];
    if (on) {
      const owned = this.save.inventory[item] ?? 0;
      const used = Object.entries(this.save.heroes).filter(([id, x]) => id !== hero && x[slot] === item);
      if (used.length >= owned) for (const [, x] of used) x[slot] = null;
      h[slot] = item;
    } else h[slot] = null;
    h.hp = Math.min(h.hp, stats(this.save, hero).maxHp);
    this.autosave();
  }

  buy(item: string) {
    const price = ITEMS[item].price ?? 0;
    if (this.save.gold < price) return this.events.toast("Not enough gold");
    this.save.gold -= price;
    this.save.inventory[item] = (this.save.inventory[item] ?? 0) + 1;
    this.audio.pickup();
    this.autosave();
  }

  upgrade(hero: CharId) {
    const h = this.save.heroes[hero];
    const cost = 150 * (h.upgrades + 1), ess = 1 + Math.floor(h.upgrades / 2);
    if (this.save.gold < cost || (this.save.inventory.essence ?? 0) < ess) return this.events.toast("Need more gold or Spirit Essence");
    this.save.gold -= cost;
    this.save.inventory.essence -= ess;
    h.upgrades++;
    h.hp = stats(this.save, hero).maxHp;
    this.audio.level();
    this.autosave();
  }

  learn(hero: CharId, node: string) {
    const n = SKILL_NODES.find((x) => x.id === node)!;
    const h = this.save.heroes[hero];
    if (h.skills.includes(node) || this.save.sp < n.cost || (n.req && !h.skills.includes(n.req))) return;
    this.save.sp -= n.cost;
    h.skills.push(node);
    this.audio.level();
    this.autosave();
  }

  autosave() {
    this.saveTimer = 20;
    if (!this.world) return;
    this.save.pos = this.pos.x > 600 ? [DUNGEON.entrance.x + 2, DUNGEON.entrance.z + 4] : [this.pos.x, this.pos.z];
    this.save.time = this.world.time;
    this.save.savedAt = Date.now();
    this.events.save(this.save);
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.input.enabled = !p;
    this.input.reset();
    if (p && document.pointerLockElement) document.exitPointerLock();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resizeHandler);
    this.input.dispose();
    this.fx.clear();
    this.enemies?.clear();
    this.world?.dispose();
    for (const a of [...this.avatars.values(), ...this.npcs.values()]) a.dispose();
    this.composer?.dispose();
    this.assets.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}
