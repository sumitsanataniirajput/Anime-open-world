// Minimal DOM/browser stubs so three.js + @pixiv/three-vrm can run in Node for
// headless play-testing. Installed before three is imported. No GL context is
// faked: this exercises loading, retargeting, the animation mixer and the VRM rig,
// which is where every silent asset-contract failure would live.

const listeners = new WeakMap();

function makeElement(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    style: {},
    width: 0,
    height: 0,
    naturalWidth: 1024,
    naturalHeight: 1024,
    complete: true,
    currentSrc: "",
    decoding: "async",
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, contains: () => false },
    appendChild(c) { this.children.push(c); return c },
    setAttribute(k, v) { this[k] = v },
    getAttribute(k) { return this[k] ?? null },
    addEventListener(type, fn) {
      if (!listeners.has(el)) listeners.set(el, new Map());
      const m = listeners.get(el);
      if (!m.has(type)) m.set(type, []);
      m.get(type).push(fn);
    },
    removeEventListener() {},
    dispatch(type, detail = {}) {
      for (const fn of listeners.get(el)?.get(type) ?? []) fn({ type, target: el, ...detail });
    },
    getContext: () => null,
    toDataURL: () => "data:image/png;base64,",
    remove() {},
  };
  // An <img> must report load asynchronously once its src is assigned; nothing
  // decodes pixels here, so we hand back a 1x1-successful image immediately.
  let src = "";
  Object.defineProperty(el, "src", {
    get: () => src,
    set(v) {
      src = v;
      setTimeout(() => el.dispatch("load"), 0);
    },
  });
  return el;
}

const canvas = makeElement("canvas");
canvas.getContext = (kind) => {
  if (kind === "2d") {
    return {
      canvas, fillStyle: "", clearRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      putImageData() {}, save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
      arc() {}, fill() {}, stroke() {}, fillRect() {}, translate() {}, scale() {}, rotate() {},
      createLinearGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 0 }),
      font: "", textAlign: "", textBaseline: "", globalAlpha: 1, imageSmoothingEnabled: true,
    };
  }
  return null; // no WebGL: the renderer is never constructed in these tests
};

if (!globalThis.document) {
  globalThis.document = {
    createElement: (t) => makeElement(t),
    createElementNS: (ns, t) => makeElement(t),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
    body: Object.assign(makeElement("body"), { appendChild(c) { return c } }),
    documentElement: makeElement("html"),
    hidden: false,
  };
}
if (!globalThis.window) {
  globalThis.window = globalThis;
  globalThis.window.addEventListener = () => {};
  globalThis.window.removeEventListener = () => {};
  globalThis.window.devicePixelRatio = 1;
  globalThis.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
}
if (!globalThis.self) globalThis.self = globalThis;
if (!globalThis.navigator) globalThis.navigator = { userAgent: "node", maxTouchPoints: 0 };
if (!globalThis.performance) globalThis.performance = { now: () => Date.now() };
if (!globalThis.localStorage) {
  const m = new Map();
  globalThis.localStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() };
}
// three's Texture constructor wants something that looks like an image source.
globalThis.__canvasStub = canvas;
