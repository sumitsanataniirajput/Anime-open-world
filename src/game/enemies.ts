// Enemy and boss AI: patrol, detect, chase, attack, dodge, block, retreat, abilities, phases.
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { ENEMIES, ELEMENTS, type Element, type EnemyDef, type EnemyKind } from "./data";
import { ARENA, DUNGEON, TEMPLE, heightAt, type World } from "./world";
import type { Effects } from "./fx";
import type { Assets } from "./assets";
import type { GameAudio } from "./audio";

export const CAMPS: { kind: EnemyKind; x: number; z: number; level: number }[] = [
  ...([["orc", -74, 20], ["orc", -86, 4], ["ninja", -108, 30], ["orc", -122, 2], ["cactus", -134, 26], ["ninja", -142, -4], ["yeti", -168, 26], ["cactus", -120, 52], ["wizard", -160, -16], ["orc", -96, 44]] as const).map(([kind, x, z]) => ({ kind, x, z, level: 1 })),
  { kind: "ninja", x: -84, z: -62, level: 2 }, { kind: "wizard", x: -100, z: -90, level: 2 },
  { kind: "warlord", x: TEMPLE.x, z: TEMPLE.z + 4, level: 3 }, { kind: "cactus", x: TEMPLE.x + 14, z: TEMPLE.z + 10, level: 3 },
  { kind: "orc", x: 14, z: -92, level: 2 }, { kind: "yeti", x: 36, z: -126, level: 3 }, { kind: "cactus", x: 20, z: -140, level: 3 },
  { kind: "orc", x: 8, z: 100, level: 2 }, { kind: "ninja", x: -16, z: 118, level: 2 }, { kind: "cactus", x: 30, z: 148, level: 2 },
  { kind: "ninja", x: 116, z: -15, level: 3 }, { kind: "wizard", x: 205, z: -15, level: 3 }, { kind: "orc", x: 225, z: -15, level: 3 },
  { kind: "ninja", x: DUNGEON.x - 12, z: DUNGEON.z + 8, level: 4 }, { kind: "orc", x: DUNGEON.x + 12, z: DUNGEON.z + 8, level: 4 },
  { kind: "wizard", x: DUNGEON.x, z: DUNGEON.z - 2, level: 4 }, { kind: "oni", x: DUNGEON.x, z: DUNGEON.z - 24, level: 5 },
  { kind: "dragon", x: ARENA.x + 6, z: ARENA.z + 6, level: 6 },
];

export interface EnemyHost {
  playerPos: THREE.Vector3;
  playerAttacking: boolean;
  hurtPlayer: (amount: number, from: THREE.Vector3, attacker: Enemy | null, knock: number) => void;
  world: World; fx: Effects; audio: GameAudio; assets: Assets;
  scene: THREE.Scene;
}

interface Projectile { mesh: THREE.Mesh; vel: THREE.Vector3; dmg: number; life: number; color: number }
interface Hazard { pos: THREE.Vector3; r: number; t: number; dmg: number; color: number }

export class Enemy {
  root = new THREE.Group();
  mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private currentAnim = "";
  def: EnemyDef;
  hp: number; maxHp: number; poise: number;
  state: "patrol" | "chase" | "windup" | "recover" | "retreat" | "dodge" | "block" | "stagger" | "dead" = "patrol";
  timer = 0; cooldown = 1; phase = 1; ai = 0; deadFor = 0;
  dot = 0; dotTick = 0; slow = 0; frozen = 0; status: Element | null = null; statusTime = 0;
  vel = new THREE.Vector3();
  lift = 0; vy = 0; yaw = Math.random() * 6;
  private target = new THREE.Vector3();
  private pattern = 0;
  private marker: THREE.Mesh;
  loaded = false;

