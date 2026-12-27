// load_model.mjs — loads the classic browser data/service scripts of the house model
// into a Node `vm` context (same order as walkthrough_3d.html) with minimal browser stubs.
// Read-only: never writes to the repo data files.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const SCRIPT_ORDER = [
  'data/walls.js',
  'data/views.js',
  'data/windows.js',
  'data/stairs.js',
  'data/furniture.js',
  'data/room_furniture.js',
  'data/sockets.js',
  'data/pipes.js',
  'data/project_versions.js',   // whole-house variants (applied only when PV env var is set)
  'js/project-version.js',
  'js/persistence.js',
  'js/window-store.js',
  'js/room-furniture-store.js',
  'js/socket-store.js',
  'js/pipe-store.js',
  'js/material-store.js',
  'js/wall-service.js'
];

function makeStubElement() {
  const el = {
    style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    children: [], childNodes: [], dataset: {},
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    appendChild(c) { return c; }, removeChild(c) { return c; }, insertBefore(c) { return c; },
    addEventListener() {}, removeEventListener() {}, querySelector() { return null; },
    querySelectorAll() { return []; }, getElementsByTagName() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; },
    textContent: '', innerHTML: ''
  };
  return el;
}

export function loadModel({ verbose = false } = {}) {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => store.clear(),
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; }
  };
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeStubElement(),
    createElementNS: () => makeStubElement(),
    addEventListener() {}, removeEventListener() {},
    body: makeStubElement(), documentElement: makeStubElement(), readyState: 'complete'
  };
  const sandbox = {
    console: verbose ? console : { log() {}, info() {}, debug() {}, warn() {}, error: console.error },
    localStorage, document,
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    requestAnimationFrame: (f) => setTimeout(f, 0),
    location: { href: 'file:///walkthrough_3d.html', search: process.env.PV ? `?pv=${process.env.PV}` : '', hash: '', protocol: 'file:' },
    navigator: { userAgent: 'node' },
    structuredClone, URLSearchParams, Math, JSON, Date, Array, Object, Number, String, Map, Set
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const errors = [];
  for (const rel of SCRIPT_ORDER) {
    const file = path.join(REPO, rel);
    if (!fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    try {
      vm.runInContext(src, ctx, { filename: rel });
    } catch (e) {
      errors.push({ file: rel, error: String(e && e.stack || e) });
    }
  }
  // Expose script-scope (const/let) bindings too
  const pick = (name) => {
    try { return vm.runInContext(`typeof ${name} !== 'undefined' ? ${name} : undefined`, ctx); } catch { return undefined; }
  };
  return { ctx, sandbox, errors, pick };
}

// Extract ROOM_DEFINITIONS / presets literal arrays from walkthrough_3d.html inline script
export function extractWalkthroughConstants() {
  const html = fs.readFileSync(path.join(REPO, 'walkthrough_3d.html'), 'utf8');
  const grab = (name) => {
    const i = html.indexOf(`var ${name} = [`);
    if (i < 0) return null;
    let j = html.indexOf('[', i), depth = 0, k = j;
    for (; k < html.length; k++) {
      const c = html[k];
      if (c === '[') depth++;
      else if (c === ']') { depth--; if (depth === 0) break; }
    }
    const lit = html.slice(j, k + 1);
    return vm.runInNewContext(`(${lit})`, { Math });
  };
  return {
    ROOM_DEFINITIONS: grab('ROOM_DEFINITIONS'),
    EXTERIOR_PRESETS: grab('EXTERIOR_PRESETS'),
    GROUND_PRESETS: grab('GROUND_PRESETS'),
    UPPER_PRESETS: grab('UPPER_PRESETS')
  };
}
