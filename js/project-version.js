/**
 * ProjectVersion — applies the selected whole-house variant (data/project_versions.js) to the seed data.
 *
 * Load order in every page: data/*.js  →  data/project_versions.js  →  js/project-version.js  →  services.
 * The selected version comes from `?pv=<id>` (wins, and is remembered) or localStorage, default 'base'.
 * Patches are applied to a deep clone of the seed data; the clone replaces the globals only if every
 * patch succeeded, so a broken variant falls back to the untouched base model.
 *
 * Also usable from Node (tools/verify) via ProjectVersion.applyPatches(globals, versionId).
 */
(function (root) {
  'use strict';

  var cfg = root.PROJECT_VERSIONS || { versions: [{ id: 'base', name: 'Base design', architecture: [] }], storageKey: 'jetski_project_version' };
  var KEY = cfg.storageKey || 'jetski_project_version';

  // --- forking: `extends: '<parentId>'` ----------------------------------------------------------
  // A forked version inherits everything from its parent and adds its own declarations on top:
  //   architecture: parent patches, then child patches     allowedArchChanges: union
  //   design.rooms: parent rooms, child rooms replace same-named rooms
  //   design.addItems: concatenated per room               design.removeItems: concatenated
  //   changes: the child's own list; the parent's (resolved) list is exposed as `inheritedChanges`.
  var resolvedCache = {};
  function rawById(id) {
    for (var i = 0; i < cfg.versions.length; i++) if (cfg.versions[i].id === id) return cfg.versions[i];
    return null;
  }
  function resolve(id, chain) {
    if (resolvedCache[id]) return resolvedCache[id];
    var v = rawById(id);
    if (!v) return null;
    chain = chain || [];
    if (chain.indexOf(id) >= 0) throw new Error('project version fork cycle: ' + chain.concat(id).join(' → '));
    var out = {};
    Object.keys(v).forEach(function (k) { out[k] = v[k]; });
    if (v.extends) {
      var p = resolve(v.extends, chain.concat(id));
      if (!p) throw new Error('project version ' + id + ' extends unknown version ' + v.extends);
      out.parentName = p.name;
      out.commonChanges = (p.commonChanges || []).slice();
      out.lineage = (p.lineage || [p.id]).concat(id);
      out.inheritedChanges = (p.inheritedChanges || []).concat(p.changes || []);
      out.architecture = (p.architecture || []).concat(v.architecture || []);
      var allowed = (p.allowedArchChanges || []).slice();
      (v.allowedArchChanges || []).forEach(function (a) { if (allowed.indexOf(a) < 0) allowed.push(a); });
      out.allowedArchChanges = allowed;
      var pd = p.design || {}, cd = v.design || {};
      var d = { rooms: {}, addItems: {}, removeItems: [], doorStops: {} };
      [pd, cd].forEach(function (src) {
        Object.keys(src.rooms || {}).forEach(function (k) { d.rooms[k] = src.rooms[k]; });
        Object.keys(src.addItems || {}).forEach(function (k) { d.addItems[k] = (d.addItems[k] || []).concat(src.addItems[k]); });
        d.removeItems = d.removeItems.concat(src.removeItems || []);
        Object.keys(src.doorStops || {}).forEach(function (k) { d.doorStops[k] = src.doorStops[k]; });
      });
      out.design = d;
    } else {
      // root versions (incl. base) start from the changes approved for all versions
      var cm = cfg.common || {};
      out.lineage = [id];
      out.inheritedChanges = [];
      out.commonChanges = (cm.changes || []).slice();
      out.architecture = (cm.architecture || []).concat(v.architecture || []);
      var allowedC = (cm.allowedArchChanges || []).slice();
      (v.allowedArchChanges || []).forEach(function (a) { if (allowedC.indexOf(a) < 0) allowedC.push(a); });
      out.allowedArchChanges = allowedC;
      if (cm.doorStops) {
        var dsC = {};
        Object.keys(cm.doorStops).forEach(function (k) { dsC[k] = cm.doorStops[k]; });
        var vd = v.design || {};
        Object.keys(vd.doorStops || {}).forEach(function (k) { dsC[k] = vd.doorStops[k]; });
        var dC = {};
        Object.keys(vd).forEach(function (k) { dC[k] = vd[k]; });
        dC.doorStops = dsC;
        out.design = dC;
      }
    }
    resolvedCache[id] = out;
    return out;
  }
  var resolvedList = cfg.versions.map(function (v) { return resolve(v.id); });

  function byId(id) { return rawById(id) ? resolve(id) : null; }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // --- patch operations -------------------------------------------------------------------------
  var OPS = {
    // Move a door along its wall: updates the door record and the door notch in BOTH side outerLoops.
    moveDoor: function (data, p, log) {
      var walls = data.walls && data.walls.walls;
      if (!walls) throw new Error('walls data missing');
      var wall = walls.filter(function (w) { return w.id === p.wallId; })[0];
      if (!wall) throw new Error('wall ' + p.wallId + ' not found');
      var door = (wall.doors || []).filter(function (d) { return d.id === p.doorId; })[0];
      if (!door) throw new Error('door ' + p.doorId + ' not found on ' + p.wallId);
      var ax = wall.axis === 'y' ? 1 : 0;        // along-wall coordinate index in [x, y, z]
      var oldS = door.start, oldE = door.end;
      if (!(p.end > p.start)) throw new Error('invalid door extent');
      var a1 = ax === 1 ? wall.y1 : wall.x1, a2 = ax === 1 ? wall.y2 : wall.x2;
      var w0 = Math.min(a1, a2), w1 = Math.max(a1, a2);
      if (p.start < w0 + 50 || p.end > w1 - 50) throw new Error('door outside wall ' + p.wallId);
      (wall.doors || []).concat(wall.openings || []).forEach(function (o) {
        if (o === door) return;
        if (Math.min(o.end, p.end) - Math.max(o.start, p.start) > 0) throw new Error('door overlaps opening ' + o.id);
      });
      var zDoorTop = wall.zBottom + (door.heightMm || 2100) + (door.sillMm || 0);
      (wall.sides || []).forEach(function (side) {
        var hits = 0;
        side.outerLoop.forEach(function (pt) {
          var isNotchZ = (pt[2] === wall.zBottom + (door.sillMm || 0) || pt[2] === zDoorTop);
          if (!isNotchZ) return;
          if (pt[ax] === oldS) { pt[ax] = p.start; hits++; }
          else if (pt[ax] === oldE) { pt[ax] = p.end; hits++; }
        });
        if (hits !== 4) throw new Error('door notch not found on side ' + side.id + ' (' + hits + ' vertices)');
      });
      if (log) log[p.doorId] = { wallId: p.wallId, fromStart: oldS, fromEnd: oldE, fromSwingDir: door.swingDir, fromHingeStart: door.hingeStart };
      door.start = p.start;
      door.end = p.end;
      if (p.swingDir !== undefined) door.swingDir = p.swingDir;
      if (p.hingeStart !== undefined) door.hingeStart = p.hingeStart;
      wall.specs = p.specs ? p.specs : (wall.specs || '') + ' • VARIANT: ' + p.doorId + ' moved to ' + p.start + '..' + p.end + (p.note ? ' (' + p.note + ')' : '');
    }
  };

  function applyPatches(globals, versionId, log) {
    var v = byId(versionId);
    if (!v) throw new Error('unknown project version ' + versionId);
    var data = {
      walls: globals.DEFAULT_WALLS_DATA ? clone(globals.DEFAULT_WALLS_DATA) : null,
      windows: globals.DEFAULT_WINDOWS_DATA ? clone(globals.DEFAULT_WINDOWS_DATA) : null,
      stairs: (globals.DEFAULT_STAIRS_DATA || globals.BUILDING_STAIRS_DATA) ? clone(globals.DEFAULT_STAIRS_DATA || globals.BUILDING_STAIRS_DATA) : null
    };
    (v.architecture || []).forEach(function (p) {
      var fn = OPS[p.op];
      if (!fn) throw new Error('unknown patch op ' + p.op);
      fn(data, p, log);
    });
    return data;
  }

  // --- selection ----------------------------------------------------------------------------------
  function readSelection() {
    var id = null;
    try {
      var q = new URLSearchParams((root.location && root.location.search) || '');
      if (q.get('pv')) {
        id = q.get('pv');
        if (byId(id) && root.localStorage) root.localStorage.setItem(KEY, id);
      }
    } catch (e) { /* no URL in Node */ }
    if (!id) { try { id = root.localStorage && root.localStorage.getItem(KEY); } catch (e2) { id = null; } }
    return byId(id) ? id : 'base';
  }

  var activeId = readSelection();
  var status = { ok: true, error: null };
  var movedDoors = {};   // doorId → original position/swing, for pages that keep their own copies of wall data

  if (root.DEFAULT_WALLS_DATA && (byId(activeId).architecture || []).length) {
    try {
      var patched = applyPatches(root, activeId, movedDoors);
      if (patched.walls) { patched.walls.projectVersion = activeId; root.DEFAULT_WALLS_DATA = patched.walls; root.WALL_DATABASE = patched.walls; }
      if (patched.windows && root.DEFAULT_WINDOWS_DATA) { root.DEFAULT_WINDOWS_DATA = patched.windows; if (root.WINDOW_DATABASE) root.WINDOW_DATABASE = patched.windows; }
      if (patched.stairs) { if (root.DEFAULT_STAIRS_DATA) root.DEFAULT_STAIRS_DATA = patched.stairs; if (root.BUILDING_STAIRS_DATA) root.BUILDING_STAIRS_DATA = patched.stairs; }
    } catch (err) {
      status = { ok: false, error: String(err && err.message || err) };
      if (root.console) root.console.error('ProjectVersion: could not apply "' + activeId + '", showing base model. ' + status.error);
    }
  }

  function set(id) {
    if (!byId(id)) return false;
    try { root.localStorage.setItem(KEY, id); } catch (e) { /* storage blocked */ }
    activeId = id;
    return true;
  }

  // Small badge on every page when a non-base version is active (safe DOM, no innerHTML)
  function badge() {
    if (!root.document || activeId === 'base') return;
    var v = byId(activeId);
    var a = root.document.createElement('a');
    a.href = 'index.html';
    a.title = status.ok ? 'Project version — click to change on the dashboard' : ('Version failed: ' + status.error);
    a.textContent = (status.ok ? '🔀 ' : '⚠️ ') + 'Version: ' + v.name;
    a.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:4px;z-index:9999;padding:3px 10px;border-radius:999px;' +
      'font:600 11px -apple-system,Segoe UI,Roboto,sans-serif;text-decoration:none;color:#fff;' +
      'background:' + (status.ok ? 'rgba(168,85,247,0.92)' : 'rgba(220,38,38,0.92)') + ';box-shadow:0 2px 8px rgba(0,0,0,0.35);';
    root.document.body.appendChild(a);
  }
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', badge);
    else badge();
  }

  root.ProjectVersion = {
    id: activeId,
    get version() { return byId(activeId); },
    list: resolvedList,
    resolve: resolve,
    status: status,
    movedDoors: movedDoors,
    set: set,
    byId: byId,
    applyPatches: applyPatches,
    storageKey: KEY
  };
})(typeof self !== 'undefined' ? self : this);
