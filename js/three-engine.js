/**
 * ThreeEngine — physically-based renderer for the walkthrough (Three.js r171).
 *
 * Replaces the hand-written WebGL1 shader pipeline of walkthrough_3d.html with:
 *   - PBR materials (MeshStandard / MeshPhysical) with procedural albedo, normal & roughness maps
 *   - Image-based lighting (PMREM RoomEnvironment) + sky/ground hemisphere + shadow-casting sun
 *   - Ground-Truth Ambient Occlusion (GTAOPass) + 4x MSAA + AgX tone mapping
 *
 * The architecture geometry is NOT generated here. The walkthrough keeps building its canonical
 * Z-up millimetre "builders" exactly as before; this engine only converts those vertex arrays
 * into BufferGeometry (positions / normals untouched), so walls, windows and slabs stay identical.
 *
 * World convention: Z-up, millimetres inside `root` (root is scaled 0.001 → metres for lighting).
 */
(function () {
  'use strict';

  var T = window.THREE;
  if (!T) { throw new Error('ThreeEngine: vendor/three bundle not loaded'); }
  var A = T.addons;
  T.Object3D.DEFAULT_UP.set(0, 0, 1);

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    var c = new T.Color(hex);
    return [c.r, c.g, c.b];
  }

  // Value noise (tileable) used by every procedural texture
  function makeNoise(size, cells, seed) {
    var rnd = mulberry32(seed || 1);
    var g = new Float32Array(cells * cells);
    for (var i = 0; i < g.length; i++) g[i] = rnd();
    function at(ix, iy) { return g[((iy % cells + cells) % cells) * cells + ((ix % cells + cells) % cells)]; }
    return function (x, y) { // x,y in [0,size)
      var fx = x / size * cells, fy = y / size * cells;
      var ix = Math.floor(fx), iy = Math.floor(fy);
      var tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      var a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
      return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
    };
  }

  function fbm(noises, x, y) {
    var v = 0, amp = 0.5, tot = 0;
    for (var i = 0; i < noises.length; i++) { v += noises[i](x, y) * amp; tot += amp; amp *= 0.5; }
    return v / tot;
  }

  // Anisotropic tileable value noise: cx cells across X, cy cells along Y (grain streaks when cy << cx)
  function makeNoise2(size, cx, cy, seed) {
    var rnd = mulberry32(seed || 1);
    var g = new Float32Array(cx * cy);
    for (var i = 0; i < g.length; i++) g[i] = rnd();
    function at(ix, iy) { return g[((iy % cy + cy) % cy) * cx + ((ix % cx + cx) % cx)]; }
    return function (x, y) {
      var fx = x / size * cx, fy = y / size * cy;
      var ix = Math.floor(fx), iy = Math.floor(fy);
      var tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      var a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
      return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
    };
  }

  // ---------------------------------------------------------------------------
  // Procedural PBR texture library (albedo + height → normal + roughness)
  // ---------------------------------------------------------------------------
  var TextureLib = (function () {
    var cache = {};
    var maxAniso = 8;

    function canvasTex(canvas, srgb) {
      var t = new T.CanvasTexture(canvas);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = maxAniso;
      t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
      t.needsUpdate = true;
      return t;
    }

    // Generic generator: fn(x, y) → {r,g,b, h (0..1 height), rough (0..1)}
    function generate(key, size, fn, normalStrength) {
      if (cache[key]) return cache[key];
      var cA = document.createElement('canvas'); cA.width = cA.height = size;
      var cN = document.createElement('canvas'); cN.width = cN.height = size;
      var cR = document.createElement('canvas'); cR.width = cR.height = size;
      var ia = cA.getContext('2d').createImageData(size, size);
      var ir = cR.getContext('2d').createImageData(size, size);
      var heights = new Float32Array(size * size);
      for (var y = 0; y < size; y++) {
        for (var x = 0; x < size; x++) {
          var s = fn(x, y);
          var i = (y * size + x);
          ia.data[i * 4] = clamp(s.r * 255, 0, 255);
          ia.data[i * 4 + 1] = clamp(s.g * 255, 0, 255);
          ia.data[i * 4 + 2] = clamp(s.b * 255, 0, 255);
          ia.data[i * 4 + 3] = 255;
          var rr = clamp((s.rough === undefined ? 0.7 : s.rough) * 255, 0, 255);
          ir.data[i * 4] = rr; ir.data[i * 4 + 1] = rr; ir.data[i * 4 + 2] = rr; ir.data[i * 4 + 3] = 255;
          heights[i] = s.h || 0;
        }
      }
      cA.getContext('2d').putImageData(ia, 0, 0);
      cR.getContext('2d').putImageData(ir, 0, 0);
      // Height → tangent-space normal (wrap-around Sobel)
      var inn = cN.getContext('2d').createImageData(size, size);
      var k = normalStrength || 2.0;
      function H(xx, yy) { return heights[((yy + size) % size) * size + ((xx + size) % size)]; }
      for (var y2 = 0; y2 < size; y2++) {
        for (var x2 = 0; x2 < size; x2++) {
          var dx = (H(x2 + 1, y2 - 1) + 2 * H(x2 + 1, y2) + H(x2 + 1, y2 + 1)) - (H(x2 - 1, y2 - 1) + 2 * H(x2 - 1, y2) + H(x2 - 1, y2 + 1));
          var dy = (H(x2 - 1, y2 + 1) + 2 * H(x2, y2 + 1) + H(x2 + 1, y2 + 1)) - (H(x2 - 1, y2 - 1) + 2 * H(x2, y2 - 1) + H(x2 + 1, y2 - 1));
          var nx = -dx * k, ny = dy * k, nz = 1;
          var l = Math.hypot(nx, ny, nz);
          var j = (y2 * size + x2) * 4;
          inn.data[j] = (nx / l * 0.5 + 0.5) * 255;
          inn.data[j + 1] = (ny / l * 0.5 + 0.5) * 255;
          inn.data[j + 2] = (nz / l * 0.5 + 0.5) * 255;
          inn.data[j + 3] = 255;
        }
      }
      cN.getContext('2d').putImageData(inn, 0, 0);
      var set = { map: canvasTex(cA, true), normalMap: canvasTex(cN, false), roughnessMap: canvasTex(cR, false) };
      cache[key] = set;
      return set;
    }

    function mixC(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

    // Wide-plank oak floor. One texture tile = 2.4 m × 2.4 m (8 planks of 300 mm × 2 rows of 1.2 m)
    function oakFloor(tone) {
      var base = hexToRgb(tone || '#c79f73');
      return generate('oakFloor_' + tone, 1024, (function () {
        var gA = makeNoise2(1024, 96, 3, 11), gB = makeNoise2(1024, 320, 6, 12), gC = makeNoise2(1024, 700, 24, 15), n3 = makeNoise(1024, 128, 13);
        var rnd = mulberry32(77);
        var plankTone = [], plankOff = [];
        for (var p = 0; p < 64; p++) { plankTone.push(0.94 + rnd() * 0.1); plankOff.push(rnd()); }
        return function (x, y) {
          var plank = Math.floor(x / 128); // 8 planks across
          var yy = (y + plankOff[plank] * 1024) % 1024;
          var row = Math.floor(yy / 512);
          var idx = plank * 2 + row;
          var lx = (x % 128) / 128;
          var ly = (yy % 512) / 512;
          var seam = (lx < 0.008 || lx > 0.992 || ly < 0.003 || ly > 0.997) ? 1 : 0;
          // long streaky grain along the plank (Y), per-plank offset so neighbours differ
          var sx = x + plankOff[idx] * 333;
          var grain = gA(sx, yy) * 0.55 + gB(sx, yy) * 0.3 + gC(sx, yy) * 0.15;
          var knots = Math.max(0, n3(x, y) - 0.88) * 3;
          var t = plankTone[idx % 64] * (0.92 + 0.12 * grain) - knots * 0.15;
          var col = mixC([base[0] * 0.9, base[1] * 0.88, base[2] * 0.85], base, grain);
          col = [col[0] * t, col[1] * t, col[2] * t];
          if (seam) col = [col[0] * 0.66, col[1] * 0.64, col[2] * 0.62];
          return { r: col[0], g: col[1], b: col[2], h: seam ? 0 : 0.6 + grain * 0.08, rough: 0.62 + 0.08 * (1 - grain) + (seam ? 0.2 : 0) };
        };
      })(), 3.0);
    }

    // Straight-grain veneer (furniture). Tile ≈ 1 m × 1 m, grain runs along V
    function veneer(tone, key) {
      var base = hexToRgb(tone);
      return generate('veneer_' + (key || tone), 512, (function () {
        var gA = makeNoise2(512, 40, 2, 21), gB = makeNoise2(512, 140, 3, 22), gC = makeNoise2(512, 320, 12, 24);
        return function (x, y) {
          var g = gA(x, y) * 0.55 + gB(x, y) * 0.3 + gC(x, y) * 0.15;
          var t = 0.93 + 0.1 * g;
          var col = mixC([base[0] * 0.88, base[1] * 0.86, base[2] * 0.83], base, g);
          return { r: col[0] * t, g: col[1] * t, b: col[2] * t, h: 0.5 + g * 0.08, rough: 0.5 + 0.12 * (1 - g) };
        };
      })(), 1.4);
    }

    // Lime plaster / microcement (subtle trowel clouds)
    function plaster(tone, key) {
      var base = hexToRgb(tone);
      return generate('plaster_' + (key || tone), 512, (function () {
        var n1 = makeNoise(512, 5, 31), n2 = makeNoise(512, 20, 32), n3 = makeNoise(512, 90, 33);
        return function (x, y) {
          var v = fbm([n1, n2, n3], x, y);
          var t = 0.95 + 0.08 * (v - 0.5);
          return { r: base[0] * t, g: base[1] * t, b: base[2] * t, h: v * 0.5 + n3(x, y) * 0.2, rough: 0.82 + 0.1 * v };
        };
      })(), 0.9);
    }

    // Cross-cut honed travertine (horizontal bands + pores). Tile = 1.2 m
    function travertine(tone, key) {
      var base = hexToRgb(tone || '#d8c8ae');
      return generate('trav_' + (key || tone), 1024, (function () {
        // cross-cut travertine: soft horizontal strata (X-long, Y-short noise) + scattered pores
        var sA = makeNoise2(1024, 2, 18, 41), sB = makeNoise2(1024, 6, 60, 42), n3 = makeNoise(1024, 48, 43), pA = makeNoise2(1024, 160, 380, 44);
        return function (x, y) {
          var strata = sA(x, y) * 0.6 + sB(x, y) * 0.4;
          var cloud = n3(x, y);
          var pore = pA(x, y) > 0.82 ? 1 : 0;
          var t = 0.95 + 0.06 * (strata - 0.5) + 0.03 * (cloud - 0.5);
          var col = mixC(base, [base[0] * 1.03, base[1] * 1.0, base[2] * 0.95], strata);
          if (pore) t *= 0.9;
          return { r: col[0] * t, g: col[1] * t, b: col[2] * t, h: pore ? 0.25 : 0.65 + strata * 0.04, rough: pore ? 0.8 : 0.45 + 0.08 * cloud };
        };
      })(), 1.6);
    }

    // Calacatta-style marble (MAG version). Tile = 1.6 m
    function marble(tone, veinTone, key) {
      var base = hexToRgb(tone || '#efece6'), vein = hexToRgb(veinTone || '#8f8a84');
      return generate('marble_' + (key || tone + veinTone), 1024, (function () {
        var n1 = makeNoise(1024, 3, 51), n2 = makeNoise(1024, 9, 52), n3 = makeNoise(1024, 40, 53);
        return function (x, y) {
          var v = Math.abs(Math.sin((x * 0.6 + y * 0.9) * 0.006 + n1(x, y) * 7 + n2(x, y) * 2.5 + n3(x, y) * 0.6));
          var veinAmt = Math.pow(1 - v, 18) + Math.pow(1 - v, 4) * 0.18;
          var col = mixC(base, vein, clamp(veinAmt, 0, 1));
          return { r: col[0], g: col[1], b: col[2], h: 0.5, rough: 0.18 + veinAmt * 0.1 };
        };
      })(), 0.3);
    }

    // Woven fabric (linen / wool). Tile = 0.25 m
    function fabric(tone, kind, key) {
      var base = hexToRgb(tone);
      var boucle = kind === 'boucle';
      return generate('fab_' + (key || tone + kind), 512, (function () {
        var n1 = makeNoise(512, 64, 61), n2 = makeNoise(512, 160, 62), n3 = makeNoise(512, 8, 63);
        return function (x, y) {
          var h, t;
          if (boucle) {
            var loops = n2(x, y) * 0.7 + n1(x, y) * 0.3;
            h = loops; t = 0.82 + 0.3 * loops;
          } else {
            var wx = Math.sin(x * 1.3) * 0.5 + 0.5, wy = Math.sin(y * 1.3) * 0.5 + 0.5;
            var slub = n1(x * 0.3, y) * 0.15;
            h = ((Math.floor(x / 2.4) + Math.floor(y / 2.4)) % 2 ? wx : wy) * 0.6 + slub;
            t = 0.9 + 0.12 * h + 0.06 * (n3(x, y) - 0.5);
          }
          return { r: base[0] * t, g: base[1] * t, b: base[2] * t, h: h, rough: 0.92 };
        };
      })(), boucle ? 2.5 : 1.2);
    }

    function leather(tone, key) {
      var base = hexToRgb(tone);
      return generate('lea_' + (key || tone), 512, (function () {
        var n1 = makeNoise(512, 90, 71), n2 = makeNoise(512, 220, 72), n3 = makeNoise(512, 6, 73);
        return function (x, y) {
          var cell = Math.abs(n1(x, y) - 0.5) * 2;
          var t = 0.9 + 0.12 * n3(x, y) - 0.05 * (1 - cell);
          return { r: base[0] * t, g: base[1] * t, b: base[2] * t, h: cell * 0.6 + n2(x, y) * 0.2, rough: 0.48 + 0.12 * cell };
        };
      })(), 1.0);
    }

    // Hand-knotted / flatweave wool rug. Tile = 1 m
    function rug(tone, tone2, key) {
      var a = hexToRgb(tone), b = hexToRgb(tone2 || tone);
      return generate('rug_' + (key || tone + tone2), 512, (function () {
        var n1 = makeNoise(512, 128, 81), n2 = makeNoise(512, 6, 82), n3 = makeNoise(512, 256, 83);
        return function (x, y) {
          var stripe = (Math.sin(y * 0.09 + n2(x, y) * 3) * 0.5 + 0.5);
          var col = mixC(a, b, stripe * 0.6);
          var knot = n1(x, y) * 0.6 + n3(x, y) * 0.4;
          var t = 0.86 + 0.22 * knot;
          return { r: col[0] * t, g: col[1] * t, b: col[2] * t, h: knot, rough: 0.96 };
        };
      })(), 2.2);
    }

    function terrazzo(tone, key) {
      var base = hexToRgb(tone || '#e9e4dc');
      return generate('terr_' + (key || tone), 512, (function () {
        var rnd = mulberry32(91), chips = [];
        for (var i = 0; i < 260; i++) chips.push([rnd() * 512, rnd() * 512, 2 + rnd() * 7, rnd()]);
        var palette = [[0.62, 0.45, 0.33], [0.72, 0.7, 0.66], [0.4, 0.38, 0.36], [0.85, 0.78, 0.66]];
        return function (x, y) {
          for (var c = 0; c < chips.length; c++) {
            var ch = chips[c];
            var dx = Math.abs(x - ch[0]); dx = Math.min(dx, 512 - dx);
            var dy = Math.abs(y - ch[1]); dy = Math.min(dy, 512 - dy);
            if (dx * dx + dy * dy < ch[2] * ch[2]) { var p = palette[Math.floor(ch[3] * 4)]; return { r: p[0], g: p[1], b: p[2], h: 0.5, rough: 0.35 }; }
          }
          return { r: base[0], g: base[1], b: base[2], h: 0.5, rough: 0.45 };
        };
      })(), 0.5);
    }

    // Large-format ceramic / stone tiles with grout (tile size in px of a 1024 = 1.2 m tile)
    function tiles(tone, groutTone, tilePx, key) {
      var base = hexToRgb(tone), grout = hexToRgb(groutTone || '#bdb6ab');
      var tp = tilePx || 512;
      return generate('tiles_' + (key || tone + tp), 512, (function () {
        var n1 = makeNoise(512, 12, 101), n2 = makeNoise(512, 80, 102);
        return function (x, y) {
          var lx = x % (tp / 2), ly = y % (tp / 2);
          var g = (lx < 1.5 || ly < 1.5);
          var t = 0.95 + 0.06 * n1(x, y) + 0.03 * n2(x, y);
          if (g) return { r: grout[0], g: grout[1], b: grout[2], h: 0, rough: 0.9 };
          return { r: base[0] * t, g: base[1] * t, b: base[2] * t, h: 0.6, rough: 0.35 + 0.1 * n1(x, y) };
        };
      })(), 1.5);
    }

    function rubber(tone, key) {
      var base = hexToRgb(tone || '#2e2f31');
      return generate('rub_' + (key || tone), 256, (function () {
        var rnd = mulberry32(111), n1 = makeNoise(256, 128, 112);
        return function (x, y) {
          var fleck = n1(x, y) > 0.8 ? 0.25 : 0;
          return { r: base[0] + fleck * 0.3, g: base[1] + fleck * 0.3, b: base[2] + fleck * 0.3, h: n1(x, y) * 0.4, rough: 0.9 };
        };
      })(), 0.8);
    }

    // Brick (black clinker) for interior feature walls. Tile = 1 m
    function brick(tone, key) {
      var base = hexToRgb(tone || '#2b2826');
      return generate('brick_' + (key || tone), 512, (function () {
        var n1 = makeNoise(512, 32, 121), n2 = makeNoise(512, 8, 122);
        return function (x, y) {
          var rowH = 512 / 14, row = Math.floor(y / rowH);
          var off = (row % 2) * 128;
          var lx = (x + off) % 256, ly = y % rowH;
          var mortar = (lx < 5 || ly < 4);
          var brickId = Math.floor((x + off) / 256) + row * 7;
          var t = 0.82 + 0.3 * mulberry32(brickId + 5)() + 0.08 * n1(x, y);
          if (mortar) return { r: 0.36, g: 0.34, b: 0.32, h: 0, rough: 0.95 };
          return { r: base[0] * t, g: base[1] * t, b: base[2] * t, h: 0.7 + n2(x, y) * 0.1, rough: 0.55 };
        };
      })(), 2.0);
    }

    // Leaf sprite (alpha) for plant foliage
    function leafSprite(tone) {
      var key = 'leaf_' + tone;
      if (cache[key]) return cache[key];
      var c = document.createElement('canvas'); c.width = 64; c.height = 128;
      var ctx = c.getContext('2d');
      var grd = ctx.createLinearGradient(0, 0, 64, 0);
      var col = new T.Color(tone);
      var dark = col.clone().multiplyScalar(0.7), light = col.clone().lerp(new T.Color('#ffffff'), 0.15);
      grd.addColorStop(0, '#' + dark.getHexString()); grd.addColorStop(0.5, '#' + light.getHexString()); grd.addColorStop(1, '#' + dark.getHexString());
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.moveTo(32, 2); ctx.quadraticCurveTo(64, 60, 32, 126); ctx.quadraticCurveTo(0, 60, 32, 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,240,0.25)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(32, 6); ctx.lineTo(32, 122); ctx.stroke();
      var t = canvasTex(c, true); t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
      cache[key] = { map: t };
      return cache[key];
    }

    // Soft fire / flame texture for fireplaces (emissive)
    function flame() {
      if (cache.flame) return cache.flame;
      var c = document.createElement('canvas'); c.width = 512; c.height = 128;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 512, 128);
      var rnd = mulberry32(5);
      for (var i = 0; i < 70; i++) {
        var x = rnd() * 512, h = 50 + rnd() * 70, w = 10 + rnd() * 18;
        var g = ctx.createLinearGradient(0, 128, 0, 128 - h);
        g.addColorStop(0, 'rgba(255,170,60,0.95)'); g.addColorStop(0.5, 'rgba(255,110,20,0.6)'); g.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(x - w, 128); ctx.quadraticCurveTo(x, 128 - h * 1.3, x + w, 128); ctx.fill();
      }
      var t = canvasTex(c, true); t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
      cache.flame = { map: t };
      return cache.flame;
    }

    return {
      setMaxAnisotropy: function (a) { maxAniso = a; },
      oakFloor: oakFloor, veneer: veneer, plaster: plaster, travertine: travertine, marble: marble,
      fabric: fabric, leather: leather, rug: rug, terrazzo: terrazzo, tiles: tiles, rubber: rubber,
      brick: brick, leafSprite: leafSprite, flame: flame, canvasTex: canvasTex
    };
  })();

  // ---------------------------------------------------------------------------
  // Material library: named PBR materials built from TextureLib
  // spec: { kind, color, tone, rough, metal, repeat (metres per tile), ... }
  // ---------------------------------------------------------------------------
  var MaterialLib = (function () {
    var cache = {};

    function applySet(mat, set, repeat) {
      ['map', 'normalMap', 'roughnessMap'].forEach(function (k) {
        if (set[k]) {
          var t = set[k].clone();
          t.needsUpdate = true;
          t.repeat.set(repeat[0], repeat[1]);
          mat[k] = t;
        }
      });
    }

    // Many furniture parts use UVs in millimetres (u = mm/1000 → 1 tile per metre) — see interior-design-models
    function make(spec) {
      var key = JSON.stringify(spec);
      if (cache[key]) return cache[key];
      var s = spec || {};
      var m;
      var rep = s.repeat || [1, 1];
      switch (s.kind) {
        case 'oak':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.veneer(s.tone || '#c9a27a'), rep);
          m.normalScale.set(0.4, 0.4);
          break;
        case 'oakFloor':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 0.8 });
          applySet(m, TextureLib.oakFloor(s.tone || '#c79f73'), rep);
          m.normalScale.set(0.6, 0.6);
          break;
        case 'plaster':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.plaster(s.tone || '#efe9df'), rep);
          m.normalScale.set(0.35, 0.35);
          break;
        case 'travertine':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.travertine(s.tone || '#d8c8ae'), rep);
          m.normalScale.set(0.5, 0.5);
          break;
        case 'marble':
          m = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.15 });
          applySet(m, TextureLib.marble(s.tone, s.vein), rep);
          break;
        case 'linen': case 'wool': case 'velvet':
          m = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 0, sheen: s.kind === 'velvet' ? 1.0 : 0.6, sheenRoughness: s.kind === 'velvet' ? 0.35 : 0.8, sheenColor: new T.Color(s.tone || '#d9cfbf').lerp(new T.Color('#ffffff'), 0.3) });
          applySet(m, TextureLib.fabric(s.tone || '#d9cfbf', 'linen'), rep);
          m.normalScale.set(0.6, 0.6);
          break;
        case 'boucle':
          m = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 0, sheen: 0.8, sheenRoughness: 0.9, sheenColor: new T.Color('#ffffff') });
          applySet(m, TextureLib.fabric(s.tone || '#e7dfd2', 'boucle'), rep);
          m.normalScale.set(1.2, 1.2);
          break;
        case 'leather':
          m = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.5 });
          applySet(m, TextureLib.leather(s.tone || '#9a5a34'), rep);
          m.normalScale.set(0.5, 0.5);
          break;
        case 'rug':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.rug(s.tone || '#d8ccb8', s.tone2), rep);
          m.normalScale.set(0.9, 0.9);
          break;
        case 'terrazzo':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.terrazzo(s.tone), rep);
          break;
        case 'tiles':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.tiles(s.tone || '#d9d4cb', s.grout, s.tilePx), rep);
          m.normalScale.set(0.5, 0.5);
          break;
        case 'rubber':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.rubber(s.tone), rep);
          break;
        case 'brick':
          m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
          applySet(m, TextureLib.brick(s.tone), rep);
          break;
        case 'metal':
          m = new T.MeshStandardMaterial({ color: new T.Color(s.tone || '#3b3430'), roughness: s.rough !== undefined ? s.rough : 0.38, metalness: 1.0 });
          break;
        case 'glass':
          m = new T.MeshPhysicalMaterial({ color: new T.Color(s.tone || '#ffffff'), roughness: s.rough || 0.04, metalness: 0, transparent: true, opacity: s.opacity !== undefined ? s.opacity : 0.25, depthWrite: false, envMapIntensity: 1.4, side: T.DoubleSide });
          break;
        case 'mirror':
          m = new T.MeshStandardMaterial({ color: new T.Color('#dfe4e6'), roughness: 0.02, metalness: 1.0, envMapIntensity: 1.6 });
          break;
        case 'ceramic':
          m = new T.MeshPhysicalMaterial({ color: new T.Color(s.tone || '#f4f1ec'), roughness: s.rough !== undefined ? s.rough : 0.25, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.1 });
          break;
        case 'paper': // lamp shades: translucent emissive
          m = new T.MeshStandardMaterial({ color: new T.Color(s.tone || '#f3ece0'), roughness: 0.9, metalness: 0, emissive: new T.Color(s.glow || '#ffd9a0'), emissiveIntensity: s.glowIntensity !== undefined ? s.glowIntensity : 0.6, side: T.DoubleSide });
          m.userData.isLampShade = true;
          break;
        case 'emissive':
          m = new T.MeshBasicMaterial({ color: new T.Color(s.tone || '#ffe7c2') });
          m.userData.isLampShade = true;
          break;
        case 'flame':
          m = new T.MeshBasicMaterial({ map: TextureLib.flame().map, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
          break;
        case 'screen':
          m = new T.MeshStandardMaterial({ color: new T.Color('#0b0c0e'), roughness: 0.15, metalness: 0.3 });
          break;
        case 'leaf':
          m = new T.MeshStandardMaterial({ map: TextureLib.leafSprite(s.tone || '#5f6e45').map, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.7, metalness: 0 });
          break;
        case 'curtain':
          m = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: T.DoubleSide, sheen: 0.5, sheenRoughness: 0.8, sheenColor: new T.Color('#ffffff'), transparent: !!s.sheer, opacity: s.sheer ? 0.72 : 1, depthWrite: !s.sheer });
          applySet(m, TextureLib.fabric(s.tone || '#e4dccd', 'linen'), rep);
          m.normalScale.set(0.5, 0.5);
          break;
        default: // 'paint' / plain colour
          m = new T.MeshStandardMaterial({ color: new T.Color(s.tone || '#cccccc'), roughness: s.rough !== undefined ? s.rough : 0.75, metalness: s.metal || 0 });
      }
      if (s.doubleSide) m.side = T.DoubleSide;
      if (s.polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1; }
      m.userData.spec = s;
      cache[key] = m;
      return m;
    }

    return { make: make };
  })();

  // ---------------------------------------------------------------------------
  // Engine
  // ---------------------------------------------------------------------------
  function create(canvas, options) {
    var opts = options || {};
    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.AgXToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    TextureLib.setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    var scene = new T.Scene();
    var root = new T.Group();
    root.name = 'worldRoot_mm';
    root.scale.setScalar(0.001);
    scene.add(root);

    var camera = new T.PerspectiveCamera(62, 1, 0.12, 120);
    camera.up.set(0, 0, 1);

    // Sky gradient background
    var skyCanvas = document.createElement('canvas'); skyCanvas.width = 4; skyCanvas.height = 256;
    var sctx = skyCanvas.getContext('2d');
    var sg = sctx.createLinearGradient(0, 0, 0, 256);
    sg.addColorStop(0, '#7fa9d6'); sg.addColorStop(0.55, '#bcd5ec'); sg.addColorStop(1, '#eef1ea');
    sctx.fillStyle = sg; sctx.fillRect(0, 0, 4, 256);
    var skyTex = new T.CanvasTexture(skyCanvas); skyTex.colorSpace = T.SRGBColorSpace;
    scene.background = skyTex;

    // Image-based lighting
    var pmrem = new T.PMREMGenerator(renderer);
    var envTex = pmrem.fromScene(new A.RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;

    var hemi = new T.HemisphereLight(0xdfeaff, 0x9a8b78, 0.9);
    hemi.position.set(0, 0, 1);
    scene.add(hemi);

    var sun = new T.DirectionalLight(0xfff5ea, 3.0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    var sc = sun.shadow.camera;
    sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 120;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 3;
    scene.add(sun);
    scene.add(sun.target);
    var houseCenterM = new T.Vector3(10.2, 10.4, 1.5);
    sun.target.position.copy(houseCenterM);

    // Interior "evening" lights live here (added by the interior design layer)
    var interiorLights = new T.Group();
    interiorLights.name = 'interiorLights';
    scene.add(interiorLights);

    // Post-processing
    var size = new T.Vector2(1, 1);
    var rt = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 });
    var composer = new A.EffectComposer(renderer, rt);
    var renderPass = new A.RenderPass(scene, camera);
    composer.addPass(renderPass);
    var gtao = new A.GTAOPass(scene, camera, 1, 1);
    gtao.output = A.GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.9;
    gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.6, thickness: 1.2, scale: 1.0, samples: 16, distanceFallOff: 1.0, screenSpaceRadius: false });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    // Exclude transparent glass & lines from the AO normal/depth pre-pass
    gtao.overrideVisibility = function () {
      var cache = this._visibilityCache;
      this.scene.traverse(function (o) {
        cache.set(o, o.visible);
        if (o.isPoints || o.isLine || o.isSprite) { o.visible = false; return; }
        var mat = o.material;
        if (mat && (mat.transparent || mat.userData.noAO)) o.visible = false;
      });
    };
    composer.addPass(gtao);
    // The model's geometry relies on double-sided faces (legacy renderer never culled). The AO normal/depth
    // pre-pass must see the same surfaces as the colour pass, otherwise panels whose winding faces away are
    // skipped, AO samples the surfaces behind them and whole fronts flash dark as the camera moves.
    if (gtao.normalMaterial) gtao.normalMaterial.side = T.DoubleSide;
    // Many legacy faces are wound opposite to their stored normal. With DoubleSide the normal pass flipped those
    // normals to point AWAY from the camera, so GTAO treated whole flat surfaces (cabinet fronts, walls facing the
    // viewer) as fully occluded and only the thin gaps between them stayed bright (shimmering seams). Flat shading
    // derives the AO normal from screen-space derivatives, which always faces the camera regardless of winding.
    if (gtao.normalMaterial) { gtao.normalMaterial.flatShading = true; gtao.normalMaterial.needsUpdate = true; }
    var outputPass = new A.OutputPass();
    composer.addPass(outputPass);

    var quality = 'high';
    function setQuality(q) {
      quality = q;
      gtao.enabled = (q !== 'low');
      renderer.shadowMap.enabled = true;
      sun.shadow.mapSize.set(q === 'high' ? 4096 : 2048, q === 'high' ? 4096 : 2048);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      resize(true);
    }

    function resize(force) {
      var dprCap = quality === 'high' ? 1.75 : (quality === 'medium' ? 1.25 : 1.0);
      var dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      var w = Math.max(1, Math.floor(canvas.clientWidth)), h = Math.max(1, Math.floor(canvas.clientHeight));
      if (!force && size.x === w && size.y === h && renderer.getPixelRatio() === dpr) return;
      size.set(w, h);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    // Lighting mood: 'day' | 'evening'
    var mood = 'day';
    function setMood(m) {
      mood = m;
      var evening = (m === 'evening');
      interiorLights.visible = evening;
      scene.traverse(function (o) {
        var mat = o.material;
        if (mat && mat.userData && mat.userData.isLampShade && mat.emissive) {
          if (mat.userData.baseGlow === undefined) mat.userData.baseGlow = mat.emissiveIntensity;
          mat.emissiveIntensity = evening ? Math.max(2.2, mat.userData.baseGlow * 4) : mat.userData.baseGlow;
        }
      });
    }

    var lastSunAz = null;
    function updateSun(sunAzimuthDeg) {
      if (sunAzimuthDeg === lastSunAz && mood === sun.userData.mood) return;
      lastSunAz = sunAzimuthDeg;
      sun.userData.mood = mood;
      var r = sunAzimuthDeg * Math.PI / 180;
      var evening = mood === 'evening';
      var elev = evening ? 0.18 : 0.69;
      var hor = Math.sqrt(1 - elev * elev);
      var dir = new T.Vector3(Math.cos(r) * hor, Math.sin(r) * hor, elev).normalize();
      sun.position.copy(houseCenterM).addScaledVector(dir, 50);
      sun.intensity = evening ? 0.6 : 3.0;
      sun.color.set(evening ? '#ffb36b' : '#fff5ea');
      hemi.intensity = evening ? 0.12 : 0.9;
      scene.environmentIntensity = evening ? 0.12 : 0.55;
      renderer.toneMappingExposure = evening ? 1.25 : 1.0;
      sctx.fillStyle = evening ? (function () { var g = sctx.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#1d2740'); g.addColorStop(0.6, '#6a5a6e'); g.addColorStop(1, '#e0a070'); return g; })() : sg;
      sctx.fillRect(0, 0, 4, 256);
      skyTex.needsUpdate = true;
    }

    // Converts a walkthrough builder ({verts:[x,y,z,nx,ny,nz,u,v,...]}) into a Three object.
    // Positions & normals are copied verbatim (architecture fidelity); only UVs may be re-projected.
    function objectFromBuilder(builder, material, opts2) {
      var o = opts2 || {};
      var src = builder.verts;
      var n = Math.floor(src.length / 8);
      var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      for (var i = 0; i < n; i++) {
        var k = i * 8;
        pos[i * 3] = src[k]; pos[i * 3 + 1] = src[k + 1]; pos[i * 3 + 2] = src[k + 2];
        nor[i * 3] = src[k + 3]; nor[i * 3 + 1] = src[k + 4]; nor[i * 3 + 2] = src[k + 5];
        if (o.planarUV) { // world-planar UV in metres / tile size (floors, ceilings)
          uv[i * 2] = src[k] / o.planarUV; uv[i * 2 + 1] = src[k + 1] / o.planarUV;
        } else if (o.boxUV) { // triplanar-ish: choose plane from normal
          var ax = Math.abs(src[k + 3]), ay = Math.abs(src[k + 4]), az = Math.abs(src[k + 5]);
          if (az >= ax && az >= ay) { uv[i * 2] = src[k] / o.boxUV; uv[i * 2 + 1] = src[k + 1] / o.boxUV; }
          else if (ax >= ay) { uv[i * 2] = src[k + 1] / o.boxUV; uv[i * 2 + 1] = src[k + 2] / o.boxUV; }
          else { uv[i * 2] = src[k] / o.boxUV; uv[i * 2 + 1] = src[k + 2] / o.boxUV; }
        } else {
          uv[i * 2] = src[k + 6]; uv[i * 2 + 1] = src[k + 7];
        }
      }
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(nor, 3));
      g.setAttribute('uv', new T.BufferAttribute(uv, 2));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      var obj;
      if (o.lines) {
        obj = new T.LineSegments(g, material);
      } else {
        obj = new T.Mesh(g, material);
        obj.castShadow = !!o.castShadow;
        obj.receiveShadow = !!o.receiveShadow;
      }
      if (o.recenter && n > 0) {
        // Move origin to bbox centre so transparent sorting works (vertex world positions unchanged)
        var c = new T.Vector3(); g.boundingBox.getCenter(c);
        g.translate(-c.x, -c.y, -c.z);
        obj.position.copy(c);
      }
      root.add(obj);
      return obj;
    }

    function render(camPosMm, targetMm, sunAzimuthDeg) {
      resize(false);
      updateSun(sunAzimuthDeg);
      camera.position.set(camPosMm[0] * 0.001, camPosMm[1] * 0.001, camPosMm[2] * 0.001);
      camera.lookAt(targetMm[0] * 0.001, targetMm[1] * 0.001, targetMm[2] * 0.001);
      composer.render();
    }

    setQuality('high');
    setMood('day');

    return {
      THREE: T,
      renderer: renderer,
      scene: scene,
      root: root,
      camera: camera,
      sun: sun,
      hemi: hemi,
      interiorLights: interiorLights,
      composer: composer,
      gtao: gtao,
      materials: MaterialLib,
      textures: TextureLib,
      objectFromBuilder: objectFromBuilder,
      render: render,
      setQuality: setQuality,
      getQuality: function () { return quality; },
      setMood: setMood,
      getMood: function () { return mood; },
      resize: resize
    };
  }

  window.ThreeEngine = { create: create, TextureLib: TextureLib, MaterialLib: MaterialLib };
})();
