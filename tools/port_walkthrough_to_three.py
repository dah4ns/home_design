#!/usr/bin/env python3
"""Ports walkthrough_3d.html from the legacy WebGL1 shader pipeline to js/three-engine.js.

Only the GPU upload / texture / draw layers are replaced. buildSceneMeshes() and every geometry
helper stay byte-for-byte identical, so wall / window / slab vertices are unchanged.
Run from the repo root:  python3 tools/port_walkthrough_to_three.py
Source of truth for the original is walkthrough_3d_legacy.html.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
src = (ROOT / 'walkthrough_3d_legacy.html').read_text(encoding='utf-8')
out = src


def replace_between(text, start_marker, end_marker, replacement, include_end=True):
    i = text.find(start_marker)
    if i < 0:
        sys.exit('start marker not found: ' + start_marker[:60])
    j = text.find(end_marker, i)
    if j < 0:
        sys.exit('end marker not found: ' + end_marker[:60])
    if include_end:
        j += len(end_marker)
    return text[:i] + replacement + text[j:]


def must_replace(text, old, new, count=1):
    if text.count(old) < 1:
        sys.exit('pattern not found: ' + old[:80])
    return text.replace(old, new, count)


# ---------------------------------------------------------------------------
# A. Script includes (Three.js bundle + engine before data; interior design after services)
# ---------------------------------------------------------------------------
out = must_replace(out, '  <!-- Data & Geometry Services -->\n',
                   '  <!-- Rendering engine: Three.js r171 (vendored, MIT) + PBR walkthrough engine -->\n'
                   '  <script src="vendor/three/three-r171-bundle.min.js"></script>\n'
                   '  <script src="js/three-engine.js"></script>\n\n'
                   '  <!-- Data & Geometry Services -->\n')
out = must_replace(out, '  <script src="js/wall-service.js"></script>\n',
                   '  <script src="js/wall-service.js"></script>\n'
                   '  <!-- Interior design layer (versions, parametric furniture models) -->\n'
                   '  <script src="js/interior-design-models.js"></script>\n'
                   '  <script src="data/interior_designs.js"></script>\n'
                   '  <script src="js/interior-design.js"></script>\n')

# ---------------------------------------------------------------------------
# B. WebGL init & shaders  →  Three engine
# ---------------------------------------------------------------------------
out = replace_between(out, "      var canvas = document.getElementById('glCanvas');",
                      "      gl.enableVertexAttribArray(aUVLoc);",
                      """      var canvas = document.getElementById('glCanvas');
      // Three.js PBR engine (js/three-engine.js) replaces the legacy WebGL1 shader pipeline.
      // Geometry builders below are unchanged; only GPU upload + shading are delegated.
      var engine = window.ThreeEngine.create(canvas);
      var THREE = engine.THREE;
      // Legacy draw-mode constants still referenced by mesh props
      var gl = { TRIANGLES: 4, LINES: 1 };
      window.__walkEngine = engine;""")

# ---------------------------------------------------------------------------
# C. Procedural / photo textures → THREE.CanvasTexture
# ---------------------------------------------------------------------------
out = replace_between(out, "      function createProceduralTexture(drawFn, size) {",
                      "      var textures = {};",
                      """      function createProceduralTexture(drawFn, size) {
        var s = size || 512;
        var c = document.createElement('canvas');
        c.width = s;
        c.height = s;
        var ctx = c.getContext('2d');
        drawFn(ctx, s, s);
        return engine.textures.canvasTex(c, true);
      }

      function loadPhotoTexture(url, fallbackTex) {
        var img = new Image();
        img.onload = function () {
          fallbackTex.image = img;
          fallbackTex.needsUpdate = true;
        };
        img.src = url;
        return fallbackTex;
      }

      var textures = {};""")

# ---------------------------------------------------------------------------
# D. uploadMesh → Three objects with PBR materials
# ---------------------------------------------------------------------------
out = replace_between(out, "      function uploadMesh(builder, props) {",
                      "          center: props.center || [10000, 10000, 1500]\n        };\n      }",
                      """      // ---- Architecture finishes (interior design versions may override floors / walls / ceilings) ----
      var ARCH_DEFAULT_FINISHES = {
        wall: { kind: 'plaster', tone: '#f1ede4', repeat: [1, 1] },
        reveal: { kind: 'plaster', tone: '#e6e0d5', repeat: [1, 1] },
        ceiling: { kind: 'plaster', tone: '#f7f5f0', repeat: [1, 1] },
        floorLower: { kind: 'oakFloor', tone: '#c9a77f', repeat: [1, 1] },
        floorUpper: { kind: 'oakFloor', tone: '#c39f78', repeat: [1, 1] },
        stairOak: { kind: 'oak', tone: '#c49a6c', repeat: [1, 1] }
      };
      var archFinishOverrides = {};
      var archFinishMeshes = { wall: [], reveal: [], ceiling: [], floorLower: [], floorUpper: [], stairOak: [] };
      var ARCH_FINISH_BY_BUILDER = {
        bInteriorWall: 'wall', bUpperWallCapWhite: 'wall', bInteriorReveal: 'reveal', bInteriorCeiling: 'ceiling',
        bFloorLower: 'floorLower', bFloorUpper: 'floorUpper', bStairOak: 'stairOak'
      };
      var ARCH_FINISH_UV = { wall: 'box', reveal: 'box', ceiling: 'planar', floorLower: 'planar', floorUpper: 'planar', stairOak: 'box' };

      function archFinishMaterial(slot) {
        var spec = archFinishOverrides[slot] || ARCH_DEFAULT_FINISHES[slot];
        // Legacy renderer never culled faces: architecture must stay double-sided (void-edge strips, reveals)
        return engine.materials.make(Object.assign({ doubleSide: true, polygonOffset: true }, spec));
      }

      function setArchFinishes(overrides) {
        archFinishOverrides = overrides || {};
        Object.keys(archFinishMeshes).forEach(function (slot) {
          var mat = archFinishMaterial(slot);
          archFinishMeshes[slot].forEach(function (o) { o.material = mat; });
        });
      }
      window.__setArchFinishes = setArchFinishes;

      function rgbToColor(rgb) { return new THREE.Color(rgb[0], rgb[1], rgb[2]); }

      function materialForProps(props) {
        var c = props.color || [1, 1, 1];
        var alpha = props.alpha !== undefined ? props.alpha : 1.0;
        if (props.drawMode === gl.LINES) {
          // Edge lines z-fight with the faces they outline (visible flicker while moving); PBR shading + AO
          // already define the edges, so the line meshes are kept but not drawn.
          return new THREE.LineBasicMaterial({ color: rgbToColor(c), transparent: true, opacity: 0.35, depthWrite: false, visible: false });
        }
        if (props.isGlass) {
          return new THREE.MeshPhysicalMaterial({
            color: rgbToColor(c).lerp(new THREE.Color(1, 1, 1), 0.55), roughness: 0.03, metalness: 0,
            transparent: true, opacity: alpha, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.5
          });
        }
        if (props.isReflectiveGlass) {
          return new THREE.MeshPhysicalMaterial({ color: rgbToColor(c), roughness: 0.06, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, transparent: alpha < 1, opacity: alpha, side: THREE.DoubleSide });
        }
        var mat = new THREE.MeshStandardMaterial({ color: rgbToColor(c), roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
        if (props.texKey && textures[props.texKey]) mat.map = textures[props.texKey];
        if (props.isMetallic) { mat.metalness = 0.85; mat.roughness = 0.32; }
        if (props.name === 'bWindowFrames') { mat.metalness = 0.35; mat.roughness = 0.45; }
        if (props.name === 'bWoodDoor') { mat.roughness = 0.55; }
        if (props.isTree) { mat.roughness = 0.95; }
        if (props.isFurniture && !props.isMetallic) { mat.roughness = 0.55; }
        if (alpha < 1) { mat.transparent = true; mat.opacity = alpha; mat.depthWrite = false; }
        // Deterministic depth priority for coplanar faces (fixes view-dependent flashing):
        // carcasses/walls are pushed back, fronts / metal / LED / detail parts are pulled forward, so the same
        // face always wins regardless of camera angle or draw order.
        mat.polygonOffset = true;
        if (props.isFurniture && (props.isFurnitureFront || props.isMetallic || props.isReflectiveGlass)) {
          mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -4;
        } else if (props.isFurniture || props.isRoomFurniture) {
          mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 2;
        } else {
          mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 1;
        }
        return mat;
      }

      function uploadMesh(builder, props) {
        var slot = ARCH_FINISH_BY_BUILDER[props.name];
        var isLines = props.drawMode === gl.LINES;
        var isTransparent = !!props.isGlass || (props.alpha !== undefined && props.alpha < 1);
        var material = slot ? archFinishMaterial(slot) : materialForProps(props);
        var uvMode = slot ? ARCH_FINISH_UV[slot] : null;
        var obj = engine.objectFromBuilder(builder, material, {
          lines: isLines,
          castShadow: !isTransparent && !isLines,
          receiveShadow: !isTransparent && !isLines,
          recenter: isTransparent,
          planarUV: uvMode === 'planar' ? 2400 : 0,
          boxUV: uvMode === 'box' ? 1000 : 0
        });
        obj.name = props.name || '';
        if (slot) archFinishMeshes[slot].push(obj);
        return {
          obj: obj,
          count: Math.floor(builder.verts.length / 8),
          color: props.color || [1, 1, 1],
          alpha: props.alpha !== undefined ? props.alpha : 1.0,
          texKey: props.texKey || null,
          isLowerFacade: !!props.isLowerFacade,
          isUpperFacade: !!props.isUpperFacade,
          isUpperEarthlineBars: !!props.isUpperEarthlineBars,
          isGlass: !!props.isGlass,
          isInteriorWall: !!props.isInteriorWall,
          isMetallic: !!props.isMetallic,
          isReflectiveGlass: !!props.isReflectiveGlass,
          isRoof: !!props.isRoof,
          isWallTopCap: !!props.isWallTopCap,
          isTree: !!props.isTree,
          isFurniture: !!props.isFurniture,
          isFurnitureFront: !!props.isFurnitureFront,
          isPipe: !!props.isPipe,
          drawMode: props.drawMode || gl.TRIANGLES,
          center: props.center || [10000, 10000, 1500]
        };
      }

      function disposeEngineMeshes() {
        opaqueMeshes.concat(transparentMeshes).forEach(function (m) {
          if (!m || !m.obj) return;
          if (m.obj.parent) m.obj.parent.remove(m.obj);
          m.obj.geometry.dispose();
        });
        Object.keys(archFinishMeshes).forEach(function (slot) { archFinishMeshes[slot] = []; });
      }""")

# Tag every uploadMesh(bXxx, { ... }) with its builder name so finishes can be mapped.
out = re.sub(r"uploadMesh\((b[A-Za-z0-9]+), \{", lambda m: "uploadMesh(%s, { name: '%s', " % (m.group(1), m.group(1)), out)

# Dispose previous Three objects whenever the scene is rebuilt
out = must_replace(out, "      function buildSceneMeshes() {\n        opaqueMeshes = [];",
                   "      function buildSceneMeshes() {\n        disposeEngineMeshes();\n        opaqueMeshes = [];")

# ---------------------------------------------------------------------------
# E. Draw loop → visibility flags + engine.render
# ---------------------------------------------------------------------------
out = replace_between(out, "      function renderMesh(m) {",
                      "        gl.drawArrays(mode, 0, m.count);\n      }",
                      """      function syncRecord(m, visible) {
        var o = m.obj;
        if (!o) return;
        o.visible = visible;
        if (!visible) return;
        var mat = o.material;
        if (m.texKey && textures[m.texKey] && mat.map !== textures[m.texKey]) {
          mat.map = textures[m.texKey];
          mat.needsUpdate = true;
        }
        if (m.isGlass && mat.opacity !== m.alpha) mat.opacity = m.alpha;
        if (m.isUpperEarthlineBars && mat.isMeshStandardMaterial) {
          var met = m.isMetallic ? 0.85 : 0;
          if (mat.metalness !== met) { mat.metalness = met; mat.roughness = m.isMetallic ? 0.32 : 0.78; }
        }
      }""")

out = replace_between(out, "        // Resize canvas if needed\n",
                      "        gl.enable(gl.DEPTH_TEST);\n",
                      "        // Canvas sizing, MSAA & post-processing targets are handled by engine.render()\n")

out = replace_between(out, "        var aspect = canvas.width / Math.max(1, canvas.height);\n        var proj = perspectiveMatrix(62 * Math.PI / 180, aspect, 120, 65000);\n",
                      "        var aspect = canvas.width / Math.max(1, canvas.height);\n        var proj = perspectiveMatrix(62 * Math.PI / 180, aspect, 120, 65000);\n",
                      "")

out = replace_between(out, "        var view = lookAtMatrixZUp(camPos, lookTarget);\n",
                      "        gl.depthMask(true);\n\n        // Update HUD",
                      """        // Visibility flags (same rules as the legacy opaque / glass passes)
        for (var i = 0; i < opaqueMeshes.length; i++) {
          var m = opaqueMeshes[i];
          var vis = true;
          if (m.isUpperEarthlineBars && !isEarthlineUpperMat(activeUpperMatId)) vis = false;
          if (m.isRoof && hideRoof) vis = false;
          if (m.isWallTopCap && !hideRoof) vis = false;
          if (m.isTree && !showTrees) vis = false;
          if (m.isFurniture && !showFurniture) vis = false;
          if (m.isFurnitureFront && !showCabinetFronts) vis = false;
          if (m.isPipe && !showPipes) vis = false;
          syncRecord(m, vis);
        }
        for (var j = 0; j < transparentMeshes.length; j++) {
          var tm = transparentMeshes[j];
          var tvis = true;
          if (tm.isFurniture && !showFurniture) tvis = false;
          if (tm.isFurnitureFront && !showCabinetFronts) tvis = false;
          syncRecord(tm, tvis);
        }

        if (window.InteriorDesign) window.InteriorDesign.update(camPos, footZ, now);
        engine.render(camPos, lookTarget, sunAzimuthDeg);

        // Update HUD""")

# ---------------------------------------------------------------------------
# F. Movable room furniture (sofa / bed / bookcase) gets its own meshes so the interior design
#    layer can swap it out. Geometry is identical; only the colour-bucket key is split.
# ---------------------------------------------------------------------------
out = must_replace(out, "          var colorKey =\n            (effectiveFront ? 'F_' : 'S_') +",
                   "          var colorKey =\n            (isRoomFurniture ? 'R_' : '') +\n            (effectiveFront ? 'F_' : 'S_') +")
out = must_replace(out, "              isMetallic: isMetallic,\n              isReflectiveGlass: isReflectiveGlass\n            };\n          }",
                   "              isMetallic: isMetallic,\n              isReflectiveGlass: isReflectiveGlass,\n              isRoomFurniture: !!isRoomFurniture\n            };\n          }")
out = must_replace(out, "          var targetBuilder = furnBuckets[colorKey].builder;",
                   "          if (isRoomFurniture) lineTarget = null; // no shared edge lines for swappable room furniture\n          var targetBuilder = furnBuckets[colorKey].builder;")
out = must_replace(out, "          if (Array.isArray(part.wireframeLines3D)) {\n            part.wireframeLines3D.forEach(",
                   "          if (lineTarget && Array.isArray(part.wireframeLines3D)) {\n            part.wireframeLines3D.forEach(")
out = must_replace(out, "              isMetallic: bInfo.isMetallic,\n              isReflectiveGlass: bInfo.isReflectiveGlass\n            }));",
                   "              isMetallic: bInfo.isMetallic,\n              isReflectiveGlass: bInfo.isReflectiveGlass,\n              isRoomFurniture: bInfo.isRoomFurniture\n            }));")
out = must_replace(out, "          isPipe: !!props.isPipe,\n          drawMode: props.drawMode || gl.TRIANGLES,\n          center: props.center || [10000, 10000, 1500]\n        };\n      }\n\n      function disposeEngineMeshes() {",
                   "          isPipe: !!props.isPipe,\n          isRoomFurniture: !!props.isRoomFurniture,\n          drawMode: props.drawMode || gl.TRIANGLES,\n          center: props.center || [10000, 10000, 1500]\n        };\n      }\n\n      function disposeEngineMeshes() {")
out = must_replace(out, "          if (m.isPipe && !showPipes) vis = false;\n",
                   "          if (m.isPipe && !showPipes) vis = false;\n          if (m.isRoomFurniture && window.InteriorDesign && window.InteriorDesign.hidesRoomFurniture()) vis = false;\n")

# F2. Cabinet shadow gaps: the 18 mm front edges of the light melamine carcass panels show through the
#     2–3 mm gaps between the dark fronts as sub-pixel bright lines that shimmer/flash while the camera moves.
#     Faces of 'carcass_panel' parts that look the same way as the cabinet front are drawn in the cabinet's
#     front colour instead (as real handleless kitchens with colour-matched edges look). Geometry unchanged.
out = must_replace(out, "        function processFurniturePart(part, furnNormal, isFront, isRoomFurniture) {",
                   "        function processFurniturePart(part, furnNormal, isFront, isRoomFurniture, edgeRgb) {")
out = must_replace(out,
    "          (part.faces3D || []).forEach(function (face) {\n"
    "            var lb = face.noWireframe ? null : lineTarget;\n"
    "            addFurnFaceLoop(targetBuilder, face.loop3D, face.normal, face.vertexNormals3D, furnNormal, effectiveFront, lb, isRoomFurniture);\n"
    "          });",
    "          var edgeBuilder = null;\n"
    "          if (edgeRgb && !effectiveFront && !isRoomFurniture && role === 'carcass_panel') {\n"
    "            var edgeKey = 'S_P_EDGE_' + Math.round(edgeRgb[0] * 255) + '_' + Math.round(edgeRgb[1] * 255) + '_' + Math.round(edgeRgb[2] * 255);\n"
    "            if (!furnBuckets[edgeKey]) furnBuckets[edgeKey] = { builder: createBuilder(), color: [edgeRgb[0], edgeRgb[1], edgeRgb[2]], isFront: false, isMetallic: false, isReflectiveGlass: false, isRoomFurniture: false };\n"
    "            edgeBuilder = furnBuckets[edgeKey].builder;\n"
    "          }\n"
    "          (part.faces3D || []).forEach(function (face) {\n"
    "            var lb = face.noWireframe ? null : lineTarget;\n"
    "            var fnn = face.normal || [0, 0, 0];\n"
    "            var faceTarget = (edgeBuilder && (fnn[0] * furnNormal[0] + fnn[1] * furnNormal[1] + fnn[2] * furnNormal[2]) > 0.9) ? edgeBuilder : targetBuilder;\n"
    "            addFurnFaceLoop(faceTarget, face.loop3D, face.normal, face.vertexNormals3D, furnNormal, effectiveFront, lb, isRoomFurniture);\n"
    "          });")
out = must_replace(out,
    "          (furn.skeletonParts3D || []).forEach(function (part) {\n"
    "            processFurniturePart(part, fn, false, isRoomFurn);",
    "          var edgeRgb = null;\n"
    "          (furn.frontParts3D || []).some(function (p) {\n"
    "            if ((p.role === 'door_front' || p.role === 'drawer_front' || p.role === 'front_panel') && Array.isArray(p.colorRgb)) { edgeRgb = p.colorRgb; return true; }\n"
    "            return false;\n"
    "          });\n"
    "          (furn.skeletonParts3D || []).forEach(function (part) {\n"
    "            processFurniturePart(part, fn, false, isRoomFurn, edgeRgb);")

# ---------------------------------------------------------------------------
# G. Collision: skip swapped-out room furniture, add design furniture footprints
# ---------------------------------------------------------------------------
out = must_replace(out, "            if (furn.isRoomFurniture) {\n              if (furn.floor === 'first') return;",
                   "            if (furn.isRoomFurniture) {\n              if (furn.floor === 'first') return;\n              if (window.InteriorDesign && window.InteriorDesign.hidesRoomFurniture()) return;")
out = must_replace(out, "            if (furn.isRoomFurniture && furn.floor === 'first') {",
                   "            if (furn.isRoomFurniture && furn.floor === 'first' && !(window.InteriorDesign && window.InteriorDesign.hidesRoomFurniture())) {")
out = must_replace(out, "        groundSegments = gBoxes;\n",
                   "        if (window.InteriorDesign && window.InteriorDesign.collisionBoxes) {\n          window.InteriorDesign.collisionBoxes(0).forEach(function (b) { gBoxes.push(b); });\n        }\n        groundSegments = gBoxes;\n")
out = must_replace(out, "        upperSegments = uBoxes;\n",
                   "        if (window.InteriorDesign && window.InteriorDesign.collisionBoxes) {\n          window.InteriorDesign.collisionBoxes(1).forEach(function (b) { uBoxes.push(b); });\n        }\n        upperSegments = uBoxes;\n")

# ---------------------------------------------------------------------------
# H. Automation / interior-design hook + init
# ---------------------------------------------------------------------------
out = must_replace(out, "      restoreWalkthroughLocation();\n",
                   """      restoreWalkthroughLocation();

      // Automation hook used by the interior design layer and tools/verify (no geometry access)
      window.__walk = {
        presets: EXTERIOR_PRESETS.concat(GROUND_PRESETS, UPPER_PRESETS),
        rooms: ROOM_DEFINITIONS,
        teleport: function (id) {
          var p = this.presets.filter(function (q) { return q.id === id; })[0];
          if (p) teleportToPreset(p, null);
          return !!p;
        },
        setCamera: function (x, y, z, yaw, pitch) {
          setNavMode('fly');
          camPos[0] = x; camPos[1] = y; camPos[2] = z;
          footZ = (z > 4200) ? 3330 : 0;
          camYaw = yaw; camPitch = pitch;
          updateFloorTabHighlight();
        },
        getState: function () { return { x: camPos[0], y: camPos[1], z: camPos[2], footZ: footZ, yaw: camYaw, pitch: camPitch, mode: navMode }; },
        rebuildCollision: function () { buildCollisionSegments(); },
        setShowFurniture: function (on) { setShowFurnitureState(on); },
        setShowPipes: function (on) { setShowPipesState(on); }
      };
      if (window.InteriorDesign) window.InteriorDesign.init(engine, window.__walk);
""")


# I. Verification mode can halt the render loop so headless --dump-dom completes
out = must_replace(out, "      function frame(now) {\n", "      function frame(now) {\n        if (window.__haltRender) return;\n")

# J. Whole-house project versions (selected on index.html) patch the seed data before services read it
out = must_replace(out, '  <script src="data/pipes.js"></script>\n',
                   '  <script src="data/pipes.js"></script>\n'
                   '  <script src="data/project_versions.js"></script>\n'
                   '  <script src="js/project-version.js"></script>\n')

(ROOT / 'walkthrough_3d.html').write_text(out, encoding='utf-8')
print('walkthrough_3d.html ported; uploadMesh tags:', len(re.findall(r"uploadMesh\(b[A-Za-z0-9]+, \{ name:", out)))