  constructor(public kind: EnemyKind, public home: THREE.Vector3, public level: number) {
    this.def = ENEMIES[kind];
    const mult = 1 + (level - 1) * 0.22;
    this.hp = this.maxHp = Math.round(this.def.hp * mult);
    this.poise = this.def.poise;
    this.root.position.copy(home);
    this.target.copy(home);
    this.marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), new THREE.MeshBasicMaterial());
    this.marker.position.y = this.def.height + 0.55;
    this.marker.visible = false;
    this.root.add(this.marker);
  }

  get boss() { return this.def.role === "boss" || this.def.role === "miniboss" || this.def.role === "elite"; }
  get alive() { return this.state !== "dead"; }
  get center() { return this.root.position.clone().add(new THREE.Vector3(0, this.def.height * 0.55, 0)); }
  get radius() { return Math.max(0.5, this.def.height * 0.25); }

  async load(assets: Assets) {
    const g = await assets.monster(this.def.model);
    const model = cloneSkinned(g.scene);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const h = box.max.y - box.min.y || 1;
    const s = this.def.height / h;
    model.scale.multiplyScalar(s);
    model.position.y = -box.min.y * s + (this.kind === "dragon" ? 0.8 : 0);
    model.traverse((o) => { o.frustumCulled = false; });
    this.root.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of g.animations) this.actions.set(clip.name.split("|").pop()!, this.mixer.clipAction(clip));
    this.loaded = true;
    this.anim("Idle");
  }

  anim(kind: "Idle" | "Walk" | "Run" | "Attack" | "Hit" | "Death", restart = false) {
    const names = { Idle: ["Idle", "Flying_Idle"], Walk: ["Walk", "Flying_Idle"], Run: ["Run", "Fast_Flying", "Walk"], Attack: ["Punch", "Weapon", "Bite_Front", "Headbutt"], Hit: ["HitReact", "HitRecieve"], Death: ["Death"] }[kind];
    if (kind === "Attack" && this.pattern % 2) names.reverse();
    const name = names.find((n) => this.actions.has(n));
    if (!name || (this.currentAnim === name && !restart)) return;
    const next = this.actions.get(name)!;
    const once = kind === "Attack" || kind === "Hit" || kind === "Death";
    next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = true;
    const prev = this.actions.get(this.currentAnim);
    next.play();
    if (prev && prev !== next) prev.crossFadeTo(next, 0.15, false);
    this.currentAnim = name;
  }

  setStatus(e: Element | null, time: number) {
    this.status = e;
    this.statusTime = time;
    this.marker.visible = !!e;
    if (e) (this.marker.material as THREE.MeshBasicMaterial).color.set(ELEMENTS[e].color);
  }

  stagger(seconds: number) {
    if (!this.alive) return;
    this.state = "stagger";
    this.timer = seconds;
    this.anim("Hit", true);
  }

  die() {
    this.state = "dead";
    this.deadFor = 0;
    this.hp = 0;
    this.setStatus(null, 0);
    this.anim("Death", true);
  }

  respawn() {
    this.hp = this.maxHp;
    this.poise = this.def.poise;
    this.phase = 1;
    this.state = "patrol";
    this.root.position.copy(this.home);
    this.root.visible = true;
    this.dot = this.slow = this.frozen = this.lift = this.vy = 0;
    this.anim("Idle", true);
  }

  update(dt: number, m: EnemyManager) {
    const host = m.host;
    const pos = this.root.position;
    const toPlayer = host.playerPos.clone().sub(pos);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    // distance-based update rate
    this.ai += dt;
    this.mixer?.update(this.frozen > 0 ? 0 : dist > 45 ? (this.ai > 0.05 ? this.ai : 0) : dt * (this.slow > 0 ? 0.6 : 1));
    if (this.ai > 0.05) this.ai = 0;
    if (this.state === "dead") {
      this.deadFor += dt;
      if (this.deadFor > 2.2) this.root.visible = false;
      return;
    }
    if (this.statusTime > 0 && (this.statusTime -= dt) <= 0) this.setStatus(null, 0);
    this.marker.rotation.y += dt * 3;
    pos.addScaledVector(this.vel, dt);
    this.vel.multiplyScalar(Math.exp(-6 * dt));
    this.vy -= 18 * dt;
    this.lift = Math.max(0, this.lift + this.vy * dt);
    if (this.lift === 0) this.vy = 0;
    if (this.slow > 0) this.slow -= dt;
    if (this.frozen > 0) { this.frozen -= dt; pos.y = heightAt(pos.x, pos.z) + this.lift; return; }
    const speed = this.def.speed * (this.slow > 0 ? 0.5 : 1) * (1 + (this.phase - 1) * 0.18);
    this.cooldown -= dt;
    this.timer -= dt;
    const role = this.def.role;
    const range = this.def.range;
    const move = (dir: THREE.Vector3, s: number) => { pos.addScaledVector(dir, s * dt); this.yaw = Math.atan2(dir.x, dir.z); };
    const leash = pos.distanceTo(this.home) > (this.boss ? 34 : 45);
    const detect = role === "boss" ? 30 : role === "ranged" || role === "magic" ? 24 : 17;

    if (this.boss) {
      const ratio = this.hp / this.maxHp;
      const phase = ratio < 0.33 ? 3 : ratio < 0.66 ? 2 : 1;
      if (phase > this.phase && role !== "elite") {
        this.phase = phase;
        host.fx.ring(pos, 0xff3060, 12, 0.9);
        host.fx.sphere(this.center, 0xff3060, this.def.height, 0.9);
        host.audio.roar();
        m.toast(`${this.def.name} enters phase ${phase}!`);
        if (role === "boss") m.summon(phase === 2 ? "cactus" : "ninja", pos, this.level - 2);
        this.stagger(1.2);
      }
    }

    if (this.state === "patrol") {
      if (dist < detect && Math.abs(host.playerPos.y - pos.y) < 8) { this.state = "chase"; if (role === "boss") { host.audio.roar(); m.toast("The Calamity Dragon awakens!"); } }
      else {
        const d = this.target.clone().sub(pos);
        d.y = 0;
        if (d.length() < 0.5 || this.timer < 0) {
          this.target.set(this.home.x + (Math.random() - 0.5) * 9, 0, this.home.z + (Math.random() - 0.5) * 9);
          this.timer = 3 + Math.random() * 4;
          this.anim("Idle");
        } else if (this.timer < 3) { move(d.normalize(), speed * 0.35); this.anim("Walk"); }
        if (this.hp < this.maxHp && dist > 30) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * dt * 0.2);
      }
    } else if (this.state === "chase") {
      const dir = toPlayer.clone().normalize();
      this.yaw = Math.atan2(dir.x, dir.z);
      if (leash || dist > 40) { this.state = "patrol"; this.target.copy(this.home); this.timer = 2.9; this.hp = this.maxHp; this.phase = 1; return; }
      const ranged = role === "ranged" || role === "magic";
      if (ranged && dist < 5) { this.state = "retreat"; this.timer = 0.9; }
      else if (host.playerAttacking && dist < 4 && this.cooldown < 1 && Math.random() < (role === "fast" ? 1.8 : role === "elite" || role === "miniboss" ? 0.8 : 0.15) * dt) {
        if (role === "fast") {
          this.state = "dodge"; this.timer = 0.3;
          this.vel.set(-dir.z, 0, dir.x).multiplyScalar(Math.random() > 0.5 ? 16 : -16);
        } else { this.state = "block"; this.timer = 0.9; }
      } else if (dist > range) { move(dir, speed); this.anim("Run"); }
      else if (this.cooldown <= 0) {
        this.state = "windup";
        this.pattern++;
        this.timer = role === "fast" ? 0.35 : role === "heavy" ? 0.9 : role === "boss" ? 0.95 : 0.6;
        this.anim("Attack", true);
        this.beginAttack(m);
      } else this.anim("Idle");
    } else if (this.state === "windup") {
      if (this.timer <= 0) {
        this.strike(m);
        this.state = "recover";
        this.timer = role === "fast" ? 0.25 : 0.55;
        this.cooldown = this.def.cooldown * (1 - (this.phase - 1) * 0.2) * (0.8 + Math.random() * 0.5);
      }
    } else if (this.state === "retreat") {
      move(toPlayer.clone().normalize().negate(), speed * 1.2);
      this.yaw += Math.PI;
      this.anim("Run");
      if (this.timer <= 0) this.state = "chase";
    } else if (this.timer <= 0) this.state = "chase"; // recover, dodge, block, stagger
    if (this.state === "block") { this.anim("Idle"); this.yaw = Math.atan2(toPlayer.x, toPlayer.z); }
    if (this.state !== "patrol" && this.poise < this.def.poise) this.poise = Math.min(this.def.poise, this.poise + dt * this.def.poise * 0.04);

    host.world.collide(pos, this.radius);
    pos.y = heightAt(pos.x, pos.z) + this.lift;
    let diff = this.yaw - this.root.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.root.rotation.y += diff * Math.min(1, dt * 10);
  }

  private beginAttack(m: EnemyManager) {
    const { host } = m;
    const p = host.playerPos.clone();
    const pos = this.root.position;
    const atk = this.def.atk * (1 + (this.level - 1) * 0.16);
    const role = this.def.role;
    if (role === "magic") m.hazard(p, 3.2, 1.3, atk, 0xb050ff);
    else if (role === "heavy") m.hazard(pos.clone(), 4.2, 0.9, atk, 0xbfe8ff);
    else if (role === "elite" && this.pattern % 3 === 0) m.hazard(pos.clone(), 6, 0.9, atk, 0xff8040);
    else if (role === "miniboss") {
      if (this.pattern % 3 === 0) m.hazard(pos.clone(), 7.5, 1.0, atk * 1.2, 0xff4060);
      else if (this.pattern % 3 === 1 && this.phase > 1) for (let i = 0; i < 2 + this.phase; i++) m.hazard(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 9, 0, (Math.random() - 0.5) * 9)), 2.6, 1.1 + i * 0.18, atk, 0xff4060);
    } else if (role === "boss") {
      const k = this.pattern % (this.phase + 2);
      if (k === 1) m.hazard(pos.clone(), 10, 1.2, atk * 1.2, 0xff6030);
      else if (k === 3) for (let i = 0; i < 6; i++) m.hazard(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0, (Math.random() - 0.5) * 14)), 3, 1 + i * 0.2, atk, 0xffd040);
      else if (k === 4) for (let i = 1; i <= 7; i++) m.hazard(pos.clone().lerp(p, i / 5), 2.8, 0.6 + i * 0.12, atk, 0xa050ff);
    }
  }

  private strike(m: EnemyManager) {
    const { host } = m;
    const role = this.def.role;
    const atk = this.def.atk * (1 + (this.level - 1) * 0.16);
    const to = host.playerPos.clone().sub(this.root.position);
    const dist = Math.hypot(to.x, to.z);
    if (role === "ranged") {
      for (const a of [-0.16, 0, 0.16]) m.shoot(this.center, host.playerPos.clone().add(new THREE.Vector3(0, 1, 0)), a, atk * 0.7, 0x80ff60, 15);
    } else if (role === "magic") {
      m.shoot(this.center, host.playerPos.clone().add(new THREE.Vector3(0, 1, 0)), 0, atk * 0.6, 0xc060ff, 10);
    } else if (role === "boss" && this.pattern % 2 === 0) {
      const count = 3 + this.phase * 2;
      for (let i = 0; i < count; i++) m.shoot(this.center, host.playerPos.clone().add(new THREE.Vector3(0, 1, 0)), (i - (count - 1) / 2) * 0.17, atk * 0.6, 0xff7030, 17);
      host.audio.element("fire", true);
    } else if (dist < this.def.range + 1 && to.normalize().dot(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))) > 0.35) {
      host.hurtPlayer(atk, this.root.position, this, role === "heavy" || this.boss ? 9 : 4);
    }
    if (role === "fast") this.vel.set(Math.sin(this.yaw) * 9, 0, Math.cos(this.yaw) * 9);
  }
}

