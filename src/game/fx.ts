// Pooled particles, rings, pillars, bolts, weapon trail, telegraphs and damage numbers.
import * as THREE from "three";

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; g: number; c: THREE.Color }
interface Fx { obj: THREE.Object3D; life: number; max: number; tick: (k: number, dt: number) => void }

export class Effects {
  private max = 900;
  density = 1;
  private parts: P[] = [];
  private geo = new THREE.BufferGeometry();
  private points: THREE.Points;
  private fx: Fx[] = [];
  private numbers: { el: HTMLDivElement; pos: THREE.Vector3; life: number }[] = [];
  private trailGeo = new THREE.BufferGeometry();
  private trailMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true });
  private trail: { a: THREE.Vector3; b: THREE.Vector3; life: number }[] = [];
  private trailColor = new THREE.Color(0xffffff);

  constructor(private scene: THREE.Scene, private overlay: HTMLDivElement) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.max * 3), 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.max * 3), 3));
    this.geo.setAttribute("size", new THREE.BufferAttribute(new Float32Array(this.max), 1));
    this.points = new THREE.Points(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      vertexShader: "attribute float size; varying vec3 vC; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*420.0/-mv.z; gl_Position=projectionMatrix*mv; }",
      fragmentShader: "varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vC*(0.7+a),a);\n#include <colorspace_fragment>\n }",
    }));
    this.points.frustumCulled = false;
    this.trailGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(40 * 6 * 3), 3));
    this.trailGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(40 * 6 * 3), 3));
    const trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
    trailMesh.frustumCulled = false;
    scene.add(this.points, trailMesh);
  }

  emit(pos: THREE.Vector3, color: number, count: number, o: { speed?: number; life?: number; size?: number; up?: number; gravity?: number; spread?: number } = {}) {
    const { speed = 5, life = 0.5, size = 0.22, up = 0, gravity = 6, spread = 0.2 } = o;
    const n = Math.ceil(count * this.density);
    for (let i = 0; i < n; i++) {
      if (this.parts.length >= this.max) this.parts.shift();
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), s = speed * (0.3 + Math.random() * 0.7);
      this.parts.push({
        x: pos.x + (Math.random() - 0.5) * spread, y: pos.y + (Math.random() - 0.5) * spread, z: pos.z + (Math.random() - 0.5) * spread,
        vx: Math.sin(b) * Math.cos(a) * s, vy: Math.cos(b) * s + up, vz: Math.sin(b) * Math.sin(a) * s,
        life: life * (0.6 + Math.random() * 0.6), max: life, size: size * (0.6 + Math.random() * 0.8), g: gravity, c: new THREE.Color(color),
      });
    }
  }

  private add(obj: THREE.Object3D, life: number, tick: Fx["tick"]) {
    this.scene.add(obj);
    this.fx.push({ obj, life: 0, max: life, tick });
  }
  private glow(color: number, opacity = 0.8) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  ring(pos: THREE.Vector3, color: number, radius: number, life = 0.45) {
    const mat = this.glow(color);
    const m = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 48).rotateX(-Math.PI / 2), mat);
    m.position.copy(pos);
    m.position.y += 0.15;
    this.add(m, life, (k) => { m.scale.setScalar(0.2 + radius * Math.sqrt(k)); mat.opacity = 0.9 * (1 - k); });
  }

  sphere(pos: THREE.Vector3, color: number, radius: number, life = 0.5) {
    const mat = this.glow(color, 0.5);
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), mat);
    m.position.copy(pos);
    this.add(m, life, (k) => { m.scale.setScalar(radius * (0.3 + 0.7 * Math.sqrt(k))); mat.opacity = 0.55 * (1 - k); });
  }

  pillar(pos: THREE.Vector3, color: number, radius: number, height = 12, life = 0.6) {
    const mat = this.glow(color);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, height, 20, 1, true).translate(0, height / 2, 0), mat);
    m.position.copy(pos);
    this.add(m, life, (k) => { const w = radius * Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.6); m.scale.set(w, 1, w); mat.opacity = 0.5 * (1 - k); });
  }

  spikes(pos: THREE.Vector3, color: number, life = 0.8) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.6 + Math.random(), 5), mat);
      s.position.set((Math.random() - 0.5) * 1.6, 0.7, (Math.random() - 0.5) * 1.6);
      s.rotation.set((Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6);
      g.add(s);
    }
    g.position.copy(pos);
    this.add(g, life, (k) => { g.scale.y = Math.min(1, k * 8); mat.opacity = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1; });
  }

  bolt(from: THREE.Vector3, to: THREE.Vector3, color: number, life = 0.25) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const p = from.clone().lerp(to, i / 8);
      if (i > 0 && i < 8) p.add(new THREE.Vector3((Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 1.1));
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0);
    const mat = this.glow(color, 1);
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.09, 4), mat);
    this.add(m, life, (k) => { mat.opacity = 1 - k; });
  }

  meteor(target: THREE.Vector3, color: number, delay: number, onHit: () => void) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), this.glow(color, 0.95));
    const from = target.clone().add(new THREE.Vector3(5, 18, 3));
    m.visible = false;
    let done = false;
    this.add(m, delay + 0.5, (k) => {
      const t = k * (delay + 0.5) - delay;
      if (t < 0) return;
      m.visible = true;
      m.position.copy(from).lerp(target, Math.min(1, t / 0.45));
      this.emit(m.position, color, 4, { speed: 1, life: 0.35, size: 0.6, gravity: 0 });
      if (t >= 0.45 && !done) { done = true; m.visible = false; onHit(); }
    });
  }

  telegraph(pos: THREE.Vector3, radius: number, seconds: number) {
    const g = new THREE.Group();
    const edge = new THREE.Mesh(new THREE.RingGeometry(radius * 0.94, radius, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3355, transparent: true, depthWrite: false }));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(radius, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.28, depthWrite: false }));
    g.add(edge, fill);
    g.position.copy(pos);
    g.position.y += 0.2;
    this.add(g, seconds, (k) => fill.scale.setScalar(Math.max(0.01, k)));
  }

  /** Call every frame while the blade is swinging. */
  swipe(base: THREE.Vector3, tip: THREE.Vector3, color: number) {
    this.trailColor.set(color);
    this.trail.unshift({ a: base.clone(), b: tip.clone(), life: 0.16 });
    if (this.trail.length > 40) this.trail.pop();
  }

  number(pos: THREE.Vector3, text: string, color: string, big = false) {
    if (this.numbers.length > 30) this.numbers.shift()!.el.remove();
    const el = document.createElement("div");
    el.textContent = text;
    el.className = "dmg";
    el.style.color = color;
    el.style.fontSize = big ? "30px" : "19px";
    this.overlay.appendChild(el);
    this.numbers.push({ el, pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, Math.random() * 0.5, (Math.random() - 0.5) * 0.4)), life: 0.85 });
  }

  update(dt: number, camera: THREE.Camera, width: number, height: number) {
    const pos = this.geo.getAttribute("position") as THREE.BufferAttribute;
    const col = this.geo.getAttribute("color") as THREE.BufferAttribute;
    const size = this.geo.getAttribute("size") as THREE.BufferAttribute;
    let n = 0;
    this.parts = this.parts.filter((p) => (p.life -= dt) > 0);
    for (const p of this.parts) {
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vx *= 0.94; p.vz *= 0.94;
      pos.setXYZ(n, p.x, p.y, p.z);
      col.setXYZ(n, p.c.r, p.c.g, p.c.b);
      size.setX(n, p.size * Math.min(1, (p.life / p.max) * 1.8));
      n++;
    }
    this.geo.setDrawRange(0, n);
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = true;

    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life += dt;
      f.tick(Math.min(1, f.life / f.max), dt);
      if (f.life >= f.max) {
        this.destroy(f.obj);
        this.fx.splice(i, 1);
      }
    }

    this.trail = this.trail.filter((t) => (t.life -= dt) > 0);
    const tp = this.trailGeo.getAttribute("position") as THREE.BufferAttribute;
    const tc = this.trailGeo.getAttribute("color") as THREE.BufferAttribute;
    let v = 0;
    for (let i = 0; i < this.trail.length - 1; i++) {
      const s = this.trail[i], t = this.trail[i + 1];
      const k = s.life / 0.16, k2 = t.life / 0.16;
      for (const [p, f] of [[s.a, k * 0.2], [s.b, k], [t.b, k2], [s.a, k * 0.2], [t.b, k2], [t.a, k2 * 0.2]] as [THREE.Vector3, number][]) {
        tp.setXYZ(v, p.x, p.y, p.z);
        tc.setXYZ(v, this.trailColor.r * f, this.trailColor.g * f, this.trailColor.b * f);
        v++;
      }
    }
    this.trailGeo.setDrawRange(0, v);
    tp.needsUpdate = tc.needsUpdate = true;

    const proj = new THREE.Vector3();
    this.numbers = this.numbers.filter((d) => {
      d.life -= dt;
      d.pos.y += dt * 1.2;
      proj.copy(d.pos).project(camera);
      if (d.life <= 0) { d.el.remove(); return false; }
      d.el.style.display = proj.z < 1 ? "block" : "none";
      d.el.style.transform = `translate(-50%,-50%) translate(${((proj.x + 1) / 2) * width}px, ${((1 - proj.y) / 2) * height}px) scale(${d.life > 0.72 ? 1.5 : 1})`;
      d.el.style.opacity = String(Math.min(1, d.life * 3));
      return true;
    });
  }

  private destroy(obj: THREE.Object3D) {
    this.scene.remove(obj);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
  }

  clear() {
    for (const f of this.fx) this.destroy(f.obj);
    this.fx = [];
    this.parts = [];
    for (const d of this.numbers) d.el.remove();
    this.numbers = [];
  }
}
