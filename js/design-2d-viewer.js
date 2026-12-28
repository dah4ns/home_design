/**
 * Design2DViewer — orthographic plan & wall-elevation views of everything placed in the 3D walkthrough.
 *
 * Mounted in furniture_layout.html. Layers (back → front):
 *   1. SVG "under" layer   — grid; in elevations the wall faces (with real door / window openings)
 *   2. WebGL canvas        — the SAME parametric furniture models as the walkthrough (IDModels + palettes)
 *                            and the fixed kitchen / pantry / laundry joinery, rendered with orthographic cameras
 *   3. SVG "over" layer    — plan wall poché, doors & windows, dimensions, labels, selection, measure & area
 *
 * Views: Shift+1 plan (top-down), Shift+2..5 interior elevations of the selected room's North / East /
 * South / West walls (looking at that wall from inside the room).
 * Tools: V select (properties), M measure (2 points, snapping), A area (polygon, snapping), F fit, Esc clear.
 *
 * World: canonical model mm, Z-up, X grows WEST, Y grows SOUTH. Walls/doors/windows come from
 * DEFAULT_WALLS_DATA (already patched by the active project version) — read only.
 */
(function () {
  'use strict';

  var T = window.THREE;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var FLOOR_OF_WALL = { ground: 'ground', first: 'upper', basement: 'basement' };
  var FLOOR_Z = { basement: -2470, ground: 0, upper: 3330 };
  var VIEW_LABEL = { plan: 'Plan (top-down)', N: 'North wall', E: 'East wall', S: 'South wall', W: 'West wall' };
  var VIEW_KEYS = ['plan', 'N', 'E', 'S', 'W'];

  // ---------------------------------------------------------------------------
  // View frames: (u, v) are screen-oriented view coordinates in mm (u → right, v → down)
  // ---------------------------------------------------------------------------
  var FRAMES = {
    plan: { toUV: function (p) { return [-p[0], p[1]]; }, right: [-1, 0, 0], up: [0, -1, 0], dir: [0, 0, -1], depth: function (p) { return -p[2]; }, uLabel: 'ΔX', vLabel: 'ΔY' },
    N: { toUV: function (p) { return [-p[0], -p[2]]; }, right: [-1, 0, 0], up: [0, 0, 1], dir: [0, -1, 0], depth: function (p) { return -p[1]; }, uLabel: 'Δ horizontal', vLabel: 'Δ Z' },
    S: { toUV: function (p) { return [p[0], -p[2]]; }, right: [1, 0, 0], up: [0, 0, 1], dir: [0, 1, 0], depth: function (p) { return p[1]; }, uLabel: 'Δ horizontal', vLabel: 'Δ Z' },
    E: { toUV: function (p) { return [p[1], -p[2]]; }, right: [0, 1, 0], up: [0, 0, 1], dir: [-1, 0, 0], depth: function (p) { return -p[0]; }, uLabel: 'Δ horizontal', vLabel: 'Δ Z' },
    W: { toUV: function (p) { return [-p[1], -p[2]]; }, right: [0, -1, 0], up: [0, 0, 1], dir: [1, 0, 0], depth: function (p) { return p[0]; }, uLabel: 'Δ horizontal', vLabel: 'Δ Z' }
  };
  // Face normal that faces the viewer for each elevation (room-side face of the wall being looked at)
  var FACE_NORMAL = { N: [0, 1, 0], S: [0, -1, 0], E: [1, 0, 0], W: [-1, 0, 0] };

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  var S = {
    floor: 'upper', roomId: '1.02', view: 'plan', tool: 'select',
    designId: null, designOn: true,
    layers: { design: true, builtins: true, pendants: false, dims: true, grid: true, labels: true },
    style: 'rendered', elevDepth: 'full',
    cam: {},                         // per view key+room: { uc, vc, scale }
    selected: null,                  // { kind: 'item'|'furn'|'room', obj, data }
    measure: [], area: [], areaClosed: false, hover: null, snap: null
  };
  var STORE = 'jetski_design2d_viewer_v1';

  var el = {};          // DOM refs
  var R = {};           // three.js objects
  var walls = [];       // processed wall records
  var rooms = {};       // floor → rooms
  var itemsRoot = null; // THREE.Group with design items + fixed furniture
  var pickables = [];   // top-level objects with userData.pick

  function loadPrefs() {
    try {
      var s = JSON.parse(window.localStorage.getItem(STORE) || '{}');
      ['floor', 'roomId', 'view', 'designId', 'style', 'elevDepth'].forEach(function (k) { if (typeof s[k] === 'string') S[k] = s[k]; });
      if (typeof s.designOn === 'boolean') S.designOn = s.designOn;
      if (s.layers && typeof s.layers === 'object') Object.keys(S.layers).forEach(function (k) { if (typeof s.layers[k] === 'boolean') S.layers[k] = s.layers[k]; });
    } catch (e) { /* ignore */ }
    if (!S.designId) {
      try { var w = JSON.parse(window.localStorage.getItem('jetski_interior_design_v1') || '{}'); if (w.versionId) S.designId = w.versionId; if (typeof w.enabled === 'boolean') S.designOn = w.enabled; } catch (e2) { /* ignore */ }
    }
  }
  function savePrefs() {
    try { window.localStorage.setItem(STORE, JSON.stringify({ floor: S.floor, roomId: S.roomId, view: S.view, designId: S.designId, designOn: S.designOn, style: S.style, elevDepth: S.elevDepth, layers: S.layers })); } catch (e) { /* quota */ }
  }

  // ---------------------------------------------------------------------------
  // Small DOM helpers (safe construction only)
  // ---------------------------------------------------------------------------
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function sv(tag, attrs, parent) {
    var e = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  function fmtMm(mm) { return Math.round(mm) + ' mm'; }
  function fmtLen(mm) { return (Math.abs(mm) >= 1000 ? (mm / 1000).toFixed(3) + ' m' : Math.round(mm) + ' mm') + '  (' + (mm / 10).toFixed(1) + ' cm)'; }

  // ---------------------------------------------------------------------------
  // Geometry helpers
  // ---------------------------------------------------------------------------
  function polyArea(p) { var a = 0; for (var i = 0; i < p.length; i++) { var q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; }
  function ptInPoly(x, y, poly) { var c = false; for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) { var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c; } return c; }

  // Intervals along the wall where a face polygon (in (a, z)) is solid at height z
  function solidIntervals(loopAZ, holesAZ, z) {
    function crossings(loop) {
      var xs = [];
      for (var i = 0; i < loop.length; i++) {
        var p = loop[i], q = loop[(i + 1) % loop.length];
        if ((p[1] <= z && q[1] > z) || (q[1] <= z && p[1] > z)) xs.push(p[0] + (z - p[1]) / (q[1] - p[1]) * (q[0] - p[0]));
      }
      return xs.sort(function (a, b) { return a - b; });
    }
    var out = [], xs = crossings(loopAZ);
    for (var i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
    (holesAZ || []).forEach(function (hl) {
      var hx = crossings(hl);
      for (var k = 0; k + 1 < hx.length; k += 2) {
        var h0 = hx[k], h1 = hx[k + 1], next = [];
        out.forEach(function (iv) {
          if (h1 <= iv[0] || h0 >= iv[1]) { next.push(iv); return; }
          if (h0 > iv[0]) next.push([iv[0], h0]);
          if (h1 < iv[1]) next.push([h1, iv[1]]);
        });
        out = next;
      }
    });
    return out;
  }

  function processWalls() {
    var data = window.DEFAULT_WALLS_DATA || window.WALL_DATABASE;
    walls = [];
    ((data && data.walls) || []).forEach(function (w) {
      var floor = FLOOR_OF_WALL[w.floor];
      if (!floor || !w.sides || w.sides.length < 2) return;
      var A = w.sides[0], B = w.sides[1];
      var ax = w.axis === 'y' ? 1 : 0;      // along-wall coordinate index
      // plan footprint quad (choose winding with the larger area to avoid a bow-tie)
      var q1 = [A.p1, A.p2, B.p1, B.p2], q2 = [A.p1, A.p2, B.p2, B.p1];
      var quad = Math.abs(polyArea(q1)) >= Math.abs(polyArea(q2)) ? q1 : q2;
      var cutZ = FLOOR_Z[floor] + 1000;
      var openings = [];
      if (w.zBottom <= cutZ && w.zTop >= cutZ) {
        var loop = A.outerLoop.map(function (p) { return [p[ax], p[2]]; });
        var holes = (A.holes || []).map(function (hl) { return (hl.loop || []).map(function (p) { return [p[ax], p[2]]; }); });
        var solid = solidIntervals(loop, holes, cutZ);
        var aMin = Math.min.apply(null, loop.map(function (p) { return p[0]; })), aMax = Math.max.apply(null, loop.map(function (p) { return p[0]; }));
        var cur = aMin;
        solid.forEach(function (iv) { if (iv[0] - cur > 30) openings.push([cur, iv[0]]); cur = Math.max(cur, iv[1]); });
        if (aMax - cur > 30 && solid.length) openings.push([cur, aMax]);
        if (!solid.length) openings = [];
      }
      var doors = (w.doors || []).map(function (d) { return { id: d.id, start: Math.min(d.start, d.end), end: Math.max(d.start, d.end), swingDir: d.swingDir, hingeStart: d.hingeStart, heightMm: d.heightMm, sillMm: d.sillMm || 0 }; });
      var faceA = A.p1[1 - ax], faceB = B.p1[1 - ax];
      walls.push({ id: w.id, name: w.name, floor: floor, axis: w.axis, ax: ax, quad: quad, sides: w.sides, zBottom: w.zBottom, zTop: w.zTop,
        thickness: w.thickness, openings: openings, doors: doors, faceMin: Math.min(faceA, faceB), faceMax: Math.max(faceA, faceB), category: w.category, specs: w.specs, rooms: w.rooms });
    });
  }

  function processRooms() {
    var hr = window.HOUSE_ROOMS || { floors: {} };
    rooms = {};
    Object.keys(hr.floors).forEach(function (f) { rooms[f] = (hr.floors[f].rooms || []).filter(function (r) { return r.kind === 'room' || r.kind === 'exterior'; }); });
  }

  function currentRoom() {
    var list = rooms[S.floor] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === S.roomId) return list[i];
    return null;
  }

  // ---------------------------------------------------------------------------
  // Three.js scene: design items + fixed joinery
  // ---------------------------------------------------------------------------
  function initThree() {
    R.renderer = new T.WebGLRenderer({ canvas: el.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    R.renderer.setClearColor(0x000000, 0);
    R.renderer.outputColorSpace = T.SRGBColorSpace;
    R.renderer.toneMapping = T.AgXToneMapping;
    R.renderer.toneMappingExposure = 1.15;
    R.scene = new T.Scene();
    var pmrem = new T.PMREMGenerator(R.renderer);
    R.scene.environment = pmrem.fromScene(new T.addons.RoomEnvironment(), 0.04).texture;
    R.scene.environmentIntensity = 0.75;
    R.hemi = new T.HemisphereLight(0xffffff, 0xb8ab98, 1.1);
    R.hemi.position.set(0, 0, 1);
    R.scene.add(R.hemi);
    R.key = new T.DirectionalLight(0xffffff, 1.6);
    R.scene.add(R.key); R.scene.add(R.key.target);
    R.camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 100000);
    R.raycaster = new T.Raycaster();
    R.lineMat = new T.LineBasicMaterial({ color: 0x1f2937 });
    R.whiteMat = new T.MeshBasicMaterial({ color: 0xf8fafc, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  }

  function disposeItems() {
    if (!itemsRoot) return;
    R.scene.remove(itemsRoot);
    itemsRoot.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
    itemsRoot = null;
    pickables = [];
  }

  function buildFixedFurniture(group) {
    if (!window.WallService || typeof window.WallService.getFurniture3D !== 'function') return;
    var list = window.WallService.getFurniture3D();
    var designReplacesRoomFurn = S.designOn;
    list.forEach(function (f) {
      if (f.isRoomFurniture && designReplacesRoomFurn) return;
      var g = new T.Group();
      var byColor = {};
      (f.skeletonParts3D || []).concat(f.frontParts3D || []).forEach(function (part) {
        var rgb = part.colorRgb || [0.76, 0.6, 0.42];
        var key = rgb.map(function (c) { return Math.round(c * 255); }).join('_') + (part.isReflectiveGlass ? 'g' : '');
        var b = byColor[key] || (byColor[key] = { rgb: rgb, glass: !!part.isReflectiveGlass, pos: [], nor: [] });
        (part.faces3D || []).forEach(function (face) {
          var lp = face.loop3D; if (!lp || lp.length < 3) return;
          var n = face.normal || [0, 0, 1];
          for (var i = 1; i + 1 < lp.length; i++) {
            [lp[0], lp[i], lp[i + 1]].forEach(function (p) { b.pos.push(p[0], p[1], p[2]); b.nor.push(n[0], n[1], n[2]); });
          }
        });
      });
      Object.keys(byColor).forEach(function (k) {
        var b = byColor[k];
        if (!b.pos.length) return;
        var geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3));
        geo.setAttribute('normal', new T.Float32BufferAttribute(b.nor, 3));
        var mat = new T.MeshStandardMaterial({ color: new T.Color(b.rgb[0], b.rgb[1], b.rgb[2]), roughness: b.glass ? 0.1 : 0.6, side: T.DoubleSide, transparent: b.glass, opacity: b.glass ? 0.45 : 1 });
        g.add(new T.Mesh(geo, mat));
      });
      g.userData.pick = { kind: 'furn', data: f, floor: f.floor === 'first' ? 'upper' : (f.floor || 'ground') };
      g.userData.layer = 'builtins';
      group.add(g);
      pickables.push(g);
    });
  }

  function buildItems() {
    disposeItems();
    itemsRoot = new T.Group();
    itemsRoot.name = 'design2d_items';
    if (S.designOn && window.InteriorDesign && window.IDModels) {
      var res = window.InteriorDesign.resolve(S.designId);
      S.designId = res.version.id;
      Object.keys(res.rooms).forEach(function (rk) {
        res.rooms[rk].forEach(function (it) {
          var o = window.IDModels.build(it, res.palette);
          if (!o) return;
          o.userData.pick = { kind: 'item', data: it, roomKey: rk, floor: (it.z || 0) > 2500 ? 'upper' : 'ground', palette: res.palette };
          o.userData.layer = it.type === 'pendant' ? 'pendants' : 'design';
          itemsRoot.add(o);
          pickables.push(o);
        });
      });
    }
    buildFixedFurniture(itemsRoot);
    R.scene.add(itemsRoot);
    itemsRoot.updateMatrixWorld(true);
    pickables.forEach(function (o) { o.userData.box = new T.Box3().setFromObject(o); });
    S.lineCache = false;
  }

  // Line ("CAD") style: white fills + feature edges
  function ensureLines() {
    if (S.lineCache) return;
    pickables.forEach(function (o) {
      o.traverse(function (m) {
        if (!m.isMesh || m.isInstancedMesh || m.userData.edges) return;
        var eg = new T.EdgesGeometry(m.geometry, 28);
        var ls = new T.LineSegments(eg, R.lineMat);
        ls.userData.isEdge = true;
        ls.visible = false;
        m.add(ls);
        m.userData.edges = ls;
      });
    });
    S.lineCache = true;
  }

  function applyStyle() {
    var lines = S.style === 'lines';
    if (lines) ensureLines();
    pickables.forEach(function (o) {
      o.traverse(function (m) {
        if (m.userData.edges) m.userData.edges.visible = lines;
        if (m.isMesh) {
          if (lines && !m.userData.origMat) { m.userData.origMat = m.material; m.material = R.whiteMat; }
          else if (!lines && m.userData.origMat) { m.material = m.userData.origMat; m.userData.origMat = null; }
        }
      });
    });
  }

  // Which objects are visible in the current view
  function objectVisible(o, room) {
    var p = o.userData.pick;
    if (p.floor !== S.floor) return false;
    var layer = o.userData.layer;
    if (layer === 'builtins' && !S.layers.builtins) return false;
    if (layer === 'design' && !S.layers.design) return false;
    if (layer === 'pendants' && (!S.layers.design || (S.view === 'plan' && !S.layers.pendants))) return false;
    if (S.view === 'plan') return true;
    if (!room) return false;
    var b = o.userData.box, cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2;
    if (!ptInPoly(cx, cy, room.polygon)) return false;
    // Items flat against the wall BEHIND the viewer (panels, curtains, art, mirrors) would block the view
    var rb = room.bbox;
    if ((S.view === 'N' && b.min.y > rb.y1 - 250) || (S.view === 'S' && b.max.y < rb.y0 + 250) ||
        (S.view === 'E' && b.min.x > rb.x1 - 250) || (S.view === 'W' && b.max.x < rb.x0 + 250)) return false;
    // Shallow wall-hung items (vanities, WCs, consoles, back-to-wall baths ≤ 800 mm deep) standing against the wall behind the
    // viewer: we would only see their backs, and they hide the wall being drawn
    var backGap, deep;
    if (S.view === 'N') { backGap = rb.y1 - b.max.y; deep = b.max.y - b.min.y; }
    else if (S.view === 'S') { backGap = b.min.y - rb.y0; deep = b.max.y - b.min.y; }
    else if (S.view === 'E') { backGap = rb.x1 - b.max.x; deep = b.max.x - b.min.x; }
    else { backGap = b.min.x - rb.x0; deep = b.max.x - b.min.x; }
    if (backGap < 250 && deep <= 800) return false;
    if (S.elevDepth === 'wall') {
      // only items within 1.2 m of the wall being viewed
      var bb = room.bbox, d;
      if (S.view === 'N') d = b.min.y - bb.y0; else if (S.view === 'S') d = bb.y1 - b.max.y;
      else if (S.view === 'E') d = b.min.x - bb.x0; else d = bb.x1 - b.max.x;
      if (d > 1200) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // View window (pan / zoom) and projection
  // ---------------------------------------------------------------------------
  function viewKey() { return S.view === 'plan' ? 'plan_' + S.floor : S.view + '_' + S.roomId; }
  function camState() { return S.cam[viewKey()] || fitCam(); }
  function size() { return { w: el.viewport.clientWidth || 800, h: el.viewport.clientHeight || 600 }; }

  function roomUVExtent(room) {
    var F = FRAMES[S.view], bb = room.bbox, z0 = room.floorZ, z1 = room.ceilingZ || (z0 + 2960);
    var pts = [[bb.x0, bb.y0, z0], [bb.x1, bb.y1, z1], [bb.x0, bb.y1, z0], [bb.x1, bb.y0, z1]];
    var us = pts.map(function (p) { return F.toUV(p)[0]; }), vs = pts.map(function (p) { return F.toUV(p)[1]; });
    if (S.view === 'plan') { vs = [bb.y0, bb.y1]; }
    return { u0: Math.min.apply(null, us), u1: Math.max.apply(null, us), v0: Math.min.apply(null, vs), v1: Math.max.apply(null, vs) };
  }

  function fitCam() {
    var sz = size(), room = currentRoom(), ext;
    if (S.view === 'plan' && !room) {
      var all = (rooms[S.floor] || []);
      var xs = [], ys = [];
      all.forEach(function (r) { xs.push(r.bbox.x0, r.bbox.x1); ys.push(r.bbox.y0, r.bbox.y1); });
      if (!xs.length) { xs = [0, 20705]; ys = [0, 21130]; }
      ext = { u0: -Math.max.apply(null, xs), u1: -Math.min.apply(null, xs), v0: Math.min.apply(null, ys), v1: Math.max.apply(null, ys) };
    } else if (room) {
      ext = roomUVExtent(room);
    } else {
      ext = { u0: -20705, u1: 0, v0: -6300, v1: 0 };
    }
    var pad = S.view === 'plan' ? 900 : 700;
    var scale = Math.min(sz.w / (ext.u1 - ext.u0 + 2 * pad), sz.h / (ext.v1 - ext.v0 + 2 * pad));
    var c = { uc: (ext.u0 + ext.u1) / 2, vc: (ext.v0 + ext.v1) / 2, scale: scale };
    S.cam[viewKey()] = c;
    return c;
  }

  function uvToScreen(u, v) { var c = camState(), sz = size(); return [(u - c.uc) * c.scale + sz.w / 2, (v - c.vc) * c.scale + sz.h / 2]; }
  function screenToUV(x, y) { var c = camState(), sz = size(); return [(x - sz.w / 2) / c.scale + c.uc, (y - sz.h / 2) / c.scale + c.vc]; }
  function worldToScreen(p) { var uv = FRAMES[S.view].toUV(p); return uvToScreen(uv[0], uv[1]); }

  function setupCamera() {
    var sz = size(), c = camState(), F = FRAMES[S.view], room = currentRoom();
    var cam = R.camera;
    cam.left = -sz.w / 2 / c.scale; cam.right = sz.w / 2 / c.scale;
    cam.top = sz.h / 2 / c.scale; cam.bottom = -sz.h / 2 / c.scale;
    // world point at the view centre
    var P = new T.Vector3(), r = F.right, up = F.up;
    // u = dot(p, right), -v = dot(p, up)  → p = u*right + (-v)*up + depth*dir
    P.set(c.uc * r[0] - c.vc * up[0], c.uc * r[1] - c.vc * up[1], c.uc * r[2] - c.vc * up[2]);
    var back = 40000;
    if (S.view === 'plan') { P.z = FLOOR_Z[S.floor] + 3200 + (S.floor === 'ground' ? 0 : 0); back = 0; if (S.floor === 'upper') P.z = 6400; if (S.floor === 'ground') P.z = 3300; }
    cam.position.set(P.x - F.dir[0] * back, P.y - F.dir[1] * back, P.z - F.dir[2] * back);
    if (S.view === 'plan') { cam.near = 1; cam.far = (P.z - FLOOR_Z[S.floor]) + 50; }
    else { cam.near = 1; cam.far = back * 2; }
    // re-anchor along the depth axis: elevation cameras look through the whole room (objects are filtered by room)
    cam.up.set(up[0], up[1], up[2]);
    cam.lookAt(cam.position.x + F.dir[0], cam.position.y + F.dir[1], cam.position.z + F.dir[2]);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    // key light: from the viewer, up and to the left
    var L = new T.Vector3(-F.dir[0] + up[0] * 0.8 - r[0] * 0.5, -F.dir[1] + up[1] * 0.8 - r[1] * 0.5, -F.dir[2] + up[2] * 0.8 - r[2] * 0.5).normalize();
    R.key.position.copy(cam.position).addScaledVector(L, 5000);
    R.key.target.position.copy(cam.position).addScaledVector(new T.Vector3(F.dir[0], F.dir[1], F.dir[2]), 1000);
    if (S.view === 'plan') { R.key.position.set(P.x + 3000, P.y - 4000, P.z + 8000); R.key.target.position.set(P.x, P.y, FLOOR_Z[S.floor]); }
    void room;
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  var raf = 0;
  function requestRender() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; render(); }); }

  function render() {
    var sz = size();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (R.renderer.getPixelRatio() !== dpr) R.renderer.setPixelRatio(dpr);
    var cv = R.renderer.getSize(new T.Vector2());
    if (cv.x !== sz.w || cv.y !== sz.h) R.renderer.setSize(sz.w, sz.h, false);
    [el.under, el.over].forEach(function (s) { s.setAttribute('width', sz.w); s.setAttribute('height', sz.h); s.setAttribute('viewBox', '0 0 ' + sz.w + ' ' + sz.h); });
    var room = currentRoom();
    if (S.view !== 'plan' && !room) S.view = 'plan';
    pickables.forEach(function (o) { o.visible = objectVisible(o, room); });
    setupCamera();
    R.renderer.render(R.scene, R.camera);
    drawUnder(room);
    drawOver(room);
    updateHeader(room);
  }

  // ---------------------------------------------------------------------------
  // SVG drawing
  // ---------------------------------------------------------------------------
  function clear(s) { while (s.firstChild) s.removeChild(s.firstChild); }

  function drawGrid(svg) {
    if (!S.layers.grid) return;
    var sz = size(), c = camState();
    var step = c.scale * 1000 < 40 ? 5000 : (c.scale * 100 > 18 ? 100 : 1000);
    var tl = screenToUV(0, 0), br = screenToUV(sz.w, sz.h);
    var g = sv('g', { 'class': 'd2-grid' }, svg);
    for (var u = Math.floor(tl[0] / step) * step; u <= br[0]; u += step) {
      var x = uvToScreen(u, 0)[0];
      sv('line', { x1: x, y1: 0, x2: x, y2: sz.h, 'class': (Math.round(u) % (step * 10) === 0) ? 'major' : '' }, g);
    }
    for (var v = Math.floor(tl[1] / step) * step; v <= br[1]; v += step) {
      var y = uvToScreen(0, v)[1];
      sv('line', { x1: 0, y1: y, x2: sz.w, y2: y, 'class': (Math.round(v) % (step * 10) === 0) ? 'major' : '' }, g);
    }
  }

  function pathFromLoops(loops) {
    return loops.map(function (lp) {
      return lp.map(function (p, i) { var s = worldToScreen(p); return (i ? 'L' : 'M') + s[0].toFixed(1) + ' ' + s[1].toFixed(1); }).join(' ') + ' Z';
    }).join(' ');
  }

  function drawUnder(room) {
    clear(el.under);
    drawGrid(el.under);
    if (S.view === 'plan') {
      // room floor tints
      var g = sv('g', {}, el.under);
      (rooms[S.floor] || []).forEach(function (r) {
        var pts = r.polygon.map(function (p) { return worldToScreen([p[0], p[1], 0]).join(','); }).join(' ');
        sv('polygon', { points: pts, 'class': 'd2-room' + (room && r.id === room.id ? ' active' : '') }, g);
      });
      return;
    }
    drawElevationWalls(room);
  }

  // Interior elevation: the wall faces of this room that face the viewer, with door / window openings
  function drawElevationWalls(room) {
    var F = FRAMES[S.view], n = FACE_NORMAL[S.view], bb = room.bbox;
    var z0 = room.floorZ, z1 = room.ceilingZ || z0 + 2960;
    var ext = roomUVExtent(room);
    var g = sv('g', {}, el.under);
    var clipId = 'd2clip';
    var defs = sv('defs', {}, g);
    var cp = sv('clipPath', { id: clipId }, defs);
    var a = uvToScreen(ext.u0, -z1), b = uvToScreen(ext.u1, -z0);
    sv('rect', { x: a[0], y: a[1], width: b[0] - a[0], height: b[1] - a[1] }, cp);
    var faces = [];
    walls.forEach(function (w) {
      w.sides.forEach(function (sd) {
        var nn = sd.normal || [0, 0, 0];
        if (Math.abs(nn[0] - n[0]) > 0.1 || Math.abs(nn[1] - n[1]) > 0.1) return;
        var plane = n[0] !== 0 ? sd.p1[0] : sd.p1[1];
        var lo = n[0] !== 0 ? bb.x0 : bb.y0, hi = n[0] !== 0 ? bb.x1 : bb.y1;
        if (plane < lo - 40 || plane > hi + 40) return;
        // horizontal overlap with the room
        var along = n[0] !== 0 ? [Math.min(sd.p1[1], sd.p2[1]), Math.max(sd.p1[1], sd.p2[1])] : [Math.min(sd.p1[0], sd.p2[0]), Math.max(sd.p1[0], sd.p2[0])];
        var rlo = n[0] !== 0 ? bb.y0 : bb.x0, rhi = n[0] !== 0 ? bb.y1 : bb.x1;
        if (along[1] <= rlo + 10 || along[0] >= rhi - 10) return;
        var zs = sd.outerLoop.map(function (p) { return p[2]; });
        if (Math.max.apply(null, zs) <= z0 + 10 || Math.min.apply(null, zs) >= z1 - 10) return;
        faces.push({ wall: w, side: sd, depth: F.depth([sd.p1[0], sd.p1[1], 0]) });
      });
    });
    // farthest first
    faces.sort(function (p, q) { return q.depth - p.depth; });
    var fg = sv('g', { 'clip-path': 'url(#' + clipId + ')' }, g);
    var nearest = faces.length ? faces[faces.length - 1].depth : 0;
    faces.forEach(function (f) {
      var loops = [f.side.outerLoop].concat((f.side.holes || []).map(function (hl) { return hl.loop; }));
      var far = f.depth > nearest + 50;
      sv('path', { d: pathFromLoops(loops), 'fill-rule': 'evenodd', 'class': 'd2-face' + (far ? ' far' : '') }, fg);
      (f.side.holes || []).forEach(function (hl) {
        sv('path', { d: pathFromLoops([hl.loop]), 'class': 'd2-glass' }, fg);
      });
      f.wall.doors.forEach(function (d) {
        // door leaf outline inside the notch (opening shown as a door frame)
        var ax = f.wall.ax, zb = f.wall.zBottom + (d.sillMm || 0), zt = zb + (d.heightMm || 2100);
        var p0 = [0, 0, zb], p1 = [0, 0, zt];
        var plane = ax === 1 ? f.side.p1[0] : f.side.p1[1];
        if (ax === 1) { p0 = [plane, d.start, zb]; p1 = [plane, d.end, zt]; } else { p0 = [d.start, plane, zb]; p1 = [d.end, plane, zt]; }
        var s0 = worldToScreen(p0), s1 = worldToScreen(p1);
        sv('rect', { x: Math.min(s0[0], s1[0]), y: Math.min(s0[1], s1[1]), width: Math.abs(s1[0] - s0[0]), height: Math.abs(s1[1] - s0[1]), 'class': 'd2-door-el' }, fg);
      });
    });
    // floor & ceiling lines, side cut bands
    var fl0 = uvToScreen(ext.u0 - 400, -z0), fl1 = uvToScreen(ext.u1 + 400, -z0);
    sv('line', { x1: fl0[0], y1: fl0[1], x2: fl1[0], y2: fl1[1], 'class': 'd2-floorline' }, g);
    var c0 = uvToScreen(ext.u0, -z1), c1 = uvToScreen(ext.u1, -z1);
    sv('line', { x1: c0[0], y1: c0[1], x2: c1[0], y2: c1[1], 'class': 'd2-ceilline' }, g);
    var sl = uvToScreen(ext.u0 - 200, -z1), sr = uvToScreen(ext.u0, -z0);
    sv('rect', { x: sl[0], y: sl[1], width: sr[0] - sl[0], height: sr[1] - sl[1], 'class': 'd2-cut' }, g);
    var tl = uvToScreen(ext.u1, -z1), br = uvToScreen(ext.u1 + 200, -z0);
    sv('rect', { x: tl[0], y: tl[1], width: br[0] - tl[0], height: br[1] - tl[1], 'class': 'd2-cut' }, g);
    S._elevFaces = faces;
  }

  function dimLine(g, p0, p1, offsetPx, label, cls) {
    var dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1;
    var nx = -dy / L * offsetPx, ny = dx / L * offsetPx;
    var a = [p0[0] + nx, p0[1] + ny], b = [p1[0] + nx, p1[1] + ny];
    sv('line', { x1: p0[0], y1: p0[1], x2: a[0], y2: a[1], 'class': 'd2-dim-ext ' + (cls || '') }, g);
    sv('line', { x1: p1[0], y1: p1[1], x2: b[0], y2: b[1], 'class': 'd2-dim-ext ' + (cls || '') }, g);
    sv('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], 'class': 'd2-dim ' + (cls || '') }, g);
    [a, b].forEach(function (p) { sv('line', { x1: p[0] - 4, y1: p[1] + 4, x2: p[0] + 4, y2: p[1] - 4, 'class': 'd2-dim ' + (cls || '') }, g); });
    if (L > 26) {
      var t = sv('text', { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 - 4, 'class': 'd2-dim-txt ' + (cls || ''), 'text-anchor': 'middle' }, g);
      var ang = Math.atan2(dy, dx) * 180 / Math.PI;
      if (ang > 90 || ang < -90) ang += 180;
      t.setAttribute('transform', 'rotate(' + ang.toFixed(1) + ' ' + ((a[0] + b[0]) / 2).toFixed(1) + ' ' + ((a[1] + b[1]) / 2).toFixed(1) + ')');
      t.textContent = label;
    }
  }

  function drawPlanWalls(g, room) {
    walls.forEach(function (w) {
      if (w.floor !== S.floor) return;
      var pts = w.quad.map(function (p) { return worldToScreen([p[0], p[1], 0]).join(','); }).join(' ');
      sv('polygon', { points: pts, 'class': 'd2-wall' + (w.category === 'exterior' ? ' ext' : '') }, g);
      // openings at cut height: windows (glass) or doors (leaf + swing)
      w.openings.forEach(function (op) {
        var isDoor = w.doors.some(function (d) { return Math.min(op[1], d.end) - Math.max(op[0], d.start) > 100; });
        var corners = w.ax === 1 ? [[w.faceMin, op[0]], [w.faceMax, op[0]], [w.faceMax, op[1]], [w.faceMin, op[1]]] : [[op[0], w.faceMin], [op[0], w.faceMax], [op[1], w.faceMax], [op[1], w.faceMin]];
        sv('polygon', { points: corners.map(function (p) { return worldToScreen([p[0], p[1], 0]).join(','); }).join(' '), 'class': 'd2-opening' }, g);
        if (!isDoor) {
          [0.42, 0.58].forEach(function (f) {
            var c = w.faceMin + (w.faceMax - w.faceMin) * f;
            var p0 = w.ax === 1 ? [c, op[0], 0] : [op[0], c, 0], p1 = w.ax === 1 ? [c, op[1], 0] : [op[1], c, 0];
            var s0 = worldToScreen(p0), s1 = worldToScreen(p1);
            sv('line', { x1: s0[0], y1: s0[1], x2: s1[0], y2: s1[1], 'class': 'd2-glass-line' }, g);
          });
        }
      });
      w.doors.forEach(function (d) {
        var width = d.end - d.start;
        var hinge = d.hingeStart ? d.start : d.end, free = d.hingeStart ? d.end : d.start;
        var face = d.swingDir < 0 ? w.faceMin : w.faceMax;
        var sgn = d.swingDir < 0 ? -1 : 1;
        var P = function (a, c) { return w.ax === 1 ? [c, a, 0] : [a, c, 0]; };
        var hp = P(hinge, face), leafEnd = P(hinge, face + sgn * width), closed = P(free, face);
        var sh = worldToScreen(hp), sl = worldToScreen(leafEnd), sc = worldToScreen(closed);
        sv('line', { x1: sh[0], y1: sh[1], x2: sl[0], y2: sl[1], 'class': 'd2-door-leaf' }, g);
        var rpx = Math.hypot(sl[0] - sh[0], sl[1] - sh[1]);
        var cross = (sl[0] - sh[0]) * (sc[1] - sh[1]) - (sl[1] - sh[1]) * (sc[0] - sh[0]);
        sv('path', { d: 'M' + sl[0] + ' ' + sl[1] + ' A ' + rpx + ' ' + rpx + ' 0 0 ' + (cross > 0 ? 1 : 0) + ' ' + sc[0] + ' ' + sc[1], 'class': 'd2-door-arc' }, g);
      });
    });
    void room;
  }

  function projectBox(box) {
    var pts = [];
    [box.min.x, box.max.x].forEach(function (x) { [box.min.y, box.max.y].forEach(function (y) { [box.min.z, box.max.z].forEach(function (z) { pts.push(worldToScreen([x, y, z])); }); }); });
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    return { x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs), y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys) };
  }

  function boxDims(o) {
    var b = o.userData.box;
    return { w: b.max.x - b.min.x, d: b.max.y - b.min.y, h: b.max.z - b.min.z };
  }

  function drawOver(room) {
    clear(el.over);
    var g = sv('g', {}, el.over);
    if (S.view === 'plan') {
      drawPlanWalls(g, room);
      if (S.layers.labels) {
        (rooms[S.floor] || []).forEach(function (r) {
          var b = r.bbox, c = worldToScreen([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0]);
          var t = sv('text', { x: c[0], y: c[1], 'class': 'd2-room-label' + (room && r.id === room.id ? ' active' : ''), 'text-anchor': 'middle' }, g);
          t.textContent = r.name.replace(/\s*\(.*\)$/, '');
        });
      }
      if (S.layers.dims && room) {
        var bb = room.bbox;
        dimLine(g, worldToScreen([bb.x1, bb.y0, 0]), worldToScreen([bb.x0, bb.y0, 0]), -26, Math.round(bb.x1 - bb.x0) + ' mm');
        dimLine(g, worldToScreen([bb.x0, bb.y0, 0]), worldToScreen([bb.x0, bb.y1, 0]), -26, Math.round(bb.y1 - bb.y0) + ' mm');
      }
    } else if (room && S.layers.dims) {
      var ext = roomUVExtent(room), z0 = room.floorZ, z1 = room.ceilingZ || z0 + 2960;
      dimLine(g, uvToScreen(ext.u0, -z1), uvToScreen(ext.u1, -z1), -30, Math.round(ext.u1 - ext.u0) + ' mm');
      dimLine(g, uvToScreen(ext.u1, -z0), uvToScreen(ext.u1, -z1), -36, Math.round(z1 - z0) + ' mm clear');
      // openings: width + sill + head on the nearest face
      (S._elevFaces || []).forEach(function (f) {
        (f.side.holes || []).forEach(function (hl) {
          var uv = hl.loop.map(function (p) { return FRAMES[S.view].toUV(p); });
          var u0 = Math.min.apply(null, uv.map(function (q) { return q[0]; })), u1 = Math.max.apply(null, uv.map(function (q) { return q[0]; }));
          var v0 = Math.min.apply(null, uv.map(function (q) { return q[1]; })), v1 = Math.max.apply(null, uv.map(function (q) { return q[1]; }));
          if (u1 < ext.u0 || u0 > ext.u1) return;
          dimLine(g, uvToScreen(u0, v1), uvToScreen(u1, v1), 16, Math.round(u1 - u0) + '', 'small');
          dimLine(g, uvToScreen(u0, -z0), uvToScreen(u0, v1), 14, 'sill ' + Math.round(-v1 - z0), 'small');
          void v0;
        });
        f.wall.doors.forEach(function (d) {
          var plane = f.wall.ax === 1 ? f.side.p1[0] : f.side.p1[1];
          var pa = f.wall.ax === 1 ? [plane, d.start, z0] : [d.start, plane, z0], pb = f.wall.ax === 1 ? [plane, d.end, z0] : [d.end, plane, z0];
          var ua = FRAMES[S.view].toUV(pa)[0], ub = FRAMES[S.view].toUV(pb)[0];
          if (Math.max(ua, ub) < ext.u0 || Math.min(ua, ub) > ext.u1) return;
          dimLine(g, worldToScreen(pa), worldToScreen(pb), 18, 'door ' + Math.round(d.end - d.start), 'small');
        });
      });
    }
    // selection highlight
    if (S.selected && (S.selected.kind === 'item' || S.selected.kind === 'furn') && S.selected.obj.visible) {
      var r = projectBox(S.selected.obj.userData.box);
      sv('rect', { x: r.x0 - 3, y: r.y0 - 3, width: r.x1 - r.x0 + 6, height: r.y1 - r.y0 + 6, 'class': 'd2-sel' }, g);
      if (S.layers.dims) {
        var dd = boxDims(S.selected.obj);
        var wLab = S.view === 'plan' ? Math.round(dd.w) : Math.round(S.view === 'N' || S.view === 'S' ? dd.w : dd.d);
        var hLab = S.view === 'plan' ? Math.round(dd.d) : Math.round(dd.h);
        dimLine(g, [r.x0, r.y1], [r.x1, r.y1], 18, wLab + ' mm', 'sel');
        dimLine(g, [r.x1, r.y1], [r.x1, r.y0], 18, hLab + ' mm', 'sel');
      }
    } else if (S.selected && S.selected.kind === 'room' && S.view === 'plan') {
      var pts = S.selected.data.polygon.map(function (p) { return worldToScreen([p[0], p[1], 0]).join(','); }).join(' ');
      sv('polygon', { points: pts, 'class': 'd2-sel-room' }, g);
    }
    drawMeasureOverlay(g);
  }

  // ---------------------------------------------------------------------------
  // Measure & area overlays
  // ---------------------------------------------------------------------------
  function drawMeasureOverlay(g) {
    var mg = sv('g', {}, g);
    if (S.measure.length) {
      var a = uvToScreen(S.measure[0][0], S.measure[0][1]);
      var bUV = S.measure[1] || S.hover;
      if (bUV) {
        var b = uvToScreen(bUV[0], bUV[1]);
        var du = bUV[0] - S.measure[0][0], dv = bUV[1] - S.measure[0][1];
        dimLine(mg, a, b, 0, Math.round(Math.hypot(du, dv)) + ' mm', 'meas');
        if (Math.abs(du) > 1 && Math.abs(dv) > 1) {
          var c = uvToScreen(bUV[0], S.measure[0][1]);
          sv('line', { x1: a[0], y1: a[1], x2: c[0], y2: c[1], 'class': 'd2-meas-aux' }, mg);
          sv('line', { x1: c[0], y1: c[1], x2: b[0], y2: b[1], 'class': 'd2-meas-aux' }, mg);
        }
      }
      sv('circle', { cx: a[0], cy: a[1], r: 4, 'class': 'd2-meas-pt' }, mg);
    }
    if (S.area.length) {
      var pts = S.area.slice();
      if (!S.areaClosed && S.hover) pts.push(S.hover);
      var scr = pts.map(function (p) { return uvToScreen(p[0], p[1]); });
      sv('polygon', { points: scr.map(function (p) { return p.join(','); }).join(' '), 'class': 'd2-area' + (S.areaClosed ? ' closed' : '') }, mg);
      scr.forEach(function (p) { sv('circle', { cx: p[0], cy: p[1], r: 3.5, 'class': 'd2-meas-pt' }, mg); });
      if (pts.length >= 3) {
        var ar = Math.abs(polyArea(pts)) / 1e6;
        var cx = scr.reduce(function (s, p) { return s + p[0]; }, 0) / scr.length, cy = scr.reduce(function (s, p) { return s + p[1]; }, 0) / scr.length;
        var t = sv('text', { x: cx, y: cy, 'class': 'd2-area-txt', 'text-anchor': 'middle' }, mg);
        t.textContent = ar.toFixed(2) + ' m²';
      }
    }
    if (S.snap) {
      var s = uvToScreen(S.snap.uv[0], S.snap.uv[1]);
      sv('rect', { x: s[0] - 5, y: s[1] - 5, width: 10, height: 10, 'class': 'd2-snap' }, mg);
    }
  }

  // Snap candidates (view coords): wall corners / face vertices, opening edges, item box corners & midpoints.
  // Also collects snap EDGES (wall faces, room outlines, opening edges, item box sides) in S._snapEdges so a
  // point can land anywhere on a wall face — and the perpendicular foot from the first measure point.
  function snapCandidates() {
    var out = [], edges = [], F = FRAMES[S.view];
    function add(uv, label, prio) { out.push({ uv: uv, label: label, prio: prio || 0 }); }
    function edge(a, b, label, prio) { if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1) edges.push({ a: a, b: b, label: label, prio: prio || 0 }); }
    function loopEdges(uvs, label, prio) { for (var i = 0; i < uvs.length; i++) edge(uvs[i], uvs[(i + 1) % uvs.length], label, prio); }
    if (S.view === 'plan') {
      walls.forEach(function (w) {
        if (w.floor !== S.floor) return;
        var q = w.quad.map(function (p) { return F.toUV([p[0], p[1], 0]); });
        q.forEach(function (uv) { add(uv, 'wall corner ' + w.id, 5); });
        loopEdges(q, 'wall face ' + w.id, 3);
      });
      (rooms[S.floor] || []).forEach(function (r) {
        var q = r.polygon.map(function (p) { return F.toUV([p[0], p[1], 0]); });
        q.forEach(function (uv) { add(uv, 'room corner ' + r.id, 6); });
        loopEdges(q, 'wall face (' + r.id + ')', 4);
      });
    } else {
      (S._elevFaces || []).forEach(function (f) {
        var lp = f.side.outerLoop.map(function (p) { return F.toUV(p); });
        lp.forEach(function (uv) { add(uv, 'wall ' + f.wall.id, 5); });
        loopEdges(lp, 'wall ' + f.wall.id, 3);
        (f.side.holes || []).forEach(function (hl) {
          var hp = hl.loop.map(function (p) { return F.toUV(p); });
          hp.forEach(function (uv) { add(uv, 'window ' + (hl.id || ''), 5); });
          loopEdges(hp, 'window ' + (hl.id || ''), 3);
        });
      });
      var room = currentRoom();
      if (room) {
        var ext = roomUVExtent(room), z0 = room.floorZ, z1 = room.ceilingZ || z0 + 2960;
        edge([ext.u0, -z0], [ext.u1, -z0], 'floor', 4);
        edge([ext.u0, -z1], [ext.u1, -z1], 'ceiling', 4);
        edge([ext.u0, -z1], [ext.u0, -z0], 'side wall', 4);
        edge([ext.u1, -z1], [ext.u1, -z0], 'side wall', 4);
      }
    }
    pickables.forEach(function (o) {
      if (!o.visible) return;
      // floor overlays duplicate the room outline (their midpoints would steal snaps from real geometry)
      var pd = o.userData.pick && o.userData.pick.data;
      if (pd && pd.type === 'floorFinish') return;
      var b = o.userData.box;
      var xs = [b.min.x, b.max.x], ys = [b.min.y, b.max.y], zs = [b.min.z, b.max.z];
      var uvs = [];
      xs.forEach(function (x) { ys.forEach(function (y) { zs.forEach(function (z) { uvs.push(F.toUV([x, y, z])); }); }); });
      var u0 = Math.min.apply(null, uvs.map(function (q) { return q[0]; })), u1 = Math.max.apply(null, uvs.map(function (q) { return q[0]; }));
      var v0 = Math.min.apply(null, uvs.map(function (q) { return q[1]; })), v1 = Math.max.apply(null, uvs.map(function (q) { return q[1]; }));
      var name = pickName(o);
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [(u0 + u1) / 2, v0], [(u0 + u1) / 2, v1], [u0, (v0 + v1) / 2], [u1, (v0 + v1) / 2], [(u0 + u1) / 2, (v0 + v1) / 2]].forEach(function (uv) { add(uv, name); });
      loopEdges([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], 'edge of ' + name, 1);
    });
    S._snapEdges = edges;
    return out;
  }

  function nearestOnSeg(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    var t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
    return { t: t, pt: [a[0] + Math.max(0, Math.min(1, t)) * dx, a[1] + Math.max(0, Math.min(1, t)) * dy], foot: [a[0] + t * dx, a[1] + t * dy] };
  }

  function snapAt(sx, sy, ortho) {
    var uv = screenToUV(sx, sy);
    S.snap = null;
    var ref = S.measure.length === 1 ? S.measure[0] : ((S.area.length && !S.areaClosed) ? S.area[S.area.length - 1] : null);
    if (ortho && ref) {
      if (Math.abs(uv[0] - ref[0]) > Math.abs(uv[1] - ref[1])) uv[1] = ref[1]; else uv[0] = ref[0];
    }
    // 1) vertices (corners, midpoints)
    var best = null, bd = 99;
    (S._snapCache || []).forEach(function (c) {
      var s = uvToScreen(c.uv[0], c.uv[1]);
      var d = Math.hypot(s[0] - sx, s[1] - sy);
      if (d > 12) return;
      d -= c.prio;                      // architecture corners win close ties over furniture box corners
      if (d < bd) { bd = d; best = c; }
    });
    if (best) { S.snap = best; return best.uv.slice(); }
    // 2) perpendicular foot from the previous point onto a nearby edge (e.g. bathtub → wall face)
    var cur = uv, bestE = null, be = 99;
    (S._snapEdges || []).forEach(function (e) {
      var n = nearestOnSeg(cur, e.a, e.b);
      var s = uvToScreen(n.pt[0], n.pt[1]);
      var d = Math.hypot(s[0] - sx, s[1] - sy);
      if (d > 9) return;
      var cand = { uv: n.pt, label: 'on ' + e.label, prio: e.prio };
      if (ref) {
        var f = nearestOnSeg(ref, e.a, e.b);
        if (f.t >= -0.001 && f.t <= 1.001) {
          var fs = uvToScreen(f.foot[0], f.foot[1]);
          if (Math.hypot(fs[0] - sx, fs[1] - sy) < 24) { cand = { uv: f.foot, label: '⊥ perpendicular to ' + e.label, prio: e.prio + 10 }; d = Math.hypot(fs[0] - sx, fs[1] - sy) * 0.25; }
        }
      }
      d -= cand.prio * 0.5;
      if (d < be) { be = d; bestE = cand; }
    });
    if (bestE) { S.snap = bestE; return bestE.uv.slice(); }
    return uv;
  }

  // ---------------------------------------------------------------------------
  // Picking & properties
  // ---------------------------------------------------------------------------
  function clearances(o) {
    var p = o.userData.pick, b = o.userData.box;
    var cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2;
    var room = (rooms[p.floor] || []).filter(function (r) { return ptInPoly(cx, cy, r.polygon); })[0];
    if (!room) return null;
    var best = { N: null, S: null, E: null, W: null }, poly = room.polygon;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], c = poly[(i + 1) % poly.length];
      if (Math.abs(a[1] - c[1]) < 1) {            // horizontal edge (constant y)
        var x0 = Math.min(a[0], c[0]), x1 = Math.max(a[0], c[0]), y = a[1];
        if (Math.min(x1, b.max.x) - Math.max(x0, b.min.x) <= 0) continue;
        if (y <= b.min.y + 1 && (best.N === null || b.min.y - y < best.N)) best.N = b.min.y - y;
        if (y >= b.max.y - 1 && (best.S === null || y - b.max.y < best.S)) best.S = y - b.max.y;
      } else if (Math.abs(a[0] - c[0]) < 1) {     // vertical edge (constant x)
        var y0 = Math.min(a[1], c[1]), y1 = Math.max(a[1], c[1]), x = a[0];
        if (Math.min(y1, b.max.y) - Math.max(y0, b.min.y) <= 0) continue;
        if (x <= b.min.x + 1 && (best.E === null || b.min.x - x < best.E)) best.E = b.min.x - x;
        if (x >= b.max.x - 1 && (best.W === null || x - b.max.x < best.W)) best.W = x - b.max.x;
      }
    }
    function f(v) { return v === null ? '—' : Math.max(0, Math.round(v)) + ' mm to wall face (' + room.id + ')'; }
    return { N: f(best.N), S: f(best.S), E: f(best.E), W: f(best.W) };
  }

  function pickName(o) {
    var p = o.userData.pick;
    if (p.kind === 'item') return (p.data.id || p.data.type) + ' (' + p.data.type + (p.data.style ? ' · ' + p.data.style : '') + ')';
    return p.data.shortName || p.data.id;
  }

  function pickAt(sx, sy) {
    var sz = size();
    var ndc = new T.Vector2(sx / sz.w * 2 - 1, -(sy / sz.h) * 2 + 1);
    R.raycaster.setFromCamera(ndc, R.camera);
    var vis = pickables.filter(function (o) { return o.visible; });
    var hits = R.raycaster.intersectObjects(vis, true);
    for (var i = 0; i < hits.length; i++) {
      var o = hits[i].object;
      if (o.userData.isEdge) continue;
      while (o && !o.userData.pick) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  function select(sel) {
    S.selected = sel;
    renderInspector();
    requestRender();
  }

  function specText(spec) {
    if (!spec) return '—';
    var s = spec.kind || 'paint';
    if (spec.tone) s += ' ' + spec.tone;
    return s;
  }

  function addRow(tbl, k, v) {
    var tr = h('tr');
    tr.appendChild(h('th', null, k));
    var td = h('td');
    if (v instanceof Node) td.appendChild(v); else td.textContent = String(v);
    tr.appendChild(td);
    tbl.appendChild(tr);
  }

  function renderInspector() {
    var box = el.inspector;
    box.replaceChildren();
    box.appendChild(h('div', 'd2-sec-title', '🔎 Properties'));
    var sel = S.selected;
    if (!sel) {
      var room = currentRoom();
      if (room) sel = { kind: 'room', data: room };
      else { box.appendChild(h('div', 'd2-hint', 'Click an object (Select tool, V) to see its properties. Click a room in the plan to focus it.')); return; }
    }
    var tbl = h('table', 'd2-props');
    if (sel.kind === 'room') {
      var r = sel.data;
      box.appendChild(h('div', 'd2-prop-head', r.name));
      addRow(tbl, 'Room id', r.id);
      addRow(tbl, 'Floor area', (Math.abs(polyArea(r.polygon)) / 1e6).toFixed(2) + ' m²');
      addRow(tbl, 'Extents', Math.round(r.bbox.x1 - r.bbox.x0) + ' × ' + Math.round(r.bbox.y1 - r.bbox.y0) + ' mm');
      addRow(tbl, 'Floor level', 'z = ' + r.floorZ + ' mm');
      addRow(tbl, 'Ceiling', 'z = ' + r.ceilingZ + ' mm (clear ' + (r.ceilingZ - r.floorZ) + ' mm)' + (r.doubleHeight ? ' — double height' : ''));
      box.appendChild(tbl);
      var listT = h('div', 'd2-sec-title', 'Objects in this room');
      box.appendChild(listT);
      var ul = h('div', 'd2-objlist');
      pickables.forEach(function (o) {
        var p = o.userData.pick;
        if (p.floor !== S.floor) return;
        var b = o.userData.box, cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2;
        if (!ptInPoly(cx, cy, r.polygon)) return;
        var bt = h('button', 'd2-objbtn', pickName(o));
        bt.type = 'button';
        bt.addEventListener('click', function () { select({ kind: p.kind, obj: o, data: p.data }); });
        ul.appendChild(bt);
      });
      box.appendChild(ul);
      return;
    }
    var o = sel.obj, p = o.userData.pick, d = p.data, dims = boxDims(o), bb = o.userData.box;
    if (p.kind === 'item') {
      box.appendChild(h('div', 'd2-prop-head', (d.id || d.type)));
      addRow(tbl, 'Type', d.type + (d.style ? ' · ' + d.style : ''));
      if (d.product) addRow(tbl, 'Product', d.product);
      addRow(tbl, 'Design', S.designId + ' / room key ' + p.roomKey);
      addRow(tbl, 'Position', 'x ' + Math.round(d.x || 0) + ', y ' + Math.round(d.y || 0) + ', z ' + Math.round(d.z || 0) + ' mm');
      addRow(tbl, 'Orientation', d.facing ? 'faces ' + d.facing : (d.rot !== undefined ? d.rot + '°' : 'faces S'));
      if (d.w || d.d || d.h) addRow(tbl, 'Nominal size', [d.w, d.d, d.h].map(function (v) { return v ? Math.round(v) : '—'; }).join(' × ') + ' mm (w × d × h)');
    } else {
      box.appendChild(h('div', 'd2-prop-head', d.shortName || d.id));
      addRow(tbl, 'Id', d.id);
      if (d.name) addRow(tbl, 'Name', d.name);
      addRow(tbl, 'Category', (d.category || '—') + (d.subtype ? ' · ' + d.subtype : ''));
      addRow(tbl, 'Source', d.isRoomFurniture ? 'movable room furniture (data/room_furniture.js)' : 'fixed built-in (data/furniture.js)');
      if (d.widthMm) addRow(tbl, 'Declared size', [d.widthMm, d.depthMm, d.heightMm].map(function (v) { return v ? Math.round(v) : '—'; }).join(' × ') + ' mm');
    }
    addRow(tbl, 'Bounding box', Math.round(dims.w) + ' × ' + Math.round(dims.d) + ' × ' + Math.round(dims.h) + ' mm (X × Y × Z)');
    addRow(tbl, 'Extent X', Math.round(bb.min.x) + ' … ' + Math.round(bb.max.x) + ' mm');
    addRow(tbl, 'Extent Y', Math.round(bb.min.y) + ' … ' + Math.round(bb.max.y) + ' mm');
    addRow(tbl, 'Extent Z', Math.round(bb.min.z) + ' … ' + Math.round(bb.max.z) + ' mm (top ' + Math.round(bb.max.z - FLOOR_Z[p.floor]) + ' mm above floor)');
    addRow(tbl, 'Footprint', ((dims.w * dims.d) / 1e6).toFixed(2) + ' m²');
    // Clearances from the object's bounding box to the surrounding wall faces (room outline, plan)
    var cl = clearances(o);
    if (cl) {
      addRow(tbl, 'Clearance N', cl.N);
      addRow(tbl, 'Clearance S', cl.S);
      addRow(tbl, 'Clearance E', cl.E);
      addRow(tbl, 'Clearance W', cl.W);
    }
    box.appendChild(tbl);
    if (p.kind === 'item') {
      var mt = h('div', 'd2-sec-title', 'Materials');
      box.appendChild(mt);
      var t2 = h('table', 'd2-props');
      var slots = {};
      Object.keys(d.mat || {}).forEach(function (k) { slots[k] = d.mat[k]; });
      ['upholstery', 'wood', 'stone', 'metal', 'accent', 'leather'].forEach(function (k) { if (slots[k] === undefined && p.palette[k]) slots[k] = k; });
      Object.keys(slots).forEach(function (k) {
        var v = slots[k];
        var spec = typeof v === 'string' ? p.palette[v] : v;
        var sw = h('span', 'd2-swatch');
        if (spec && spec.tone && /^#[0-9a-fA-F]{3,8}$/.test(spec.tone)) sw.style.background = spec.tone;
        var wrap = h('span');
        wrap.appendChild(sw);
        wrap.appendChild(document.createTextNode(' ' + (typeof v === 'string' && v !== k ? v + ' → ' : '') + specText(spec)));
        addRow(t2, k, wrap);
      });
      box.appendChild(t2);
    } else if (d.description) {
      box.appendChild(h('div', 'd2-desc', d.description));
    }
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------
  function injectCSS() {
    var css = [
      '.d2-root{position:fixed;left:0;right:0;bottom:0;display:grid;grid-template-columns:270px 1fr 330px;gap:10px;padding:10px;box-sizing:border-box;font-family:-apple-system,Segoe UI,Roboto,Inter,sans-serif;color:#e5e7eb;}',
      '.d2-panel{background:rgba(15,20,30,0.92);border:1px solid rgba(255,255,255,0.10);border-radius:12px;padding:10px;overflow:auto;}',
      '.d2-sec-title{font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#93c5fd;margin:10px 0 6px;font-weight:700;}',
      '.d2-sec-title:first-child{margin-top:0;}',
      '.d2-row{display:flex;flex-wrap:wrap;gap:5px;}',
      '.d2-btn{flex:1;min-width:0;padding:6px 7px;border-radius:7px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:#e5e7eb;font-size:11.5px;cursor:pointer;white-space:nowrap;}',
      '.d2-btn.active{background:rgba(56,189,248,0.25);border-color:#38bdf8;color:#fff;}',
      '.d2-btn:disabled{opacity:0.35;cursor:default;}',
      '.d2-select{width:100%;padding:6px;border-radius:7px;background:#0b1220;color:#e5e7eb;border:1px solid rgba(255,255,255,0.15);font-size:12px;}',
      '.d2-rooms{display:grid;grid-template-columns:1fr;gap:3px;max-height:260px;overflow:auto;}',
      '.d2-roombtn{text-align:left;padding:5px 8px;border-radius:6px;border:1px solid transparent;background:rgba(255,255,255,0.03);color:#d1d5db;font-size:11.5px;cursor:pointer;}',
      '.d2-roombtn.active{border-color:#f59e0b;background:rgba(245,158,11,0.18);color:#fff;}',
      '.d2-chk{display:flex;gap:6px;align-items:center;font-size:11.5px;color:#cbd5e1;margin:3px 0;cursor:pointer;}',
      '.d2-main{position:relative;display:flex;flex-direction:column;min-width:0;}',
      '.d2-tabs{display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;}',
      '.d2-tab{padding:7px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(15,20,30,0.9);color:#cbd5e1;font-size:12px;cursor:pointer;}',
      '.d2-tab.active{background:#0ea5e9;border-color:#38bdf8;color:#fff;font-weight:700;}',
      '.d2-tab:disabled{opacity:0.35;cursor:default;}',
      '.d2-tab kbd{font-family:inherit;font-size:10px;opacity:0.75;margin-left:4px;}',
      '.d2-view{position:relative;flex:1;border-radius:12px;overflow:hidden;background:#f8f7f4;border:1px solid rgba(255,255,255,0.12);}',
      '.d2-view canvas,.d2-view svg{position:absolute;left:0;top:0;width:100%;height:100%;}',
      '.d2-view canvas{pointer-events:none;}',
      '.d2-view svg.under{pointer-events:none;}',
      '.d2-title{position:absolute;left:12px;top:10px;background:rgba(15,23,42,0.85);color:#fff;padding:6px 10px;border-radius:8px;font-size:12.5px;font-weight:600;pointer-events:none;}',
      '.d2-hud{position:absolute;right:10px;bottom:10px;background:rgba(15,23,42,0.85);color:#e2e8f0;padding:5px 9px;border-radius:8px;font:11px ui-monospace,Menlo,monospace;pointer-events:none;}',
      '.d2-readout{margin-top:6px;padding:8px;border-radius:8px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);font-size:12px;line-height:1.45;color:#d1fae5;min-height:18px;}',
      '.d2-props{width:100%;border-collapse:collapse;font-size:11.5px;}',
      '.d2-props th{text-align:left;color:#94a3b8;font-weight:500;padding:3px 6px 3px 0;vertical-align:top;width:38%;}',
      '.d2-props td{color:#f1f5f9;padding:3px 0;}',
      '.d2-prop-head{font-size:14px;font-weight:700;color:#fff;margin-bottom:6px;}',
      '.d2-hint,.d2-desc{font-size:11.5px;color:#94a3b8;line-height:1.45;}',
      '.d2-objlist{display:flex;flex-direction:column;gap:3px;}',
      '.d2-objbtn{text-align:left;font-size:11px;padding:4px 6px;border-radius:6px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.03);color:#cbd5e1;cursor:pointer;}',
      '.d2-swatch{display:inline-block;width:12px;height:12px;border-radius:3px;border:1px solid rgba(0,0,0,0.3);vertical-align:-2px;background:#888;}',
      '.d2-grid line{stroke:#e5e2db;stroke-width:0.6;} .d2-grid line.major{stroke:#d6d1c6;stroke-width:1;}',
      '.d2-room{fill:#fbfaf7;stroke:none;} .d2-room.active{fill:#fff6e5;}',
      '.d2-wall{fill:#3f3a35;stroke:#1f1b18;stroke-width:0.8;} .d2-wall.ext{fill:#2b2723;}',
      '.d2-opening{fill:#f8f7f4;stroke:none;}',
      '.d2-glass-line{stroke:#38a3d6;stroke-width:1.2;}',
      '.d2-door-leaf{stroke:#7c4a1e;stroke-width:2;} .d2-door-arc{fill:none;stroke:#b45309;stroke-width:1;stroke-dasharray:4 3;}',
      '.d2-room-label{font-size:11px;fill:#6b7280;font-weight:600;pointer-events:none;} .d2-room-label.active{fill:#b45309;}',
      '.d2-face{fill:#ece7df;stroke:#3f3a35;stroke-width:1.2;} .d2-face.far{fill:#e2dccf;}',
      '.d2-glass{fill:rgba(125,190,225,0.35);stroke:#2b7fb0;stroke-width:1;}',
      '.d2-door-el{fill:rgba(180,120,60,0.10);stroke:#b45309;stroke-width:1;stroke-dasharray:5 3;}',
      '.d2-floorline{stroke:#1f2937;stroke-width:2.4;} .d2-ceilline{stroke:#475569;stroke-width:1.2;stroke-dasharray:6 4;}',
      '.d2-cut{fill:#3f3a35;}',
      '.d2-dim,.d2-dim-ext{stroke:#334155;stroke-width:0.9;} .d2-dim-ext{stroke-dasharray:2 2;}',
      '.d2-dim-txt{font:10.5px ui-monospace,Menlo,monospace;fill:#0f172a;paint-order:stroke;stroke:#f8f7f4;stroke-width:3px;}',
      '.d2-dim.small,.d2-dim-ext.small{stroke:#64748b;} .d2-dim-txt.small{font-size:9.5px;fill:#334155;}',
      '.d2-dim.sel,.d2-dim-ext.sel{stroke:#0284c7;} .d2-dim-txt.sel{fill:#0369a1;font-weight:700;}',
      '.d2-dim.meas{stroke:#059669;stroke-width:1.8;} .d2-dim-txt.meas{fill:#065f46;font-weight:700;font-size:12px;}',
      '.d2-meas-aux{stroke:#10b981;stroke-width:0.8;stroke-dasharray:3 3;}',
      '.d2-meas-pt{fill:#10b981;stroke:#fff;stroke-width:1.5;}',
      '.d2-area{fill:rgba(16,185,129,0.12);stroke:#059669;stroke-width:1.5;stroke-dasharray:5 3;} .d2-area.closed{fill:rgba(16,185,129,0.22);stroke-dasharray:none;}',
      '.d2-area-txt{font:700 13px -apple-system,sans-serif;fill:#065f46;paint-order:stroke;stroke:#fff;stroke-width:3px;}',
      '.d2-snap{fill:none;stroke:#f59e0b;stroke-width:2;}',
      '.d2-sel{fill:rgba(56,189,248,0.06);stroke:#0ea5e9;stroke-width:1.6;stroke-dasharray:6 3;}',
      '.d2-sel-room{fill:rgba(245,158,11,0.10);stroke:#f59e0b;stroke-width:2;}',
      '.d2-mode-btn{margin-left:8px;}'
    ].join('\n');
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }

  function btn(text, cls, onClick, title) {
    var b = h('button', cls || 'd2-btn', text);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }

  function buildUI(mount) {
    injectCSS();
    var root = h('div', 'd2-root');
    el.root = root;
    // LEFT
    var left = h('div', 'd2-panel');
    left.appendChild(h('div', 'd2-sec-title', '🔀 Project version'));
    if (window.ProjectVersion) {
      var pvSel = h('select', 'd2-select');
      window.ProjectVersion.list.forEach(function (pv) { var o = h('option', null, pv.name); o.value = pv.id; if (pv.id === window.ProjectVersion.id) o.selected = true; pvSel.appendChild(o); });
      pvSel.addEventListener('change', function () { window.ProjectVersion.set(pvSel.value); var q = new URLSearchParams(window.location.search); q.set('pv', pvSel.value); window.location.search = q.toString(); });
      left.appendChild(pvSel);
    }
    left.appendChild(h('div', 'd2-sec-title', '🛋️ Interior design (as in the 3D walkthrough)'));
    var dSel = h('select', 'd2-select');
    var off = h('option', null, 'Off — base model furniture only'); off.value = '__off'; dSel.appendChild(off);
    (window.INTERIOR_DESIGNS ? window.INTERIOR_DESIGNS.versions : []).forEach(function (v) { var o = h('option', null, v.name); o.value = v.id; dSel.appendChild(o); });
    dSel.value = S.designOn ? (S.designId || (window.INTERIOR_DESIGNS && window.INTERIOR_DESIGNS.versions[0].id)) : '__off';
    dSel.addEventListener('change', function () {
      if (dSel.value === '__off') S.designOn = false; else { S.designOn = true; S.designId = dSel.value; }
      S.selected = null; buildItems(); applyStyle(); rebuildSnap(); savePrefs(); renderInspector(); requestRender();
    });
    left.appendChild(dSel);

    left.appendChild(h('div', 'd2-sec-title', '🏠 Floor'));
    var fr = h('div', 'd2-row');
    el.floorBtns = {};
    [['ground', 'Parter'], ['upper', 'Piętro'], ['basement', 'Piwnica']].forEach(function (f) {
      var b = btn(f[1], 'd2-btn', function () { setFloor(f[0]); });
      el.floorBtns[f[0]] = b; fr.appendChild(b);
    });
    left.appendChild(fr);
    left.appendChild(h('div', 'd2-sec-title', '🚪 Room (click, or double-click in the plan)'));
    el.roomList = h('div', 'd2-rooms');
    left.appendChild(el.roomList);

    left.appendChild(h('div', 'd2-sec-title', '🛠️ Tools'));
    var tr = h('div', 'd2-row');
    el.toolBtns = {};
    [['select', '🖱 Select (V)'], ['measure', '📏 Measure (M)'], ['area', '⬛ Area (A)']].forEach(function (t) {
      var b = btn(t[1], 'd2-btn', function () { setTool(t[0]); });
      el.toolBtns[t[0]] = b; tr.appendChild(b);
    });
    left.appendChild(tr);
    var tr2 = h('div', 'd2-row'); tr2.style.marginTop = '5px';
    tr2.appendChild(btn('✕ Clear (Esc)', 'd2-btn', clearTools));
    tr2.appendChild(btn('⤢ Fit (F)', 'd2-btn', function () { fitCam(); rebuildSnap(); requestRender(); }));
    left.appendChild(tr2);
    el.readout = h('div', 'd2-readout', 'Select tool: click any object to see its properties.');
    left.appendChild(el.readout);

    left.appendChild(h('div', 'd2-sec-title', '👁 Layers & style'));
    [['design', 'Interior design items'], ['builtins', 'Built-in joinery (kitchen, pantry, laundry…)'], ['pendants', 'Pendant lamps in plan'], ['dims', 'Dimensions'], ['grid', 'Grid'], ['labels', 'Room labels']].forEach(function (L) {
      var lab = h('label', 'd2-chk');
      var c = h('input'); c.type = 'checkbox'; c.checked = S.layers[L[0]];
      c.addEventListener('change', function () { S.layers[L[0]] = c.checked; savePrefs(); rebuildSnap(); requestRender(); });
      lab.appendChild(c); lab.appendChild(h('span', null, L[1]));
      left.appendChild(lab);
    });
    var sr = h('div', 'd2-row'); sr.style.marginTop = '5px';
    el.styleBtns = {};
    [['rendered', 'Rendered'], ['lines', 'Line drawing']].forEach(function (s) {
      var b = btn(s[1], 'd2-btn', function () { S.style = s[0]; applyStyle(); savePrefs(); refreshButtons(); requestRender(); });
      el.styleBtns[s[0]] = b; sr.appendChild(b);
    });
    left.appendChild(sr);
    var dr = h('div', 'd2-row'); dr.style.marginTop = '5px';
    el.depthBtns = {};
    [['full', 'Elevation: whole room'], ['wall', 'Elevation: ≤1.2 m from wall']].forEach(function (s) {
      var b = btn(s[1], 'd2-btn', function () { S.elevDepth = s[0]; savePrefs(); refreshButtons(); rebuildSnap(); requestRender(); });
      el.depthBtns[s[0]] = b; dr.appendChild(b);
    });
    left.appendChild(dr);

    // MAIN
    var main = h('div', 'd2-main');
    var tabs = h('div', 'd2-tabs');
    el.viewTabs = {};
    VIEW_KEYS.forEach(function (k, i) {
      var b = h('button', 'd2-tab');
      b.type = 'button';
      b.appendChild(document.createTextNode(k === 'plan' ? '⬇ Plan' : '🧱 ' + VIEW_LABEL[k]));
      b.appendChild(h('kbd', null, 'Shift+' + (i + 1)));
      b.addEventListener('click', function () { setView(k); });
      el.viewTabs[k] = b; tabs.appendChild(b);
    });
    main.appendChild(tabs);
    var view = h('div', 'd2-view');
    el.viewport = view;
    el.under = sv('svg', { 'class': 'under' }, view);
    el.canvas = h('canvas');
    view.appendChild(el.canvas);
    el.over = sv('svg', { 'class': 'over' }, view);
    el.title = h('div', 'd2-title', '');
    view.appendChild(el.title);
    el.hud = h('div', 'd2-hud', '');
    view.appendChild(el.hud);
    main.appendChild(view);

    // RIGHT
    el.inspector = h('div', 'd2-panel');

    root.appendChild(left); root.appendChild(main); root.appendChild(el.inspector);
    mount.appendChild(root);
    bindViewport();
  }

  function refreshButtons() {
    Object.keys(el.floorBtns).forEach(function (k) { el.floorBtns[k].classList.toggle('active', k === S.floor); });
    Object.keys(el.toolBtns).forEach(function (k) { el.toolBtns[k].classList.toggle('active', k === S.tool); });
    Object.keys(el.styleBtns).forEach(function (k) { el.styleBtns[k].classList.toggle('active', k === S.style); });
    Object.keys(el.depthBtns).forEach(function (k) { el.depthBtns[k].classList.toggle('active', k === S.elevDepth); });
    var room = currentRoom();
    VIEW_KEYS.forEach(function (k) {
      el.viewTabs[k].classList.toggle('active', k === S.view);
      el.viewTabs[k].disabled = (k !== 'plan' && !room);
    });
    el.roomList.replaceChildren();
    (rooms[S.floor] || []).forEach(function (r) {
      var b = btn(r.name, 'd2-roombtn' + (r.id === S.roomId ? ' active' : ''), function () { setRoom(r.id); });
      el.roomList.appendChild(b);
    });
    el.viewport.style.cursor = S.tool === 'select' ? 'default' : 'crosshair';
  }

  function updateHeader(room) {
    var t = (room ? room.name : 'Whole floor') + ' — ' + VIEW_LABEL[S.view] + (S.view !== 'plan' ? ' (looking ' + { N: 'north', E: 'east', S: 'south', W: 'west' }[S.view] + ' from inside the room)' : '');
    if (window.ProjectVersion && window.ProjectVersion.id !== 'base') t += ' · ' + window.ProjectVersion.version.name;
    el.title.textContent = t;
  }

  // ---------------------------------------------------------------------------
  // Interaction
  // ---------------------------------------------------------------------------
  function setFloor(f) {
    S.floor = f;
    var list = rooms[f] || [];
    if (!list.some(function (r) { return r.id === S.roomId; })) S.roomId = null;
    S.view = 'plan'; S.selected = null; clearTools(true);
    savePrefs(); refreshButtons(); rebuildSnap(); renderInspector(); requestRender();
  }

  function setRoom(id) {
    S.roomId = id; S.selected = null;
    var r = currentRoom();
    if (r) { var key = S.view === 'plan' ? 'plan_' + S.floor : null; if (key) delete S.cam[key]; }
    clearTools(true);
    savePrefs(); refreshButtons(); rebuildSnap(); renderInspector(); requestRender();
  }

  function setView(k) {
    if (k !== 'plan' && !currentRoom()) return;
    S.view = k; clearTools(true);
    savePrefs(); refreshButtons(); requestRender();
    setTimeout(function () { rebuildSnap(); }, 0);
  }

  function setTool(t) {
    S.tool = t; clearTools(true);
    el.readout.textContent = t === 'measure' ? 'Measure: click point 1, then point 2 (snaps to corners & object edges; Shift = orthogonal; Alt = no snap).'
      : t === 'area' ? 'Area: click polygon corners; double-click / Enter / click the first point to close. Shift = orthogonal.'
      : 'Select tool: click any object to see its properties.';
    refreshButtons(); requestRender();
  }

  function clearTools(silent) {
    S.measure = []; S.area = []; S.areaClosed = false; S.snap = null;
    if (!silent && S.tool === 'select') select(null);
    requestRender();
  }

  function rebuildSnap() {
    var room = currentRoom();
    pickables.forEach(function (o) { o.visible = objectVisible(o, room); });
    S._snapCache = snapCandidates();
  }

  function updateMeasureReadout() {
    var F = FRAMES[S.view];
    if (S.tool === 'measure' && S.measure.length) {
      var b = S.measure[1] || S.hover;
      if (!b) return;
      var du = b[0] - S.measure[0][0], dv = b[1] - S.measure[0][1];
      el.readout.textContent = 'Distance ' + fmtLen(Math.hypot(du, dv)) + '\n' + F.uLabel + ' ' + Math.round(Math.abs(du)) + ' mm · ' + F.vLabel + ' ' + Math.round(Math.abs(dv)) + ' mm' + (S.measure[1] ? '' : '  (moving)');
      el.readout.style.whiteSpace = 'pre-line';
    } else if (S.tool === 'area' && S.area.length) {
      var pts = S.area.slice(); if (!S.areaClosed && S.hover) pts.push(S.hover);
      var per = 0; for (var i = 0; i < pts.length - (S.areaClosed ? 0 : 1); i++) { var q = pts[(i + 1) % pts.length]; per += Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]); }
      el.readout.textContent = (pts.length >= 3 ? 'Area ' + (Math.abs(polyArea(pts)) / 1e6).toFixed(3) + ' m²' : 'Area: add at least 3 points') + '\nPerimeter ' + (per / 1000).toFixed(3) + ' m · ' + pts.length + ' points' + (S.areaClosed ? ' (closed)' : '');
      el.readout.style.whiteSpace = 'pre-line';
    }
  }

  function bindViewport() {
    var v = el.over, drag = null;
    v.addEventListener('pointerdown', function (e) {
      v.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, moved: false, button: e.button };
    });
    v.addEventListener('pointermove', function (e) {
      var rect = v.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      if (drag && (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3)) drag.moved = true;
      if (drag && drag.moved && (drag.button === 1 || drag.button === 2 || S.tool === 'select' || e.altKey)) {
        var c = camState();
        c.uc -= (e.clientX - drag.x) / c.scale; c.vc -= (e.clientY - drag.y) / c.scale;
        drag.x = e.clientX; drag.y = e.clientY;
        requestRender();
        return;
      }
      var uv = screenToUV(sx, sy);
      el.hud.textContent = (S.view === 'plan' ? 'X ' + Math.round(-uv[0]) + '  Y ' + Math.round(uv[1]) : 'H ' + Math.round(uv[0]) + '  Z ' + Math.round(-uv[1])) + ' mm' + (S.tool !== 'select' && S.snap ? '  ·  snap: ' + S.snap.label : '');
      if (S.tool !== 'select') {
        S.hover = e.altKey ? screenToUV(sx, sy) : snapAt(sx, sy, e.shiftKey);
        if (e.altKey) S.snap = null;
        updateMeasureReadout();
        requestRender();
      }
    });
    v.addEventListener('pointerup', function (e) {
      var rect = v.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      var wasDrag = drag && drag.moved;
      drag = null;
      if (wasDrag) { rebuildSnap(); return; }
      if (e.button !== 0) return;
      if (S.tool === 'select') {
        var o = pickAt(sx, sy);
        if (o) { select({ kind: o.userData.pick.kind, obj: o, data: o.userData.pick.data }); return; }
        if (S.view === 'plan') {
          var uv = screenToUV(sx, sy), x = -uv[0], y = uv[1];
          var r = (rooms[S.floor] || []).filter(function (rr) { return ptInPoly(x, y, rr.polygon); })[0];
          select(r ? { kind: 'room', data: r } : null);
        } else select(null);
        return;
      }
      var p = e.altKey ? screenToUV(sx, sy) : snapAt(sx, sy, e.shiftKey);
      if (S.tool === 'measure') {
        if (S.measure.length >= 2) S.measure = [];
        S.measure.push(p);
      } else if (S.tool === 'area') {
        if (S.areaClosed) { S.area = []; S.areaClosed = false; }
        if (S.area.length >= 3) {
          var f = uvToScreen(S.area[0][0], S.area[0][1]);
          if (Math.hypot(f[0] - sx, f[1] - sy) < 10) { S.areaClosed = true; updateMeasureReadout(); requestRender(); return; }
        }
        S.area.push(p);
      }
      updateMeasureReadout();
      requestRender();
    });
    v.addEventListener('dblclick', function (e) {
      if (S.tool === 'area' && S.area.length >= 3) { S.areaClosed = true; updateMeasureReadout(); requestRender(); return; }
      if (S.tool === 'select' && S.view === 'plan') {
        var rect = v.getBoundingClientRect(), uv = screenToUV(e.clientX - rect.left, e.clientY - rect.top);
        var r = (rooms[S.floor] || []).filter(function (rr) { return ptInPoly(-uv[0], uv[1], rr.polygon); })[0];
        if (r) setRoom(r.id);
      }
    });
    v.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    v.addEventListener('wheel', function (e) {
      e.preventDefault();
      var rect = v.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      var before = screenToUV(sx, sy), c = camState();
      c.scale = Math.max(0.005, Math.min(3, c.scale * Math.exp(-e.deltaY * 0.0015)));
      var after = screenToUV(sx, sy);
      c.uc += before[0] - after[0]; c.vc += before[1] - after[1];
      requestRender();
      clearTimeout(S._wheelT); S._wheelT = setTimeout(rebuildSnap, 120);
    }, { passive: false });
    window.addEventListener('resize', function () { requestRender(); });
    document.addEventListener('keydown', function (e) {
      if (!el.root || el.root.style.display === 'none') return;
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      var digit = e.code && e.code.indexOf('Digit') === 0 ? parseInt(e.code.slice(5), 10) : NaN;
      if (e.shiftKey && digit >= 1 && digit <= 5) { e.preventDefault(); setView(VIEW_KEYS[digit - 1]); return; }
      if (e.key === 'Escape') { clearTools(); return; }
      if (e.key === 'Enter' && S.tool === 'area' && S.area.length >= 3) { S.areaClosed = true; updateMeasureReadout(); requestRender(); return; }
      if (e.shiftKey || e.metaKey || e.ctrlKey) return;
      if (e.code === 'KeyV') setTool('select');
      if (e.code === 'KeyM') setTool('measure');
      if (e.code === 'KeyA') setTool('area');
      if (e.code === 'KeyF') { fitCam(); rebuildSnap(); requestRender(); }
    });
  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init(mount) {
    loadPrefs();
    var q = new URLSearchParams(window.location.search);
    if (q.get('room')) S.roomId = q.get('room');
    if (q.get('floor')) S.floor = q.get('floor');
    if (q.get('view') && VIEW_KEYS.indexOf(q.get('view')) >= 0) S.view = q.get('view');
    if (q.get('design')) { if (q.get('design') === 'off') S.designOn = false; else { S.designOn = true; S.designId = q.get('design'); } }
    if (q.get('style')) S.style = q.get('style') === 'lines' ? 'lines' : 'rendered';
    processWalls();
    processRooms();
    if (!rooms[S.floor]) S.floor = 'ground';
    if (S.roomId && !(rooms[S.floor] || []).some(function (r) { return r.id === S.roomId; })) {
      // room may be on another floor
      Object.keys(rooms).forEach(function (f) { if ((rooms[f] || []).some(function (r) { return r.id === S.roomId; })) S.floor = f; });
    }
    buildUI(mount);
    initThree();
    buildItems();
    applyStyle();
    if (S.view !== 'plan' && !currentRoom()) S.view = 'plan';
    refreshButtons();
    renderInspector();
    requestAnimationFrame(function () { fitCam(); rebuildSnap(); render(); if (q.get('qa') === '1') runQA(); });
    if (q.get('select')) {
      setTimeout(function () {
        var o = pickables.filter(function (p) { return (p.userData.pick.data.id === q.get('select')); })[0];
        if (o) select({ kind: o.userData.pick.kind, obj: o, data: o.userData.pick.data });
      }, 50);
    }
  }

  // ---------------------------------------------------------------------------
  // Self-test (?qa=1): drives the real event handlers with synthetic input and writes results to #d2-qa
  // ---------------------------------------------------------------------------
  function runQA() {
    var res = [];
    function ok(name, cond, info) { res.push({ test: name, pass: !!cond, info: info || '' }); }
    function ptr(type, x, y, extra) {
      var r = el.over.getBoundingClientRect();
      var ev = new PointerEvent(type, Object.assign({ bubbles: true, clientX: r.left + x, clientY: r.top + y, button: 0, pointerId: 1 }, extra || {}));
      el.over.dispatchEvent(ev);
    }
    function click(x, y, extra) { ptr('pointerdown', x, y, extra); ptr('pointerup', x, y, extra); }
    function key(code, shift) { document.dispatchEvent(new KeyboardEvent('keydown', { code: code, key: code.replace('Key', '').toLowerCase(), shiftKey: !!shift, bubbles: true })); }
    try {
      render();
      var room = currentRoom();
      ok('room focused', !!room, room && room.id);
      var target = pickables.filter(function (o) { return o.visible && o.userData.pick.kind === 'item' && /tub/i.test(o.userData.pick.data.type); })[0] ||
        pickables.filter(function (o) { return o.visible; })[0];
      if (target) {
        var pb = projectBox(target.userData.box);
        click((pb.x0 + pb.x1) / 2, (pb.y0 + pb.y1) / 2);
        ok('select by click', S.selected && S.selected.obj === target, S.selected ? pickName(S.selected.obj) : 'nothing');
        ok('properties panel filled', el.inspector.textContent.indexOf('Bounding box') >= 0, el.inspector.textContent.slice(0, 160));
      }
      ['N', 'E', 'S', 'W'].forEach(function (v, i) { key('Digit' + (i + 2), true); render(); ok('Shift+' + (i + 2) + ' → ' + v + ' elevation', S.view === v, S.view); });
      key('Digit1', true); render(); ok('Shift+1 → plan', S.view === 'plan', S.view);
      rebuildSnap();
      if (room) {
        var bb = room.bbox, c1 = worldToScreen([bb.x1, bb.y0, 0]), c2 = worldToScreen([bb.x0, bb.y1, 0]);
        key('KeyM'); click(c1[0] + 1, c1[1] + 1); click(c2[0] - 1, c2[1] - 1); render();
        var dExp = Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0);
        var dGot = S.measure.length === 2 ? Math.hypot(S.measure[1][0] - S.measure[0][0], S.measure[1][1] - S.measure[0][1]) : -1;
        ok('measure 2 points (snapped to room corners)', Math.abs(dGot - dExp) < 5, 'got ' + Math.round(dGot) + ' mm, expected ' + Math.round(dExp) + ' — readout: ' + el.readout.textContent.replace(/\n/g, ' | '));
        key('KeyA');
        var cs = [[bb.x1, bb.y0], [bb.x0, bb.y0], [bb.x0, bb.y1], [bb.x1, bb.y1]].map(function (p) { return worldToScreen([p[0], p[1], 0]); });
        cs.forEach(function (p, i) { click(p[0] + (i % 3 === 0 ? 1 : -1), p[1] + (i < 2 ? 1 : -1)); });
        el.over.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        render();
        var aGot = S.area.length >= 3 ? Math.abs(polyArea(S.area)) / 1e6 : -1, aExp = Math.abs(polyArea(room.polygon)) / 1e6;
        ok('area polygon closed (snapped)', S.areaClosed && Math.abs(aGot - aExp) < 0.05, 'got ' + aGot.toFixed(3) + ' m², room ' + aExp.toFixed(3) + ' m² — readout: ' + el.readout.textContent.replace(/\n/g, ' | '));
        // perpendicular measure: tub (or first object) top edge midpoint -> north wall face
        if (target) {
          var tb = target.userData.box, mx = (tb.min.x + tb.max.x) / 2;
          var pA = worldToScreen([mx, tb.min.y, 0]), pB = worldToScreen([mx + 150, bb.y0 + 10, 0]);
          key('KeyM'); click(pA[0], pA[1]); click(pB[0], pB[1]); render();
          var dN = S.measure.length === 2 ? Math.hypot(S.measure[1][0] - S.measure[0][0], S.measure[1][1] - S.measure[0][1]) : -1;
          var expN = tb.min.y - bb.y0;
          ok('measure object to wall (perpendicular snap)', Math.abs(dN - expN) < 2, 'got ' + Math.round(dN) + ' mm, expected ' + Math.round(expN) + ' mm (' + (S.snap ? S.snap.label : 'no snap') + ')');
          select({ kind: target.userData.pick.kind, obj: target, data: target.userData.pick.data });
          ok('clearances in properties', el.inspector.textContent.indexOf('Clearance N') >= 0, (el.inspector.textContent.match(/Clearance N.*?\)/) || [''])[0]);
          key('KeyV');
        }
      }
      var s0 = camState().scale;
      el.over.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -300, clientX: 300, clientY: 300 }));
      ok('wheel zoom', camState().scale > s0, s0.toFixed(4) + ' → ' + camState().scale.toFixed(4));
      var cx0 = camState().uc;
      key('KeyV');
      ptr('pointerdown', 300, 300); ptr('pointermove', 380, 300); ptr('pointerup', 380, 300);
      ok('drag pan', Math.abs(camState().uc - cx0) > 1, cx0.toFixed(0) + ' → ' + camState().uc.toFixed(0));
    } catch (err) { ok('no exception', false, String(err && err.stack || err)); }
    var pre = document.createElement('pre');
    pre.id = 'd2-qa';
    pre.style.display = 'none';
    pre.textContent = JSON.stringify(res);
    document.body.appendChild(pre);
    return res;
  }

  window.Design2DViewer = { init: init, state: S, runQA: runQA };
})();