export class EnemyManager {
  list: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private hazards: Hazard[] = [];
  toast: (msg: string) => void = () => {};
  private bolt = new THREE.IcosahedronGeometry(0.22, 0);

  constructor(public host: EnemyHost) {}

  spawnAll(skip: (k: EnemyKind) => boolean) {
    for (const c of CAMPS) if (!skip(c.kind)) this.spawn(c.kind, new THREE.Vector3(c.x, heightAt(c.x, c.z), c.z), c.level);
  }

  spawn(kind: EnemyKind, pos: THREE.Vector3, level: number) {
    const e = new Enemy(kind, pos, level);
    e.root.visible = false;
    this.list.push(e);
    return e;
  }

  summon(kind: EnemyKind, around: THREE.Vector3, level: number) {
    for (const s of [-1, 1]) {
      const e = this.spawn(kind, around.clone().add(new THREE.Vector3(s * 7, 0, 3)), Math.max(1, level));
      e.state = "chase";
      e.deadFor = -1e9;
      e.home.set(e.home.x, e.home.y, e.home.z);
    }
  }

  shoot(from: THREE.Vector3, to: THREE.Vector3, spread: number, dmg: number, color: number, speed: number) {
    const dir = to.sub(from).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
    const mesh = new THREE.Mesh(this.bolt, new THREE.MeshBasicMaterial({ color }));
    mesh.position.copy(from);
    this.host.scene.add(mesh);
    this.projectiles.push({ mesh, vel: dir.multiplyScalar(speed), dmg, life: 2.6, color });
  }

