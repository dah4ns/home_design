/**
 * InteriorDesign — switchable interior design versions for the 3D walkthrough.
 *
 *  - Reads window.INTERIOR_DESIGNS (data/interior_designs.js)
 *  - Builds each version lazily as a THREE.Group of IDModels items under engine.root (mm, Z-up)
 *  - Master toggle, version switcher, per-room toggles, Day/Evening mood, render quality
 *  - Version finishes (floors / wall paint / ceilings / stair oak) are applied as material swaps on
 *    the architecture meshes — geometry is never touched.
 *  - Evening mood: a fixed pool of point lights is assigned to the lamps nearest the camera
 *    (fixed pool → no shader recompiles while walking).
 *  - QA hooks: ?design=<id>&id=0|1&mood=day|evening&quality=high|medium|low&view=<presetId>
 *              &cam=x,y,z,yawDeg,pitchDeg&hideui=1&verify=1
 */
(function () {
  'use strict';

  var STORE_KEY = 'jetski_interior_design_v1';
  var LIGHT_POOL = 8;

  var state = { enabled: true, versionId: null, mood: 'day', quality: 'high', hiddenRooms: {} };
  var engine = null, walk = null, T = null;
  var data = null;
  var built = {};          // versionId -> { group, roomGroups: {roomKey: Group}, lights: [] }
  var lightPool = [];
  var lastLightAssign = 0;
  var ui = {};

  function loadState() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s === 'object') {
          if (typeof s.enabled === 'boolean') state.enabled = s.enabled;
          if (typeof s.versionId === 'string') state.versionId = s.versionId;
          if (s.mood === 'day' || s.mood === 'evening') state.mood = s.mood;
          if (['high', 'medium', 'low'].indexOf(s.quality) >= 0) state.quality = s.quality;
          if (s.hiddenRooms && typeof s.hiddenRooms === 'object') state.hiddenRooms = s.hiddenRooms;
        }
      }
    } catch (e) { /* ignore corrupt state */ }
  }

  function saveState() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* quota */ }
  }

  // ---------------------------------------------------------------------------
  // Version resolution (supports `extends` + palette/finish overrides)
  // ---------------------------------------------------------------------------
  function getVersion(id) {
    var list = data.versions;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function resolvedRoomsRaw(v) {
    var rooms = {};
    if (v.extends) {
      var base = getVersion(v.extends);
      if (base) { var br = resolvedRoomsRaw(base); Object.keys(br).forEach(function (k) { rooms[k] = br[k].slice(); }); }
    }
    Object.keys(v.rooms || {}).forEach(function (k) { rooms[k] = (v.rooms[k] || []).slice(); });
    (v.removeItems || []).forEach(function (rid) {
      Object.keys(rooms).forEach(function (k) { rooms[k] = rooms[k].filter(function (it) { return it.id !== rid; }); });
    });
    var ov = v.itemOverrides || {};
    Object.keys(rooms).forEach(function (k) {
      rooms[k] = rooms[k].map(function (it) {
        if (!it.id || !ov[it.id]) return it;
        var merged = {};
        Object.keys(it).forEach(function (p) { merged[p] = it[p]; });
        Object.keys(ov[it.id]).forEach(function (p) { merged[p] = ov[it.id][p]; });
        return merged;
      });
    });
    return rooms;
  }

  // Design rooms + whole-house project version overrides (index.html) applied on top of every style
  function resolvedRooms(v) {
    var rooms = resolvedRoomsRaw(v);
    var pv = window.ProjectVersion && window.ProjectVersion.version;
    var pd = pv && pv.design;
    if (pd) {
      Object.keys(pd.rooms || {}).forEach(function (k) { rooms[k] = (pd.rooms[k] || []).slice(); });
      Object.keys(pd.addItems || {}).forEach(function (k) { rooms[k] = (rooms[k] || []).concat(pd.addItems[k]); });
      (pd.removeItems || []).forEach(function (rid) {
        Object.keys(rooms).forEach(function (k) { rooms[k] = rooms[k].filter(function (it) { return it.id !== rid; }); });
      });
    }
    return rooms;
  }

  function resolvedPalette(v) {
    var p = {};
    if (v.extends) { var base = getVersion(v.extends); if (base) p = resolvedPalette(base); }
    var named = (typeof v.palette === 'string') ? data.palettes[v.palette] : v.palette;
    Object.keys(named || {}).forEach(function (k) { p[k] = named[k]; });
    Object.keys(v.paletteOverrides || {}).forEach(function (k) { p[k] = v.paletteOverrides[k]; });
    return p;
  }

  function resolvedFinishes(v) {
    var f = {};
    if (v.extends) { var base = getVersion(v.extends); if (base) f = resolvedFinishes(base); }
    Object.keys(v.finishes || {}).forEach(function (k) { f[k] = v.finishes[k]; });
    return f;
  }

  // ---------------------------------------------------------------------------
  // Building
  // ---------------------------------------------------------------------------
  function buildVersion(v) {
    if (built[v.id]) return built[v.id];
    var palette = resolvedPalette(v);
    var rooms = resolvedRooms(v);
    var g = new T.Group();
    g.name = 'interiorDesign_' + v.id;
    var roomGroups = {};
    var lights = [];
    Object.keys(rooms).forEach(function (rk) {
      var rg = new T.Group();
      rg.name = 'room_' + rk;
      rooms[rk].forEach(function (it) {
        var obj = window.IDModels.build(it, palette);
        if (!obj) return;
        obj.userData.room = rk;
        rg.add(obj);
      });
      roomGroups[rk] = rg;
      g.add(rg);
    });
    engine.root.add(g);
    g.updateMatrixWorld(true);
    // Collect light descriptors in world metres
    g.traverse(function (o) {
      if (o.userData && o.userData.lights && o.userData.lights.length) {
        o.userData.lights.forEach(function (L) {
          var p = new T.Vector3(L.x, L.y, L.z);
          o.localToWorld(p); // root scale → metres
          lights.push({ pos: p, color: new T.Color(L.color), intensity: L.intensity, distance: L.distance, room: o.userData.room || (o.parent && o.parent.userData.room) });
        });
      }
    });
    // propagate room key for light filtering
    Object.keys(roomGroups).forEach(function (rk) {
      roomGroups[rk].traverse(function (o) { if (o.userData) o.userData.room = rk; });
    });
    built[v.id] = { group: g, roomGroups: roomGroups, lights: lights, version: v };
    return built[v.id];
  }

  var BLOCKING_TYPES = { sofa: 1, armchair: 1, ottoman: 1, diningTable: 1, bed: 1, bookcase: 1, desk: 1, hearthWall: 1, mediaWall: 1,
    tvConsole: 1, bench: 1, windowSeat: 1, plant: 1, vanity: 1, bathtub: 1, treadmill: 1, bike: 1, weightRack: 1, sideTable: 1,
    coffeeTable: 1, outdoorLounge: 1, nightstand: 1, diningChair: 1, barStool: 1, officeChair: 1 };

  function hidesRoomFurniture() {
    if (!state.enabled || !data) return false;
    var v = getVersion(state.versionId);
    return !!v && v.replacesRoomFurniture !== false;
  }

  // Floor-standing design items block walking (floor 0 = ground, 1 = upper)
  function collisionBoxes(floor) {
    if (!state.enabled || !T) return [];
    var b = built[state.versionId];
    if (!b) return [];
    var out = [];
    var tmp = new T.Box3();
    Object.keys(b.roomGroups).forEach(function (rk) {
      if (state.hiddenRooms[rk]) return;
      b.roomGroups[rk].children.forEach(function (o) {
        var it = o.userData.item;
        if (!it || !BLOCKING_TYPES[it.type] || it.noCollide) return;
        var z = it.z || 0;
        if ((floor === 1) !== (z > 2500)) return;
        tmp.setFromObject(o);
        out.push({ x0: tmp.min.x * 1000, x1: tmp.max.x * 1000, y0: tmp.min.y * 1000, y1: tmp.max.y * 1000, wallId: 'ID_' + (it.id || it.type), isFurniture: true });
      });
    });
    return out;
  }

  function applyVisibility() {
    Object.keys(built).forEach(function (id) {
      var b = built[id];
      var on = state.enabled && id === state.versionId;
      b.group.visible = on;
      Object.keys(b.roomGroups).forEach(function (rk) { b.roomGroups[rk].visible = !state.hiddenRooms[rk]; });
    });
    var v = getVersion(state.versionId);
    if (window.__setArchFinishes) window.__setArchFinishes(state.enabled && v ? resolvedFinishes(v) : {});
    engine.setMood(state.mood);
    lastLightAssign = 0;
    if (walk && walk.rebuildCollision) walk.rebuildCollision();
  }

  function setVersion(id) {
    var v = getVersion(id) || data.versions[0];
    state.versionId = v.id;
    buildVersion(v);
    applyVisibility();
    refreshUI();
    saveState();
  }

  function setEnabled(on) {
    state.enabled = !!on;
    if (state.enabled) buildVersion(getVersion(state.versionId) || data.versions[0]);
    applyVisibility();
    refreshUI();
    saveState();
  }

  function setMood(m) {
    state.mood = m === 'evening' ? 'evening' : 'day';
    engine.setMood(state.mood);
    lastLightAssign = 0;
    refreshUI();
    saveState();
  }

  function setQuality(q) {
    state.quality = q;
    engine.setQuality(q);
    refreshUI();
    saveState();
  }

  function setRoomVisible(rk, on) {
    if (on) delete state.hiddenRooms[rk]; else state.hiddenRooms[rk] = true;
    applyVisibility();
    refreshUI();
    saveState();
  }

  // ---------------------------------------------------------------------------
  // Evening light pool
  // ---------------------------------------------------------------------------
  function ensureLightPool() {
    if (lightPool.length) return;
    for (var i = 0; i < LIGHT_POOL; i++) {
      var L = new T.PointLight(0xffcf94, 0, 5, 2);
      L.castShadow = false;
      engine.interiorLights.add(L);
      lightPool.push(L);
    }
  }

  function assignLights(camPosMm) {
    ensureLightPool();
    var b = built[state.versionId];
    var cands = (state.enabled && b) ? b.lights.filter(function (L) { return !state.hiddenRooms[L.room]; }) : [];
    var cx = camPosMm[0] * 0.001, cy = camPosMm[1] * 0.001, cz = camPosMm[2] * 0.001;
    cands.sort(function (a, c) {
      return (Math.pow(a.pos.x - cx, 2) + Math.pow(a.pos.y - cy, 2) + Math.pow(a.pos.z - cz, 2) * 4) -
             (Math.pow(c.pos.x - cx, 2) + Math.pow(c.pos.y - cy, 2) + Math.pow(c.pos.z - cz, 2) * 4);
    });
    for (var i = 0; i < lightPool.length; i++) {
      var P = lightPool[i], c = cands[i];
      if (c) { P.position.copy(c.pos); P.color.copy(c.color); P.intensity = c.intensity; P.distance = c.distance; }
      else { P.intensity = 0; }
    }
  }

  // ---------------------------------------------------------------------------
  // UI (safe DOM construction only)
  // ---------------------------------------------------------------------------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function injectStyles() {
    var css = [
      '.idp-section{border:1px solid rgba(255,255,255,0.14);border-radius:12px;padding:10px;background:linear-gradient(160deg,rgba(201,167,127,0.12),rgba(16,20,28,0.2));}',
      '.idp-row{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0;}',
      '.idp-btn{flex:1;min-width:0;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:#f3f4f6;font-size:11.5px;cursor:pointer;}',
      '.idp-btn.active{background:rgba(201,167,127,0.35);border-color:#c9a77f;}',
      '.idp-ver{display:block;width:100%;text-align:left;padding:8px 10px;margin:5px 0;border-radius:10px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);color:#f3f4f6;cursor:pointer;}',
      '.idp-ver.active{border-color:#c9a77f;background:rgba(201,167,127,0.22);box-shadow:0 0 0 1px rgba(201,167,127,0.4) inset;}',
      '.idp-ver b{display:block;font-size:12.5px;margin-bottom:2px;}',
      '.idp-ver span{display:block;font-size:11px;color:#c7c9cf;line-height:1.35;}',
      '.idp-sw{display:flex;gap:3px;margin-top:5px;}',
      '.idp-sw i{width:16px;height:10px;border-radius:3px;display:inline-block;border:1px solid rgba(0,0,0,0.25);}',
      '.idp-rooms{display:grid;grid-template-columns:1fr 1fr;gap:3px 8px;font-size:11px;color:#d1d5db;margin-top:4px;}',
      '.idp-rooms label{display:flex;gap:5px;align-items:center;cursor:pointer;}',
      '.idp-notes{font-size:11px;color:#cfd2d8;line-height:1.4;margin:6px 0 0 0;padding-left:16px;max-height:220px;overflow:auto;}',
      '.idp-notes li{margin-bottom:4px;}',
      '.idp-master{display:flex;justify-content:space-between;align-items:center;gap:8px;}',
      '.idp-small{font-size:10.5px;color:#9ca3af;margin-top:6px;}',
      'body.shot-mode .top-bar,body.shot-mode .left-panel,body.shot-mode .minimap-card,body.shot-mode .help-banner,body.shot-mode .bottom-hud,body.shot-mode #crosshair{display:none !important;}'
    ].join('\n');
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }

  function buildUI() {
    injectStyles();
    var panel = document.querySelector('.left-panel');
    if (!panel) return;
    var wrap = el('div');
    var sec = el('div', 'idp-section');
    var title = el('div', 'section-title');
    title.appendChild(el('span', null, '🛋️ Interior Design'));
    wrap.appendChild(title);

    // Whole-house project version (also selectable on index.html) — switching reloads the model
    if (window.ProjectVersion) {
      var pvRow = el('div', 'idp-small', 'Project version (whole house)');
      sec.appendChild(pvRow);
      var sel = el('select', 'mat-select');
      window.ProjectVersion.list.forEach(function (pv) {
        var o = el('option', null, pv.name);
        o.value = pv.id;
        if (pv.id === window.ProjectVersion.id) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener('change', function () {
        window.ProjectVersion.set(sel.value);
        var q = new URLSearchParams(window.location.search);
        q.set('pv', sel.value);
        window.location.search = q.toString();
      });
      sec.appendChild(sel);
    }

    var master = el('div', 'idp-master');
    var chip = el('label', 'toggle-chip');
    var cb = el('input'); cb.type = 'checkbox'; cb.id = 'idpEnabled';
    chip.appendChild(cb); chip.appendChild(el('span', null, 'Show design (I)'));
    cb.addEventListener('change', function () { setEnabled(cb.checked); });
    master.appendChild(chip);
    sec.appendChild(master);
    ui.enabled = cb;

    sec.appendChild(el('div', 'idp-small', 'Version (V to cycle)'));
    ui.versions = [];
    data.versions.forEach(function (v) {
      var b = el('button', 'idp-ver');
      b.type = 'button';
      b.appendChild(el('b', null, v.name));
      b.appendChild(el('span', null, v.tagline || ''));
      var sw = el('div', 'idp-sw');
      (v.swatches || []).forEach(function (hex) { var i = el('i'); i.style.background = /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : '#888'; sw.appendChild(i); });
      b.appendChild(sw);
      b.addEventListener('click', function () { if (!state.enabled) setEnabled(true); setVersion(v.id); });
      sec.appendChild(b);
      ui.versions.push({ id: v.id, btn: b });
    });

    sec.appendChild(el('div', 'idp-small', 'Lighting mood'));
    var moodRow = el('div', 'idp-row');
    ui.moodDay = el('button', 'idp-btn', '☀️ Day'); ui.moodEve = el('button', 'idp-btn', '🌙 Evening (L)');
    ui.moodDay.type = ui.moodEve.type = 'button';
    ui.moodDay.addEventListener('click', function () { setMood('day'); });
    ui.moodEve.addEventListener('click', function () { setMood('evening'); });
    moodRow.appendChild(ui.moodDay); moodRow.appendChild(ui.moodEve);
    sec.appendChild(moodRow);

    sec.appendChild(el('div', 'idp-small', 'Render quality (AO, shadows, resolution)'));
    var qRow = el('div', 'idp-row');
    ui.q = {};
    ['high', 'medium', 'low'].forEach(function (q) {
      var b = el('button', 'idp-btn', q.charAt(0).toUpperCase() + q.slice(1));
      b.type = 'button';
      b.addEventListener('click', function () { setQuality(q); });
      qRow.appendChild(b); ui.q[q] = b;
    });
    sec.appendChild(qRow);

    sec.appendChild(el('div', 'idp-small', 'Rooms'));
    var roomsBox = el('div', 'idp-rooms');
    ui.rooms = {};
    Object.keys(data.rooms).forEach(function (rk) {
      var lab = el('label');
      var rc = el('input'); rc.type = 'checkbox';
      rc.addEventListener('change', function () { setRoomVisible(rk, rc.checked); });
      lab.appendChild(rc); lab.appendChild(el('span', null, data.rooms[rk].label));
      roomsBox.appendChild(lab);
      ui.rooms[rk] = rc;
    });
    sec.appendChild(roomsBox);

    sec.appendChild(el('div', 'idp-small', 'Designer notes for this version'));
    ui.notes = el('ul', 'idp-notes');
    sec.appendChild(ui.notes);

    wrap.appendChild(sec);
    panel.insertBefore(wrap, panel.firstChild);

    // Top-bar quick toggle next to Furniture button (if present)
    var furnBtn = document.getElementById('toggleFurnitureTopBtn');
    if (furnBtn && furnBtn.parentNode) {
      var tb = el('button', furnBtn.className, '🛋️ Design: ON');
      tb.type = 'button';
      tb.id = 'toggleDesignTopBtn';
      tb.addEventListener('click', function () { setEnabled(!state.enabled); });
      furnBtn.parentNode.insertBefore(tb, furnBtn.nextSibling);
      ui.topBtn = tb;
    }

    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'KeyI') setEnabled(!state.enabled);
      if (e.code === 'KeyV') {
        var ids = data.versions.map(function (v) { return v.id; });
        var idx = ids.indexOf(state.versionId);
        if (!state.enabled) setEnabled(true);
        setVersion(ids[(idx + 1) % ids.length]);
      }
      if (e.code === 'KeyL') setMood(state.mood === 'day' ? 'evening' : 'day');
    });
  }

  function refreshUI() {
    if (!ui.enabled) return;
    ui.enabled.checked = state.enabled;
    ui.versions.forEach(function (o) { o.btn.classList.toggle('active', o.id === state.versionId); o.btn.style.opacity = state.enabled ? '1' : '0.55'; });
    ui.moodDay.classList.toggle('active', state.mood === 'day');
    ui.moodEve.classList.toggle('active', state.mood === 'evening');
    Object.keys(ui.q).forEach(function (q) { ui.q[q].classList.toggle('active', q === state.quality); });
    Object.keys(ui.rooms).forEach(function (rk) { ui.rooms[rk].checked = !state.hiddenRooms[rk]; });
    if (ui.topBtn) { ui.topBtn.textContent = state.enabled ? '🛋️ Design: ON' : '🛋️ Design: OFF'; ui.topBtn.classList.toggle('active', state.enabled); }
    ui.notes.replaceChildren();
    var v = getVersion(state.versionId);
    ((v && v.notes) || []).forEach(function (n) { ui.notes.appendChild(el('li', null, n)); });
  }

  // ---------------------------------------------------------------------------
  // Verification: world-space bounding boxes of every design item (for tools/verify)
  // ---------------------------------------------------------------------------
  function itemBoxes(versionId) {
    var v = getVersion(versionId);
    if (!v) return [];
    var b = buildVersion(v);
    b.group.updateMatrixWorld(true);
    var out = [];
    Object.keys(b.roomGroups).forEach(function (rk) {
      b.roomGroups[rk].children.forEach(function (o) {
        var box = new T.Box3().setFromObject(o);
        // world metres → mm
        out.push({ room: rk, id: o.userData.item.id || null, type: o.userData.item.type,
          min: [Math.round(box.min.x * 1000), Math.round(box.min.y * 1000), Math.round(box.min.z * 1000)],
          max: [Math.round(box.max.x * 1000), Math.round(box.max.y * 1000), Math.round(box.max.z * 1000)],
          item: o.userData.item });
      });
    });
    return out;
  }

  function writeVerifyOutput() {
    var res = { versions: {} };
    data.versions.forEach(function (v) { res.versions[v.id] = itemBoxes(v.id); });
    var pre = document.createElement('pre');
    pre.id = 'interiorVerifyOut';
    pre.style.display = 'none';
    pre.textContent = JSON.stringify(res);
    document.body.appendChild(pre);
  }

  // ---------------------------------------------------------------------------
  // Init / per-frame
  // ---------------------------------------------------------------------------
  function applyUrlParams() {
    var q = new URLSearchParams(window.location.search);
    if (q.get('design')) state.versionId = q.get('design');
    if (q.get('id') === '0') state.enabled = false;
    if (q.get('id') === '1') state.enabled = true;
    if (q.get('mood')) state.mood = q.get('mood') === 'evening' ? 'evening' : 'day';
    if (q.get('quality')) state.quality = q.get('quality');
    if (q.get('hideui') === '1') document.body.classList.add('shot-mode');
    return q;
  }

  function init(eng, walkApi) {
    engine = eng; walk = walkApi; T = eng.THREE;
    data = window.INTERIOR_DESIGNS;
    if (!data || !data.versions || !data.versions.length) { console.warn('InteriorDesign: no versions'); return; }
    loadState();
    var q = applyUrlParams();
    if (!getVersion(state.versionId)) state.versionId = data.versions[0].id;
    buildUI();
    engine.setQuality(state.quality);
    if (state.enabled) buildVersion(getVersion(state.versionId));
    applyVisibility();
    refreshUI();
    if (walk) {
      if (q.get('view')) walk.teleport(q.get('view'));
      if (q.get('cam')) {
        var c = q.get('cam').split(',').map(Number);
        if (c.length >= 5 && c.every(function (n) { return isFinite(n); })) walk.setCamera(c[0], c[1], c[2], c[3] * Math.PI / 180, c[4] * Math.PI / 180);
      }
    }
    if (q.get('verify') === '1') { writeVerifyOutput(); window.__haltRender = true; }
  }

  function update(camPosMm, footZ, now) {
    if (!engine) return;
    if (state.mood === 'evening' && (now - lastLightAssign > 400)) {
      lastLightAssign = now;
      assignLights(camPosMm);
    }
  }

  window.InteriorDesign = {
    // Pure resolution of a design version (layout + palette + finishes), incl. project-version overrides.
    // Usable without init() (e.g. furniture_layout.html 2D viewer).
    resolve: function (id) {
      data = data || window.INTERIOR_DESIGNS;
      var v = getVersion(id) || data.versions[0];
      return { version: v, rooms: resolvedRooms(v), palette: resolvedPalette(v), finishes: resolvedFinishes(v) };
    },
    listVersions: function () { return (data || window.INTERIOR_DESIGNS).versions.slice(); },
    init: init,
    update: update,
    setEnabled: setEnabled,
    setVersion: setVersion,
    setMood: setMood,
    setQuality: setQuality,
    setRoomVisible: setRoomVisible,
    itemBoxes: itemBoxes,
    hidesRoomFurniture: hidesRoomFurniture,
    collisionBoxes: collisionBoxes,
    getState: function () { return JSON.parse(JSON.stringify(state)); }
  };
})();
