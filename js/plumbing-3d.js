(function (global) {
    'use strict';

    function create(deps) {
        const {
            ALL_WALLS,
            ALL_FLOORS,
            state,
            isTradeVisible,
            isTradeGhosted,
            getActiveScope
        } = deps;
        let compiledPipes = [];

    // =================================================================
    // 5. WEBGL 3D CUTAWAY ENGINE (CONCRETE SOLID + WALL LAYER GUIDES + PVC PIPES)
    // =================================================================
    const glCanvas = document.getElementById('gl-canvas');
    const hudCanvas = document.getElementById('hud-canvas');
    const gl = glCanvas.getContext('webgl', { antialias: true, alpha: false });
    const hudCtx = hudCanvas.getContext('2d');

    const VS_SRC = `
        attribute vec3 aPos;
        attribute vec3 aNormal;
        attribute vec4 aColor;
        uniform mat4 uMvp;
        varying vec3 vNormal;
        varying vec4 vColor;
        void main() {
            gl_Position = uMvp * vec4(aPos, 1.0);
            vNormal = aNormal;
            vColor = aColor;
        }
    `;

    const FS_SRC = `
        precision mediump float;
        varying vec3 vNormal;
        varying vec4 vColor;
        uniform float uUnlit;
        void main() {
            if (uUnlit > 0.5) {
                gl_FragColor = vColor;
                return;
            }
            vec3 n = normalize(vNormal);
            vec3 l1 = normalize(vec3(0.45, -0.55, 0.72));
            vec3 l2 = normalize(vec3(-0.6, 0.4, 0.45));
            float d1 = max(abs(dot(n, l1)), 0.0);
            float d2 = max(abs(dot(n, l2)), 0.0);
            float lit = 0.40 + 0.46 * d1 + 0.18 * d2;
            // Subtle plastic sheen highlight
            vec3 h = normalize(l1 + vec3(0.0, 0.0, 1.0));
            float spec = pow(max(abs(dot(n, h)), 0.0), 18.0) * 0.14;
            gl_FragColor = vec4(min(vColor.rgb * lit + vec3(spec), vec3(1.0)), vColor.a);
        }
    `;

    let prog = null, triBuf = null, lineBuf = null;
    let aPosLoc = -1, aNormLoc = -1, aColLoc = -1, uMvpLoc = null, uUnlitLoc = null;

    function initWebGL() {
        if (!gl) return;
        function compile(type, src) {
            const sh = gl.createShader(type);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            return sh;
        }
        prog = gl.createProgram();
        gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS_SRC));
        gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS_SRC));
        gl.linkProgram(prog);
        gl.useProgram(prog);

        aPosLoc = gl.getAttribLocation(prog, 'aPos');
        aNormLoc = gl.getAttribLocation(prog, 'aNormal');
        aColLoc = gl.getAttribLocation(prog, 'aColor');
        uMvpLoc = gl.getUniformLocation(prog, 'uMvp');
        uUnlitLoc = gl.getUniformLocation(prog, 'uUnlit');

        triBuf = gl.createBuffer();
        lineBuf = gl.createBuffer();
    }

    function mulMat4(a, b) {
        const out = new Float32Array(16);
        for (let c = 0; c < 4; c++) {
            for (let r = 0; r < 4; r++) {
                out[c * 4 + r] =
                    a[0 * 4 + r] * b[c * 4 + 0] +
                    a[1 * 4 + r] * b[c * 4 + 1] +
                    a[2 * 4 + r] * b[c * 4 + 2] +
                    a[3 * 4 + r] * b[c * 4 + 3];
            }
        }
        return out;
    }

    function perspectiveMat(fovy, aspect, near, far) {
        const f = 1.0 / Math.tan(fovy / 2);
        const nf = 1 / (near - far);
        const m = new Float32Array(16);
        m[0] = f / aspect;
        m[5] = f;
        m[10] = (far + near) * nf;
        m[11] = -1;
        m[14] = (2 * far * near) * nf;
        return m;
    }

    function lookAtMat(eye, center, up) {
        let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
        const zl = Math.hypot(zx, zy, zz) || 1;
        zx /= zl; zy /= zl; zz /= zl;
        let xx = up[1] * zz - up[2] * zy;
        let xy = up[2] * zx - up[0] * zz;
        let xz = up[0] * zy - up[1] * zx;
        const xl = Math.hypot(xx, xy, xz) || 1;
        xx /= xl; xy /= xl; xz /= xl;
        const yx = zy * xz - zz * xy;
        const yy = zz * xx - zx * xz;
        const yz = zx * xy - zy * xx;
        const m = new Float32Array(16);
        m[0] = xx; m[1] = yx; m[2] = zx; m[3] = 0;
        m[4] = xy; m[5] = yy; m[6] = zy; m[7] = 0;
        m[8] = xz; m[9] = yz; m[10] = zz; m[11] = 0;
        m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
        m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
        m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
        m[15] = 1;
        return m;
    }

    function projectToHud(ptMm, mvp, w, h) {
        const x = ptMm[0] / 1000, y = ptMm[1] / 1000, z = ptMm[2] / 1000;
        const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
        const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
        const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
        if (cw <= 0.05) return null;
        return [
            (cx / cw * 0.5 + 0.5) * w,
            (1 - (cy / cw * 0.5 + 0.5)) * h
        ];
    }

    function wallOverlapsScope(w, sc) {
        const pad = 250;
        return (
            w.x2 >= sc.xMin - pad && w.x1 <= sc.xMax + pad &&
            w.y2 >= sc.yMin - pad && w.y1 <= sc.yMax + pad
        );
    }

    function clipSegmentToScope2D(p1, p2, sc) {
        // Axis-aligned segment clipping to section box [xMin..xMax, yMin..yMax]
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        let t0 = 0, t1 = 1;
        const checks = [
            [-dx, p1[0] - sc.xMin],
            [dx, sc.xMax - p1[0]],
            [-dy, p1[1] - sc.yMin],
            [dy, sc.yMax - p1[1]]
        ];
        for (let i = 0; i < 4; i++) {
            const p = checks[i][0], q = checks[i][1];
            if (Math.abs(p) < 1e-6) {
                if (q < 0) return null;
            } else {
                const r = q / p;
                if (p < 0) {
                    if (r > t1) return null;
                    if (r > t0) t0 = r;
                } else {
                    if (r < t0) return null;
                    if (r < t1) t1 = r;
                }
            }
        }
        const a = [p1[0] + t0 * dx, p1[1] + t0 * dy];
        const b = [p1[0] + t1 * dx, p1[1] + t1 * dy];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 20) return null;
        return [a, b];
    }

    function render3D() {
        if (!gl || !prog) return;
        const wrap = document.getElementById('gl-wrap');
        if (!wrap) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = wrap.clientWidth;
        const cssH = wrap.clientHeight;
        if (cssW <= 2 || cssH <= 2) return;

        if (glCanvas.width !== Math.round(cssW * dpr) || glCanvas.height !== Math.round(cssH * dpr)) {
            glCanvas.width = Math.round(cssW * dpr);
            glCanvas.height = Math.round(cssH * dpr);
            hudCanvas.width = Math.round(cssW * dpr);
            hudCanvas.height = Math.round(cssH * dpr);
        }

        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.clearColor(0.035, 0.055, 0.10, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        const eye = [
            state.target.x + state.distance * Math.cos(state.pitch) * Math.cos(state.yaw),
            state.target.y + state.distance * Math.cos(state.pitch) * Math.sin(state.yaw),
            state.target.z + state.distance * Math.sin(state.pitch)
        ];
        const proj = perspectiveMat(44 * Math.PI / 180, glCanvas.width / glCanvas.height, 0.08, 120);
        const view = lookAtMat(eye, [state.target.x, state.target.y, state.target.z], [0, 0, 1]);
        const mvp = mulMat4(proj, view);

        const opaqueVerts = [];
        const transVerts = [];
        const lineVerts = [];
        const hudLabels = [];

        function pushTri(buf, a, b, c, na, nb, nc, col) {
            buf.push(
                a[0] / 1000, a[1] / 1000, a[2] / 1000, na[0], na[1], na[2], col[0], col[1], col[2], col[3],
                b[0] / 1000, b[1] / 1000, b[2] / 1000, nb[0], nb[1], nb[2], col[0], col[1], col[2], col[3],
                c[0] / 1000, c[1] / 1000, c[2] / 1000, nc[0], nc[1], nc[2], col[0], col[1], col[2], col[3]
            );
        }

        function pushQuad(buf, p0, p1, p2, p3, n, col, vNormals) {
            const n0 = vNormals ? vNormals[0] : n;
            const n1 = vNormals ? vNormals[1] : n;
            const n2 = vNormals ? vNormals[2] : n;
            const n3 = vNormals ? vNormals[3] : n;
            pushTri(buf, p0, p1, p2, n0, n1, n2, col);
            pushTri(buf, p0, p2, p3, n0, n2, n3, col);
        }

        function pushLine(a, b, col) {
            lineVerts.push(
                a[0] / 1000, a[1] / 1000, a[2] / 1000, 0, 0, 1, col[0], col[1], col[2], col[3],
                b[0] / 1000, b[1] / 1000, b[2] / 1000, 0, 0, 1, col[0], col[1], col[2], col[3]
            );
        }

        function pushLoopLines(lp, col) {
            for (let i = 0; i < lp.length; i++) {
                pushLine(lp[i], lp[(i + 1) % lp.length], col);
            }
        }

        const sc = getActiveScope();

        // A. FLOOR SLABS (Concrete solid by default on both Upper & Lower floors; optional solid insulation/screed/flooring)
        const activeLayerVis = {
            FLOOR_UPPER_CONCRETE: state.showConcreteSolid,
            FLOOR_UPPER_INSULATION: state.showInsulationSolid,
            FLOOR_UPPER_SCREED: state.showScreedSolid,
            FLOOR_UPPER_FLOORING: state.showFlooringSolid,
            FLOOR_LOWER_CONCRETE: state.showConcreteSolid,
            FLOOR_LOWER_INSULATION: state.showInsulationSolid,
            FLOOR_LOWER_SCREED: state.showScreedSolid,
            FLOOR_LOWER_FLOORING: state.showFlooringSolid
        };
        const layerColors = {
            FLOOR_UPPER_CONCRETE: { top: [0.54, 0.58, 0.64, 0.94], side: [0.44, 0.48, 0.55, 0.95], wire: [0.70, 0.76, 0.86, 0.95] },
            FLOOR_UPPER_INSULATION: { top: [0.96, 0.80, 0.24, 0.52], side: [0.90, 0.72, 0.18, 0.65], wire: [0.98, 0.88, 0.30, 0.95] },
            FLOOR_UPPER_SCREED: { top: [0.76, 0.77, 0.74, 0.50], side: [0.68, 0.70, 0.66, 0.65], wire: [0.88, 0.90, 0.86, 0.95] },
            FLOOR_UPPER_FLOORING: { top: [0.78, 0.60, 0.40, 0.55], side: [0.68, 0.51, 0.33, 0.72], wire: [0.98, 0.78, 0.38, 0.95] },
            FLOOR_LOWER_CONCRETE: { top: [0.48, 0.54, 0.62, 0.94], side: [0.38, 0.44, 0.52, 0.95], wire: [0.64, 0.74, 0.86, 0.95] },
            FLOOR_LOWER_INSULATION: { top: [0.96, 0.80, 0.24, 0.46], side: [0.90, 0.72, 0.18, 0.60], wire: [0.98, 0.88, 0.30, 0.95] },
            FLOOR_LOWER_SCREED: { top: [0.76, 0.77, 0.74, 0.48], side: [0.68, 0.70, 0.66, 0.62], wire: [0.88, 0.90, 0.86, 0.95] },
            FLOOR_LOWER_FLOORING: { top: [0.78, 0.60, 0.40, 0.52], side: [0.68, 0.51, 0.33, 0.68], wire: [0.98, 0.78, 0.38, 0.95] }
        };

        ALL_FLOORS.forEach(fl => {
            if (fl.parentGroup === 'FLOOR_UPPER') {
                if (!activeLayerVis[fl.id]) return;
                const isConcrete = (fl.id === 'FLOOR_UPPER_CONCRETE');
                // On Ground Floor ("first floor") rooms, NEVER draw a solid opaque upper slab lid that blocks the room interior!
                // Keep only the 20 cm concrete soffit as a translucent overhead reference plane + wireframe.
                if (sc.floor === 'ground' && !isConcrete) return;
                if (sc.floor === 'basement') return;
                const col = layerColors[fl.id];
                const groundCeilingGhost = (sc.floor === 'ground' && isConcrete);
                const targetBuf = (isConcrete && !groundCeilingGhost) ? opaqueVerts : transVerts;
                const ghostAlpha = (state.pitch < 0) ? 0.36 : 0.10;
                const topCol = groundCeilingGhost ? [col.top[0], col.top[1], col.top[2], ghostAlpha] : col.top;
                const sideCol = groundCeilingGhost ? [col.side[0], col.side[1], col.side[2], ghostAlpha * 1.25] : col.side;
                const wireCol = groundCeilingGhost ? [0.56, 0.70, 0.84, 0.42] : col.wire;

                (fl.topCellQuads3D || []).forEach(q => {
                    // Clip cell quads cleanly to room section box for crisp cutaway
                    const qx0 = Math.min(q[0][0], q[1][0], q[2][0], q[3][0]);
                    const qx1 = Math.max(q[0][0], q[1][0], q[2][0], q[3][0]);
                    const qy0 = Math.min(q[0][1], q[1][1], q[2][1], q[3][1]);
                    const qy1 = Math.max(q[0][1], q[1][1], q[2][1], q[3][1]);
                    const padSlab = groundCeilingGhost ? 120 : 180;
                    if (qx1 < sc.xMin - padSlab || qx0 > sc.xMax + padSlab || qy1 < sc.yMin - padSlab || qy0 > sc.yMax + padSlab) return;
                    const cx0 = Math.max(qx0, sc.xMin - padSlab), cx1 = Math.min(qx1, sc.xMax + padSlab);
                    const cy0 = Math.max(qy0, sc.yMin - padSlab), cy1 = Math.min(qy1, sc.yMax + padSlab);
                    if (cx1 - cx0 < 10 || cy1 - cy0 < 10) return;
                    pushQuad(targetBuf, [cx0, cy0, fl.zTop], [cx1, cy0, fl.zTop], [cx1, cy1, fl.zTop], [cx0, cy1, fl.zTop], [0, 0, 1], topCol);
                    if (isConcrete) {
                        pushQuad(targetBuf, [cx0, cy1, fl.zBottom], [cx1, cy1, fl.zBottom], [cx1, cy0, fl.zBottom], [cx0, cy0, fl.zBottom], [0, 0, -1], sideCol);
                        if (!groundCeilingGhost) {
                            // Section-box cut side walls of concrete slab so the 20 cm concrete thickness is unmistakably solid!
                            pushQuad(targetBuf, [cx0, cy0, fl.zBottom], [cx1, cy0, fl.zBottom], [cx1, cy0, fl.zTop], [cx0, cy0, fl.zTop], [0, -1, 0], sideCol);
                            pushQuad(targetBuf, [cx1, cy1, fl.zBottom], [cx0, cy1, fl.zBottom], [cx0, cy1, fl.zTop], [cx1, cy1, fl.zTop], [0, 1, 0], sideCol);
                            pushQuad(targetBuf, [cx0, cy1, fl.zBottom], [cx0, cy0, fl.zBottom], [cx0, cy0, fl.zTop], [cx0, cy1, fl.zTop], [-1, 0, 0], sideCol);
                            pushQuad(targetBuf, [cx1, cy0, fl.zBottom], [cx1, cy1, fl.zBottom], [cx1, cy1, fl.zTop], [cx1, cy0, fl.zTop], [1, 0, 0], sideCol);
                        }
                        pushLoopLines([[cx0, cy0, fl.zTop], [cx1, cy0, fl.zTop], [cx1, cy1, fl.zTop], [cx0, cy1, fl.zTop]], wireCol);
                        pushLoopLines([[cx0, cy0, fl.zBottom], [cx1, cy0, fl.zBottom], [cx1, cy1, fl.zBottom], [cx0, cy1, fl.zBottom]], groundCeilingGhost ? [0.45, 0.62, 0.80, 0.55] : [0.45, 0.52, 0.62, 0.8]);
                    }
                });
            } else if ((fl.parentGroup === 'FLOOR_LOWER' || fl.id === 'FLOOR_LOWER') && (sc.floor !== 'first' || state.showFloorBelow)) {
                const isFirstFloorBelow = (sc.floor === 'first');
                const isConcrete = (fl.id === 'FLOOR_LOWER_CONCRETE');
                const isFlooring = (fl.id === 'FLOOR_LOWER_FLOORING' || fl.id === 'FLOOR_LOWER');
                if (isFirstFloorBelow) {
                    // When viewing Upper Floor with "Floor Below" ON, draw only a single muted finished ground surface at Z=0
                    if (!isFlooring) return;
                } else {
                    if (fl.parentGroup === 'FLOOR_LOWER' && !activeLayerVis[fl.id]) return;
                    if (sc.floor === 'basement' && isConcrete) return; // Concrete excludes basement
                }
                const col = layerColors[fl.id] || { top: [0.22, 0.27, 0.34, 0.92], side: [0.18, 0.23, 0.30, 0.92], wire: [0.36, 0.46, 0.60, 0.55] };
                const targetBuf = (isFirstFloorBelow || isConcrete) ? opaqueVerts : transVerts;
                const topCol = isFirstFloorBelow ? [0.22, 0.27, 0.34, 0.92] : col.top;
                const sideCol = col.side;
                const wireCol = isFirstFloorBelow ? [0.36, 0.46, 0.60, 0.42] : col.wire;

                const quads = Array.isArray(fl.topCellQuads3D) && fl.topCellQuads3D.length > 0 ? fl.topCellQuads3D : null;
                if (quads) {
                    quads.forEach(q => {
                        const qx0 = Math.min(q[0][0], q[1][0], q[2][0], q[3][0]);
                        const qx1 = Math.max(q[0][0], q[1][0], q[2][0], q[3][0]);
                        const qy0 = Math.min(q[0][1], q[1][1], q[2][1], q[3][1]);
                        const qy1 = Math.max(q[0][1], q[1][1], q[2][1], q[3][1]);
                        if (qx1 < sc.xMin - 180 || qx0 > sc.xMax + 180 || qy1 < sc.yMin - 180 || qy0 > sc.yMax + 180) return;
                        const cx0 = Math.max(qx0, sc.xMin - 180), cx1 = Math.min(qx1, sc.xMax + 180);
                        const cy0 = Math.max(qy0, sc.yMin - 180), cy1 = Math.min(qy1, sc.yMax + 180);
                        if (cx1 - cx0 < 10 || cy1 - cy0 < 10) return;
                        pushQuad(targetBuf, [cx0, cy0, fl.zTop], [cx1, cy0, fl.zTop], [cx1, cy1, fl.zTop], [cx0, cy1, fl.zTop], [0, 0, 1], topCol);
                        if (isConcrete && !isFirstFloorBelow) {
                            pushQuad(targetBuf, [cx0, cy1, fl.zBottom], [cx1, cy1, fl.zBottom], [cx1, cy0, fl.zBottom], [cx0, cy0, fl.zBottom], [0, 0, -1], sideCol);
                            pushQuad(targetBuf, [cx0, cy0, fl.zBottom], [cx1, cy0, fl.zBottom], [cx1, cy0, fl.zTop], [cx0, cy0, fl.zTop], [0, -1, 0], sideCol);
                            pushQuad(targetBuf, [cx1, cy1, fl.zBottom], [cx0, cy1, fl.zBottom], [cx0, cy1, fl.zTop], [cx1, cy1, fl.zTop], [0, 1, 0], sideCol);
                            pushQuad(targetBuf, [cx0, cy1, fl.zBottom], [cx0, cy0, fl.zBottom], [cx0, cy0, fl.zTop], [cx0, cy1, fl.zTop], [-1, 0, 0], sideCol);
                            pushQuad(targetBuf, [cx1, cy0, fl.zBottom], [cx1, cy1, fl.zBottom], [cx1, cy1, fl.zTop], [cx1, cy0, fl.zTop], [1, 0, 0], sideCol);
                            pushLoopLines([[cx0, cy0, fl.zBottom], [cx1, cy0, fl.zBottom], [cx1, cy1, fl.zBottom], [cx0, cy1, fl.zBottom]], [0.42, 0.50, 0.62, 0.78]);
                        }
                        pushLoopLines([[cx0, cy0, fl.zTop], [cx1, cy0, fl.zTop], [cx1, cy1, fl.zTop], [cx0, cy1, fl.zTop]], wireCol);
                    });
                }
            } else if (fl.id === 'FLOOR_BASEMENT' && sc.floor === 'basement') {
                pushQuad(opaqueVerts, [95, 3170, -2470], [6980, 3170, -2470], [6980, 6070, -2470], [95, 6070, -2470], [0, 0, 1], [0.16, 0.56, 0.52, 0.92]);
            }
        });

        // Subtle ceiling reference plane over -1 Piwnica (Z = -220 mm) on Ground Floor when Insulation is hidden,
        // since FLOOR_LOWER_CONCRETE intentionally stops outside the basement walls!
        if ((sc.floor === 'ground' || sc.floor === 'all') && !state.showInsulationSolid) {
            const bx0 = Math.max(95, sc.xMin - 180), bx1 = Math.min(6980, sc.xMax + 180);
            const by0 = Math.max(3170, sc.yMin - 180), by1 = Math.min(6070, sc.yMax + 180);
            if (bx1 - bx0 > 20 && by1 - by0 > 20) {
                const zBaseTop = PipeStore.LOWER_CONCRETE_Z_TOP;
                pushQuad(transVerts, [bx0, by0, zBaseTop], [bx1, by0, zBaseTop], [bx1, by1, zBaseTop], [bx0, by1, zBaseTop], [0, 0, 1], [0.16, 0.45, 0.44, 0.22]);
                pushLoopLines([[bx0, by0, zBaseTop], [bx1, by0, zBaseTop], [bx1, by1, zBaseTop], [bx0, by1, zBaseTop]], [0.22, 0.78, 0.72, 0.65]);
            }
        }

        // B. ROOM WALLS (WITH TRUE DOOR & WINDOW OPENING CUTOUTS) + WALL-PROJECTED FLOOR BUILDUP HIGHLIGHTS
        let labelAnchorPtUpper = null;
        let labelAnchorPtLower = null;
        if (state.showWalls3D !== false) {
        ALL_WALLS.forEach(w => {
            if (w.id === 'WALL_BAND') return;
            if (!wallOverlapsScope(w, sc)) return;

            const isUpper = w.floor === 'first';
            const isGround = w.floor === 'ground';
            const isBasement = w.floor === 'basement';
            if (sc.floor === 'first' && isGround && !state.showFloorBelow) return;
            if (sc.floor === 'first' && isBasement) return;
            if (sc.floor === 'ground' && isUpper) return;
            if (sc.floor === 'basement' && isUpper) return;

            const isXAxis = (w.axis === 'x');
            const rawWallZBot = (w.zBottom !== undefined ? w.zBottom : 0);
            let zBot = rawWallZBot;
            // Extend interior walls visually down to top of concrete (+3,160 mm upper / -220 mm lower) so wall layer guides sit cleanly on the wall
            if (isUpper && zBot >= 3330) zBot = PipeStore.CONCRETE_Z_TOP;
            if (isGround && sc.floor !== 'first' && zBot >= 0) zBot = PipeStore.LOWER_CONCRETE_Z_TOP;
            let zTop = (w.zTop !== undefined ? w.zTop : 2960);
            if (state.cutWallsLow) {
                if (isUpper) zTop = Math.min(zTop, 4850);
                else if (isGround && sc.floor === 'ground') zTop = Math.min(zTop, 2250);
            }

            const wallAlpha = state.ghostWalls ? 0.22 : (isGround && sc.floor === 'first' ? 0.34 : 0.76);
            const wallCol = isUpper
                ? [0.24, 0.32, 0.44, wallAlpha]
                : (isGround ? [0.16, 0.28, 0.40, wallAlpha] : [0.14, 0.35, 0.35, wallAlpha]);
            const wallEdgeCol = [0.46, 0.56, 0.70, 0.55];
            const targetBuf = wallAlpha < 0.9 ? transVerts : opaqueVerts;

            // Active door & window openings on this wall
            const activeOpenings = (w.openings || []).filter(op => op && op.active !== false);

            function getClippedOpeningsForRange(sMin, sMax) {
                const out = [];
                activeOpenings.forEach(op => {
                    const os0 = Math.max(sMin, Math.min(op.start, op.end));
                    const os1 = Math.min(sMax, Math.max(op.start, op.end));
                    if (os1 - os0 < 15) return;
                    const isDoor = (op.kind !== 'window');
                    // Doorways open all the way down to concrete slab (+3.16 m upper / -0.22 m lower) so pipes route through floor buildup under doors
                    let oz0 = (op.zMin !== undefined) ? op.zMin : zBot;
                    if (isDoor && isUpper && oz0 <= 3335) oz0 = zBot;
                    if (isDoor && isGround && sc.floor !== 'first' && oz0 <= 5) oz0 = zBot;
                    let oz1 = (op.zMax !== undefined) ? op.zMax : zTop;
                    oz0 = Math.max(zBot, oz0);
                    oz1 = Math.min(zTop, oz1);
                    if (oz1 - oz0 < 15) return;
                    out.push({
                        op,
                        isDoor,
                        s0: os0,
                        s1: os1,
                        z0: oz0,
                        z1: oz1,
                        origZMin: (op.zMin !== undefined) ? op.zMin : zBot,
                        origZMax: (op.zMax !== undefined) ? op.zMax : zTop
                    });
                });
                return out;
            }

            const sides = Array.isArray(w.sides) && w.sides.length > 0 ? w.sides : [w.sideA, w.sideB].filter(Boolean);
            sides.forEach(side => {
                if (!side || !side.p1 || !side.p2) return;
                const clipped = clipSegmentToScope2D(side.p1, side.p2, sc);
                if (!clipped) return;
                const a = clipped[0], b = clipped[1];
                const n = side.normal || [0, 1, 0];

                const sMin = isXAxis ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]);
                const sMax = isXAxis ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
                const fixedOrtho = isXAxis ? a[1] : a[0];

                const ptFace = (s, z) => (isXAxis ? [s, fixedOrtho, z] : [fixedOrtho, s, z]);

                // Build horizontal strip cuts around all active door & window openings
                const opsHere = getClippedOpeningsForRange(sMin, sMax);
                const cutPts = [sMin, sMax];
                opsHere.forEach(o => { cutPts.push(o.s0, o.s1); });
                cutPts.sort((p, q) => p - q);
                const uniqueCuts = [];
                cutPts.forEach(v => {
                    if (uniqueCuts.length === 0 || Math.abs(v - uniqueCuts[uniqueCuts.length - 1]) > 1) {
                        uniqueCuts.push(v);
                    }
                });

                function emitWallBandAndGuides(u0, u1, bandZ0, bandZ1) {
                    if (u1 - u0 < 5 || bandZ1 - bandZ0 < 5) return;
                    const p00 = ptFace(u0, bandZ0);
                    const p10 = ptFace(u1, bandZ0);
                    const p11 = ptFace(u1, bandZ1);
                    const p01 = ptFace(u0, bandZ1);
                    pushQuad(targetBuf, p00, p10, p11, p01, n, wallCol);
                    pushLoopLines([p00, p10, p11, p01], wallEdgeCol);

                    // Highlight the 3 non-concrete floor buildup layers DIRECTLY ON THE INTERIOR WALLS (Upper 8+7+2 & Lower 13+7+2)!
                    const showUpperWallBands = (isUpper && state.showWallLayerGuides && side.role === 'interior');
                    const showLowerWallBands = (isGround && sc.floor !== 'first' && state.showWallLayerGuides && side.role === 'interior');
                    if (showUpperWallBands || showLowerWallBands) {
                        const off = 5; // 5 mm inward along face normal -> zero Z-fighting
                        const ptOff = (s, z) => (isXAxis
                            ? [s + n[0] * off, fixedOrtho + n[1] * off, z]
                            : [fixedOrtho + n[0] * off, s + n[1] * off, z]);

                        const bands = showUpperWallBands
                            ? [
                                { z0: 3160, z1: 3240, fill: [0.98, 0.82, 0.16, 0.34], line: [0.99, 0.88, 0.28, 0.95] },
                                { z0: 3240, z1: 3310, fill: [0.80, 0.84, 0.88, 0.30], line: [0.90, 0.93, 0.96, 0.95] },
                                { z0: 3310, z1: 3330, fill: [0.96, 0.62, 0.12, 0.48], line: [0.99, 0.76, 0.24, 1.0] }
                            ]
                            : [
                                { z0: -220, z1: -90, fill: [0.98, 0.82, 0.16, 0.34], line: [0.99, 0.88, 0.28, 0.95] },
                                { z0: -90, z1: -20, fill: [0.80, 0.84, 0.88, 0.30], line: [0.90, 0.93, 0.96, 0.95] },
                                { z0: -20, z1: 0, fill: [0.96, 0.62, 0.12, 0.48], line: [0.99, 0.76, 0.24, 1.0] }
                            ];
                        bands.forEach(bd => {
                            const cz0 = Math.max(bandZ0, bd.z0);
                            const cz1 = Math.min(bandZ1, bd.z1);
                            if (cz1 - cz0 < 2) return;
                            pushQuad(transVerts, ptOff(u0, cz0), ptOff(u1, cz0), ptOff(u1, cz1), ptOff(u0, cz1), n, bd.fill);
                            if (bandZ1 >= bd.z1 - 1) {
                                pushLine(ptOff(u0, bd.z1), ptOff(u1, bd.z1), bd.line);
                            }
                        });

                        if (showUpperWallBands && !labelAnchorPtUpper && (u1 - u0) > 850 && bandZ0 <= 3165 && bandZ1 >= 3330) {
                            const mid = ptOff(0.5 * (u0 + u1), 3240);
                            labelAnchorPtUpper = [mid[0], mid[1]];
                        }
                        if (showLowerWallBands && !labelAnchorPtLower && (u1 - u0) > 850 && bandZ0 <= -215 && bandZ1 >= 0) {
                            const mid = ptOff(0.5 * (u0 + u1), -120);
                            labelAnchorPtLower = [mid[0], mid[1]];
                        }
                    }
                }

                for (let i = 0; i + 1 < uniqueCuts.length; i++) {
                    const u0 = uniqueCuts[i];
                    const u1 = uniqueCuts[i + 1];
                    if (u1 - u0 < 5) continue;
                    const uMid = 0.5 * (u0 + u1);
                    const covering = opsHere.filter(o => uMid >= o.s0 - 0.5 && uMid <= o.s1 + 0.5);
                    if (covering.length === 0) {
                        emitWallBandAndGuides(u0, u1, zBot, zTop);
                    } else {
                        // Merge vertical opening spans on this strip and emit wall spandrel below + lintel above
                        covering.sort((x, y) => x.z0 - y.z0);
                        let curZ = zBot;
                        covering.forEach(o => {
                            if (o.z0 > curZ + 2) {
                                emitWallBandAndGuides(u0, u1, curZ, o.z0);
                            }
                            curZ = Math.max(curZ, o.z1);
                        });
                        if (zTop > curZ + 2) {
                            emitWallBandAndGuides(u0, u1, curZ, zTop);
                        }
                    }
                }
            });

            // Emit 3D Opening Jamb Reveals, Window Glass + Frames, and Door Frames once per wall
            const wallSMin = Math.max(isXAxis ? w.x1 : w.y1, isXAxis ? sc.xMin : sc.yMin);
            const wallSMax = Math.min(isXAxis ? w.x2 : w.y2, isXAxis ? sc.xMax : sc.yMax);
            const t0 = isXAxis ? w.y1 : w.x1;
            const t1 = isXAxis ? w.y2 : w.x2;
            const tMid = 0.5 * (t0 + t1);
            const wallOps = getClippedOpeningsForRange(wallSMin, wallSMax);

            const pt3D = (s, t, z) => (isXAxis ? [s, t, z] : [t, s, z]);

            wallOps.forEach(item => {
                const { op, isDoor, s0, s1, z0, z1, origZMin } = item;
                const revealCol = isDoor
                    ? [0.68, 0.50, 0.28, Math.min(0.88, wallAlpha + 0.14)]
                    : [0.34, 0.43, 0.55, Math.min(0.90, wallAlpha + 0.14)];
                const frameCol = isDoor
                    ? [0.96, 0.74, 0.28, 0.96]
                    : [0.38, 0.78, 0.98, 0.96];

                // Left & Right Jamb Reveals (wall-thickness returns)
                const nLeft = isXAxis ? [1, 0, 0] : [0, 1, 0];
                const nRight = isXAxis ? [-1, 0, 0] : [0, -1, 0];
                pushQuad(targetBuf, pt3D(s0, t0, z0), pt3D(s0, t1, z0), pt3D(s0, t1, z1), pt3D(s0, t0, z1), nLeft, revealCol);
                pushQuad(targetBuf, pt3D(s1, t1, z0), pt3D(s1, t0, z0), pt3D(s1, t0, z1), pt3D(s1, t1, z1), nRight, revealCol);

                // Sill Reveal (under windows)
                if (!isDoor && z0 > zBot + 2) {
                    pushQuad(targetBuf, pt3D(s0, t0, z0), pt3D(s1, t0, z0), pt3D(s1, t1, z0), pt3D(s0, t1, z0), [0, 0, 1], [0.48, 0.56, 0.66, 0.92]);
                    pushLoopLines([pt3D(s0, t0, z0), pt3D(s1, t0, z0), pt3D(s1, t1, z0), pt3D(s0, t1, z0)], frameCol);
                }
                // Lintel / Header Reveal (when top of opening is below wall cut height)
                if (z1 < zTop - 2) {
                    pushQuad(targetBuf, pt3D(s0, t1, z1), pt3D(s1, t1, z1), pt3D(s1, t0, z1), pt3D(s0, t0, z1), [0, 0, -1], revealCol);
                    pushLoopLines([pt3D(s0, t0, z1), pt3D(s1, t0, z1), pt3D(s1, t1, z1), pt3D(s0, t1, z1)], frameCol);
                }

                // Crisp Opening Perimeter Lines on both wall faces
                [t0, t1].forEach(tf => {
                    pushLine(pt3D(s0, tf, z0), pt3D(s0, tf, z1), frameCol);
                    pushLine(pt3D(s1, tf, z0), pt3D(s1, tf, z1), frameCol);
                    if (z1 < zTop - 2) {
                        pushLine(pt3D(s0, tf, z1), pt3D(s1, tf, z1), frameCol);
                    }
                });

                if (!isDoor) {
                    // Translucent sky-blue window glazing pane centered inside wall thickness
                    const nGlass = isXAxis ? [0, 1, 0] : [1, 0, 0];
                    pushQuad(
                        transVerts,
                        pt3D(s0 + 25, tMid, z0 + 25),
                        pt3D(s1 - 25, tMid, z0 + 25),
                        pt3D(s1 - 25, tMid, z1 - 10),
                        pt3D(s0 + 25, tMid, z1 - 10),
                        nGlass,
                        [0.34, 0.74, 0.96, 0.24]
                    );
                    pushLoopLines([
                        pt3D(s0 + 25, tMid, z0 + 25),
                        pt3D(s1 - 25, tMid, z0 + 25),
                        pt3D(s1 - 25, tMid, z1 - 10),
                        pt3D(s0 + 25, tMid, z1 - 10)
                    ], [0.56, 0.86, 1.0, 0.85]);

                    if (state.showDrawingLabels) {
                        hudLabels.push({
                            pt: pt3D(0.5 * (s0 + s1), tMid, Math.min(z1 - 120, 0.5 * (z0 + z1))),
                            text: `🪟 ${op.id}`,
                            color: '#7dd3fc'
                        });
                    }
                } else {
                    // Door finished-floor threshold marker (shows finished floor +3.33 m / +0.00 m across open doorway)
                    const threshZ = Math.max(zBot, origZMin);
                    pushLine(pt3D(s0, t0, threshZ), pt3D(s1, t0, threshZ), [0.99, 0.78, 0.24, 0.95]);
                    pushLine(pt3D(s0, t1, threshZ), pt3D(s1, t1, threshZ), [0.99, 0.78, 0.24, 0.95]);
                    // Subtle door jamb floor ticks down to concrete slab
                    if (threshZ > zBot + 5) {
                        pushLine(pt3D(s0, tMid, zBot), pt3D(s1, tMid, zBot), [0.99, 0.78, 0.24, 0.45]);
                    }
                    if (state.showDrawingLabels) {
                        hudLabels.push({
                            pt: pt3D(0.5 * (s0 + s1), tMid, Math.min(z1 - 140, threshZ + 700)),
                            text: `🚪 ${op.id}`,
                            color: '#fde68a'
                        });
                    }
                }
            });
        });
        }

        if (state.showDrawingLabels && labelAnchorPtUpper && state.showWallLayerGuides && sc.floor !== 'ground' && sc.floor !== 'basement') {
            hudLabels.push({ pt: [labelAnchorPtUpper[0], labelAnchorPtUpper[1], 3330], text: '+3.33m Flooring (2 cm)', color: '#fbbf24' });
            hudLabels.push({ pt: [labelAnchorPtUpper[0], labelAnchorPtUpper[1], 3275], text: '+3.24..3.31m Screed (7 cm)', color: '#e2e8f0' });
            hudLabels.push({ pt: [labelAnchorPtUpper[0], labelAnchorPtUpper[1], 3200], text: '+3.16..3.24m Insulation (8 cm)', color: '#fde047' });
        }
        if (state.showDrawingLabels && labelAnchorPtLower && state.showWallLayerGuides && (sc.floor === 'ground' || sc.floor === 'all')) {
            hudLabels.push({ pt: [labelAnchorPtLower[0], labelAnchorPtLower[1], 0], text: '±0.00m Flooring (2 cm)', color: '#fbbf24' });
            hudLabels.push({ pt: [labelAnchorPtLower[0], labelAnchorPtLower[1], -55], text: '-0.09..-0.02m Screed (7 cm)', color: '#e2e8f0' });
            hudLabels.push({ pt: [labelAnchorPtLower[0], labelAnchorPtLower[1], -155], text: '-0.22..-0.09m Insulation (13 cm)', color: '#fde047' });
        }

        // B2. Optional Ceiling Reference Plane Grid (+6.30 m on First Floor / +2.96 m on Ground Floor)
        if (state.showCeilingGrid) {
            const ceilZ = (sc.floor === 'ground') ? PipeStore.CONCRETE_Z_BOT : PipeStore.UPPER_CEILING_Z;
            const cx0 = sc.xMin, cx1 = sc.xMax, cy0 = sc.yMin, cy1 = sc.yMax;
            const cCol = [0.22, 0.80, 0.96, 0.45];
            pushLoopLines([[cx0, cy0, ceilZ], [cx1, cy0, ceilZ], [cx1, cy1, ceilZ], [cx0, cy1, ceilZ]], [0.30, 0.86, 1.0, 0.80]);
            for (let gx = Math.ceil(cx0 / 1000) * 1000; gx < cx1; gx += 1000) {
                pushLine([gx, cy0, ceilZ], [gx, cy1, ceilZ], cCol);
            }
            for (let gy = Math.ceil(cy0 / 1000) * 1000; gy < cy1; gy += 1000) {
                pushLine([cx0, gy, ceilZ], [cx1, gy, ceilZ], cCol);
            }
        }

        // C. ALL MULTI-TRADE PIPES, DUCTS & EQUIPMENT (Sewage + Water + Recuperation with Visibility & Ghosting)
        let totalPipeTris = 0;
        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            const isSelPipe = pipe.id === state.selectedPipeId;
            const pipeGhosted = isTradeGhosted(pipe.trade);
            (pipe.skeletonParts3D || []).forEach(part => {
                const partTrade = part.trade || pipe.trade;
                if (!isTradeVisible(partTrade)) return;
                // Filter 3D parts to match active floor cutaway (keeps drops penetrating through slab visible!)
                if (sc.floor === 'ground' && part.z0 !== undefined && part.z0 >= PipeStore.CONCRETE_Z_BOT - 2) return;
                if (sc.floor === 'first' && !state.showFloorBelow && part.z1 !== undefined && part.z1 < PipeStore.CONCRETE_Z_BOT) return;
                if (sc.floor === 'basement' && part.z0 !== undefined && part.z0 > 50) return;
                const isGhosted = pipeGhosted || isTradeGhosted(partTrade);
                const isSelPart = !isGhosted && isSelPipe && (
                    (part.segmentId && part.segmentId === state.selectedSegId) ||
                    (part.fittingId && part.fittingId === state.selectedFittingId)
                );
                let rgb = part.colorRgb || [0.92, 0.35, 0.05];
                if (isSelPart && (part.role === 'pipe_pvc_barrel' || part.role === 'pipe_equipment_box' || part.role === 'pipe_device_elbow')) {
                    rgb = [Math.min(1, rgb[0] + 0.20), Math.min(1, rgb[1] + 0.20), Math.min(1, rgb[2] + 0.20)];
                }
                const col = [rgb[0], rgb[1], rgb[2], isGhosted ? 0.22 : 1.0];
                const destBuf = isGhosted ? transVerts : opaqueVerts;
                (part.faces3D || []).forEach(face => {
                    const lp = face.loop3D;
                    if (!lp || lp.length < 3) return;
                    const fn = face.normal || [0, 0, 1];
                    const hasVN = Array.isArray(face.vertexNormals3D) && face.vertexNormals3D.length === lp.length;
                    for (let i = 1; i + 1 < lp.length; i++) {
                        pushTri(
                            destBuf,
                            lp[0], lp[i], lp[i + 1],
                            hasVN ? face.vertexNormals3D[0] : fn,
                            hasVN ? face.vertexNormals3D[i] : fn,
                            hasVN ? face.vertexNormals3D[i + 1] : fn,
                            col
                        );
                        totalPipeTris += 1;
                    }
                });
                if (!isGhosted && (part.role === 'pipe_floor_penetration' || part.role === 'pipe_equipment_box') && Array.isArray(part.wireframeLines3D)) {
                    const wCol = isSelPart ? [1.0, 0.90, 0.24, 1.0] : (part.wireColorRgba || [0.98, 0.52, 0.74, 0.95]);
                    part.wireframeLines3D.forEach(poly => {
                        for (let k = 0; k + 1 < poly.length; k++) {
                            pushLine(poly[k], poly[k + 1], wCol);
                        }
                    });
                }
            });

            // Penetration HUD badges in 3D (only when Show Drawing Labels is enabled)
            if (state.showDrawingLabels && !pipeGhosted) {
                (pipe.penetrations || []).forEach(pen => {
                    if (pen.kind === 'triple_water_slot') {
                        hudLabels.push({
                            pt: [pen.x, pen.y, pen.zTop + 115],
                            text: `▭ 3-Pipe Slot ${pen.slotLengthMm}×${pen.slotWidthMm} (Cold/Hot/Recirc)`,
                            color: '#f5d0fe'
                        });
                    } else {
                        hudLabels.push({
                            pt: [pen.x, pen.y, pen.zTop + 90],
                            text: `🕳️ Core Ø${pen.coreDrillMm} (Pipe Ø${pen.diameterMm})`,
                            color: '#fda4af'
                        });
                    }
                });
            }
        });

        // Live Active Chain Marker, Wall Riser Column & Elbow/HRV/Manifold Ghost Wireframe in 3D
        if (state.toolMode === 'wall_riser' && state.wallRiserPreview) {
            const wr = state.wallRiserPreview;
            const wCol = [0.22, 0.85, 1.0, 1.0];
            pushLine([wr.x, wr.y, wr.z1], [wr.x, wr.y, wr.z2], wCol);
            const s = 60;
            pushLine([wr.x - s, wr.y, wr.z1], [wr.x + s, wr.y, wr.z1], wCol);
            pushLine([wr.x, wr.y - s, wr.z1], [wr.x, wr.y + s, wr.z1], wCol);
            pushLine([wr.x - s, wr.y, wr.z2], [wr.x + s, wr.y, wr.z2], [0.99, 0.88, 0.24, 1.0]);
            pushLine([wr.x, wr.y - s, wr.z2], [wr.x, wr.y + s, wr.z2], [0.99, 0.88, 0.24, 1.0]);
        } else if (state.activeChain && state.activeChain.pt) {
            const p = state.activeChain.pt;
            const s = 55;
            pushLine([p[0] - s, p[1], p[2]], [p[0] + s, p[1], p[2]], [1, 0.9, 0.2, 1]);
            pushLine([p[0], p[1] - s, p[2]], [p[0], p[1] + s, p[2]], [1, 0.9, 0.2, 1]);
            pushLine([p[0], p[1], p[2] - s], [p[0], p[1], p[2] + s], [1, 0.9, 0.2, 1]);
            if (state.snappedPreview2D && state.toolMode === 'route') {
                const pv = state.snappedPreview2D;
                pushLine(p, [pv.x, pv.y, pv.z], [1, 0.65, 0.2, 1]);
            }
        } else if (state.toolMode === 'elbow' && state.elbowPreview && state.elbowPreview.geom) {
            (state.elbowPreview.geom.branches || []).forEach(br => {
                for (let k = 0; k + 1 < br.pts.length; k++) {
                    pushLine(br.pts[k], br.pts[k + 1], [1.0, 0.88, 0.24, 1.0]);
                }
            });
            (state.elbowPreview.geom.boxes || []).forEach(bx => {
                if (!Array.isArray(bx.poly2D) || bx.poly2D.length < 4) return;
                const bot = bx.poly2D.map(p => [p[0], p[1], bx.zMin]);
                const top = bx.poly2D.map(p => [p[0], p[1], bx.zMax]);
                pushLoopLines(bot, [0.22, 0.88, 1.0, 0.95]);
                pushLoopLines(top, [0.22, 0.88, 1.0, 0.95]);
                for (let i = 0; i < 4; i++) pushLine(bot[i], top[i], [0.22, 0.88, 1.0, 0.95]);
            });
        }

        // Live 3D Section Cut-Plane Visual Guide when 2D Viewport is in Elevation Mode (Front X-Z or Side Y-Z)
        if (state.view2DMode === 'front_xz' || state.view2DMode === 'side_yz') {
            const pZ0 = (sc.floor === 'first') ? 2960 : (sc.floor === 'basement' ? -2470 : 0);
            const pZ1 = (sc.floor === 'ground') ? 3160 : (sc.floor === 'basement' ? 0 : 6300);
            const cutFill = [0.06, 0.72, 0.88, 0.10];
            const cutEdge = [0.22, 0.88, 1.0, 0.88];
            if (state.view2DMode === 'front_xz') {
                const cy = state.elevCutY;
                pushQuad(transVerts, [sc.xMin, cy, pZ0], [sc.xMax, cy, pZ0], [sc.xMax, cy, pZ1], [sc.xMin, cy, pZ1], [0, 1, 0], cutFill);
                pushLoopLines([[sc.xMin, cy, pZ0], [sc.xMax, cy, pZ0], [sc.xMax, cy, pZ1], [sc.xMin, cy, pZ1]], cutEdge);
            } else {
                const cx = state.elevCutX;
                pushQuad(transVerts, [cx, sc.yMin, pZ0], [cx, sc.yMax, pZ0], [cx, sc.yMax, pZ1], [cx, sc.yMin, pZ1], [1, 0, 0], cutFill);
                pushLoopLines([[cx, sc.yMin, pZ0], [cx, sc.yMax, pZ0], [cx, sc.yMax, pZ1], [cx, sc.yMin, pZ1]], cutEdge);
            }
        }

        // Draw helper
        function drawBuffer(buf, dataArr, mode, unlit, depthMask) {
            if (dataArr.length === 0) return;
            gl.depthMask(depthMask);
            gl.uniformMatrix4fv(uMvpLoc, false, mvp);
            gl.uniform1f(uUnlitLoc, unlit ? 1.0 : 0.0);
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dataArr), gl.DYNAMIC_DRAW);
            const stride = 10 * 4;
            gl.enableVertexAttribArray(aPosLoc);
            gl.vertexAttribPointer(aPosLoc, 3, gl.FLOAT, false, stride, 0);
            gl.enableVertexAttribArray(aNormLoc);
            gl.vertexAttribPointer(aNormLoc, 3, gl.FLOAT, false, stride, 3 * 4);
            gl.enableVertexAttribArray(aColLoc);
            gl.vertexAttribPointer(aColLoc, 4, gl.FLOAT, false, stride, 6 * 4);
            gl.drawArrays(mode, 0, dataArr.length / 10);
        }

        // Pass 1: Opaque (20 cm Concrete Block + Glossy Orange PVC-U Pipes!)
        drawBuffer(triBuf, opaqueVerts, gl.TRIANGLES, false, true);
        // Pass 2: Translucent Walls & Wall-Projected Layer Bands
        drawBuffer(triBuf, transVerts, gl.TRIANGLES, false, false);
        // Pass 3: Crisp CAD Lines & Layer Boundary Marks
        drawBuffer(lineBuf, lineVerts, gl.LINES, true, true);
        gl.depthMask(true);

        // Pass 4: 2D HUD Canvas Labels
        hudCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
        hudCtx.save();
        hudCtx.scale(dpr, dpr);
        hudCtx.font = '600 10.5px "JetBrains Mono", monospace';
        hudLabels.forEach(lbl => {
            const sp = projectToHud(lbl.pt, mvp, cssW, cssH);
            if (!sp) return;
            const tw = hudCtx.measureText(lbl.text).width;
            hudCtx.fillStyle = 'rgba(15, 23, 42, 0.86)';
            hudCtx.fillRect(sp[0] - 5, sp[1] - 11, tw + 10, 16);
            hudCtx.strokeStyle = lbl.color;
            hudCtx.lineWidth = 1;
            hudCtx.strokeRect(sp[0] - 5, sp[1] - 11, tw + 10, 16);
            hudCtx.fillStyle = lbl.color;
            hudCtx.fillText(lbl.text, sp[0], sp[1]);
        });
        hudCtx.restore();

        document.getElementById('gl-info-hud').textContent =
            `Room: ${sc.code} • Walls: ${state.showWalls3D === false ? 'OFF' : (state.ghostWalls ? 'X-RAY' : (state.cutWallsLow ? 'LOW' : 'FULL'))} • Concrete: ${state.showConcreteSolid ? 'SOLID' : 'OFF'} • Wall Guides: ${state.showWallLayerGuides ? 'ON' : 'OFF'} • ${totalPipeTris} pipe tris`;
    }

        return {
            glCanvas,
            hudCanvas,
            gl,
            initWebGL,
            wallOverlapsScope,
            render3D,
            setCompiledPipes(list) {
                compiledPipes = Array.isArray(list) ? list : [];
            }
        };
    }

    global.Plumbing3D = { create };
})(typeof window !== 'undefined' ? window : globalThis);