  hazard(pos: THREE.Vector3, r: number, t: number, dmg: number, color: number) {
    pos.y = heightAt(pos.x, pos.z);
    this.host.fx.telegraph(pos, r, t);
    this.hazards.push({ pos, r, t, dmg, color });
  }

  update(dt: number) {
    const player = this.host.playerPos;
    for (const e of this.list) {
      const d = Math.hypot(e.home.x - player.x, e.home.z - player.z);
      if (d < 75 && !e.loaded && !e.mixer) {
        e.mixer = new THREE.AnimationMixer(e.root); // placeholder to avoid double loading
        this.host.scene.add(e.root);
        void e.load(this.host.assets).then(() => { e.root.visible = e.alive; });
      }
      if (!e.loaded) continue;
      if (d > 85) { e.root.visible = false; continue; }
      if (e.alive) e.root.visible = true;
      e.update(dt, this);
      // respawn regular enemies
      if (!e.alive && !e.boss && e.deadFor > 60 && d > 30) e.respawn();
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 9;
      this.host.fx.emit(p.mesh.position, p.color, 1, { speed: 0.4, life: 0.25, size: 0.3, gravity: 0 });
      const hit = p.mesh.position.distanceTo(player.clone().setY(player.y + 0.9)) < 0.8;
      if (hit) this.host.hurtPlayer(p.dmg, p.mesh.position.clone().addScaledVector(p.vel, -1), null, 2);
      if (hit || p.life <= 0 || p.mesh.position.y < heightAt(p.mesh.position.x, p.mesh.position.z)) {
        this.host.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if ((h.t -= dt) > 0) continue;
      this.host.fx.pillar(h.pos, h.color, h.r * 0.8, 5, 0.45);
      this.host.fx.emit(h.pos, h.color, 30, { speed: 7, up: 4, size: 0.4 });
      if (Math.hypot(player.x - h.pos.x, player.z - h.pos.z) < h.r && player.y - h.pos.y < 2.2) this.host.hurtPlayer(h.dmg, h.pos, null, 7);
      this.hazards.splice(i, 1);
    }
  }

  clear() {
    for (const p of this.projectiles) this.host.scene.remove(p.mesh);
    for (const e of this.list) e.root.removeFromParent();
    this.list = [];
    this.projectiles = [];
    this.hazards = [];
  }
}
