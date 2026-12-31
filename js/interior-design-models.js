/**
 * IDModels — parametric, high-detail furniture & decor models for the interior design layer.
 *
 * Conventions (match the walkthrough world):
 *   - Units: millimetres. Z is up.
 *   - Each builder returns a THREE.Group whose origin is the centre of the item's floor footprint.
 *   - Local +Y is the item's FRONT (the side you sit on / look at). Width runs along local X,
 *     depth along local Y, height along Z.
 *   - Materials are resolved through a palette: item.mat.<slot> may be a palette key ('wood',
 *     'upholstery', ...) or an explicit MaterialLib spec object.
 *   - Light-emitting items push descriptors to group.userData.lights (local mm) — the design layer
 *     turns them into PointLights for the "evening" lighting mood.
 */
(function () {
  'use strict';

  var T = window.THREE;
  var A = T.addons;
  var ML = window.ThreeEngine.MaterialLib;

  // ---------------------------------------------------------------------------
  // Material resolution
  // ---------------------------------------------------------------------------
  function resolver(palette, itemMat) {
    var over = itemMat || {};
    return function (slot, fallback) {
      var v = over[slot] !== undefined ? over[slot] : slot;
      var spec;
      if (typeof v === 'string') {
        spec = palette[v] || palette[fallback] || { kind: 'paint', tone: v.charAt(0) === '#' ? v : '#bbbbbb' };
      } else {
        spec = v;
      }
      return ML.make(spec);
    };
  }

  // ---------------------------------------------------------------------------
  // Geometry helpers
  // ---------------------------------------------------------------------------
  // Re-project UVs from local positions (box/triplanar) so textures keep real-world scale (tile = tileMm)
  function boxUV(geom, tileMm) {
    var t = tileMm || 1000;
    var pos = geom.attributes.position;
    if (!geom.attributes.normal) geom.computeVertexNormals();
    var nor = geom.attributes.normal;
    var uv = new Float32Array(pos.count * 2);
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
      if (az >= ax && az >= ay) { uv[i * 2] = x / t; uv[i * 2 + 1] = y / t; }
      else if (ax >= ay) { uv[i * 2] = y / t; uv[i * 2 + 1] = z / t; }
      else { uv[i * 2] = x / t; uv[i * 2 + 1] = z / t; }
    }
    geom.setAttribute('uv', new T.BufferAttribute(uv, 2));
    return geom;
  }

  function mesh(geom, mat, tileMm) {
    if (tileMm !== false) boxUV(geom, tileMm || 1000);
    var m = new T.Mesh(geom, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  // Box centred at (cx, cy) with bottom at z0
  function box(w, d, h, mat, cx, cy, z0, tile) {
    var m = mesh(new T.BoxGeometry(w, d, h), mat, tile);
    m.position.set(cx || 0, cy || 0, (z0 || 0) + h / 2);
    return m;
  }

  function rbox(w, d, h, r, mat, cx, cy, z0, tile) {
    var rr = Math.max(0.5, Math.min(r, w / 2 - 0.5, d / 2 - 0.5, h / 2 - 0.5));
    var m = mesh(new A.RoundedBoxGeometry(w, d, h, 3, rr), mat, tile);
    m.position.set(cx || 0, cy || 0, (z0 || 0) + h / 2);
    return m;
  }

  // Soft upholstered cushion: subdivided box → rounded by radius r → crowned by `puff`
  var cushionCache = {};
  function cushionGeom(w, d, h, r, puff, sideBulge) {
    var key = [w, d, h, r, puff, sideBulge === undefined ? -1 : sideBulge].map(function (v) { return Math.round(v); }).join('_');
    if (cushionCache[key]) return cushionCache[key].clone();
    var sx = Math.max(4, Math.min(16, Math.round(w / 70)));
    var sy = Math.max(4, Math.min(16, Math.round(d / 70)));
    var sz = Math.max(3, Math.min(8, Math.round(h / 50)));
    var g = new T.BoxGeometry(w, d, h, sx, sy, sz);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = A.mergeVertices(g, 0.01);
    var p = g.attributes.position;
    var rr = Math.max(1, Math.min(r, w / 2 - 1, d / 2 - 1, h / 2 - 1));
    var ax = w / 2 - rr, ay = d / 2 - rr, az = h / 2 - rr;
    var v = new T.Vector3(), q = new T.Vector3(), dv = new T.Vector3();
    var pf = puff || 0;
    var sb = sideBulge === undefined ? pf * 0.35 : sideBulge;
    for (var i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i));
      q.set(Math.max(-ax, Math.min(ax, v.x)), Math.max(-ay, Math.min(ay, v.y)), Math.max(-az, Math.min(az, v.z)));
      dv.copy(v).sub(q);
      var len = dv.length();
      if (len > 1e-6) v.copy(q).addScaledVector(dv.multiplyScalar(1 / len), rr);
      var fx = 1 - Math.pow(Math.min(1, Math.abs(v.x) / (w / 2)), 2);
      var fy = 1 - Math.pow(Math.min(1, Math.abs(v.y) / (d / 2)), 2);
      var fz = 1 - Math.pow(Math.min(1, Math.abs(v.z) / (h / 2)), 2);
      if (v.z > 0) v.z += pf * fx * fy;
      else v.z -= pf * 0.25 * fx * fy;
      v.x += Math.sign(v.x) * sb * fy * fz * (Math.abs(v.x) / (w / 2));
      v.y += Math.sign(v.y) * sb * fx * fz * (Math.abs(v.y) / (d / 2));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    cushionCache[key] = g;
    return g.clone();
  }

  function cushion(w, d, h, r, puff, mat, cx, cy, z0, tile) {
    var m = mesh(cushionGeom(w, d, h, r, puff), mat, tile || 250);
    m.position.set(cx || 0, cy || 0, (z0 || 0) + h / 2);
    return m;
  }

  function cyl(rTop, rBot, h, mat, cx, cy, z0, seg) {
    var g = new T.CylinderGeometry(rTop, rBot, h, seg || 24);
    g.rotateX(Math.PI / 2);
    var m = mesh(g, mat);
    m.position.set(cx || 0, cy || 0, (z0 || 0) + h / 2);
    return m;
  }

  // Lathe around Z from [[r, z], ...] profile (z relative to z0)
  function lathe(profile, mat, cx, cy, z0, seg) {
    var pts = profile.map(function (p) { return new T.Vector2(Math.max(0, p[0]), p[1]); });
    var g = new T.LatheGeometry(pts, seg || 40);
    g.rotateX(Math.PI / 2);
    var m = mesh(g, mat, 300);
    m.position.set(cx || 0, cy || 0, z0 || 0);
    return m;
  }

  function roundedRectShape(w, d, r) {
    var s = new T.Shape();
    var x = -w / 2, y = -d / 2, rr = Math.max(0.1, Math.min(r, w / 2, d / 2));
    s.moveTo(x + rr, y);
    s.lineTo(x + w - rr, y); s.quadraticCurveTo(x + w, y, x + w, y + rr);
    s.lineTo(x + w, y + d - rr); s.quadraticCurveTo(x + w, y + d, x + w - rr, y + d);
    s.lineTo(x + rr, y + d); s.quadraticCurveTo(x, y + d, x, y + d - rr);
    s.lineTo(x, y + rr); s.quadraticCurveTo(x, y, x + rr, y);
    return s;
  }

  function ellipseShape(w, d) {
    var s = new T.Shape();
    s.absellipse(0, 0, w / 2, d / 2, 0, Math.PI * 2, false, 0);
    return s;
  }

  function racetrackShape(w, d) { return roundedRectShape(w, d, d / 2 - 0.5); }

  // Extruded slab (table tops, plinths) with soft bevel, bottom at z0
  function slab(shape, thick, mat, z0, bevel, tile) {
    var b = bevel === undefined ? Math.min(6, thick / 4) : Math.min(bevel, thick / 2 - 0.5);
    var g = new T.ExtrudeGeometry(shape, { depth: Math.max(0.5, thick - 2 * Math.max(0, b)), bevelEnabled: b > 0, bevelThickness: Math.max(0, b), bevelSize: Math.max(0, b), bevelSegments: 3, curveSegments: 48 });
    g.translate(0, 0, Math.max(0, b));
    var m = mesh(g, mat, tile === undefined ? 1000 : tile);
    m.position.z = z0 || 0;
    return m;
  }

  function tube(points, radius, mat, closed) {
    var curve = new T.CatmullRomCurve3(points.map(function (p) { return new T.Vector3(p[0], p[1], p[2]); }), !!closed, 'catmullrom', 0.1);
    return mesh(new T.TubeGeometry(curve, Math.max(16, points.length * 12), radius, 12, !!closed), mat, 200);
  }

  function group() { var g = new T.Group(); g.userData.lights = []; return g; }

  function addLight(g, x, y, z, color, intensity, distance) {
    g.userData.lights.push({ x: x, y: y, z: z, color: color || '#ffcf94', intensity: intensity || 1.5, distance: distance || 5 });
  }

  function rnd(seed) {
    var a = (seed || 1) >>> 0;
    return function () { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  }

  function paint(tone, rough) { return ML.make({ kind: 'paint', tone: tone, rough: rough === undefined ? 0.7 : rough }); }

  // ---------------------------------------------------------------------------
  // Models
  // ---------------------------------------------------------------------------
  var B = {};

  // Low-back modular sofa. style: 'modular' (Nordic boucle) | 'channel' (MAG tufted). L-shape via returnW
  B.sofa = function (it, M) {
    var g = group();
    var w = it.w || 3000, d = it.d || 1050, seatH = it.seatH || 420, backH = it.backH || 720;
    var up = M('upholstery'), acc = M('accent', 'upholstery'), acc2 = M('upholstery2', 'upholstery');
    var channel = it.style === 'channel';
    var plinthH = channel ? 90 : 70;
    var plinthMat = channel ? up : M('plinth', 'woodDark');
    var backD = channel ? 260 : 230;
    function run(len, depth, armL, armR) {
      var sg = new T.Group();
      var armW = channel ? 260 : 220;
      sg.add(box(len - 60, depth - 60, plinthH, plinthMat, 0, 0, 0));
      var seatLen = len - (armL ? armW : 0) - (armR ? armW : 0);
      var seatX0 = -len / 2 + (armL ? armW : 0);
      var n = Math.max(1, Math.round(seatLen / (channel ? 1200 : 950)));
      var cw = seatLen / n;
      for (var i = 0; i < n; i++) {
        var cx = seatX0 + cw * (i + 0.5);
        sg.add(cushion(cw - 8, depth - backD - 10, seatH - plinthH, 60, channel ? 18 : 30, up, cx, backD / 2, plinthH));
        if (channel) {
          var rolls = Math.max(3, Math.round(cw / 180));
          for (var r = 0; r < rolls; r++) {
            var rw = cw / rolls;
            sg.add(cushion(rw - 6, backD, backH - seatH + 60, 70, 12, up, cx - cw / 2 + rw * (r + 0.5), -depth / 2 + backD / 2, seatH - 40));
          }
        } else {
          sg.add(cushion(cw - 14, backD, backH - seatH + 40, 90, 40, up, cx, -depth / 2 + backD / 2 + 10, seatH - 30));
        }
      }
      var armH = channel ? backH - 60 : seatH + 130;
      if (armL) sg.add(cushion(armW, depth - 20, armH, 80, 10, up, -len / 2 + armW / 2, 0, plinthH - 10));
      if (armR) sg.add(cushion(armW, depth - 20, armH, 80, 10, up, len / 2 - armW / 2, 0, plinthH - 10));
      return sg;
    }
    if (it.returnW) {
      // L-shape: main run along local X (back at -Y); return on local +X ('right') or -X ('left'), extending toward +Y
      var side = it.returnSide === 'left' ? -1 : 1;
      var mainLen = w - d;
      var main = run(mainLen, d, side < 0 ? false : true, side < 0 ? true : false);
      main.position.x = -side * d / 2;
      g.add(main);
      var corner = new T.Group();
      corner.add(box(d - 60, d - 60, plinthH, plinthMat, 0, 0, 0));
      corner.add(cushion(d - 30, d - 30, seatH - plinthH, 60, 25, up, 0, 0, plinthH));
      corner.add(cushion(d - 20, backD, backH - seatH + 40, 90, 40, up, 0, -d / 2 + backD / 2 + 10, seatH - 30));
      corner.add(cushion(backD, d - 20, backH - seatH + 40, 90, 40, up, side * (d / 2 - backD / 2 - 10), 0, seatH - 30));
      corner.position.x = side * (w / 2 - d / 2);
      g.add(corner);
      var rl = it.returnW - d;
      var ret = run(rl, d, false, true);
      ret.rotation.z = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      ret.position.set(side * (w / 2 - d / 2), d / 2 + rl / 2, 0);
      g.add(ret);
      // main run's arm at corner side is replaced by the corner module
      main.children = main.children.filter(function (c) { return !(Math.abs(c.position.x - side * (mainLen / 2 - 130)) < 20 && c.position.z < plinthH); });
    } else {
      g.add(run(w, d, it.arms !== false, it.arms !== false));
    }
    var pillows = it.pillows !== undefined ? it.pillows : 3;
    var pr = rnd(it.seed || 7);
    var pw = it.returnW ? w - d : w;
    var pOff = it.returnW ? -(it.returnSide === 'left' ? -1 : 1) * d / 2 : 0;
    for (var p = 0; p < pillows; p++) {
      var px = pOff - pw / 2 + 380 + (pw - 760) * (pillows === 1 ? 0.5 : p / (pillows - 1));
      var pm = (p % 2 === 1) ? acc : acc2;
      var pil = cushion(480, 150, 460, 70, 45, pm, px, -d / 2 + backD + 70, seatH - 10, 200);
      pil.rotation.x = -0.32; pil.rotation.z = (pr() - 0.5) * 0.25;
      g.add(pil);
    }
    return g;
  };

  // Lounge chairs. style: 'swivel' (leather tub) | 'boucleRound' | 'slingOak'
  B.armchair = function (it, M) {
    var g = group();
    var w = it.w || 820, d = it.d || 820, seatH = it.seatH || 400;
    var up = M('upholstery'), metal = M('metal');
    if (it.style === 'boucleRound') {
      // barrel chair: low round plinth, wrap-around back/arms, deep seat cushion
      g.add(cyl(w / 2 - 40, w / 2 - 30, 260, up, 0, 0, 0, 48));
      var back = cushion(w - 40, 230, 420, 110, 25, up, 0, -d / 2 + 125, 250);
      g.add(back);
      g.add(cushion(220, d - 200, 330, 100, 20, up, -w / 2 + 110, 30, 250));
      g.add(cushion(220, d - 200, 330, 100, 20, up, w / 2 - 110, 30, 250));
      g.add(cushion(w - 380, d - 260, 170, 70, 30, up, 0, 80, 250));
      return g;
    }
    if (it.style === 'slingOak') {
      var wood = M('wood');
      [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (s) { g.add(box(45, 45, s[1] > 0 ? 560 : 780, wood, s[0] * (w / 2 - 30), s[1] * (d / 2 - 40), 0, 400)); });
      g.add(cushion(w - 80, d - 120, 120, 40, 25, up, 0, 40, 330));
      var back = cushion(w - 80, 120, 520, 50, 25, up, 0, -d / 2 + 90, 420); back.rotation.x = 0.22; g.add(back);
      return g;
    }
    g.add(cyl(240, 280, 18, metal, 0, 0, 0, 40));
    g.add(cyl(30, 30, seatH - 190, metal, 0, 0, 18));
    g.add(rbox(w - 120, d - 140, 60, 25, metal, 0, 0, seatH - 175));
    g.add(cushion(w - 60, d - 120, 160, 60, 28, up, 0, 50, seatH - 120));
    var bk = cushion(w - 20, 170, 400, 85, 20, up, 0, -d / 2 + 95, seatH - 60);
    bk.rotation.x = 0.12;
    g.add(bk);
    g.add(cushion(150, d - 230, 230, 70, 12, up, -w / 2 + 75, -10, seatH - 60));
    g.add(cushion(150, d - 230, 230, 70, 12, up, w / 2 - 75, -10, seatH - 60));
    return g;
  };

  B.ottoman = function (it, M) {
    var g = group();
    var w = it.w || 900, d = it.d || 600, h = it.h || 420;
    if (it.round) { var c = mesh(cushionGeom(w, w, h, w / 2 - 2, 25), M('upholstery'), 250); c.position.z = h / 2; g.add(c); return g; }
    g.add(cushion(w, d, h, 80, 30, M('upholstery'), 0, 0, 0));
    return g;
  };

  // Dining table. shape: 'rect'|'oval'|'racetrack'; base: 'pedestal'|'legs'|'slab'
  B.diningTable = function (it, M) {
    var g = group();
    var w = it.w || 3000, d = it.d || 1050, h = it.h || 750, t = it.top || 40;
    var top = M('top', 'wood'), base = M('base', 'wood');
    var shape = it.shape === 'oval' ? ellipseShape(w, d) : (it.shape === 'racetrack' ? racetrackShape(w, d) : roundedRectShape(w, d, it.radius || 40));
    g.add(slab(shape, t, top, h - t, 6, 1200));
    if (it.base === 'legs') {
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
        g.add(lathe([[0, 0], [28, 0], [36, h - t - 40], [40, h - t], [0, h - t]], base, s[0] * (w / 2 - 160), s[1] * (d / 2 - 140), 0, 24));
      });
    } else if (it.base === 'slab') {
      g.add(rbox(160, d * 0.55, h - t, 20, base, -w / 2 + 420, 0, 0));
      g.add(rbox(160, d * 0.55, h - t, 20, base, w / 2 - 420, 0, 0));
    } else {
      [-1, 1].forEach(function (s) {
        g.add(lathe([[0, 0], [260, 0], [262, 20], [150, 80], [120, h - t - 60], [200, h - t], [0, h - t]], base, s * w * 0.28, 0, 0, 48));
      });
    }
    return g;
  };

  // Upholstered dining chair. style: 'shell' (MAG barrel) | 'oakFrame' (Nordic)
  B.diningChair = function (it, M) {
    var g = group();
    var w = it.w || 500, d = it.d || 540;
    var up = M('upholstery'), wood = M('wood');
    var legMat = it.style === 'shell' ? M('legs', 'woodDark') : wood;
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (s) {
      var leg = lathe([[0, 0], [12, 0], [16, 430], [0, 430]], legMat, s[0] * (w / 2 - 50), s[1] * (d / 2 - 60), 0, 14);
      leg.rotation.x = s[1] * 0.05; leg.rotation.y = -s[0] * 0.05;
      g.add(leg);
    });
    g.add(cushion(w - 20, d - 60, 90, 30, 22, up, 0, 20, 400));
    if (it.style === 'shell') {
      var back = mesh(cushionGeom(w + 20, 120, 380, 55, 14, 6), up, 250);
      back.position.set(0, -d / 2 + 70, 690); back.rotation.x = 0.12;
      g.add(back);
      g.add(cushion(90, d - 120, 200, 40, 6, up, -w / 2 + 40, -20, 470));
      g.add(cushion(90, d - 120, 200, 40, 6, up, w / 2 - 40, -20, 470));
    } else {
      g.add(box(30, 30, 420, wood, -w / 2 + 50, -d / 2 + 60, 430));
      g.add(box(30, 30, 420, wood, w / 2 - 50, -d / 2 + 60, 430));
      var b2 = cushion(w - 60, 70, 230, 30, 14, up, 0, -d / 2 + 55, 590); b2.rotation.x = 0.1; g.add(b2);
    }
    return g;
  };

  B.barStool = function (it, M) {
    var g = group();
    var h = it.h || 650, wood = M('frame', 'wood'), seatM = M('upholstery', 'leather');
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
      var leg = lathe([[0, 0], [14, 0], [16, h - 40], [0, h - 40]], wood, s[0] * 160, s[1] * 160, 0, 14);
      leg.rotation.x = -s[1] * 0.07; leg.rotation.y = s[0] * 0.07;
      g.add(leg);
    });
    g.add(box(330, 22, 22, wood, 0, 175, 260)); g.add(box(330, 22, 22, wood, 0, -175, 260));
    g.add(box(22, 330, 22, wood, 175, 0, 260)); g.add(box(22, 330, 22, wood, -175, 0, 260));
    g.add(cushion(400, 380, 70, 30, 14, seatM, 0, 0, h - 60));
    if (it.back !== false) {
      var bk = cushion(380, 50, 170, 25, 8, seatM, 0, -180, h + 90); bk.rotation.x = 0.12; g.add(bk);
      g.add(box(22, 22, 220, wood, -160, -180, h - 20)); g.add(box(22, 22, 220, wood, 160, -180, h - 20));
    }
    return g;
  };

  // Coffee tables: 'ovalOak' | 'travertineDuo' | 'marbleRect'
  B.coffeeTable = function (it, M) {
    var g = group();
    var w = it.w || 1300, d = it.d || 800, h = it.h || 340;
    if (it.style === 'travertineDuo') {
      var st = M('stone');
      g.add(lathe([[0, 0], [w * 0.33, 0], [w * 0.33, h], [0, h]], st, -w * 0.12, 0, 0, 64));
      g.add(lathe([[0, 0], [w * 0.22, 0], [w * 0.22, h * 0.8], [0, h * 0.8]], st, w * 0.28, d * 0.12, 0, 64));
      return g;
    }
    if (it.style === 'marbleRect') {
      g.add(slab(roundedRectShape(w, d, 25), 45, M('stone2', 'stone'), h - 45, 4, 1600));
      g.add(rbox(w * 0.7, d * 0.55, h - 45, 15, M('woodDark', 'wood'), 0, 0, 0));
      return g;
    }
    var wood = M('top', 'wood');
    g.add(slab(ellipseShape(w, d), 50, wood, h - 50, 10, 1000));
    g.add(slab(ellipseShape(w * 0.62, d * 0.5), h - 50, wood, 0, 6, 1000));
    return g;
  };

  B.sideTable = function (it, M) {
    var g = group();
    var r = (it.w || 450) / 2, h = it.h || 480;
    g.add(lathe([[0, 0], [r * 0.85, 0], [r * 0.6, h * 0.5], [r, h - 30], [r, h], [0, h]], M('top', 'stone'), 0, 0, 0, 48));
    return g;
  };

  B.rug = function (it, M) {
    var g = group();
    var w = it.w || 3000, d = it.d || 2000;
    var shape = it.round ? ellipseShape(w, d) : roundedRectShape(w, d, it.radius || 30);
    var s = slab(shape, it.h || 14, M('rug'), 1, 3, 1000);
    s.castShadow = false;
    g.add(s);
    return g;
  };

  // Curtains with soft wave folds. Local +Y = room side. open: false | 'left' | 'right' (stack side)
  B.curtain = function (it, M) {
    var g = group();
    var w = it.w || 2000, h = it.h || 2700, pitch = it.sheer ? 110 : 150, amp = it.sheer ? 34 : 48;
    var gathered = it.open ? 0.3 : 1.0;
    var cw = w * gathered;
    var segX = Math.max(8, Math.round(cw / 18));
    var geo = new T.PlaneGeometry(cw, h, segX, 12);
    geo.rotateX(Math.PI / 2);
    var p = geo.attributes.position;
    var a = amp * (it.open ? 1.8 : 1.0);
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), z = p.getZ(i);
      p.setY(i, a * Math.sin((x / pitch) * Math.PI * 2) + 6 * Math.sin(x / 37 + z / 300));
    }
    geo.computeVertexNormals();
    var m = mesh(geo, M(it.sheer ? 'sheer' : 'curtain', 'curtain'), 400);
    var cx = 0;
    if (it.open === 'left') cx = -w / 2 + cw / 2;
    if (it.open === 'right') cx = w / 2 - cw / 2;
    var z0 = it.z0 === undefined ? 15 : it.z0;
    m.position.set(cx, 0, z0 + h / 2);
    m.castShadow = !it.sheer;
    g.add(m);
    if (it.track !== false) g.add(box(w + 100, 30, 25, M('metal'), 0, 0, z0 + h + 5));
    return g;
  };

  // Pendants. style: 'lanternCluster' | 'linear' | 'ph' | 'globes' | 'cylinders' | 'dome' | 'ringChandelier'
  B.pendant = function (it, M) {
    var g = group();
    var ceilZ = it.ceilingZ || 2960; // relative to item z (floor)
    var drop = it.drop || 900;
    var cord = M('metal');
    var shadeZ = ceilZ - drop;
    function cordTo(x, y, z) { var c = box(4, 4, Math.max(1, ceilZ - z), cord, x, y, z); c.castShadow = false; g.add(c); }
    if (it.style === 'lanternCluster') {
      var paper = ML.make({ kind: 'paper', tone: '#f4ede1', glow: '#ffd9a6', glowIntensity: 0.45 });
      var pr = rnd(it.seed || 3);
      var n = it.count || 6;
      var spread = it.spread || 420;
      for (var i = 0; i < n; i++) {
        var ang = (i / n) * Math.PI * 2 + pr() * 0.5, rad = 150 + pr() * spread;
        var x = Math.cos(ang) * rad, y = Math.sin(ang) * rad;
        var size = 320 + pr() * 320, z = shadeZ - pr() * (it.stagger || 900);
        var lan = lathe([[0, -size * 0.5], [size * 0.32, -size * 0.42], [size * 0.5, -size * 0.12], [size * 0.5, size * 0.12], [size * 0.32, size * 0.42], [0, size * 0.5]], paper, x, y, z, 36);
        lan.castShadow = false;
        g.add(lan);
        for (var rr = -2; rr <= 2; rr++) {
          var ring = new T.Mesh(new T.TorusGeometry(size * 0.5 * Math.cos(rr * 0.33), 1.8, 4, 40), paint('#d9cdb8', 0.9));
          ring.position.set(x, y, z + Math.sin(rr * 0.33) * size * 0.5);
          g.add(ring);
        }
        cordTo(x, y, z + size * 0.5);
        if (i % 2 === 0) addLight(g, x, y, z, '#ffcf94', 2.2, 7);
      }
      g.add(cyl(60, 60, 20, cord, 0, 0, ceilZ - 20));
      return g;
    }
    if (it.style === 'linear') {
      var L = it.w || 2400;
      g.add(rbox(L, 50, 40, 18, cord, 0, 0, shadeZ));
      var diff = box(L - 40, 30, 6, ML.make({ kind: 'paper', tone: '#fff7ea', glow: '#ffe2b5', glowIntensity: 1.0 }), 0, 0, shadeZ - 4);
      diff.castShadow = false;
      g.add(diff);
      cordTo(-L / 2 + 150, 0, shadeZ + 40); cordTo(L / 2 - 150, 0, shadeZ + 40);
      addLight(g, -L / 4, 0, shadeZ - 80, '#ffd7a6', 1.8, 5); addLight(g, L / 4, 0, shadeZ - 80, '#ffd7a6', 1.8, 5);
      return g;
    }
    if (it.style === 'ph') {
      var white = ML.make({ kind: 'paper', tone: '#f6f4ef', glow: '#fff0d8', glowIntensity: 0.25 });
      [[260, 0], [190, -70], [120, -130]].forEach(function (s) {
        var shade = lathe([[s[0], -40], [s[0] * 0.6, 10], [s[0] * 0.2, 40], [s[0] * 0.18, 42]], white, 0, 0, shadeZ + s[1], 48);
        shade.castShadow = false;
        g.add(shade);
      });
      cordTo(0, 0, shadeZ + 40);
      addLight(g, 0, 0, shadeZ - 120, '#ffd8a8', 2.0, 5);
      return g;
    }
    if (it.style === 'globes') {
      var glass = ML.make({ kind: 'glass', tone: it.tint || '#c69a62', opacity: 0.55, rough: 0.05 });
      var bulb = ML.make({ kind: 'emissive', tone: '#ffe0b0' });
      var pr2 = rnd(it.seed || 9);
      var n2 = it.count || 7;
      for (var k = 0; k < n2; k++) {
        var a2 = k * 2.4, r2 = 120 + pr2() * (it.spread || 380);
        var x2 = Math.cos(a2) * r2, y2 = Math.sin(a2) * r2, z2 = shadeZ - pr2() * (it.stagger || 1100);
        var rad2 = 110 + pr2() * 60;
        var gm = new T.Mesh(new T.SphereGeometry(rad2, 32, 20), glass);
        gm.position.set(x2, y2, z2);
        g.add(gm);
        var bl = new T.Mesh(new T.SphereGeometry(18, 12, 8), bulb); bl.position.set(x2, y2, z2); g.add(bl);
        cordTo(x2, y2, z2 + rad2);
        if (k % 3 === 0) addLight(g, x2, y2, z2, '#ffc98a', 1.6, 6);
      }
      g.add(cyl(90, 90, 20, cord, 0, 0, ceilZ - 20));
      return g;
    }
    if (it.style === 'cylinders') {
      var glass2 = ML.make({ kind: 'glass', tone: '#e8eef0', opacity: 0.3 });
      var brass = ML.make({ kind: 'metal', tone: '#b08a4a', rough: 0.3 });
      [[-160, 0, 0], [140, 90, -250], [40, -150, -520]].forEach(function (c) {
        var z3 = shadeZ + c[2];
        g.add(cyl(80, 80, 380, glass2, c[0], c[1], z3 - 380));
        g.add(cyl(84, 84, 30, brass, c[0], c[1], z3));
        g.add(cyl(84, 84, 30, brass, c[0], c[1], z3 - 410));
        cordTo(c[0], c[1], z3 + 30);
        addLight(g, c[0], c[1], z3 - 200, '#ffd7a0', 1.0, 4);
      });
      return g;
    }
    if (it.style === 'ringChandelier') {
      var ringMat = M('metal');
      [[900, 0], [600, -300]].forEach(function (c) {
        var tor = new T.Mesh(new T.TorusGeometry(c[0] / 2, 14, 10, 96), ringMat);
        tor.position.set(0, 0, shadeZ + c[1]);
        g.add(tor);
        var led = new T.Mesh(new T.TorusGeometry(c[0] / 2 - 10, 6, 6, 96), ML.make({ kind: 'emissive', tone: '#fff1d6' }));
        led.position.copy(tor.position); led.position.z -= 10;
        g.add(led);
        cordTo(c[0] / 2, 0, shadeZ + c[1]); cordTo(-c[0] / 2, 0, shadeZ + c[1]);
      });
      addLight(g, 0, 0, shadeZ - 200, '#fff0d0', 2.0, 6);
      return g;
    }
    var dome = lathe([[0, 160], [240, 120], [300, 0], [296, -4], [0, 150]], M('shade', 'ceramic'), 0, 0, shadeZ, 48);
    g.add(dome);
    cordTo(0, 0, shadeZ + 160);
    addLight(g, 0, 0, shadeZ - 100, '#ffd8a8', 1.8, 5);
    return g;
  };

  B.floorLamp = function (it, M) {
    var g = group();
    var h = it.h || 1600, metal = M('metal');
    if (it.style === 'arc') {
      g.add(rbox(320, 320, 60, 10, M('stone'), 0, 0, 0));
      g.add(tube([[0, 0, 60], [0, 0, 900], [120, 200, 1700], [350, 600, 1900], [520, 900, 1800]], 12, metal));
      g.add(lathe([[0, 0], [200, -10], [220, -150], [0, -60]], ML.make({ kind: 'paper', tone: '#efe6d6', glow: '#ffd9a6', glowIntensity: 0.25 }), 520, 900, 1800, 40));
      addLight(g, 520, 900, 1650, '#ffd09a', 1.2, 4);
      return g;
    }
    g.add(cyl(150, 160, 20, metal, 0, 0, 0, 32));
    g.add(cyl(10, 10, h - 300, metal, 0, 0, 20));
    var sh = lathe([[170, 0], [190, 0], [210, 320], [190, 320]], ML.make({ kind: 'paper', tone: '#efe6d6', glow: '#ffd9a6', glowIntensity: 0.25 }), 0, 0, h - 330, 40);
    sh.castShadow = false;
    g.add(sh);
    addLight(g, 0, 0, h - 200, '#ffd09a', 1.2, 4);
    return g;
  };

  B.tableLamp = function (it, M) {
    var g = group();
    var z = it.z0 || 0;
    g.add(lathe([[0, 0], [70, 0], [55, 80], [30, 260], [20, 300], [0, 300]], M('ceramic'), 0, 0, z, 32));
    g.add(lathe([[0, 380], [170, 330], [190, 300], [0, 310]], ML.make({ kind: 'paper', tone: '#efe7da', glow: '#ffd9a6', glowIntensity: 0.3 }), 0, 0, z, 40));
    addLight(g, 0, 0, z + 280, '#ffcf94', 0.6, 2.5);
    return g;
  };

  B.wallLight = function (it, M) {
    var g = group();
    var metal = M('metal');
    var z = it.zMount || 1050;
    g.add(cyl(45, 45, 30, metal, 0, -20, z - 15));
    g.add(tube([[0, -10, z], [0, 120, z + 20], [0, 260, z + 10]], 7, metal));
    g.add(lathe([[0, 0], [45, 0], [55, -90], [0, -70]], metal, 0, 260, z + 30, 24));
    addLight(g, 0, 280, z - 80, '#ffcf94', 0.5, 2.5);
    return g;
  };

  // TV media wall (MAG): walnut cladding, marble panel, LED cove, slats, console, TV, tower speakers.
  // Back face sits at local y = -d/2 (against the wall).
  B.mediaWall = function (it, M) {
    var g = group();
    var w = it.w || 4200, h = it.h || 2900, d = it.d || 520;
    var walnut = M('woodDark'), marble = M('stone2', 'stone');
    var yb = -d / 2;
    g.add(box(w, 40, h, walnut, 0, yb + 20, 0, 1200));
    g.add(box(w * 0.55, 30, 1500, marble, -w * 0.08, yb + 55, 600, 1600));
    g.add(box(w * 0.55 + 20, 8, 8, ML.make({ kind: 'emissive', tone: '#ffe2b8' }), -w * 0.08, yb + 72, 2104));
    for (var s = 0; s < 10; s++) g.add(box(30, 40, h - 40, walnut, w * 0.3 + s * 55, yb + 60, 20));
    g.add(box(w * 0.82, 450, 420, walnut, -w * 0.04, yb + 265, 120, 1000));
    g.add(box(w * 0.84, 470, 20, marble, -w * 0.04, yb + 275, 540));
    g.add(box(1900, 30, 1090, ML.make({ kind: 'screen' }), -w * 0.08, yb + 85, 900));
    g.add(box(140, 160, 1150, paint('#121212', 0.4), -w * 0.08 - 1200, yb + 380, 560));
    g.add(box(140, 160, 1150, paint('#121212', 0.4), -w * 0.08 + 1200, yb + 380, 560));
    return g;
  };

  // Hearth wall (Pines): plaster face, travertine plinth bench, linear fireplace, fluted oak TV doors.
  // Back face sits at local y = -d/2 (against the wall).
  B.hearthWall = function (it, M) {
    var g = group();
    var w = it.w || 4000, h = it.h || 2900, d = it.d || 480;
    var yb = -d / 2;
    var oak = M('wood');
    g.add(box(w, 60, h, M('plaster'), 0, yb + 30, 0, 1200));
    var plinthH = it.plinthH || 420;
    g.add(box(w, d - 60, plinthH, M('stone'), 0, yb + 60 + (d - 60) / 2, 0, 1200));
    var fbW = it.fireW || 1600, fbZ = plinthH + 30, fbH = 420;
    var fx = it.fireX || 0;
    g.add(box(fbW + 80, 30, fbH + 80, paint('#151312', 0.9), fx, yb + 75, fbZ - 40));
    var fl = new T.Mesh(new T.PlaneGeometry(fbW - 60, fbH - 80), ML.make({ kind: 'flame' }));
    fl.rotation.x = Math.PI / 2; fl.position.set(fx, yb + 100, fbZ + fbH / 2 - 30);
    g.add(fl);
    g.add(box(fbW - 40, 40, 30, paint('#2a2522', 0.95), fx, yb + 110, fbZ));
    addLight(g, fx, yb + 500, fbZ + 200, '#ff9a4a', 2.4, 6);
    if (it.tvNiche !== false) {
      var nW = it.nicheW || 2400, nZ = fbZ + fbH + 260, nH = it.nicheH || 1150;
      g.add(box(nW + 40, 20, nH + 40, paint('#6b5643', 0.6), fx, yb + 70, nZ - 20));
      var flutes = Math.round(nW / 40);
      for (var f = 0; f < flutes; f++) g.add(cyl(18, 18, nH, oak, fx - nW / 2 + 20 + f * (nW / flutes), yb + 88, nZ, 10));
      g.add(box(6, 50, nH, paint('#3b2f25'), fx, yb + 90, nZ));
    }
    return g;
  };

  // Library joinery: open shelves with books/objects + closed lower cabinets + shelf LEDs. Back at -d/2.
  B.bookcase = function (it, M) {
    var g = group();
    var w = it.w || 2400, d = it.d || 380, h = it.h || 2600;
    var wood = M('wood'), led = ML.make({ kind: 'emissive', tone: '#ffe3b8' });
    var lowH = it.lowH === undefined ? 750 : it.lowH;
    var yb = -d / 2;
    g.add(box(w, 18, h, wood, 0, yb + 9, 0));
    g.add(box(24, d, h, wood, -w / 2 + 12, 0, 0)); g.add(box(24, d, h, wood, w / 2 - 12, 0, 0));
    g.add(box(w, d, 24, wood, 0, 0, h - 24));
    if (lowH > 0) g.add(box(w - 48, d, lowH, wood, 0, 0, 0));
    var bays = Math.max(1, Math.round(w / 800));
    for (var b = 1; b < bays; b++) {
      var bx = -w / 2 + b * (w / bays);
      g.add(box(22, d - 10, h - lowH - 24, wood, bx, 5, lowH));
      if (lowH > 0) g.add(box(2, 2, lowH - 30, paint('#2a221c'), bx, d / 2 + 1, 15));
    }
    var rr = rnd(it.seed || 17);
    var shelves = Math.max(2, Math.round((h - lowH) / 380));
    var sp = (h - lowH - 24) / shelves;
    var bookTones = it.bookTones || ['#e9e1d2', '#c8b79e', '#8b6f55', '#3e3a36', '#d7cbb6', '#6f7a63', '#b49a7c'];
    for (var s = 0; s < shelves; s++) {
      var z = lowH + s * sp;
      if (s > 0 || lowH === 0) g.add(box(w - 48, d - 20, 26, wood, 0, 10, z));
      if (it.leds !== false) g.add(box(w - 60, 10, 6, led, 0, d / 2 - 30, z + sp - 8));
      for (var bb = 0; bb < bays; bb++) {
        var x0 = -w / 2 + 24 + bb * (w / bays) + 30, x1 = x0 + (w / bays) - 80;
        var x = x0;
        var mode = (s + bb) % 3;
        while (x < x1 - 40) {
          if (mode === 2 && x > x0 + 250) {
            var vh = 120 + rr() * 160;
            g.add(lathe([[0, 0], [55, 0], [70, vh * 0.5], [35, vh], [0, vh]], M('ceramic'), x + 60, 0, z + 26, 24));
            x += 220; mode = 0; continue;
          }
          var bw = 22 + rr() * 30, bh = Math.min(sp - 70, 200 + rr() * 110), bd = d * (0.62 + rr() * 0.2);
          var bk = box(bw, bd, bh, paint(bookTones[Math.floor(rr() * bookTones.length)], 0.8), x + bw / 2, d / 2 - bd / 2 - 25, z + 26, false);
          bk.castShadow = false;
          g.add(bk);
          x += bw + 2;
          if (rr() < 0.05) x += 60;
        }
      }
    }
    return g;
  };

  B.desk = function (it, M) {
    var g = group();
    var w = it.w || 1800, d = it.d || 800, h = it.h || 740;
    var metal = M('metal');
    g.add(slab(roundedRectShape(w, d, 12), 34, M('top', 'wood'), h - 34, 4, 1200));
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) { g.add(box(30, 30, h - 34, metal, s[0] * (w / 2 - 50), s[1] * (d / 2 - 50), 0)); });
    g.add(box(w - 100, 30, 30, metal, 0, -d / 2 + 50, h - 64)); g.add(box(w - 100, 30, 30, metal, 0, d / 2 - 50, h - 64));
    g.add(box(330, 230, 12, ML.make({ kind: 'metal', tone: '#8d9094', rough: 0.35 }), w * 0.08, 60, h));
    var scr = box(330, 10, 220, ML.make({ kind: 'screen' }), w * 0.08, -60, h + 12); scr.rotation.x = 0.25; g.add(scr);
    return g;
  };

  B.officeChair = function (it, M) {
    var g = group();
    var metal = M('metal'), up = M('upholstery', 'leather');
    for (var i = 0; i < 5; i++) {
      var a = i / 5 * Math.PI * 2;
      var leg = box(300, 40, 30, metal, Math.cos(a) * 150, Math.sin(a) * 150, 60);
      leg.rotation.z = a; g.add(leg);
      var wheel = new T.Mesh(new T.SphereGeometry(28, 12, 8), metal); wheel.position.set(Math.cos(a) * 300, Math.sin(a) * 300, 28); g.add(wheel);
    }
    g.add(cyl(25, 25, 340, metal, 0, 0, 80));
    var tub = mesh(cushionGeom(560, 520, 420, 150, 15, 6), up, 250); tub.position.set(0, -30, 650); g.add(tub);
    g.add(cushion(460, 420, 100, 40, 22, up, 0, 40, 430));
    return g;
  };

  // Bed: headboard at local -Y. headboard: 'panel' | 'none' | 'channel'
  B.bed = function (it, M) {
    var g = group();
    var w = it.w || 1800, L = it.d || 2100;
    var base = M('base', 'upholstery'), linen = M('bedding', 'linen'), pil = M('pillows', 'linen');
    var y0 = -L / 2;
    var hbD = it.headboard === 'none' ? 0 : 110;
    if (it.headboard === 'channel') {
      for (var c = 0; c < 7; c++) g.add(cushion(w / 7 - 6, 140, 1100, 60, 10, base, -w / 2 + (w / 7) * (c + 0.5), y0 + 70, 0));
    } else if (it.headboard !== 'none') {
      g.add(cushion(w + 200, hbD, 1150, 40, 14, base, 0, y0 + hbD / 2, 0));
    }
    var bodyY0 = y0 + hbD, bodyL = L - hbD;
    g.add(rbox(w, bodyL, 300, 30, base, 0, bodyY0 + bodyL / 2, 0, 400));
    g.add(cushion(w - 40, bodyL - 40, 220, 60, 10, ML.make({ kind: 'linen', tone: '#f4f1ea' }), 0, bodyY0 + bodyL / 2, 290));
    g.add(cushion(w + 40, bodyL * 0.72, 90, 45, 30, linen, 0, bodyY0 + bodyL * 0.62, 500));
    g.add(cushion(w + 20, 260, 110, 50, 25, linen, 0, bodyY0 + bodyL * 0.27, 500));
    var pn = w >= 1600 ? 2 : 1;
    for (var p = 0; p < pn; p++) {
      var px = pn === 1 ? 0 : (p === 0 ? -w / 4 : w / 4);
      var pl = cushion(w / pn - 80, 380, 170, 70, 40, pil, px, bodyY0 + 240, 500, 200); pl.rotation.x = -0.35; g.add(pl);
      var pl2 = cushion(w / pn - 160, 160, 380, 60, 40, M('pillows2', 'accent'), px, bodyY0 + 420, 560, 200); pl2.rotation.x = -0.25; g.add(pl2);
    }
    if (it.throwBlanket !== false) g.add(cushion(w + 60, 520, 30, 15, 6, M('accent'), 0, bodyY0 + bodyL * 0.8, 590));
    return g;
  };

  B.headboardWall = function (it, M) {
    var g = group();
    var w = it.w || 3600, h = it.h || 2700, panels = it.panels || Math.round(w / 650);
    var up = M('upholstery');
    var pw = w / panels;
    for (var i = 0; i < panels; i++) g.add(cushion(pw - 8, 70, h, 20, 8, up, -w / 2 + pw * (i + 0.5), 0, 0, 300));
    return g;
  };

  B.nightstand = function (it, M) {
    var g = group();
    var w = it.w || 550, d = it.d || 400;
    var wood = M('wood');
    if (it.floating) { g.add(rbox(w, d, 70, 6, wood, 0, 0, it.zMount || 420)); }
    else { g.add(rbox(w, d, 480, 8, wood, 0, 0, 0)); g.add(box(w - 40, 2, 2, paint('#2a221c'), 0, d / 2 + 1, 300)); }
    return g;
  };

  B.bench = function (it, M) {
    var g = group();
    var w = it.w || 1400, d = it.d || 420, h = it.h || 450;
    var wood = M('frame', 'wood');
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) { g.add(lathe([[0, 0], [18, 0], [22, h - 110], [0, h - 110]], wood, s[0] * (w / 2 - 60), s[1] * (d / 2 - 60), 0, 14)); });
    g.add(rbox(w, d, 40, 8, wood, 0, 0, h - 110));
    g.add(cushion(w, d, 80, 25, 14, M('upholstery', 'leather'), 0, 0, h - 80));
    return g;
  };

  B.windowSeat = function (it, M) {
    var g = group();
    var w = it.w || 3000, d = it.d || 600, h = it.h || 450;
    g.add(box(w, d, h - 90, M('wood'), 0, 0, 0, 1000));
    g.add(box(w - 20, 6, 60, paint('#3b3029'), 0, d / 2 - 3, 0));
    g.add(cushion(w - 20, d - 20, 100, 40, 18, M('upholstery', 'linen'), 0, 0, h - 100));
    var n = Math.max(2, Math.round(w / 1100));
    for (var i = 0; i < n; i++) {
      var p = cushion(500, 140, 450, 70, 40, i % 2 ? M('accent') : M('upholstery2', 'linen'), -w / 2 + 450 + i * ((w - 900) / Math.max(1, n - 1)), -d / 2 + 110, h - 10, 200);
      p.rotation.x = -0.25; g.add(p);
    }
    return g;
  };

  // Plants: 'olive' | 'fiddle' | 'grass'
  B.plant = function (it, M) {
    var g = group();
    var h = it.h || 2000, potR = it.potR || 260, potH = it.potH || 420;
    var style = it.style || 'olive';
    g.add(lathe([[0, 0], [potR * 0.8, 0], [potR, potH * 0.7], [potR * 0.95, potH], [potR * 0.9, potH], [0, potH - 30]], M('pot', 'ceramic'), 0, 0, 0, 40));
    g.add(cyl(potR * 0.88, potR * 0.88, 10, paint('#3a2c22', 1), 0, 0, potH - 40));
    var rr = rnd(it.seed || 21);
    var leafMat = ML.make({ kind: 'leaf', tone: style === 'olive' ? '#7d8a66' : (style === 'grass' ? '#8a8f5a' : '#4f6b3a') });
    var bark = paint('#6d5a48', 0.95);
    var leafGeo = new T.PlaneGeometry(style === 'olive' ? 30 : (style === 'grass' ? 18 : 170), style === 'olive' ? 95 : (style === 'grass' ? 700 : 260));
    var clusters = [];
    if (style !== 'grass') {
      var trunks = style === 'olive' ? 3 : 1;
      for (var t = 0; t < trunks; t++) {
        var ox = (rr() - 0.5) * 60, oy = (rr() - 0.5) * 60;
        var topZ = h * (0.55 + rr() * 0.12);
        var tx = (rr() - 0.5) * 200, ty = (rr() - 0.5) * 200;
        g.add(tube([[ox, oy, potH - 30], [ox + tx * 0.3, oy + ty * 0.2, potH + (topZ - potH) * 0.4], [tx, ty, topZ]], style === 'olive' ? 22 - t * 3 : 14, bark));
        clusters.push([tx, ty, topZ + (h - topZ) * 0.45, style === 'olive' ? 320 : 300]);
      }
    }
    var count = style === 'olive' ? 1100 : (style === 'grass' ? 140 : 60);
    var inst = new T.InstancedMesh(leafGeo, leafMat, count);
    var mtx = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), s = new T.Vector3(1, 1, 1), pv = new T.Vector3();
    for (var i = 0; i < count; i++) {
      if (style === 'grass') {
        pv.set((rr() - 0.5) * potR * 1.2, (rr() - 0.5) * potR * 1.2, potH + 300);
        e.set(Math.PI / 2 + (rr() - 0.5) * 0.7, (rr() - 0.5) * 0.7, rr() * Math.PI);
      } else {
        var c = clusters[i % clusters.length];
        var u = rr() * Math.PI * 2, v = Math.acos(2 * rr() - 1), rad = c[3] * Math.cbrt(rr());
        pv.set(c[0] + Math.sin(v) * Math.cos(u) * rad * 1.2, c[1] + Math.sin(v) * Math.sin(u) * rad * 1.2, c[2] + Math.cos(v) * rad * 0.9);
        e.set(rr() * Math.PI, rr() * Math.PI, rr() * Math.PI);
      }
      q.setFromEuler(e);
      var sc = 0.7 + rr() * 0.6; s.set(sc, sc, sc);
      mtx.compose(pv, q, s);
      inst.setMatrixAt(i, mtx);
    }
    inst.castShadow = true; inst.receiveShadow = true;
    g.add(inst);
    return g;
  };

  // Decor sets: 'vaseBranch' | 'bowl' | 'books' | 'ceramics' | 'candles'   (it.z0 = surface height)
  B.decor = function (it, M) {
    var g = group();
    var c = M('ceramic');
    var z = it.z0 || 0;
    if (it.style === 'vaseBranch') {
      g.add(lathe([[0, 0], [60, 0], [95, 120], [70, 260], [35, 320], [40, 340], [0, 340]], c, 0, 0, z, 32));
      var stem = paint('#4a3a2c', 0.9);
      g.add(tube([[0, 0, z + 300], [-40, 20, z + 600], [-120, 40, z + 820]], 4, stem));
      g.add(tube([[0, 0, z + 300], [50, -10, z + 560], [110, -40, z + 760]], 4, stem));
    } else if (it.style === 'bowl') {
      g.add(lathe([[0, 0], [90, 0], [170, 60], [180, 85], [165, 85], [80, 20], [0, 18]], c, 0, 0, z, 40));
    } else if (it.style === 'books') {
      var tones = ['#e8dfcf', '#a89377', '#3d3a36'];
      for (var i = 0; i < 3; i++) g.add(box(300 - i * 20, 230 - i * 10, 30, paint(tones[i], 0.8), 0, 0, z + i * 30));
    } else if (it.style === 'candles') {
      for (var k = 0; k < 3; k++) g.add(cyl(30, 30, 160 + k * 60, paint('#f1ece2', 0.6), k * 80 - 80, 0, z));
    } else {
      g.add(lathe([[0, 0], [70, 0], [80, 90], [45, 200], [0, 210]], c, -80, 0, z, 28));
      g.add(lathe([[0, 0], [55, 0], [60, 120], [0, 130]], ML.make({ kind: 'ceramic', tone: '#8a6b4f', rough: 0.6 }), 80, 30, z, 28));
    }
    return g;
  };

  // Framed artwork with a procedural abstract canvas (front = +Y, hangs on a wall behind it)
  var artCache = {};
  function artTexture(seed, palette) {
    var key = seed + '|' + (palette || []).join();
    if (artCache[key]) return artCache[key];
    var cv = document.createElement('canvas'); cv.width = 512; cv.height = 384;
    var ctx = cv.getContext('2d');
    var pal = palette || ['#efe6d6', '#c9a27a', '#7d6a55', '#3c3833', '#8d9a7a'];
    ctx.fillStyle = pal[0]; ctx.fillRect(0, 0, 512, 384);
    var r = rnd(seed);
    for (var i = 0; i < 9; i++) {
      ctx.globalAlpha = 0.55 + r() * 0.4;
      ctx.fillStyle = pal[1 + Math.floor(r() * (pal.length - 1))];
      ctx.beginPath();
      ctx.ellipse(r() * 512, r() * 384, 40 + r() * 180, 30 + r() * 140, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    var t = window.ThreeEngine.TextureLib.canvasTex(cv, true);
    t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
    artCache[key] = t;
    return t;
  }

  B.artwork = function (it, M) {
    var g = group();
    var w = it.w || 1200, h = it.h || 900, zc = it.zCenter || 1500;
    g.add(box(w + 50, 40, h + 50, M('frame', 'woodDark'), 0, 0, zc - h / 2 - 25));
    var pl = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: artTexture(it.seed || 5, it.palette), roughness: 0.9 }));
    pl.rotation.x = Math.PI / 2; pl.position.set(0, 21, zc);
    g.add(pl);
    return g;
  };

  B.mirror = function (it, M) {
    var g = group();
    var w = it.w || 900, h = it.h || 1200, z0 = it.z0 || 900;
    var shape = it.round ? ellipseShape(w, h) : roundedRectShape(w, h, it.radius || 60);
    var frame = slab(shape, 25, M('frame', 'metal'), 0, 3);
    frame.rotation.x = -Math.PI / 2; frame.position.set(0, -10, z0 + h / 2);
    g.add(frame);
    var ms = it.round ? ellipseShape(w - 30, h - 30) : roundedRectShape(w - 30, h - 30, Math.max(1, (it.radius || 60) - 15));
    var mir = slab(ms, 6, ML.make({ kind: 'mirror' }), 0, 1, false);
    mir.rotation.x = -Math.PI / 2; mir.position.set(0, 16, z0 + h / 2);
    g.add(mir);
    return g;
  };

  // Generic wall cladding panel. Back face at local -t/2 (against wall). style: 'slab' | 'fluted'
  // Fixed glass screen (e.g. shower side panel): w along local x, t thick, from z0 to z0 + h, with a slim
  // metal U-channel on the edge given by `profileEdge` (-1 = local -x end, 1 = +x end, 0 = none).
  B.glassPanel = function (it, M) {
    var g = group();
    var w = it.w || 300, h = it.h || 2070, t = it.t || 8, z0 = it.z0 === undefined ? 25 : it.z0;
    var gl = box(w, t, h, ML.make({ kind: 'glass', tone: '#e8f0f0', opacity: 0.2, rough: 0.02 }), 0, 0, z0, false);
    gl.castShadow = false;
    g.add(gl);
    var metal = M('metal');
    if (it.profileEdge) g.add(box(14, t + 12, h, metal, it.profileEdge * (w / 2 - 7), 0, z0));
    g.add(box(w, t + 12, 12, metal, 0, 0, z0 - 5));                       // floor channel
    return g;
  };

  // Tall cabinet (e.g. bathroom utility column): carcass + two flush doors split at `splitZ` (lower compartment
  // height above the floor), recessed plinth, vertical finger-pull groove. Back at local -Y, front toward +Y.
  B.tallCabinet = function (it, M) {
    var g = group();
    var w = it.w || 450, d = it.d || 400, h = it.h || 2150, split = it.splitZ || 1200, pl = it.plinth === undefined ? 80 : it.plinth;
    var carcass = M('carcass', 'wood'), front = M('front', 'wood');
    g.add(box(w - 40, d - 60, pl, paint('#2b2622', 0.7), 0, -30, 0));                 // recessed plinth
    g.add(rbox(w, d - 20, h - pl, 3, carcass, 0, -10, pl));                          // carcass
    var gap = 3, fy = d / 2 - 10;
    g.add(rbox(w - 2 * gap, 19, split - pl - gap, 2, front, 0, fy, pl + gap / 2));   // lower door (vacuum compartment)
    g.add(rbox(w - 2 * gap, 19, h - split - gap, 2, front, 0, fy, split + gap / 2)); // upper door
    var groove = paint('#1e1a17', 0.8);
    g.add(box(6, 4, split - pl - 60, groove, -(w / 2 - 30), fy + 10, pl + 30));      // finger-pull grooves
    g.add(box(6, 4, h - split - 60, groove, -(w / 2 - 30), fy + 10, split + 30));
    return g;
  };

  // Wall-hung mirror cabinet: carcass, mirrored doors (split in `doors` leaves), warm LED under-light onto the
  // basins and a slim top LED line. Back on the wall at local -Y; z0 = bottom edge height.
  B.mirrorCabinet = function (it, M) {
    var g = group();
    var w = it.w || 1200, h = it.h || 750, d = it.d || 150, z0 = it.z0 || 1150, n = it.doors || 3;
    var y0 = -d / 2;
    g.add(rbox(w, d - 6, h, 3, M('carcass', 'wood'), 0, y0 + (d - 6) / 2, z0));
    var mir = ML.make({ kind: 'mirror' }), lw = w / n;
    for (var i = 0; i < n; i++) {
      g.add(box(lw - 3, 6, h - 3, mir, -w / 2 + lw * (i + 0.5), d / 2 - 3, z0 + 1.5));
    }
    var led = box(w - 40, 10, 6, ML.make({ kind: 'emissive', tone: '#ffe1b8' }), 0, d / 2 - 30, z0 - 6);
    led.castShadow = false;
    g.add(led);
    addLight(g, -w / 4, d / 2 - 20, z0 - 40, '#ffd9a8', 0.5, 1.6);
    addLight(g, w / 4, d / 2 - 20, z0 - 40, '#ffd9a8', 0.5, 1.6);
    return g;
  };

  // Wall-hung cabinet (e.g. above a WC): carcass + `doors` side-by-side flush doors with finger-pull grooves.
  // Back on the wall at local y = -d/2; z0 = bottom edge height above the floor.
  B.wallCabinet = function (it, M) {
    var g = group();
    var w = it.w || 800, d = it.d || 250, h = it.h || 700, z0 = it.z0 || 1450, n = it.doors || 2;
    var front = M('front', 'wood');
    g.add(rbox(w, d - 20, h, 3, M('carcass', 'wood'), 0, -10, z0));
    var gap = 3, dw = w / n;
    for (var i = 0; i < n; i++) {
      var cx = -w / 2 + dw * (i + 0.5);
      g.add(rbox(dw - gap, 19, h - gap, 2, front, cx, d / 2 - 10, z0 + gap / 2));
      var side = (i < n / 2) ? 1 : -1;   // grooves on the meeting edges
      g.add(box(4, 4, h - 60, paint('#1e1a17', 0.8), cx + side * (dw / 2 - 25), d / 2, z0 + 30));
    }
    return g;
  };

  // Lidded laundry basket (woven look): lathe body + loose lid
  B.laundryBasket = function (it, M) {
    var g = group();
    var r = it.r || 200, h = it.h || 560;
    var weave = ML.make({ kind: 'rug', tone: it.tone || '#c9b28e' });
    g.add(lathe([[0, 0], [r * 0.86, 0], [r, h * 0.2], [r * 0.97, h - 20], [r * 0.95, h - 20], [r * 0.83, 20], [0, 22]], weave, 0, 0, 0, 40));
    g.add(lathe([[0, 0], [r * 1.0, 0], [r * 1.0, 18], [r * 0.6, 34], [0, 38]], weave, 0, 0, h - 22, 40));
    g.add(cyl(18, 18, 30, paint('#6d5a48', 0.9), 0, 0, h + 14, 16));
    return g;
  };

  B.wallPanel = function (it, M) {
    var g = group();
    var w = it.w || 2000, h = it.h || 2700, t = it.t || 30, z0 = it.z0 || 0;
    if (it.style === 'fluted') {
      var n = Math.round(w / 40);
      g.add(box(w, 12, h, M('panel', 'wood'), 0, -t / 2 + 6, z0));
      for (var i = 0; i < n; i++) g.add(cyl(17, 17, h, M('panel', 'wood'), -w / 2 + 20 + i * (w / n), -t / 2 + 20, z0, 10));
      return g;
    }
    g.add(box(w, t, h, M('panel', 'stone'), 0, 0, z0, it.tile || 1200));
    return g;
  };

  B.floorFinish = function (it, M) {
    var g = group();
    // Overlay finish: lifted 3 mm and drawn with a negative polygon offset so it always wins over the oak
    // floor slab underneath (no z-fighting at grazing angles).
    var fm = M('floor', 'tiles').clone();
    fm.polygonOffset = true; fm.polygonOffsetFactor = -2; fm.polygonOffsetUnits = -8;
    var m = box(it.w || 2000, it.d || 2000, 5, fm, 0, 0, 3, it.tile || 1200);
    m.castShadow = false;
    g.add(m);
    return g;
  };

  B.tvConsole = function (it, M) {
    var g = group();
    var w = it.w || 2200, d = it.d || 420, h = it.h || 450;
    g.add(rbox(w, d, h - 80, 10, M('wood'), 0, 0, 80));
    [-1, 1].forEach(function (s) { g.add(box(40, d - 60, 80, M('metal'), s * (w / 2 - 120), 0, 0)); });
    for (var i = 1; i < 4; i++) g.add(box(2, 2, h - 120, paint('#2a221c'), -w / 2 + i * w / 4, d / 2 + 1, 100));
    if (it.tv) { var tvW = it.tvW || 1650; g.add(box(tvW, 40, tvW * 0.57, ML.make({ kind: 'screen' }), 0, -d / 2 + 40, h + 180)); }
    return g;
  };

  // Bathroom
  B.vanity = function (it, M) {
    var g = group();
    var w = it.w || 1600, d = it.d || 500, h = it.h || 860, basins = it.basins || 2;
    g.add(rbox(w, d, 420, 6, M('wood'), 0, 0, h - 450));
    g.add(slab(roundedRectShape(w + 20, d + 20, 8), 30, M('top', 'stone'), h - 30, 3));
    for (var b = 0; b < basins; b++) {
      var bx = basins === 1 ? 0 : (b === 0 ? -w / 4 : w / 4);
      var bas = lathe([[0, 0], [180, 0], [200, 140], [190, 145], [170, 10], [0, 12]], M('basin', 'ceramic'), bx, 30, h, 64);
      // optional basin size (default Ø400 round vessel): basinW along the vanity, basinD front-to-back
      if (it.basinW || it.basinD) bas.scale.set((it.basinW || 400) / 400, (it.basinD || 400) / 400, it.basinH ? it.basinH / 145 : 1);
      g.add(bas);
      g.add(tube([[bx, -d / 2 + 40, h], [bx, -d / 2 + 40, h + 220], [bx, -d / 2 + 150, h + 240]], 12, M('metal')));
    }
    return g;
  };

  // Villeroy & Boch Loop & Friends freestanding OVAL bath (UBA180LOF9…): 1800 × 800 × 590 mm, inner depth 440,
  // thin rim, walls flaring slightly outward toward the top, central drain. White Alpin sanitary acrylic.
  B.bathtubLoop = function (it, M) {
    var g = group();
    var L = it.w || 1800, W = it.d || 800, H = it.h || 590;
    var A0 = L / 2, B0 = W / 2;
    var depth = it.innerDepth || 440;
    var fl = H - depth;                       // inner floor height
    // profile: [halfLength, halfWidth, z] from outer base → rim → inner floor
    var prof = [
      [0, 0, 0],
      [A0 - 60, B0 - 40, 0],
      [A0 - 38, B0 - 26, 12],
      [A0 - 22, B0 - 15, 140],
      [A0 - 7, B0 - 5, 420],
      [A0, B0, H - 18],
      [A0 - 3, B0 - 2, H - 3],
      [A0 - 12, B0 - 9, H],
      [A0 - 22, B0 - 18, H - 4],
      [A0 - 28, B0 - 24, H - 22],
      [A0 - 48, B0 - 40, H - 140],
      [A0 - 110, B0 - 75, fl + 120],
      [A0 - 190, B0 - 115, fl + 30],
      [A0 - 260, B0 - 150, fl],
      [0, 0, fl]
    ];
    var seg = 96, rows = prof.length;
    var pos = [];
    for (var r = 0; r < rows; r++) {
      for (var s = 0; s <= seg; s++) {
        var t = s / seg * Math.PI * 2;
        // superellipse (n = 2.4) gives the Loop & Friends soft-oval footprint
        var c = Math.cos(t), sn = Math.sin(t), n = 2.4;
        var cx = Math.sign(c) * Math.pow(Math.abs(c), 2 / n), cy = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n);
        pos.push(prof[r][0] * cx, prof[r][1] * cy, prof[r][2]);
      }
    }
    var idx = [];
    for (var r2 = 0; r2 < rows - 1; r2++) {
      for (var s2 = 0; s2 < seg; s2++) {
        var a = r2 * (seg + 1) + s2, b = a + 1, c2 = a + (seg + 1), d2 = c2 + 1;
        idx.push(a, c2, b, b, c2, d2);
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var mat = M('tub', 'ceramic');
    var tub = mesh(geo, mat, 1000);
    tub.material = ML.make({ kind: 'ceramic', tone: '#f7f7f5', rough: 0.12, doubleSide: true });
    g.add(tub);
    // central drain + overflow (white cover)
    g.add(cyl(36, 36, 4, ML.make({ kind: 'ceramic', tone: '#f2f2f0', rough: 0.15 }), 0, 0, fl, 32));
    return g;
  };

  // Villeroy & Boch Loop & Friends back-to-wall bath for corner installation (e.g. UBA170LOF9CL00V, 1700 × 750,
  // H 600, inner depth 440): straight back (local -Y, against the wall) and straight wall end (local x = wallEnd·L/2),
  // generously rounded free corner, soft-oval (superellipse) basin.
  B.bathtubLoopCorner = function (it, M) {
    var g = group();
    var L = it.w || 1700, W = it.d || 750, H = it.h || 600, depth = it.innerDepth || 440;
    var we = it.wallEnd === -1 ? -1 : 1, fl = H - depth;
    var white = ML.make({ kind: 'ceramic', tone: it.tone || '#f2f0ea', rough: 0.12, doubleSide: true });
    // outer outline (counter-clockwise), built for wallEnd = +1 then mirrored in x if needed
    var hx = L / 2, hy = W / 2, R1 = W * 0.55, R2 = 70, r0 = 4;
    var pts = [];
    function arc(cx, cy, r, a0, a1) { var na = r > 20 ? 32 : 2; for (var k = 0; k <= na; k++) { var a = a0 + (a1 - a0) * k / na; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } }
    arc(-hx + R2, -hy + R2, R2, Math.PI, Math.PI * 1.5);          // free end, back corner (small radius)
    arc(hx - r0, -hy + r0, r0, -Math.PI / 2, 0);                  // wall end, back corner
    arc(hx - r0, hy - r0, r0, 0, Math.PI / 2);                    // wall end, front corner
    arc(-hx + R1, hy - R1, R1, Math.PI / 2, Math.PI);             // free end, front corner (large radius)
    var shape = new T.Shape();
    pts.forEach(function (p, i) { var x = we * p[0]; if (i === 0) shape.moveTo(x, p[1]); else shape.lineTo(x, p[1]); });
    // basin opening = top row of the inner loft (superellipse n = 2.4)
    var A0 = hx - 75, B0 = hy - 68, seg = 96, n = 2.4;
    function se(t) { var c = Math.cos(t), s = Math.sin(t); return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n), Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]; }
    var hole = new T.Path();
    for (var i = 0; i <= seg; i++) { var q = se(-i / seg * Math.PI * 2); if (i === 0) hole.moveTo(A0 * q[0], B0 * q[1]); else hole.lineTo(A0 * q[0], B0 * q[1]); }
    shape.holes.push(hole);
    var body = new T.ExtrudeGeometry(shape, { depth: H - 8, bevelEnabled: true, bevelThickness: 4, bevelSize: 3, bevelSegments: 3, curveSegments: 12 });
    body.translate(0, 0, 4);
    g.add(mesh(body, white, 1000));
    // inner basin loft: rim → floor
    var prof = [[A0, B0, H], [A0 - 6, B0 - 6, H - 20], [A0 - 22, B0 - 20, H - 150], [A0 - 80, B0 - 55, fl + 120],
      [A0 - 160, B0 - 95, fl + 30], [A0 - 230, B0 - 128, fl], [0, 0, fl]];
    var pos = [], idx = [];
    for (var r = 0; r < prof.length; r++) for (var s2 = 0; s2 <= seg; s2++) { var p2 = se(s2 / seg * Math.PI * 2); pos.push(prof[r][0] * p2[0], prof[r][1] * p2[1], prof[r][2]); }
    for (var r2 = 0; r2 < prof.length - 1; r2++) for (var s3 = 0; s3 < seg; s3++) { var a = r2 * (seg + 1) + s3, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    g.add(mesh(geo, white, 1000));
    g.add(cyl(36, 36, 4, ML.make({ kind: 'ceramic', tone: '#ecebe6', rough: 0.15 }), 0, 0, fl, 32));   // central waste
    return g;
  };

  // Floor-standing tub filler (dark bronze) — spout reaches toward local +Y
  B.tubFiller = function (it, M) {
    if (it.style === 'mettlach') return tubFillerMettlach(it, M);
    var g = group();
    var metal = M('metal');
    g.add(cyl(70, 70, 12, metal, 0, 0, 0, 32));
    g.add(cyl(16, 16, 960, metal, 0, 0, 12, 24));
    g.add(tube([[0, 0, 960], [0, 60, 1040], [0, 170, 1020], [0, 210, 960]], 13, metal));
    g.add(box(30, 40, 90, metal, 0, -25, 760));
    return g;
  };

  // Villeroy & Boch Mettlach floor-standing single-lever bath mixer (TVT12600300076), from the product drawing:
  // 140 × 140 floor rose, 45 × 45 square column, flat 42 mm spout arm (top at 838, 280 long, outlet 237 from
  // the column axis), knurled lever on the side at 748, hand shower in a holder on the back.
  // Local +Y = spout direction (over the tub); origin = column axis on the floor.
  function tubFillerMettlach(it, M) {
    var g = group();
    var metal = M('metal');
    var dark = paint('#2a2622', 0.6);
    g.add(rbox(140, 140, 30, 4, metal, 0, 0, 0));                          // floor rose
    g.add(box(45, 45, 682, metal, 0, 0, 30));                               // column 30..712
    g.add(box(46, 46, 2, dark, 0, 0, 712));                                 // shadow joint
    g.add(box(45, 45, 108, metal, 0, 0, 714));                              // mixer body 714..822
    g.add(rbox(42, 280, 16, 3, metal, 0, 97, 822));                         // spout arm: y -43..237
    g.add(box(24, 24, 4, dark, 0, 222, 818));                               // aerator
    // knurled lever cartridge (horizontal, along local +X) with a slim T-handle
    var knurl = cyl(21, 21, 46, ML.make({ kind: 'metal', tone: '#a98a55', rough: 0.55 }), 0, 0, 0, 20);
    knurl.rotation.y = Math.PI / 2; knurl.position.set(22.5 + 23, 0, 748);
    g.add(knurl);
    var stem = cyl(5, 5, 22, metal, 0, 0, 0, 12);
    stem.rotation.y = Math.PI / 2; stem.position.set(22.5 + 46 + 11, 0, 748);
    g.add(stem);
    g.add(rbox(8, 10, 110, 3, metal, 22.5 + 46 + 24, 0, 748 - 30));         // T-handle blade
    // hand shower resting in a holder on the back of the column
    g.add(box(30, 40, 30, metal, 0, -42, 760));                             // holder
    g.add(cyl(15, 13, 230, metal, 0, -62, 560, 20));                        // handle
    g.add(cyl(30, 30, 40, metal, 0, -62, 790, 24));                         // head
    return g;
  }

  // Villeroy & Boch Elements Tender toilet-roll holder with cover (TVA15101300076): 134 × 132 mm square wall
  // plate, flat cover over the roll. Back on the wall at local y = 0, projecting toward local +Y;
  // `zMount` = height of the roll axis above the floor.
  B.paperHolder = function (it, M) {
    var g = group();
    var metal = M('metal');
    var z = it.zMount || 650;
    g.add(rbox(134, 8, 132, 3, metal, 0, 4, z - 66));                        // wall plate
    g.add(rbox(134, 124, 5, 2, metal, 0, 8 + 62, z + 66 - 5));               // cover (lid) over the roll
    g.add(rbox(134, 5, 30, 2, metal, 0, 8 + 124 - 2.5, z + 66 - 30));        // lid front lip
    var arm = cyl(7, 7, 100, metal, 0, 0, 0, 12);
    arm.rotation.y = Math.PI / 2; arm.position.set(0, 8 + 60, z);
    g.add(arm);
    var roll = cyl(55, 55, 98, paint('#f4f2ee', 0.95), 0, 0, 0, 32);
    roll.rotation.y = Math.PI / 2; roll.position.set(0, 8 + 60, z);
    g.add(roll);
    return g;
  };

  // Villeroy & Boch Elements Tender towel bar (TVA15100200076): 654 mm long, 85 mm projection, 54 mm high.
  // Back on the wall at local y = 0, projecting toward +Y; `zMount` = bar height; optional folded towel.
  B.towelBar = function (it, M) {
    var g = group();
    var metal = M('metal');
    var w = it.w || 654, z = it.zMount || 1000;
    [-1, 1].forEach(function (sx) {
      g.add(rbox(30, 8, 54, 3, metal, sx * (w / 2 - 15), 4, z - 27));               // wall rosette
      g.add(rbox(16, 77, 16, 4, metal, sx * (w / 2 - 15), 8 + 38.5, z - 8));       // arm
    });
    g.add(rbox(w, 16, 16, 6, metal, 0, 77, z - 8));                                 // bar
    if (it.towel !== false) {
      var lin = ML.make({ kind: 'linen', tone: it.towelTone || '#efe9df' });
      var tw = Math.min(w - 90, it.towelW || 500), hang = it.towelHang || 420;
      g.add(cushion(tw, 14, hang, 5, 3, lin, 0, 77 + 15, z - hang));               // front leaf
      g.add(cushion(tw, 14, hang - 40, 5, 3, lin, 0, 77 - 15, z - hang + 40));     // back leaf
      var top = cyl(22, 22, tw, lin, 0, 0, 0, 16);
      top.rotation.y = Math.PI / 2; top.position.set(0, 77, z + 4);
      g.add(top);
    }
    return g;
  };

  // Villeroy & Boch Elements Striking double towel hook (TVA15201200076): 80 × 45 mm plate, 44 mm projection.
  // Back on the wall at local y = 0; `zMount` = hook height; optional hanging towel.
  B.towelHook = function (it, M) {
    var g = group();
    var metal = M('metal');
    var z = it.zMount || 1700;
    g.add(rbox(80, 8, 45, 4, metal, 0, 4, z - 22));                                 // plate
    [-1, 1].forEach(function (sx) {
      g.add(rbox(12, 36, 12, 4, metal, sx * 22, 8 + 18, z - 6));                     // prong
      g.add(rbox(12, 10, 22, 4, metal, sx * 22, 8 + 36 - 5, z - 6));                 // tip upturn
    });
    if (it.towel !== false) {
      var lin = ML.make({ kind: 'linen', tone: it.towelTone || '#efe9df' });
      var hang = it.towelHang || 650;
      var tw = it.towelW || 380;
      g.add(cushion(tw, 40, hang, 14, 8, lin, 0, 38, z - hang - 10));
      g.add(cushion(Math.min(150, tw * 0.6), 50, 90, 20, 10, lin, 0, 34, z - 70));                       // gathered top
    }
    return g;
  };

  // Wall-mounted towel rail (ladder) — back on the wall at local -Y
  B.towelRail = function (it, M) {
    var g = group();
    var w = it.w || 500, h = it.h || 1100, z0 = it.z0 || 650;
    var metal = M('metal');
    g.add(cyl(12, 12, h, metal, -w / 2, 30, z0, 16));
    g.add(cyl(12, 12, h, metal, w / 2, 30, z0, 16));
    var nb = it.bars || 6, th = it.towelH || 520;
    for (var i = 0; i < nb; i++) g.add(box(w, 18, 18, metal, 0, 30, z0 + 60 + i * (h - 120) / (nb - 1)));
    if (it.towel !== false) g.add(cushion(w - 60, 40, th, 10, 6, ML.make({ kind: 'linen', tone: '#f1ede6' }), 0, 60, z0 + h - 80 - th));
    return g;
  };

  // Villeroy & Boch Subway 3.0 floor-standing back-to-wall WC, rimless TwistFlush (4671T001):
  // 370 × 600 × 400 mm, soft-rectangular closed body flush to the wall, slim square-ish seat & lid,
  // concealed cistern with a flush plate on the wall behind. Back of the body at local -Y.
  B.toiletSubway3 = function (it, M) {
    var g = group();
    var W = it.w || 370, L = it.d || 600, H = it.h || 400;
    var white = ML.make({ kind: 'ceramic', tone: '#fbfbf9', rough: 0.1, doubleSide: true });
    // lofted body: superellipse sections, narrower at the floor, rear half squarer than the front
    var rows = [[0.90, 0.95, 0], [0.92, 0.96, 12], [0.95, 0.975, 120], [0.985, 0.99, 300], [1.0, 1.0, H - 22], [0.985, 0.99, H - 6], [0.95, 0.965, H]];
    var seg = 72, pos = [], idx = [];
    function sect(t) {
      var c = Math.cos(t), s = Math.sin(t);
      var n = s > 0 ? 3.0 : 5.0;                     // front (+Y) rounder, back (-Y) squarer
      return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n), Math.sign(s) * Math.pow(Math.abs(s), 2 / n)];
    }
    rows.forEach(function (r) {
      for (var k = 0; k <= seg; k++) {
        var e = sect(k / seg * Math.PI * 2);
        pos.push(e[0] * W / 2 * r[0], e[1] * L / 2 * r[1], r[2]);
      }
    });
    for (var i = 0; i < rows.length - 1; i++) for (var k2 = 0; k2 < seg; k2++) { var a = i * (seg + 1) + k2, b = a + 1, c2 = a + seg + 1, d2 = c2 + 1; idx.push(a, b, c2, b, d2, c2); }
    // close the top (under the seat) with a fan
    var topC = pos.length / 3; pos.push(0, 0, H);
    var lastRow = (rows.length - 1) * (seg + 1);
    for (var k3 = 0; k3 < seg; k3++) idx.push(lastRow + k3, lastRow + k3 + 1, topC);
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var body = new T.Mesh(geo, white); body.castShadow = true; body.receiveShadow = true;
    g.add(body);
    // SlimSeat + closed lid (soft-square), small hinge block at the back
    var seatShape = roundedRectShape(W - 6, L - 70, 150);
    var seat = slab(seatShape, 16, white, H + 1, 4, false); seat.position.y = 30; g.add(seat);
    var lid = slab(roundedRectShape(W - 10, L - 80, 150), 14, white, H + 17, 4, false); lid.position.y = 34; g.add(lid);
    g.add(rbox(150, 40, 26, 8, white, 0, -L / 2 + 30, H));
    // flush plate on the wall behind (concealed cistern)
    if (it.plate !== false) {
      var pz = it.plateZ || 950;
      g.add(rbox(246, 10, 164, 3, M('plate', 'metal'), 0, -L / 2 - 2, pz));
      g.add(box(4, 12, 120, paint('#1b1612', 0.5), 0, -L / 2 + 2, pz + 22));
    }
    return g;
  };

  // Feature pre-wall: full-height installation wall (depth d) with a continuous lit niche.
  // Lower zone smooth stone (WC / tub spout mount), niche with stone ledge + 2700K LED grazing light,
  // upper zone vertical fluted stone. Back face at local -Y (against the existing wall), front at +d/2.
  B.featureWall = function (it, M) {
    var g = group();
    var w = it.w || 2000, d = it.d || 200, h = it.h || 2960;
    var lh = it.ledgeH || 1100, nh = it.nicheH || 300, nd = it.nicheD || 150;
    var lower = M('lower', 'stone'), upper = M('upper', 'stone2'), lining = M('lining', 'stone');
    var yb = -d / 2;
    // lower block, optionally with recesses { a, b (local x along the wall), z0, z1, depth } (e.g. a towel radiator)
    var rec = (it.recesses || []).slice().sort(function (p, q) { return p.a - q.a; });
    var cx0 = -w / 2;
    rec.forEach(function (r) {
      if (r.a > cx0) g.add(box(r.a - cx0, d, lh, lower, (cx0 + r.a) / 2, 0, 0, 1200));
      var rw = r.b - r.a, rm = (r.a + r.b) / 2, rd = r.depth || 100;
      if (r.z0 > 0) g.add(box(rw, d, r.z0, lower, rm, 0, 0, 1200));
      if (r.z1 < lh) g.add(box(rw, d, lh - r.z1, lower, rm, 0, r.z1, 1200));
      g.add(box(rw, d - rd, r.z1 - r.z0, lower, rm, yb + (d - rd) / 2, r.z0, 1200));
      cx0 = r.b;
    });
    if (cx0 < w / 2) g.add(box(w / 2 - cx0, d, lh, lower, (cx0 + w / 2) / 2, 0, 0, 1200));
    g.add(box(w, d + 24, 30, M('ledge', 'stone'), 0, 12, lh - 30, 1200));         // stone ledge lip
    g.add(box(w, d - nd, nh, lining, 0, yb + (d - nd) / 2, lh, 1200));            // niche back
    var hu = h - lh - nh;
    g.add(box(w, d - 17, hu, upper, 0, yb + (d - 17) / 2, lh + nh, 1200));         // upper block core
    var n = Math.round(w / 40);
    for (var i = 0; i < n; i++) g.add(cyl(18, 18, hu, upper, -w / 2 + 20 + i * (w / n), d / 2 - 18, lh + nh, 12));
    g.add(box(w, nd, 12, lining, 0, d / 2 - nd / 2, lh + nh - 12));                // niche soffit
    var led = box(w - 40, 8, 8, ML.make({ kind: 'emissive', tone: '#ffd9a3' }), 0, d / 2 - 22, lh + nh - 22);
    led.castShadow = false;
    g.add(led);
    // glow on the niche back (subtle emissive wash so the light line reads in daylight too)
    var wash = box(w - 40, 2, nh - 40, ML.make({ kind: 'paper', tone: '#d3bf9f', glow: '#ffd29a', glowIntensity: 0.22 }), 0, yb + (d - nd) + 1, lh + 10, false);
    wash.castShadow = false;
    g.add(wash);
    var nl = Math.max(1, Math.round(w / 900));
    for (var k = 0; k < nl; k++) addLight(g, -w / 2 + (k + 0.5) * (w / nl), d / 2 - 60, lh + nh - 60, '#ffcf94', 0.8, 2.2);
    return g;
  };

  // Wall-mounted bath spout (dark bronze) projecting toward local +Y, with a single-lever mixer beside it
  B.wallSpout = function (it, M) {
    var g = group();
    var metal = M('metal');
    var z = it.zMount || 720, len = it.len || 200;
    g.add(rbox(60, 30, 60, 6, metal, 0, 15, z - 30));
    g.add(rbox(36, len, 36, 8, metal, 0, len / 2, z - 18));
    g.add(cyl(32, 32, 24, metal, 0, 12, z + 180, 24).rotateX(Math.PI / 2));
    g.add(box(14, 90, 14, metal, 0, 60, z + 200));
    return g;
  };

  B.bathtub = function (it, M) {
    var g = group();
    var w = it.w || 1700, d = it.d || 800, h = it.h || 560;
    var outer = new T.ExtrudeGeometry(racetrackShape(w, d), { depth: h - 20, bevelEnabled: true, bevelThickness: 10, bevelSize: 10, bevelSegments: 4, curveSegments: 48 });
    outer.translate(0, 0, 10);
    g.add(mesh(outer, M('tub', 'ceramic'), 1000));
    g.add(slab(racetrackShape(w - 120, d - 120), 8, ML.make({ kind: 'ceramic', tone: '#f6f4f0', rough: 0.15 }), h - 4, 2, false));
    return g;
  };

  // Gym
  B.treadmill = function (it, M) {
    var g = group();
    var dark = paint('#202224', 0.5), metal = M('metal');
    g.add(rbox(800, 1900, 200, 40, dark, 0, 0, 0));
    g.add(box(560, 1600, 10, ML.make({ kind: 'rubber' }), 0, -50, 200));
    g.add(box(60, 60, 1100, metal, -330, 820, 200)); g.add(box(60, 60, 1100, metal, 330, 820, 200));
    g.add(rbox(760, 200, 300, 40, dark, 0, 860, 1200));
    g.add(box(400, 20, 250, ML.make({ kind: 'screen' }), 0, 760, 1330));
    return g;
  };

  B.bike = function (it, M) {
    var g = group();
    var dark = paint('#1e1f21', 0.45), metal = M('metal');
    g.add(box(500, 80, 60, metal, 0, 500, 0)); g.add(box(500, 80, 60, metal, 0, -500, 0));
    var fly = new T.Mesh(new T.CylinderGeometry(280, 280, 60, 40), dark); fly.rotation.z = Math.PI / 2; fly.position.set(0, 350, 450); fly.castShadow = true; g.add(fly);
    g.add(tube([[0, -500, 60], [0, -150, 600], [0, -120, 900]], 30, dark));
    g.add(tube([[0, 500, 60], [0, 300, 700], [0, 330, 1150]], 30, dark));
    g.add(cushion(260, 300, 70, 30, 20, ML.make({ kind: 'leather', tone: '#1c1c1c' }), 0, -130, 900));
    g.add(box(500, 40, 40, metal, 0, 360, 1150));
    return g;
  };

  B.weightRack = function (it, M) {
    var g = group();
    var w = it.w || 1400;
    var wood = M('wood'), dark = paint('#2a2b2d', 0.4);
    g.add(box(w, 400, 40, wood, 0, 0, 300)); g.add(box(w, 400, 40, wood, 0, 0, 750));
    g.add(box(40, 400, 900, wood, -w / 2 + 20, 0, 0)); g.add(box(40, 400, 900, wood, w / 2 - 20, 0, 0));
    for (var i = 0; i < 6; i++) {
      var x = -w / 2 + 150 + i * ((w - 300) / 5);
      var db = new T.Mesh(new T.CylinderGeometry(50 + i * 4, 50 + i * 4, 260, 6), dark); db.rotation.z = Math.PI / 2; db.position.set(x, 0, 840); db.castShadow = true; g.add(db);
      var kb = new T.Mesh(new T.SphereGeometry(90 + i * 6, 20, 14), dark); kb.position.set(x, 0, 430); kb.castShadow = true; g.add(kb);
    }
    return g;
  };

  B.yogaMat = function (it, M) {
    var g = group();
    var m = rbox(it.w || 610, it.d || 1830, 6, 2, M('mat', 'linen'), 0, 0, 2);
    m.castShadow = false;
    g.add(m);
    return g;
  };

  B.outdoorLounge = function (it, M) {
    var g = group();
    var teak = ML.make({ kind: 'oak', tone: '#9c7650' }), cush = ML.make({ kind: 'linen', tone: '#d9d2c4' });
    var w = it.w || 2200;
    g.add(box(w, 850, 300, teak, 0, 0, 0, 800));
    g.add(cushion(w - 40, 820, 130, 40, 25, cush, 0, 0, 300));
    g.add(cushion(w - 40, 200, 420, 60, 25, cush, 0, -330, 380));
    var tt = slab(roundedRectShape(900, 600, 30), 40, teak, 360, 5);
    tt.position.y = 1050; g.add(tt);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) { g.add(box(40, 40, 360, teak, s[0] * 380, 1050 + s[1] * 240, 0)); });
    return g;
  };

  // ---------------------------------------------------------------------------
  // Joinery & wet-room modules
  // ---------------------------------------------------------------------------
  // Built-in wardrobe run. Back at local -d/2. style: 'oak' (flat fronts) | 'glass' (smoked glass + lit interior)
  B.wardrobe = function (it, M) {
    var g = group();
    var w = it.w || 2400, d = it.d || 600, h = it.h || 2700;
    var carcass = M('carcass', 'wood');
    var n = Math.max(1, Math.round(w / (it.doorW || 600)));
    var dw = w / n;
    g.add(box(w, d - 22, h, carcass, 0, -11, 0, 1200));
    var seam = paint('#2b241e', 0.8);
    var handle = M('metal');
    if (it.style === 'glass') {
      var glass = ML.make({ kind: 'glass', tone: '#5b5049', opacity: 0.55, rough: 0.1 });
      var led = ML.make({ kind: 'emissive', tone: '#ffe6c4' });
      var inner = paint('#3a2d24', 0.6);
      g.add(box(w - 40, 10, h - 60, inner, 0, -d / 2 + 30, 30));
      var rr = rnd(it.seed || 31);
      for (var c = 0; c < n; c++) {
        var cx = -w / 2 + dw * (c + 0.5);
        g.add(box(dw - 60, d - 80, 18, inner, cx, 0, h * 0.62));
        g.add(box(dw - 80, 8, 6, led, cx, d / 2 - 60, h - 90));
        g.add(cyl(10, 10, dw - 80, handle, cx, 0, h * 0.75 - (dw - 80) / 2, 8).rotateY(Math.PI / 2));
        for (var k = 0; k < 6; k++) {
          var tone = ['#d8cdbd', '#4a4440', '#9c8a75', '#efe9df', '#6b5a4c'][Math.floor(rr() * 5)];
          var garment = box(20, d - 160, 700 + rr() * 300, paint(tone, 0.9), cx - dw / 2 + 60 + k * ((dw - 120) / 5), 0, h * 0.75 - 1000 - rr() * 100, false);
          garment.castShadow = false;
          g.add(garment);
        }
        var door = box(dw - 6, 12, h - 10, glass, cx, d / 2 - 6, 5, false);
        door.castShadow = false;
        g.add(door);
        g.add(box(16, 20, h - 10, M('frame', 'metal'), cx - dw / 2 + 8, d / 2 - 6, 5));
      }
      return g;
    }
    var front = M('front', 'wood');
    for (var i = 0; i < n; i++) {
      var fx = -w / 2 + dw * (i + 0.5);
      g.add(box(dw - 4, 20, h - 6, front, fx, d / 2 - 10, 3, 1200));
      if (i > 0) g.add(box(4, 4, h - 6, seam, -w / 2 + dw * i, d / 2 + 1, 3));
      var hx = (i % 2 === 0) ? fx + dw / 2 - 60 : fx - dw / 2 + 60;
      g.add(box(14, 26, 900, handle, hx, d / 2 + 13, h * 0.38));
    }
    return g;
  };

  // Wall-hung WC with concealed cistern panel. Back at local -Y.
  B.toilet = function (it, M) {
    var g = group();
    var cer = M('basin', 'ceramic');
    // concealed-cistern pre-wall; may be widened / shifted sideways (e.g. to run into an adjacent partition)
    // `concealed: true` = flush-mounted: cistern inside the wall, bowl hung straight off the wall (wall plane at
    // local y = -275), only the flush plate shows on the wall
    var pw = it.panelW || 560, ps = it.panelShift || 0;
    if (!it.concealed) g.add(box(pw, 160, it.panelH || 1200, M('panel', 'stone'), ps, -275 + 80, 0, 1200));
    var bowl = mesh(cushionGeom(370, 540, 330, 150, 8, 4), cer, 400);
    bowl.position.set(0, 0, 250 + 165);
    g.add(bowl);
    g.add(rbox(380, 500, 20, 8, cer, 0, 10, 580));
    if (it.concealed) g.add(rbox(240, 8, 160, 4, M('metal'), 0, -275 + 4, it.plateZ || 1000));
    else g.add(rbox(240, 10, 160, 4, M('metal'), 0, -110, (it.panelH || 1200) - 220));
    return g;
  };

  // Walk-in shower: flush stone tray, fixed glass panel along local +Y edge (length glassW from local -X), rain head
  B.shower = function (it, M) {
    var g = group();
    var w = it.w || 1200, d = it.d || 900, h = it.h || 2100;
    var tray = box(w, d, 20, M('tray', 'stone'), 0, 0, 0, 1200);
    tray.castShadow = false;
    g.add(tray);
    g.add(box(w * 0.6, 30, 4, paint('#2a2a2a', 0.4), 0, -d / 2 + 60, 20));
    if (it.glassMode === 'sliding') {
      // Full-length sliding enclosure along the local +Y edge: two overlapping leaves on separate tracks
      // (the split shows it is a sliding door), top track, floor guide and a vertical pull handle.
      var sg = ML.make({ kind: 'glass', tone: '#e8f0f0', opacity: 0.2, rough: 0.02 });
      var smetal = M('metal');
      var overlap = 60, lw = w / 2 + overlap / 2;
      var yOut = d / 2 - 8, yIn = d / 2 - 34;
      var leafA = box(lw, 8, h - 30, sg, -w / 2 + lw / 2, yIn, 25, false);    // fixed leaf (inner track)
      var leafB = box(lw, 8, h - 30, sg, w / 2 - lw / 2, yOut, 25, false);    // sliding leaf (outer track)
      leafA.castShadow = false; leafB.castShadow = false;
      g.add(leafA); g.add(leafB);
      // leaf edge profiles (make the split readable)
      [[-w / 2 + lw, yIn], [w / 2 - lw, yOut], [-w / 2 + 6, yIn], [w / 2 - 6, yOut]].forEach(function (e) { g.add(box(12, 14, h - 30, smetal, e[0], e[1], 25)); });
      g.add(box(w, 46, 40, smetal, 0, (yIn + yOut) / 2, 20 + h - 10));       // top track (both lanes)
      g.add(box(w, 46, 12, smetal, 0, (yIn + yOut) / 2, 20));                // floor guide
      // vertical pull handle on the sliding leaf, room side, near its leading edge
      var hx = w / 2 - lw + 90;
      g.add(cyl(11, 11, 520, smetal, hx, yOut + 48, 900, 16));
      g.add(box(16, 44, 16, smetal, hx, yOut + 26, 940));
      g.add(box(16, 44, 16, smetal, hx, yOut + 26, 1380));
      g.add(cyl(150, 150, 12, smetal, 0, -d / 2 + 260, h + 120, 32));
      g.add(box(20, 240, 20, smetal, 0, -d / 2 + 130, h + 130));
      g.add(cyl(30, 30, 160, smetal, 0, -d / 2 + 30, 1050, 16));
      return g;
    }
    var gw = it.glassW || w * 0.7;
    var glass = ML.make({ kind: 'glass', tone: '#e8f0f0', opacity: 0.18, rough: 0.02 });
    var gx0 = it.glassFrom === 'end' ? w / 2 - gw : -w / 2;   // glass panel starts at local -X (default) or ends at +X
    var gp = box(gw, 10, h, glass, gx0 + gw / 2, d / 2 - 5, 20, false);
    gp.castShadow = false;
    g.add(gp);
    var metal = M('metal');
    g.add(box(gw, 14, 18, metal, gx0 + gw / 2, d / 2 - 5, 20 + h - 18));
    g.add(box(16, 16, h, metal, it.glassFrom === 'end' ? gx0 : gx0 + gw, d / 2 - 5, 20));
    g.add(cyl(150, 150, 12, metal, 0, -d / 2 + 260, h + 120, 32));
    g.add(box(20, 240, 20, metal, 0, -d / 2 + 130, h + 130));
    g.add(cyl(30, 30, 160, metal, 0, -d / 2 + 30, 1050, 16).rotateX(0));
    return g;
  };

  // Finnish sauna cabin. Back (-Y) and the side opposite glassSide get aspen lining; front (+Y) and glassSide glazed.
  B.saunaCabin = function (it, M) {
    var g = group();
    var w = it.w || 1350, d = it.d || 1700, h = it.h || 2200;
    var aspen = ML.make({ kind: 'oak', tone: '#e2c9a2' });
    var glass = ML.make({ kind: 'glass', tone: '#f4e6d0', opacity: 0.2, rough: 0.03 });
    var gs = it.glassSide === 'left' ? -1 : 1;
    g.add(box(w, 40, h, aspen, 0, -d / 2 + 20, 0, 800));
    g.add(box(40, d, h, aspen, -gs * (w / 2 - 20), 0, 0, 800));
    g.add(box(w, d, 40, aspen, 0, 0, h - 40, 800));
    var gf = box(w, 10, h, glass, 0, d / 2 - 5, 0, false); gf.castShadow = false; g.add(gf);
    var gsd = box(10, d - 20, h, glass, gs * (w / 2 - 5), 0, 0, false); gsd.castShadow = false; g.add(gsd);
    var metal = M('metal');
    g.add(box(20, 20, h, metal, gs * (w / 2 - 10), d / 2 - 10, 0));
    g.add(box(30, 40, 500, metal, -gs * (w / 2 - 380), d / 2 + 15, 900));
    // benches: upper along back, lower step
    for (var s = 0; s < 6; s++) g.add(box(w - 80, 80, 28, aspen, 0, -d / 2 + 60 + s * 95, 900));
    for (var s2 = 0; s2 < 4; s2++) g.add(box(w - 80, 80, 28, aspen, 0, -d / 2 + 660 + s2 * 95, 450));
    g.add(box(w - 80, 20, 870, aspen, 0, -d / 2 + 600, 0));
    var heater = rbox(420, 320, 600, 20, paint('#2a2a2a', 0.5), -gs * (w / 2 - 260), d / 2 - 260, 0);
    g.add(heater);
    var stones = rnd(13);
    for (var k = 0; k < 18; k++) {
      var st = new T.Mesh(new T.SphereGeometry(40 + stones() * 20, 8, 6), paint('#57524d', 0.95));
      st.position.set(-gs * (w / 2 - 260) + (stones() - 0.5) * 300, d / 2 - 260 + (stones() - 0.5) * 220, 620 + stones() * 60);
      g.add(st);
    }
    g.add(box(w - 100, 8, 8, ML.make({ kind: 'emissive', tone: '#ffb867' }), 0, -d / 2 + 500, 880));
    addLight(g, 0, 0, 1500, '#ffb36b', 1.4, 3);
    return g;
  };

  B.pole = function (it, M) {
    var g = group();
    var h = it.ceilingZ || 2960;
    g.add(cyl(22, 22, h, ML.make({ kind: 'metal', tone: '#d9dcdf', rough: 0.12 }), 0, 0, 0, 24));
    g.add(cyl(60, 60, 12, M('metal'), 0, 0, 0, 24));
    g.add(cyl(60, 60, 12, M('metal'), 0, 0, h - 12, 24));
    return g;
  };

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  // facing = direction the item's FRONT looks toward, in world compass terms.
  // World axes: +X = West, +Y = South. Local front = +Y, so S → 0°, E → 90°, N → 180°, W → -90°.
  var FACING = { S: 0, E: 90, N: 180, W: -90 };

  function build(item, palette) {
    var fn = B[item.type];
    if (!fn) { console.warn('IDModels: unknown type ' + item.type); return null; }
    var M = resolver(palette || {}, item.mat);
    var g = fn(item, M);
    var rotDeg = item.rot !== undefined ? item.rot : (FACING[item.facing] || 0);
    g.rotation.z = rotDeg * Math.PI / 180;
    g.position.set(item.x || 0, item.y || 0, item.z || 0);
    g.userData.item = item;
    return g;
  }

  window.IDModels = { build: build, builders: B, FACING: FACING };
})();
