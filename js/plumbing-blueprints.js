(function (global) {
    'use strict';

    function createEl(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined && text !== null) el.textContent = String(text);
        return el;
    }

    function svgEl(tag, attrs) {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        if (attrs) {
            Object.keys(attrs).forEach(k => {
                el.setAttribute(k, String(attrs[k]));
            });
        }
        return el;
    }

    function buildFittingThumbnailSvg(type, sysSpec) {
        const svg = svgEl('svg', { viewBox: '0 0 64 52', width: '52', height: '44' });
        if (type === 'water_shutoff_valve') {
            const sysId = (sysSpec && sysSpec.id) || 'cold_water';
            const pipeCol = (sysSpec && sysSpec.colorHex) || '#2563eb';
            const leverCol = sysId === 'hot_water'
                ? '#ef4444'
                : (sysId === 'recirculation' ? '#a855f7' : '#3b82f6');
            // Incoming & outgoing pipe stubs
            svg.appendChild(svgEl('line', { x1: '4', y1: '32', x2: '60', y2: '32', stroke: '#0f172a', 'stroke-width': 9, 'stroke-linecap': 'round' }));
            svg.appendChild(svgEl('line', { x1: '4', y1: '32', x2: '60', y2: '32', stroke: pipeCol, 'stroke-width': 5.5, 'stroke-linecap': 'round' }));
            // Left & right brass hex union nuts
            svg.appendChild(svgEl('rect', { x: '13', y: '24', width: '6', height: '16', rx: '1.5', fill: '#d9b75c', stroke: '#422006', 'stroke-width': 1.4 }));
            svg.appendChild(svgEl('rect', { x: '45', y: '24', width: '6', height: '16', rx: '1.5', fill: '#d9b75c', stroke: '#422006', 'stroke-width': 1.4 }));
            // Brass ball-valve bowtie chamber (▷◁)
            svg.appendChild(svgEl('polygon', { points: '19,23 19,41 32,32', fill: '#eab308', stroke: '#422006', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
            svg.appendChild(svgEl('polygon', { points: '45,23 45,41 32,32', fill: '#eab308', stroke: '#422006', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
            // Bonnet & stem
            svg.appendChild(svgEl('rect', { x: '29', y: '14', width: '6', height: '14', rx: '1.5', fill: '#c7bc8f', stroke: '#422006', 'stroke-width': 1.4 }));
            // Vivid PVC-coated lever handle
            svg.appendChild(svgEl('rect', { x: '27', y: '8', width: '28', height: '6.5', rx: '3', fill: leverCol, stroke: '#0f172a', 'stroke-width': 1.5 }));
            svg.appendChild(svgEl('circle', { cx: '32', cy: '11.2', r: '2.4', fill: '#fef08a', stroke: '#422006', 'stroke-width': 1 }));
            return svg;
        }
        const spec = PipeStore.getFittingSpec(type);
        const useSideView = !!(spec && (
            spec.isVertical || type === 'cleanout' || type === 'reducer' || type === 'recup_unit'
        )) && type !== 'recup_anemostat_1' && type !== 'recup_anemostat_2' && type !== 'recup_anemostat_3' && type !== 'recup_wall_diffuser' && type !== 'recup_wall_grille';
        const sampleDn = (type === 'recup_unit' || type === 'recup_manifold' || type === 'recup_silencer_h' || type === 'recup_silencer_v' || type === 'recup_wall_grille') ? 160 : (type === 'hp_nibe_s1157' ? 28 : ((type === 'hp_tank_bast9030' || type === 'hp_buffer_ukv100' || type === 'ws_ecowater_400_boost') ? 25 : 24));
        const secDn = (type === 'reducer' || type === 'recup_wye_y') ? Math.round(sampleDn * 0.65) : sampleDn;
        const sampleOpts = type === 'recup_manifold'
            ? { branchCount: 6, branchDn: 75, inletStyle: 'end', boxRows: 1 }
            : (type === 'recup_unit'
                ? { unitWidthMm: 720, unitDepthMm: 560, unitHeightMm: 840, unitPortLayout: 'top' }
                : (type === 'hp_nibe_s1157'
                    ? { deviceModelId: 'nibe_s1157_13' }
                    : (type === 'hp_tank_bast9030'
                        ? { deviceModelId: 'biawar_bast_9030_1fedc' }
                        : (type === 'hp_buffer_ukv100'
                            ? { deviceModelId: 'nibe_ukv_100' }
                            : (type === 'ws_ecowater_400_boost'
                                ? { deviceModelId: 'ecowater_evolution_400_boost' }
                                : (type === 'recup_silencer_h' || type === 'recup_silencer_v'
                                    ? { silencerLengthMm: 600 }
                                    : { widthMm: 117, heightMm: 52, branchDn: 75 }))))));
        const local = PipeStore.computeFittingLocalGeom(type, sampleDn, secDn, false, sampleOpts);

        // Project 3D local coordinates to 2D thumbnail plane
        function proj(p) {
            if (type === 'cleanout') {
                return [p[0], -p[2] - p[1] * 0.35];
            }
            if (type === 'recup_unit' || type === 'hp_nibe_s1157' || type === 'hp_buffer_ukv100') {
                return [p[0], -p[2]];
            }
            if (type === 'hp_tank_bast9030' || type === 'ws_ecowater_400_boost') {
                return [p[1], -p[2]];
            }
            return useSideView ? [p[0], -p[2]] : [p[0], -p[1]];
        }

        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        function expandB(p) {
            const [u, v] = proj(p);
            if (u < minX) minX = u; if (u > maxX) maxX = u;
            if (v < minY) minY = v; if (v > maxY) maxY = v;
        }
        (local.branches || []).forEach(br => {
            br.pts.forEach(p => {
                expandB(p);
                if (br.isTankBody) {
                    const rHalf = (br.dn || 450) * 0.5;
                    expandB([p[0] - rHalf, p[1] - rHalf, p[2]]);
                    expandB([p[0] + rHalf, p[1] + rHalf, p[2]]);
                }
            });
        });
        (local.caps || []).forEach(cp => expandB(cp.pt));
        (local.boxes || []).forEach(bx => {
            expandB([bx.x0, bx.y0, bx.z0]);
            expandB([bx.x1, bx.y1, bx.z1]);
            expandB([bx.x0, bx.y1, bx.z0]);
            expandB([bx.x1, bx.y0, bx.z1]);
        });

        const pad = 9;
        const spanX = Math.max(24, maxX - minX);
        const spanY = Math.max(20, maxY - minY);
        const scale = Math.min((64 - pad * 2) / spanX, (52 - pad * 2) / spanY);
        const cx = 0.5 * (minX + maxX);
        const cy = 0.5 * (minY + maxY);
        const mapPt = p => {
            const [u, v] = proj(p);
            return [32 + (u - cx) * scale, 26 + (v - cy) * scale];
        };

        const bodyCol = sysSpec.colorHex || '#ea580c';
        const borderCol = sysSpec.borderHex || '#7c2d12';
        const hiCol = sysSpec.highlightHex || '#fed7aa';
        const sockCol = sysSpec.socketColorHex || '#c2410c';

        if (type === 'elbow_88_floor') {
            const topY = mapPt([0, 0, 0])[1];
            svg.appendChild(svgEl('line', {
                x1: 3, y1: topY.toFixed(1), x2: 61, y2: topY.toFixed(1),
                stroke: '#facc15', 'stroke-width': 1.4, 'stroke-dasharray': '3,2', opacity: '0.85'
            }));
        } else if (spec && spec.isVertical && type !== 'recup_unit' && type !== 'recup_anemostat_1' && type !== 'recup_anemostat_2' && type !== 'recup_anemostat_3') {
            svg.appendChild(svgEl('line', {
                x1: 4, y1: 44, x2: 60, y2: 44,
                stroke: 'rgba(148, 163, 184, 0.25)', 'stroke-width': 1, 'stroke-dasharray': '2,2'
            }));
        }

        // Draw Equipment / Manifold / Plenum Boxes first
        (local.boxes || []).forEach(bx => {
            const a = mapPt([bx.x0, bx.y0, bx.z0]);
            const b = mapPt([bx.x1, bx.y1, bx.z1]);
            const rx = Math.min(a[0], b[0]), ry = Math.min(a[1], b[1]);
            const rw = Math.max(2.5, Math.abs(b[0] - a[0]));
            const rh = Math.max(2.5, Math.abs(b[1] - a[1]));
            svg.appendChild(svgEl('rect', {
                x: rx.toFixed(1), y: ry.toFixed(1), width: rw.toFixed(1), height: rh.toFixed(1),
                rx: 2,
                fill: bx.useSystemColor ? bodyCol : (bx.fillHex || '#64748b'),
                stroke: bx.strokeHex || '#cbd5e1',
                'stroke-width': 1.3
            }));
        });

        // Draw Branches / Spigots
        (local.branches || []).forEach(br => {
            if ((type === 'hp_nibe_s1157' || type === 'hp_tank_bast9030' || type === 'hp_buffer_ukv100' || type === 'ws_ecowater_400_boost') && br.isEquipDetail && br.pts.length === 2 && br.pts[0][2] === 0) {
                return;
            }
            const mapped = br.pts.map(mapPt);
            const brCol = br.colorHex || (br.colorRgb
                ? `rgb(${Math.round(br.colorRgb[0] * 255)},${Math.round(br.colorRgb[1] * 255)},${Math.round(br.colorRgb[2] * 255)})`
                : bodyCol);
            const brBorder = br.system ? PipeStore.getSystemSpec(br.system).borderHex : borderCol;
            const brHi = br.system ? PipeStore.getSystemSpec(br.system).highlightHex : hiCol;
            if (br.isTankBody && mapped.length >= 2) {
                if (br.radii) {
                    const leftPts = [], rightPts = [];
                    for (let i = 0; i < mapped.length; i++) {
                        const rPx = Math.max(1.5, br.radii[i] * scale);
                        leftPts.push(`${(mapped[i][0] - rPx).toFixed(1)},${mapped[i][1].toFixed(1)}`);
                        rightPts.unshift(`${(mapped[i][0] + rPx).toFixed(1)},${mapped[i][1].toFixed(1)}`);
                    }
                    svg.appendChild(svgEl('polygon', {
                        points: leftPts.concat(rightPts).join(' '),
                        fill: brCol, stroke: '#cbd5e1', 'stroke-width': 0.8
                    }));
                } else {
                    const wPx = Math.max(4, br.dn * scale);
                    const topY = Math.min(mapped[0][1], mapped[mapped.length - 1][1]);
                    const hPx = Math.max(1.5, Math.abs(mapped[mapped.length - 1][1] - mapped[0][1]));
                    svg.appendChild(svgEl('rect', {
                        x: (mapped[0][0] - wPx * 0.5).toFixed(1), y: topY.toFixed(1),
                        width: wPx.toFixed(1), height: hPx.toFixed(1),
                        fill: brCol, stroke: br.isMainTank ? '#38bdf8' : '#475569', 'stroke-width': br.isMainTank ? 1.0 : 0.6
                    }));
                }
                return;
            }
            if (br.radii && mapped.length >= 2) {
                const upper = [];
                const lower = [];
                for (let i = 0; i < mapped.length; i++) {
                    const rPx = Math.max(3.2, Math.min(8.5, br.radii[i] * scale * 0.52));
                    upper.push(`${mapped[i][0].toFixed(1)},${(mapped[i][1] - rPx).toFixed(1)}`);
                    lower.unshift(`${mapped[i][0].toFixed(1)},${(mapped[i][1] + rPx).toFixed(1)}`);
                }
                svg.appendChild(svgEl('polygon', {
                    points: upper.concat(lower).join(' '),
                    fill: brCol, stroke: brBorder, 'stroke-width': 1.8, 'stroke-linejoin': 'round'
                }));
            } else if (mapped.length === 2 && Math.hypot(mapped[1][0] - mapped[0][0], mapped[1][1] - mapped[0][1]) < 1.5) {
                // Circle projection (e.g. ceiling anemostat disc)
                const rC = Math.max(4, Math.min(12, (br.dn || 125) * scale * 0.45));
                svg.appendChild(svgEl('circle', {
                    cx: mapped[0][0].toFixed(1), cy: mapped[0][1].toFixed(1), r: rC.toFixed(1),
                    fill: brCol, stroke: '#0f172a', 'stroke-width': 1.5
                }));
            } else {
                const dStr = mapped.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(' ');
                const effW = (br.profile === 'oval' || br.profile === 'rect') ? (br.widthMm || br.dn) : br.dn;
                const isEquipThumb = (type === 'hp_nibe_s1157' || type === 'hp_tank_bast9030' || type === 'hp_buffer_ukv100' || type === 'ws_ecowater_400_boost');
                const sw = isEquipThumb
                    ? Math.max(1.4, Math.min(5.2, effW * scale * 0.85))
                    : Math.max(3.6, Math.min(10.5, effW * scale * 0.56));
                svg.appendChild(svgEl('path', {
                    d: dStr, fill: 'none', stroke: brBorder,
                    'stroke-width': sw + (isEquipThumb ? 0.9 : 2.4), 'stroke-linecap': br.profile === 'rect' ? 'butt' : 'round', 'stroke-linejoin': 'round'
                }));
                svg.appendChild(svgEl('path', {
                    d: dStr, fill: 'none', stroke: brCol,
                    'stroke-width': sw, 'stroke-linecap': br.profile === 'rect' ? 'butt' : 'round', 'stroke-linejoin': 'round'
                }));
                svg.appendChild(svgEl('path', {
                    d: dStr, fill: 'none', stroke: brHi,
                    'stroke-width': Math.max(1.1, sw * 0.22), 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
                    opacity: '0.68'
                }));
            }
        });

        // Flared socket bells + seal rings at ports (skip clutter on dense manifold / HRV / Heat Pump thumbnails)
        if (type !== 'recup_manifold' && type !== 'recup_unit' && type !== 'hp_nibe_s1157' && type !== 'hp_tank_bast9030' && type !== 'hp_buffer_ukv100' && type !== 'ws_ecowater_400_boost') {
            (local.sockets || []).forEach(sk => {
                const pA = mapPt(sk.pt);
                const pB = mapPt([sk.pt[0] + sk.dir[0] * 10, sk.pt[1] + sk.dir[1] * 10, sk.pt[2] + sk.dir[2] * 10]);
                let dx = pB[0] - pA[0], dy = pB[1] - pA[1];
                const l = Math.hypot(dx, dy) || 1;
                dx /= l; dy /= l;
                const nx = -dy, ny = dx;
                const halfW = Math.max(4.0, Math.min(7.0, sk.dn * scale * 0.30));
                svg.appendChild(svgEl('line', {
                    x1: (pA[0] + dx * 2 - nx * halfW).toFixed(1),
                    y1: (pA[1] + dy * 2 - ny * halfW).toFixed(1),
                    x2: (pA[0] + dx * 2 + nx * halfW).toFixed(1),
                    y2: (pA[1] + dy * 2 + ny * halfW).toFixed(1),
                    stroke: sockCol, 'stroke-width': 3.2, 'stroke-linecap': 'round'
                }));
                svg.appendChild(svgEl('line', {
                    x1: (pA[0] - nx * (halfW + 0.6)).toFixed(1),
                    y1: (pA[1] - ny * (halfW + 0.6)).toFixed(1),
                    x2: (pA[0] + nx * (halfW + 0.6)).toFixed(1),
                    y2: (pA[1] + ny * (halfW + 0.6)).toFixed(1),
                    stroke: '#0f172a', 'stroke-width': 1.8, 'stroke-linecap': 'round'
                }));
            });
        }

        // Cleanout threaded cap
        (local.caps || []).forEach(cp => {
            const pC = mapPt(cp.pt);
            svg.appendChild(svgEl('circle', {
                cx: pC[0].toFixed(1), cy: pC[1].toFixed(1), r: 5.2,
                fill: '#334155', stroke: '#cbd5e1', 'stroke-width': 1.4
            }));
            svg.appendChild(svgEl('line', {
                x1: (pC[0] - 2.6).toFixed(1), y1: pC[1].toFixed(1),
                x2: (pC[0] + 2.6).toFixed(1), y2: pC[1].toFixed(1),
                stroke: '#f8fafc', 'stroke-width': 1.4
            }));
        });

        // Small glyph badges for special items
        if (type === 'recup_unit') {
            const t = svgEl('text', { x: 32, y: 31, fill: '#06b6d4', 'font-size': 8.5, 'font-weight': 800, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace' });
            t.textContent = 'HRV';
            svg.appendChild(t);
        } else if (type === 'recup_manifold') {
            const t = svgEl('text', { x: 30, y: 29, fill: '#e0f2fe', 'font-size': 7.5, 'font-weight': 800, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace' });
            t.textContent = '1→N';
            svg.appendChild(t);
        } else if (type === 'elbow_88_floor') {
            const topLbl = svgEl('text', {
                x: 9, y: 14, fill: '#fde047', 'font-size': 9.5, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            topLbl.textContent = '↓';
            svg.appendChild(topLbl);
            const slopeLbl = svgEl('text', {
                x: 52, y: 47, fill: '#7dd3fc', 'font-size': 8.5, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            slopeLbl.textContent = '2%↘';
            svg.appendChild(slopeLbl);
        } else if (type === 'elbow_88_drop') {
            const slopeLbl = svgEl('text', {
                x: 13, y: 12, fill: '#7dd3fc', 'font-size': 8.5, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            slopeLbl.textContent = '2%↘';
            svg.appendChild(slopeLbl);
            const dnLbl = svgEl('text', {
                x: 55, y: 48, fill: '#7dd3fc', 'font-size': 11, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            dnLbl.textContent = '↓';
            svg.appendChild(dnLbl);
        } else if (spec && spec.isVertical && (type.endsWith('_up') || type.endsWith('_down') || type === 'recup_flat_elbow_v')) {
            const isUp = type.endsWith('_up') || type === 'recup_flat_elbow_v';
            const arrow = svgEl('text', {
                x: 56, y: isUp ? 13 : 48, fill: '#7dd3fc', 'font-size': 11, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            arrow.textContent = isUp ? '↑' : '↓';
            svg.appendChild(arrow);
        }
        return svg;
    }

    function buildRecuperatorTopBlueprintSvg(model) {
        const W = model.widthMm;
        const D = model.depthMm;
        const padL = 210, padR = 130, padT = 175, padB = model.hasHingedFrontDoor ? 195 : 130;
        const vbW = W + padL + padR;
        const vbH = D + padT + padB;
        const svg = svgEl('svg', { viewBox: `${-padL} ${-padT} ${vbW} ${vbH}` });

        // Rear wall reference line
        svg.appendChild(svgEl('line', {
            x1: -60, y1: -8, x2: W + 60, y2: -8,
            stroke: '#475569', 'stroke-width': 12, 'stroke-dasharray': '36,22'
        }));
        const wallLbl = svgEl('text', {
            x: W * 0.5, y: -115, fill: '#64748b', 'font-size': 48, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        wallLbl.textContent = 'WALL (BACK)';
        svg.appendChild(wallLbl);

        // Cabinet rectangle (W x D)
        svg.appendChild(svgEl('rect', {
            x: 0, y: 0, width: W, height: D, rx: 12,
            fill: 'rgba(51, 65, 85, 0.45)', stroke: model.accentHex || '#38bdf8', 'stroke-width': 12
        }));

        // Hinged front service door swing indicator (e.g. Komfovent R 900 V)
        if (model.hasHingedFrontDoor) {
            svg.appendChild(svgEl('polygon', {
                points: `0,${D + 14} ${W},${D + 115} ${W - 14},${D + 145} -14,${D + 44}`,
                fill: 'rgba(148, 163, 184, 0.14)', stroke: '#94a3b8', 'stroke-width': 8, 'stroke-dasharray': '22,16'
            }));
        }

        // Exact millimeter top-plate spigots
        (model.spigots || []).forEach(sp => {
            const cx = sp.xFromLeftMm;
            const cy = sp.yFromBackMm;
            const r = sp.dn * 0.5;
            svg.appendChild(svgEl('circle', {
                cx, cy, r,
                fill: 'rgba(15, 23, 42, 0.72)', stroke: sp.colorHex, 'stroke-width': 14
            }));
            svg.appendChild(svgEl('circle', {
                cx, cy, r: Math.max(12, r - 18),
                fill: sp.colorHex, opacity: '0.26'
            }));
            const tId = svgEl('text', {
                x: cx, y: cy + (sp.dn <= 130 ? 12 : 4),
                fill: '#ffffff', 'font-size': sp.dn <= 130 ? 44 : 58, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            tId.textContent = sp.id;
            svg.appendChild(tId);
            if (sp.dn > 130) {
                const tDn = svgEl('text', {
                    x: cx, y: cy + 54,
                    fill: '#e2e8f0', 'font-size': 42, 'font-weight': 700,
                    'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
                });
                tDn.textContent = `Ø${sp.dn}`;
                svg.appendChild(tDn);
            }
        });

        // Overall Width dimension line (top)
        svg.appendChild(svgEl('line', { x1: 0, y1: -55, x2: W, y2: -55, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: 0, y1: -78, x2: 0, y2: -32, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: W, y1: -78, x2: W, y2: -32, stroke: '#94a3b8', 'stroke-width': 8 }));
        const wTxt = svgEl('text', {
            x: W * 0.5, y: -68, fill: '#e0f2fe', 'font-size': 56, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        wTxt.textContent = `${W} mm`;
        svg.appendChild(wTxt);

        // Overall Depth dimension line (left)
        svg.appendChild(svgEl('line', { x1: -75, y1: 0, x2: -75, y2: D, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -98, y1: 0, x2: -52, y2: 0, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -98, y1: D, x2: -52, y2: D, stroke: '#94a3b8', 'stroke-width': 8 }));
        const dTxt = svgEl('text', {
            x: -102, y: D * 0.5 + 18, fill: '#e0f2fe', 'font-size': 54, 'font-weight': 800,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        dTxt.textContent = `${D}`;
        svg.appendChild(dTxt);

        // Key spigot spacing footnote
        const noteTxt = svgEl('text', {
            x: W * 0.5, y: D + (model.hasHingedFrontDoor ? 175 : 95),
            fill: '#94a3b8', 'font-size': 44, 'font-weight': 600,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        noteTxt.textContent = model.id === 'komfovent_domekt_r900v'
            ? 'Spigots: 177+241 • Back: 121/184/+226 • ETB Ø125'
            : '2×2 Spigots: 490 L↔R • Back: 123/+280.5 • 4×Ø200';
        svg.appendChild(noteTxt);
        return svg;
    }

    function buildRecuperatorFrontBlueprintSvg(model) {
        const W = model.widthMm;
        const H = model.heightMm;
        const Htot = model.totalHeightMm || (H + (model.spigotHeightMm || 35));
        const spH = Math.max(24, Htot - H);
        const padL = 230, padR = 100, padT = 185, padB = 140;
        const svg = svgEl('svg', { viewBox: `${-padL} ${-padT} ${W + padL + padR} ${Htot + padT + padB}` });

        // Spigot collars protruding from top
        (model.spigots || []).forEach(sp => {
            const cx = sp.xFromLeftMm;
            const r = sp.dn * 0.5;
            svg.appendChild(svgEl('rect', {
                x: cx - r, y: 0, width: sp.dn, height: spH + 14, rx: 4,
                fill: sp.colorHex, opacity: '0.78', stroke: '#ffffff', 'stroke-width': 6
            }));
            const isOut = (sp.id === 'EHA' || sp.id === 'SUP');
            const arr = svgEl('text', {
                x: cx, y: -32, fill: sp.colorHex, 'font-size': 46, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            arr.textContent = isOut ? '▲' : '▼';
            svg.appendChild(arr);
            const lbl = svgEl('text', {
                x: cx, y: -86, fill: '#e2e8f0', 'font-size': 42, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            lbl.textContent = sp.id;
            svg.appendChild(lbl);
        });

        // Main Cabinet Body
        svg.appendChild(svgEl('rect', {
            x: 0, y: spH, width: W, height: H, rx: 12,
            fill: 'rgba(51, 65, 85, 0.50)', stroke: model.accentHex || '#38bdf8', 'stroke-width': 12
        }));
        // Brand badge & display
        const brandEl = svgEl('text', {
            x: W * 0.5, y: spH + 160, fill: '#cbd5e1', 'font-size': 62, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'Outfit, sans-serif'
        });
        brandEl.textContent = model.brand.toUpperCase();
        svg.appendChild(brandEl);

        svg.appendChild(svgEl('rect', {
            x: W * 0.34, y: spH + 225, width: W * 0.32, height: 80, rx: 10,
            fill: 'rgba(15, 23, 42, 0.85)', stroke: model.accentHex || '#22d3ee', 'stroke-width': 8
        }));
        const modEl = svgEl('text', {
            x: W * 0.5, y: spH + 280, fill: '#7dd3fc', 'font-size': 44, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        modEl.textContent = model.exchangerShort;
        svg.appendChild(modEl);

        // Condensate drain stub on Zehnder
        if (model.id !== 'komfovent_domekt_r900v') {
            svg.appendChild(svgEl('rect', {
                x: W * 0.5 - 18, y: spH + H, width: 36, height: 64,
                fill: '#475569', stroke: '#94a3b8', 'stroke-width': 6
            }));
        }

        // Height dimensions on left (Cabinet H and Total Htot)
        svg.appendChild(svgEl('line', { x1: -70, y1: spH, x2: -70, y2: spH + H, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -92, y1: spH, x2: -48, y2: spH, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -92, y1: spH + H, x2: -48, y2: spH + H, stroke: '#94a3b8', 'stroke-width': 8 }));
        const hTxt = svgEl('text', {
            x: -98, y: spH + H * 0.5 + 18, fill: '#e0f2fe', 'font-size': 56, 'font-weight': 800,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        hTxt.textContent = `${H}`;
        svg.appendChild(hTxt);

        // Total height label at bottom
        const bTxt = svgEl('text', {
            x: W * 0.5, y: Htot + 100, fill: '#94a3b8', 'font-size': 48, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        bTxt.textContent = `H: ${H} mm (total ${Htot} mm)`;
        svg.appendChild(bTxt);
        return svg;
    }

    function buildHeatPumpTopBlueprintSvg(model) {
        if (model.kind === 'buffer_tank') {
            // NIBE UKV 100 (088207) Top View — Ø 450 mm wall-mounted cylinder + 25 mm steel wall brackets (depth 475 mm) + top/bottom G 1" ports
            const D = model.diameterMm || 450;
            const R = D * 0.5;
            const wallGap = model.wallOffsetMm || 25;
            const padL = 190, padR = 115, padT = 175, padB = 135;
            const svg = svgEl('svg', { viewBox: `${-(R + padL)} ${-(R + wallGap + padT)} ${D + padL + padR} ${D + wallGap + padT + padB}` });

            // Rear wall reference line
            svg.appendChild(svgEl('line', {
                x1: -R - 55, y1: -R - wallGap - 8, x2: R + 55, y2: -R - wallGap - 8,
                stroke: '#475569', 'stroke-width': 10, 'stroke-dasharray': '28,18'
            }));
            const wLbl = svgEl('text', {
                x: 0, y: -R - wallGap - 96, fill: '#64748b', 'font-size': 36, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            wLbl.textContent = 'WALL (MOUNTING BRACKETS • C=25)';
            svg.appendChild(wLbl);

            // Rear wall bracket steel bar (-Y, 25 mm standoff)
            svg.appendChild(svgEl('rect', {
                x: -145, y: -R - wallGap, width: 290, height: wallGap + 24, rx: 6,
                fill: '#334155', stroke: '#94a3b8', 'stroke-width': 7
            }));

            // Outer insulated metal cylinder (A = Ø 450 mm)
            svg.appendChild(svgEl('circle', {
                cx: 0, cy: 0, r: R,
                fill: 'rgba(226, 232, 240, 0.22)', stroke: '#10b981', 'stroke-width': 12
            }));
            // Inner unenameled steel vessel dashed circle
            svg.appendChild(svgEl('circle', {
                cx: 0, cy: 0, r: R * 0.78,
                fill: 'rgba(15, 23, 42, 0.38)', stroke: '#6ee7b7', 'stroke-width': 7, 'stroke-dasharray': '20,14'
            }));

            // Top/bottom aligned G 1" hydraulic port pairs (XL8/XL9 left, XL1/XL2 right)
            [[-95, '#f97316', 'XL8/9'], [95, '#ef4444', 'XL1/2']].forEach(([px, col, lbl]) => {
                svg.appendChild(svgEl('circle', {
                    cx: px, cy: 0, r: 24,
                    fill: col, stroke: '#ffffff', 'stroke-width': 6
                }));
                const ptTxt = svgEl('text', {
                    x: px, y: -36, fill: '#f8fafc', 'font-size': 30, 'font-weight': 800,
                    'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
                });
                ptTxt.textContent = lbl;
                svg.appendChild(ptTxt);
            });

            const cTxt = svgEl('text', {
                x: 0, y: 74, fill: '#f8fafc', 'font-size': 38, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            cTxt.textContent = `Ø ${D} • 98 L`;
            svg.appendChild(cTxt);
            const cSub = svgEl('text', {
                x: 0, y: 118, fill: '#6ee7b7', 'font-size': 32, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            cSub.textContent = 'WALL BUFFER';
            svg.appendChild(cSub);

            // Top Diameter dimension (A = Ø 450 mm)
            svg.appendChild(svgEl('line', { x1: -R, y1: -R - wallGap - 44, x2: R, y2: -R - wallGap - 44, stroke: '#94a3b8', 'stroke-width': 7 }));
            svg.appendChild(svgEl('line', { x1: -R, y1: -R - wallGap - 64, x2: -R, y2: -R - wallGap - 24, stroke: '#94a3b8', 'stroke-width': 7 }));
            svg.appendChild(svgEl('line', { x1: R, y1: -R - wallGap - 64, x2: R, y2: -R - wallGap - 24, stroke: '#94a3b8', 'stroke-width': 7 }));
            const dwTxt = svgEl('text', {
                x: 0, y: -R - wallGap - 54, fill: '#d1fae5', 'font-size': 44, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            dwTxt.textContent = `A: Ø ${D} mm`;
            svg.appendChild(dwTxt);

            // Left Total Wall Projection Depth (475 mm)
            const yTop = -R - wallGap, yBot = R;
            svg.appendChild(svgEl('line', { x1: -R - 64, y1: yTop, x2: -R - 64, y2: yBot, stroke: '#94a3b8', 'stroke-width': 7 }));
            svg.appendChild(svgEl('line', { x1: -R - 84, y1: yTop, x2: -R - 44, y2: yTop, stroke: '#94a3b8', 'stroke-width': 7 }));
            svg.appendChild(svgEl('line', { x1: -R - 84, y1: yBot, x2: -R - 44, y2: yBot, stroke: '#94a3b8', 'stroke-width': 7 }));
            const ddTxt = svgEl('text', {
                x: -R - 88, y: 12, fill: '#d1fae5', 'font-size': 42, 'font-weight': 800,
                'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
            });
            ddTxt.textContent = `${D + wallGap}`;
            svg.appendChild(ddTxt);

            const fnTxt = svgEl('text', {
                x: 0, y: R + 88, fill: '#94a3b8', 'font-size': 34, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            fnTxt.textContent = 'FRONT • Ø9.5 Sensor Pocket • 31 kg';
            svg.appendChild(fnTxt);
            return svg;
        }
        if (model.kind === 'storage_tank') {
            const D = model.diameterMm || 673;
            const Din = model.innerDiameterMm || 530;
            const R = D * 0.5;
            const stubLen = 63;
            const padL = 230, padR = 140, padT = 200, padB = 185;
            const svg = svgEl('svg', { viewBox: `${-(R + padL)} ${-(R + stubLen + padT)} ${D + padL + padR} ${D + stubLen + padT + padB}` });

            // Rear wall reference line
            svg.appendChild(svgEl('line', {
                x1: -R - 70, y1: -R - stubLen - 12, x2: R + 70, y2: -R - stubLen - 12,
                stroke: '#475569', 'stroke-width': 12, 'stroke-dasharray': '36,22'
            }));
            const wLbl = svgEl('text', {
                x: 0, y: -R - stubLen - 115, fill: '#64748b', 'font-size': 46, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            wLbl.textContent = 'WALL (BACK • PORTS I/H/E/D/C)';
            svg.appendChild(wLbl);

            // Rear hydraulic connection spine (-Y)
            svg.appendChild(svgEl('rect', {
                x: -34, y: -R - stubLen, width: 68, height: stubLen + 22, rx: 10,
                fill: '#38bdf8', stroke: '#ffffff', 'stroke-width': 8
            }));
            // Front manhole + integrated G 1½" heater sleeve protrusion (+Y)
            svg.appendChild(svgEl('rect', {
                x: -96, y: R - 14, width: 192, height: 58, rx: 12,
                fill: '#1e293b', stroke: '#94a3b8', 'stroke-width': 9
            }));

            // Outer removable insulated cylinder (Ø 673 mm)
            svg.appendChild(svgEl('circle', {
                cx: 0, cy: 0, r: R,
                fill: 'rgba(148, 163, 184, 0.28)', stroke: '#38bdf8', 'stroke-width': 14
            }));
            // Inner enamelled steel vessel (Ø 530 mm)
            svg.appendChild(svgEl('circle', {
                cx: 0, cy: 0, r: Din * 0.5,
                fill: 'rgba(15, 23, 42, 0.45)', stroke: '#7dd3fc', 'stroke-width': 8, 'stroke-dasharray': '26,18'
            }));
            // Center magnesium anode cap
            svg.appendChild(svgEl('circle', {
                cx: 0, cy: 0, r: 30,
                fill: '#d97706', stroke: '#fef08a', 'stroke-width': 8
            }));
            const cTxt = svgEl('text', {
                x: 0, y: 82, fill: '#f8fafc', 'font-size': 52, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            cTxt.textContent = `Ø${D} / Ø${Din}`;
            svg.appendChild(cTxt);
            const cSub = svgEl('text', {
                x: 0, y: 138, fill: '#7dd3fc', 'font-size': 42, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            cSub.textContent = '265 L • 3.85 m²';
            svg.appendChild(cSub);

            // Top Width dimension (B = Ø 673 mm)
            svg.appendChild(svgEl('line', { x1: -R, y1: -R - stubLen - 52, x2: R, y2: -R - stubLen - 52, stroke: '#94a3b8', 'stroke-width': 8 }));
            svg.appendChild(svgEl('line', { x1: -R, y1: -R - stubLen - 76, x2: -R, y2: -R - stubLen - 28, stroke: '#94a3b8', 'stroke-width': 8 }));
            svg.appendChild(svgEl('line', { x1: R, y1: -R - stubLen - 76, x2: R, y2: -R - stubLen - 28, stroke: '#94a3b8', 'stroke-width': 8 }));
            const dwTxt = svgEl('text', {
                x: 0, y: -R - stubLen - 64, fill: '#e0f2fe', 'font-size': 54, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            dwTxt.textContent = `B: Ø ${D} mm`;
            svg.appendChild(dwTxt);

            // Left Total Depth dimension (A = 780 mm)
            const yTop = -R - stubLen, yBot = R + 44;
            svg.appendChild(svgEl('line', { x1: -R - 78, y1: yTop, x2: -R - 78, y2: yBot, stroke: '#94a3b8', 'stroke-width': 8 }));
            svg.appendChild(svgEl('line', { x1: -R - 100, y1: yTop, x2: -R - 56, y2: yTop, stroke: '#94a3b8', 'stroke-width': 8 }));
            svg.appendChild(svgEl('line', { x1: -R - 100, y1: yBot, x2: -R - 56, y2: yBot, stroke: '#94a3b8', 'stroke-width': 8 }));
            const ddTxt = svgEl('text', {
                x: -R - 106, y: 12, fill: '#e0f2fe', 'font-size': 52, 'font-weight': 800,
                'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
            });
            ddTxt.textContent = `A:${model.depthMm}`;
            svg.appendChild(ddTxt);

            // Front manhole callout
            const fnTxt = svgEl('text', {
                x: 0, y: R + 128, fill: '#94a3b8', 'font-size': 40, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            fnTxt.textContent = 'FRONT: Manhole Ø120+1½" • Gauge';
            svg.appendChild(fnTxt);
            return svg;
        }

        // NIBE S1157-13 Top View (600 x 620 mm + 5× Ø28 top connections XL1/XL6/XL9/XL7/XL2)
        const W = model.widthMm || 600;
        const D = model.depthMm || 620;
        const padL = 210, padR = 130, padT = 185, padB = 145;
        const svg = svgEl('svg', { viewBox: `${-padL} ${-padT} ${W + padL + padR} ${D + padT + padB}` });

        // Rear wall reference line
        svg.appendChild(svgEl('line', {
            x1: -60, y1: -10, x2: W + 60, y2: -10,
            stroke: '#475569', 'stroke-width': 12, 'stroke-dasharray': '36,22'
        }));
        const wallLbl = svgEl('text', {
            x: W * 0.5, y: -120, fill: '#64748b', 'font-size': 44, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        wallLbl.textContent = 'WALL (BACK)';
        svg.appendChild(wallLbl);

        // Cabinet footprint (600 x 620 mm)
        svg.appendChild(svgEl('rect', {
            x: 0, y: 0, width: W, height: D, rx: 14,
            fill: 'rgba(226, 232, 240, 0.16)', stroke: '#f97316', 'stroke-width': 12
        }));
        // Front facia strip indicator
        svg.appendChild(svgEl('rect', {
            x: 12, y: D - 24, width: W - 24, height: 20, rx: 6,
            fill: '#f8fafc', opacity: '0.85'
        }));
        // Front touchscreen indicator
        svg.appendChild(svgEl('rect', {
            x: W * 0.5 - 100, y: D - 10, width: 200, height: 18, rx: 4,
            fill: '#0ea5e9'
        }));
        // Internal inverter compressor module outline (external DHW tank via XL9)
        svg.appendChild(svgEl('rect', {
            x: 85, y: 245, width: W - 170, height: 270, rx: 18,
            fill: 'rgba(15, 23, 42, 0.38)', stroke: 'rgba(251, 146, 60, 0.42)', 'stroke-width': 8, 'stroke-dasharray': '22,16'
        }));
        const cylTxt = svgEl('text', {
            x: W * 0.5, y: 365, fill: '#fdba74', 'font-size': 42, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        cylTxt.textContent = '2–13 kW R290';
        svg.appendChild(cylTxt);
        const subTxt = svgEl('text', {
            x: W * 0.5, y: 422, fill: '#94a3b8', 'font-size': 34, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        subTxt.textContent = 'EXT. DHW VIA XL9';
        svg.appendChild(subTxt);

        // Exact 5× Ø28 top pipe stubs (XL1, XL6, XL9, XL7, XL2)
        (model.ports || []).forEach(pt => {
            const cx = pt.xFromLeftMm;
            const cy = pt.yFromBackMm;
            const r = Math.max(26, pt.dn * 1.15);
            svg.appendChild(svgEl('circle', {
                cx, cy, r,
                fill: pt.colorHex || '#f97316', stroke: '#ffffff', 'stroke-width': 7
            }));
            const isBackRow = cy < 110;
            const ly = isBackRow ? (cy - r - 12) : (cy + r + 38);
            const lbl = svgEl('text', {
                x: cx, y: ly, fill: '#f8fafc', 'font-size': 34, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            lbl.textContent = pt.id;
            svg.appendChild(lbl);
        });

        // Overall Width dimension line (600 mm)
        svg.appendChild(svgEl('line', { x1: 0, y1: -56, x2: W, y2: -56, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: 0, y1: -78, x2: 0, y2: -34, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: W, y1: -78, x2: W, y2: -34, stroke: '#94a3b8', 'stroke-width': 8 }));
        const wTxt = svgEl('text', {
            x: W * 0.5, y: -68, fill: '#ffedd5', 'font-size': 52, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        wTxt.textContent = `${W} mm`;
        svg.appendChild(wTxt);

        // Overall Depth dimension line (620 mm)
        svg.appendChild(svgEl('line', { x1: -72, y1: 0, x2: -72, y2: D, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -94, y1: 0, x2: -50, y2: 0, stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -94, y1: D, x2: -50, y2: D, stroke: '#94a3b8', 'stroke-width': 8 }));
        const dTxt = svgEl('text', {
            x: -98, y: D * 0.5 + 16, fill: '#ffedd5', 'font-size': 50, 'font-weight': 800,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        dTxt.textContent = `${D}`;
        svg.appendChild(dTxt);

        const fNote = svgEl('text', {
            x: W * 0.5, y: D + 92, fill: '#94a3b8', 'font-size': 38, 'font-weight': 600,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        fNote.textContent = 'XL1/XL9/XL2 @ 85 mm • XL6/XL7 Brine @ 140 mm';
        svg.appendChild(fNote);
        return svg;
    }

    function buildHeatPumpFrontBlueprintSvg(model) {
        if (model.kind === 'buffer_tank') {
            // NIBE UKV 100 (088207) Front Elevation showing wall-mounted Ø450 × H1012 (body D=962), Top XL8/XL1 & Bottom XL9/XL2 G 1" ports
            const D = model.diameterMm || 450;
            const bodyH = model.bodyHeightMm || 962;
            const totalH = model.heightMm || 1012;
            const stubH = Math.round((totalH - bodyH) * 0.5); // 25 mm top + 25 mm bottom
            const padL = 225, padR = 165, padT = 130, padB = 140;
            const svg = svgEl('svg', { viewBox: `${-padL} ${-padT} ${D + padL + padR} ${totalH + padT + padB}` });

            // Dashed wall mounting bracket guides behind cylinder (B = 260 mm vertical bracket span)
            svg.appendChild(svgEl('rect', {
                x: -36, y: totalH * 0.5 - 150, width: D + 72, height: 34, rx: 6,
                fill: 'rgba(100, 116, 139, 0.35)', stroke: '#64748b', 'stroke-width': 6, 'stroke-dasharray': '18,12'
            }));
            svg.appendChild(svgEl('rect', {
                x: -36, y: totalH * 0.5 + 116, width: D + 72, height: 34, rx: 6,
                fill: 'rgba(100, 116, 139, 0.35)', stroke: '#64748b', 'stroke-width': 6, 'stroke-dasharray': '18,12'
            }));

            // Top G 1" ports (XL8 left, XL1 right) & Bottom G 1" ports (XL9 left, XL2 right)
            (model.ports || []).forEach(pt => {
                const isTop = pt.position === 'top';
                const px = D * 0.5 + (pt.xOffsetMm || 0);
                const py = isTop ? 0 : (totalH - stubH - 8);
                svg.appendChild(svgEl('rect', {
                    x: px - 16, y: py, width: 32, height: stubH + 8, rx: 4,
                    fill: pt.colorHex, stroke: '#ffffff', 'stroke-width': 4
                }));
                const lbl = svgEl('text', {
                    x: px, y: isTop ? -22 : (totalH + 46), fill: '#f8fafc', 'font-size': 36, 'font-weight': 800,
                    'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
                });
                lbl.textContent = pt.id;
                svg.appendChild(lbl);
            });

            // Upper & lower dark-anthracite end caps + satin pearl-white metal body + emerald accent collar
            svg.appendChild(svgEl('rect', { x: -3, y: stubH, width: D + 6, height: 38, rx: 8, fill: '#334155', stroke: '#64748b', 'stroke-width': 6 }));
            svg.appendChild(svgEl('rect', { x: 0, y: stubH + 34, width: D, height: bodyH - 68, rx: 6, fill: '#e2e8f0', stroke: '#10b981', 'stroke-width': 10 }));
            svg.appendChild(svgEl('rect', { x: -2, y: stubH + 102, width: D + 4, height: 38, fill: '#10b981', stroke: '#6ee7b7', 'stroke-width': 4 }));
            svg.appendChild(svgEl('rect', { x: -3, y: stubH + bodyH - 38, width: D + 6, height: 38, rx: 8, fill: '#334155', stroke: '#64748b', 'stroke-width': 6 }));

            // NIBE emblem + model label + sensor pocket
            svg.appendChild(svgEl('rect', { x: D * 0.5 - 38, y: stubH + 205, width: 76, height: 26, rx: 5, fill: '#ea580c' }));
            const nbTxt = svgEl('text', {
                x: D * 0.5, y: stubH + 225, fill: '#ffffff', 'font-size': 21, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'Outfit, sans-serif'
            });
            nbTxt.textContent = 'NIBE';
            svg.appendChild(nbTxt);

            const modTxt = svgEl('text', {
                x: D * 0.5, y: stubH + 465, fill: '#0f172a', 'font-size': 48, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            modTxt.textContent = 'UKV 100';
            svg.appendChild(modTxt);
            const subTxt = svgEl('text', {
                x: D * 0.5, y: stubH + 520, fill: '#334155', 'font-size': 32, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            subTxt.textContent = '088207 • 98 L';
            svg.appendChild(subTxt);

            // Submersible Ø9.5 sensor pocket on front lower section
            svg.appendChild(svgEl('circle', { cx: D * 0.5, cy: stubH + 665, r: 16, fill: '#eab308', stroke: '#0f172a', 'stroke-width': 5 }));

            // Left Total Height E = 1,012 mm dimension
            svg.appendChild(svgEl('line', { x1: -76, y1: 0, x2: -76, y2: totalH, stroke: '#94a3b8', 'stroke-width': 7 }));
            svg.appendChild(svgEl('line', { x1: -96, y1: 0, x2: -56, y2: 0, stroke: '#94a3b8', 'stroke-width': 7 }));
            svg.appendChild(svgEl('line', { x1: -96, y1: totalH, x2: -56, y2: totalH, stroke: '#94a3b8', 'stroke-width': 7 }));
            const hTxt = svgEl('text', {
                x: -100, y: totalH * 0.5 + 14, fill: '#d1fae5', 'font-size': 44, 'font-weight': 800,
                'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
            });
            hTxt.textContent = `E:${totalH}`;
            svg.appendChild(hTxt);

            // Right Body Height D = 962 mm dimension
            svg.appendChild(svgEl('line', { x1: D + 58, y1: stubH, x2: D + 58, y2: stubH + bodyH, stroke: '#6ee7b7', 'stroke-width': 6 }));
            const dTxt = svgEl('text', {
                x: D + 72, y: totalH * 0.5 + 14, fill: '#6ee7b7', 'font-size': 36, 'font-weight': 700,
                'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace'
            });
            dTxt.textContent = `D:${bodyH}`;
            svg.appendChild(dTxt);

            const bTxt = svgEl('text', {
                x: D * 0.5, y: totalH + 108, fill: '#6ee7b7', 'font-size': 38, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            bTxt.textContent = `WALL-MOUNT • Ø${D} × ${totalH} mm`;
            svg.appendChild(bTxt);
            return svg;
        }
        if (model.kind === 'storage_tank') {
            // BA-ST 9030-1FEDC Side Elevation showing Rear Ports I/H/E/D/C + Sensor Pockets G/F (left), Large 3.85 m² Spiral Coil, and Front B/A (right)
            const D = model.diameterMm || 673;
            const H = model.heightMm || 1655;
            const feetH = model.feetHeightMm || 21;
            const Htot = model.totalHeightMm || 1685;
            const padL = 335, padR = 275, padT = 140, padB = 145;
            const svg = svgEl('svg', { viewBox: `${-padL} ${-padT} ${D + padL + padR} ${Htot + padT + padB}` });
            const yOfZ = z => Htot - z;

            // Floor line (Z = 0)
            svg.appendChild(svgEl('line', {
                x1: -245, y1: yOfZ(0), x2: D + 210, y2: yOfZ(0),
                stroke: '#475569', 'stroke-width': 10
            }));

            // Leveling feet (0..21 mm)
            [95, D * 0.5, D - 95].forEach(fx => {
                svg.appendChild(svgEl('rect', {
                    x: fx - 24, y: yOfZ(feetH), width: 48, height: feetH, rx: 4,
                    fill: '#334155', stroke: '#64748b', 'stroke-width': 6
                }));
            });
            // Lower dark trim ring (21..82)
            svg.appendChild(svgEl('rect', {
                x: -4, y: yOfZ(82), width: D + 8, height: 82 - feetH, rx: 6,
                fill: '#334155', stroke: '#64748b', 'stroke-width': 7
            }));
            // Main insulated silver-grey cylinder body (82..1585)
            svg.appendChild(svgEl('rect', {
                x: 0, y: yOfZ(H - 70), width: D, height: (H - 70) - 82, rx: 8,
                fill: 'rgba(148, 163, 184, 0.34)', stroke: '#38bdf8', 'stroke-width': 12
            }));
            // Internal continuous large 3.85 m² heat-pump spiral coil (spanning H=255 mm -> D=1,205 mm!)
            for (let zc = 265; zc <= 1190; zc += 66) {
                svg.appendChild(svgEl('line', {
                    x1: 70, y1: yOfZ(zc), x2: D - 70, y2: yOfZ(zc + 26),
                    stroke: '#fb923c', 'stroke-width': 14, 'stroke-linecap': 'round', opacity: '0.52'
                }));
            }
            // Slate-blue upper collar band (1435..1495)
            svg.appendChild(svgEl('rect', {
                x: -3, y: yOfZ(1495), width: D + 6, height: 60,
                fill: '#0284c7', stroke: '#7dd3fc', 'stroke-width': 6
            }));
            // Beveled dark top dome (1585..1655)
            svg.appendChild(svgEl('polygon', {
                points: `-4,${yOfZ(H - 70)} ${D + 4},${yOfZ(H - 70)} ${D - 50},${yOfZ(H)} 50,${yOfZ(H)}`,
                fill: '#334155', stroke: '#94a3b8', 'stroke-width': 8
            }));
            // Brass anode cap (1652..1685)
            svg.appendChild(svgEl('rect', {
                x: D * 0.5 - 24, y: yOfZ(Htot), width: 48, height: 34, rx: 4,
                fill: '#d97706', stroke: '#fef08a', 'stroke-width': 6
            }));

            // Rear 5 Hydraulic Ports (I, H, E, D, C) on LEFT side at exact DTR Z heights
            (model.ports || []).forEach(pt => {
                const py = yOfZ(pt.zMm);
                svg.appendChild(svgEl('rect', {
                    x: -72, y: py - 16, width: 78, height: 32, rx: 4,
                    fill: pt.colorHex, stroke: '#ffffff', 'stroke-width': 5
                }));
                const t = svgEl('text', {
                    x: -88, y: py + 15, fill: '#f8fafc', 'font-size': 44, 'font-weight': 800,
                    'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
                });
                t.textContent = `${pt.id} ${pt.zMm}`;
                svg.appendChild(t);
            });

            // Rear 2 Temp. Sensor Pockets (G @ 507, F @ 905) on LEFT side
            (model.sensorPockets || []).forEach(sp => {
                const py = yOfZ(sp.zMm);
                svg.appendChild(svgEl('rect', {
                    x: -44, y: py - 12, width: 50, height: 24, rx: 4,
                    fill: '#eab308', stroke: '#fef08a', 'stroke-width': 4
                }));
                const t = svgEl('text', {
                    x: -60, y: py + 14, fill: '#fde047', 'font-size': 40, 'font-weight': 700,
                    'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
                });
                t.textContent = `${sp.id} ${sp.zMm}`;
                svg.appendChild(t);
            });

            // Front Features B (Inspection Opening Ø120 + G 1½" Heater Sleeve @ 315) & A (Thermometer @ 1,325) on RIGHT side
            const ff = model.frontFeatures || { manholeZMm: 315, thermometerZMm: 1325 };
            [
                [ff.manholeZMm, 180, '#1e293b', '#94a3b8', 'B 315'],
                [ff.thermometerZMm, 72, '#0f172a', '#f8fafc', 'A 1325']
            ].forEach(([zm, hPx, fill, stroke, lbl]) => {
                const py = yOfZ(zm);
                svg.appendChild(svgEl('rect', {
                    x: D - 6, y: py - hPx * 0.5, width: 48, height: hPx, rx: 8,
                    fill, stroke, 'stroke-width': 7
                }));
                if (zm === ff.manholeZMm) {
                    svg.appendChild(svgEl('rect', {
                        x: D + 32, y: py - 24, width: 20, height: 48, rx: 4,
                        fill: '#d97706', stroke: '#fde68a', 'stroke-width': 5
                    }));
                }
                const t = svgEl('text', {
                    x: D + 64, y: py + 15, fill: '#cbd5e1', 'font-size': 44, 'font-weight': 700,
                    'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace'
                });
                t.textContent = lbl;
                svg.appendChild(t);
            });

            const bTxt = svgEl('text', {
                x: D * 0.5, y: Htot + 102, fill: '#7dd3fc', 'font-size': 46, 'font-weight': 700,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            bTxt.textContent = `H: ${H} mm • Ø ${D} mm • 165 kg`;
            svg.appendChild(bTxt);
            return svg;
        }

        // NIBE S1157-13 Front Elevation (600 x 1,500 mm + 83 mm stubs + 1,670 mm min ceiling)
        const W = model.widthMm || 600;
        const H = model.heightMm || 1500;
        const Htot = model.totalHeightMm || 1583;
        const Hceil = model.minCeilingMm || 1670;
        const padL = 250, padR = 130, padT = 160, padB = 150;
        const svg = svgEl('svg', { viewBox: `${-padL} ${-padT} ${W + padL + padR} ${Hceil + padT + padB}` });
        const yOfZ = z => Hceil - z;

        // Min ceiling dashed clearance line (1,670 mm)
        svg.appendChild(svgEl('line', {
            x1: -110, y1: yOfZ(Hceil), x2: W + 80, y2: yOfZ(Hceil),
            stroke: '#fb923c', 'stroke-width': 8, 'stroke-dasharray': '28,18'
        }));
        const cLbl = svgEl('text', {
            x: W * 0.5, y: yOfZ(Hceil) - 24, fill: '#fdba74', 'font-size': 44, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        cLbl.textContent = `MIN CEILING ${Hceil} mm`;
        svg.appendChild(cLbl);

        // Floor line (Z = 0)
        svg.appendChild(svgEl('line', {
            x1: -120, y1: yOfZ(0), x2: W + 80, y2: yOfZ(0),
            stroke: '#475569', 'stroke-width': 10
        }));

        // 5 top pipe stubs XL1/XL6/XL9/XL7/XL2 rising from 1,500 -> 1,583 mm
        (model.ports || []).forEach(pt => {
            svg.appendChild(svgEl('rect', {
                x: pt.xFromLeftMm - Math.max(12, pt.dn * 0.55),
                y: yOfZ(Htot),
                width: Math.max(24, pt.dn * 1.1),
                height: Htot - H + 8,
                rx: 4,
                fill: pt.colorHex, stroke: '#ffffff', 'stroke-width': 4
            }));
        });

        // Leveling feet (0..26) + plinth (26..96)
        svg.appendChild(svgEl('rect', { x: 40, y: yOfZ(26), width: 46, height: 26, fill: '#334155' }));
        svg.appendChild(svgEl('rect', { x: W - 86, y: yOfZ(26), width: 46, height: 26, fill: '#334155' }));
        svg.appendChild(svgEl('rect', { x: 10, y: yOfZ(96), width: W - 20, height: 70, fill: '#1e293b', stroke: '#475569', 'stroke-width': 6 }));

        // Lower brushed silver-grey door (100..825) + reveal (825..840) + Upper pearl-white panel (840..1490)
        svg.appendChild(svgEl('rect', { x: 0, y: yOfZ(825), width: W, height: 725, rx: 6, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 10 }));
        svg.appendChild(svgEl('rect', { x: 2, y: yOfZ(840), width: W - 4, height: 15, fill: '#0f172a' }));
        svg.appendChild(svgEl('rect', { x: 0, y: yOfZ(H - 10), width: W, height: (H - 10) - 840, rx: 6, fill: '#f8fafc', stroke: '#94a3b8', 'stroke-width': 10 }));
        // Anthracite top deck trim
        svg.appendChild(svgEl('rect', { x: 6, y: yOfZ(H), width: W - 12, height: 14, fill: '#334155' }));

        // NIBE badge + Black glass bezel + glowing sky-blue touchscreen + emerald LED bar
        svg.appendChild(svgEl('rect', { x: W * 0.5 - 42, y: yOfZ(1395), width: 84, height: 30, rx: 5, fill: '#ea580c' }));
        const nbTxt = svgEl('text', {
            x: W * 0.5, y: yOfZ(1372), fill: '#ffffff', 'font-size': 24, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'Outfit, sans-serif'
        });
        nbTxt.textContent = 'NIBE';
        svg.appendChild(nbTxt);

        svg.appendChild(svgEl('rect', { x: W * 0.5 - 122, y: yOfZ(1285), width: 244, height: 165, rx: 14, fill: '#0f172a', stroke: '#475569', 'stroke-width': 8 }));
        svg.appendChild(svgEl('rect', { x: W * 0.5 - 98, y: yOfZ(1260), width: 196, height: 108, rx: 8, fill: '#0ea5e9', stroke: '#7dd3fc', 'stroke-width': 5 }));
        svg.appendChild(svgEl('rect', { x: W * 0.5 - 70, y: yOfZ(1140), width: 140, height: 12, rx: 6, fill: '#10b981' }));
        const scTxt = svgEl('text', {
            x: W * 0.5, y: yOfZ(1194), fill: '#ffffff', 'font-size': 33, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        scTxt.textContent = 'S1157-13';
        svg.appendChild(scTxt);

        // Left Height Dimension (1,500 mm)
        svg.appendChild(svgEl('line', { x1: -76, y1: yOfZ(H), x2: -76, y2: yOfZ(0), stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -98, y1: yOfZ(H), x2: -54, y2: yOfZ(H), stroke: '#94a3b8', 'stroke-width': 8 }));
        svg.appendChild(svgEl('line', { x1: -98, y1: yOfZ(0), x2: -54, y2: yOfZ(0), stroke: '#94a3b8', 'stroke-width': 8 }));
        const hTxt = svgEl('text', {
            x: -102, y: yOfZ(H * 0.5) + 18, fill: '#ffedd5', 'font-size': 56, 'font-weight': 800,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        hTxt.textContent = `${H}`;
        svg.appendChild(hTxt);

        const bTxt = svgEl('text', {
            x: W * 0.5, y: Hceil + 102, fill: '#fdba74', 'font-size': 46, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        bTxt.textContent = `H: ${H} mm (w/ pipes ${Htot} mm)`;
        svg.appendChild(bTxt);
        return svg;
    }

    function buildWaterSoftenerTopBlueprintSvg(model) {
        const W = model.widthMm || 355;
        const D = model.depthMm || 510;
        const bypassD = model.bypassDepthMm || 100;
        const padL = 175, padR = 175, padT = 185, padB = 135;
        const svg = svgEl('svg', {
            viewBox: `${-padL} ${-padT - bypassD} ${W + padL + padR} ${D + bypassD + padT + padB}`,
            preserveAspectRatio: 'xMidYMid meet'
        });

        // Wall line directly behind rear bypass ports
        svg.appendChild(svgEl('line', {
            x1: -120, y1: -bypassD - 10, x2: W + 120, y2: -bypassD - 10,
            stroke: '#475569', 'stroke-width': 10, 'stroke-dasharray': '22,14'
        }));
        const wLbl = svgEl('text', {
            x: W * 0.5, y: -bypassD - 28, fill: '#94a3b8', 'font-size': 36, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        wLbl.textContent = 'WALL (REAR 1" SDV BYPASS)';
        svg.appendChild(wLbl);

        // Rear 1" SDV Bypass Valve block
        svg.appendChild(svgEl('rect', {
            x: W * 0.5 - 82, y: -68, width: 164, height: 72, rx: 6,
            fill: '#1e293b', stroke: '#94a3b8', 'stroke-width': 7
        }));
        // Red bypass shuttle handle
        svg.appendChild(svgEl('rect', {
            x: W * 0.5 + 82, y: -50, width: 24, height: 28, rx: 4,
            fill: '#ef4444', stroke: '#fca5a5', 'stroke-width': 4
        }));

        // All 4 rear ports (IN, OUT, DRAIN, OVFL)
        (model.ports || []).forEach(pt => {
            const px = W * 0.5 + (pt.xOffsetMm || 0);
            const reach = pt.reachMm || bypassD;
            const pw = (pt.id === 'IN' || pt.id === 'OUT') ? 26 : 18;
            svg.appendChild(svgEl('rect', {
                x: px - pw * 0.5, y: -reach, width: pw, height: reach + 6, rx: 4,
                fill: pt.colorHex, stroke: '#ffffff', 'stroke-width': 4
            }));
            const lblY = (pt.id === 'IN' || pt.id === 'OUT') ? -reach - 16 : -reach - 50;
            const t = svgEl('text', {
                x: px, y: lblY, fill: pt.colorHex, 'font-size': 34, 'font-weight': 800,
                'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            t.textContent = pt.id;
            svg.appendChild(t);
        });

        // 95 mm IN <-> OUT spacing callout
        const inX = W * 0.5 - 47.5, outX = W * 0.5 + 47.5;
        svg.appendChild(svgEl('line', { x1: inX, y1: -bypassD + 14, x2: outX, y2: -bypassD + 14, stroke: '#fde047', 'stroke-width': 5 }));
        const spTxt = svgEl('text', {
            x: W * 0.5, y: -bypassD - 70, fill: '#fde047', 'font-size': 34, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        spTxt.textContent = `IN↔OUT: ${model.portSpacingMm || 95} mm`;
        svg.appendChild(spTxt);

        // Main pearl-grey cabinet outline (355 x 510 mm)
        svg.appendChild(svgEl('rect', {
            x: 0, y: 0, width: W, height: D, rx: 14,
            fill: 'rgba(203, 213, 225, 0.20)', stroke: '#38bdf8', 'stroke-width': 10
        }));
        // Rear obsidian-black ABS control hood (top half)
        svg.appendChild(svgEl('rect', {
            x: 6, y: 6, width: W - 12, height: Math.round(D * 0.54), rx: 10,
            fill: '#0f172a', stroke: '#475569', 'stroke-width': 7
        }));
        // Backlit LCD display + Wi-Fi indicator
        svg.appendChild(svgEl('rect', {
            x: W * 0.5 - 86, y: Math.round(D * 0.34), width: 138, height: 52, rx: 8,
            fill: '#0ea5e9', stroke: '#7dd3fc', 'stroke-width': 5
        }));
        svg.appendChild(svgEl('circle', {
            cx: W * 0.5 + 78, cy: Math.round(D * 0.34) + 26, r: 12,
            fill: '#10b981', stroke: '#a7f3d0', 'stroke-width': 4
        }));
        // Front sloped black soft-closing salt lid
        svg.appendChild(svgEl('rect', {
            x: 8, y: Math.round(D * 0.56), width: W - 16, height: Math.round(D * 0.42), rx: 10,
            fill: '#1e293b', stroke: '#64748b', 'stroke-width': 6
        }));
        const lidTxt = svgEl('text', {
            x: W * 0.5, y: Math.round(D * 0.78), fill: '#cbd5e1', 'font-size': 34, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        lidTxt.textContent = '110 kg SALT LID';
        svg.appendChild(lidTxt);

        // Right Depth Dimension (510 mm cabinet + 100 mm bypass = 610 mm)
        svg.appendChild(svgEl('line', { x1: W + 48, y1: 0, x2: W + 48, y2: D, stroke: '#94a3b8', 'stroke-width': 6 }));
        svg.appendChild(svgEl('line', { x1: W + 32, y1: 0, x2: W + 64, y2: 0, stroke: '#94a3b8', 'stroke-width': 6 }));
        svg.appendChild(svgEl('line', { x1: W + 32, y1: D, x2: W + 64, y2: D, stroke: '#94a3b8', 'stroke-width': 6 }));
        const dTxt = svgEl('text', {
            x: W + 72, y: D * 0.5 + 14, fill: '#bae6fd', 'font-size': 42, 'font-weight': 800,
            'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace'
        });
        dTxt.textContent = `${D}`;
        svg.appendChild(dTxt);

        // Bottom Width Dimension (355 mm)
        svg.appendChild(svgEl('line', { x1: 0, y1: D + 44, x2: W, y2: D + 44, stroke: '#94a3b8', 'stroke-width': 6 }));
        svg.appendChild(svgEl('line', { x1: 0, y1: D + 28, x2: 0, y2: D + 60, stroke: '#94a3b8', 'stroke-width': 6 }));
        svg.appendChild(svgEl('line', { x1: W, y1: D + 28, x2: W, y2: D + 60, stroke: '#94a3b8', 'stroke-width': 6 }));
        const bTxt = svgEl('text', {
            x: W * 0.5, y: D + 104, fill: '#67e8f9', 'font-size': 42, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        bTxt.textContent = `W: ${W} × D: ${D} (${D + bypassD} w/ bypass)`;
        svg.appendChild(bTxt);
        return svg;
    }

    function buildWaterSoftenerSideBlueprintSvg(model) {
        const D = model.depthMm || 510;
        const bypassD = model.bypassDepthMm || 100;
        const H = model.heightMm || 1140;
        const saltH = model.saltTankHeightMm || 870;
        const padL = 290, padR = 200, padT = 100, padB = 140;
        const yOfZ = z => H - z;
        const svg = svgEl('svg', {
            viewBox: `${-padL} ${-padT} ${D + padL + padR} ${H + padT + padB}`,
            preserveAspectRatio: 'xMidYMid meet'
        });

        // Finished floor line Z = 0 mm
        svg.appendChild(svgEl('line', { x1: -240, y1: yOfZ(0), x2: D + 160, y2: yOfZ(0), stroke: '#64748b', 'stroke-width': 10 }));

        // Base plinth (0..42)
        svg.appendChild(svgEl('rect', {
            x: 8, y: yOfZ(42), width: D - 16, height: 42, rx: 4,
            fill: '#1e293b', stroke: '#475569', 'stroke-width': 6
        }));
        // Main satin pearl-grey cabinet body (42..870 full depth + 870..1015 rear neck)
        svg.appendChild(svgEl('rect', {
            x: 0, y: yOfZ(saltH), width: D, height: saltH - 42, rx: 8,
            fill: 'rgba(203, 213, 225, 0.28)', stroke: '#38bdf8', 'stroke-width': 10
        }));
        svg.appendChild(svgEl('rect', {
            x: 0, y: yOfZ(1015), width: Math.round(D * 0.52), height: 1015 - saltH, rx: 6,
            fill: 'rgba(203, 213, 225, 0.24)', stroke: '#64748b', 'stroke-width': 8
        }));
        // Sloped obsidian-black soft-closing ABS front salt lid (870..985)
        svg.appendChild(svgEl('polygon', {
            points: `${Math.round(D * 0.52)},${yOfZ(990)} ${D + 4},${yOfZ(saltH)} ${D + 4},${yOfZ(saltH - 16)} ${Math.round(D * 0.52)},${yOfZ(saltH - 16)}`,
            fill: '#0f172a', stroke: '#64748b', 'stroke-width': 7
        }));
        // Top obsidian-black ABS control hood (1015..1140)
        svg.appendChild(svgEl('rect', {
            x: 2, y: yOfZ(H), width: Math.round(D * 0.56), height: H - 1015, rx: 10,
            fill: '#0f172a', stroke: '#38bdf8', 'stroke-width': 8
        }));
        // Glowing LCD strip on front of control hood
        svg.appendChild(svgEl('rect', {
            x: Math.round(D * 0.54), y: yOfZ(1108), width: 16, height: 54, rx: 4,
            fill: '#0ea5e9', stroke: '#7dd3fc', 'stroke-width': 4
        }));
        // Internal monospheric resin tank silhouette (dashed reference)
        svg.appendChild(svgEl('rect', {
            x: 42, y: yOfZ(940), width: 185, height: 830, rx: 64,
            fill: 'rgba(6, 182, 212, 0.14)', stroke: '#22d3ee', 'stroke-width': 7, 'stroke-dasharray': '22,14'
        }));
        const resTxt = svgEl('text', {
            x: 134, y: yOfZ(480), fill: '#67e8f9', 'font-size': 38, 'font-weight': 800,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        resTxt.textContent = '17.6 L';
        svg.appendChild(resTxt);
        const resTxt2 = svgEl('text', {
            x: 134, y: yOfZ(425), fill: '#bae6fd', 'font-size': 32, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        resTxt2.textContent = 'RESIN';
        svg.appendChild(resTxt2);

        // Rear 1" SDV Bypass + Drain + Gravity Overflow ports on LEFT (-X) side
        svg.appendChild(svgEl('rect', {
            x: -bypassD, y: yOfZ(998), width: bypassD + 4, height: 56, rx: 6,
            fill: '#1e293b', stroke: '#38bdf8', 'stroke-width': 6
        }));
        svg.appendChild(svgEl('circle', {
            cx: -bypassD + 16, cy: yOfZ(970), r: 16,
            fill: '#06b6d4', stroke: '#ffffff', 'stroke-width': 4
        }));
        const pInOut = svgEl('text', {
            x: -bypassD - 18, y: yOfZ(970) + 12, fill: '#7dd3fc', 'font-size': 38, 'font-weight': 800,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        pInOut.textContent = '1" 970';
        svg.appendChild(pInOut);

        // Regeneration Drain elbow @ 935
        svg.appendChild(svgEl('rect', {
            x: -65, y: yOfZ(944), width: 68, height: 20, rx: 4,
            fill: '#ea580c', stroke: '#fed7aa', 'stroke-width': 4
        }));
        const pDr = svgEl('text', {
            x: -82, y: yOfZ(905), fill: '#fdba74', 'font-size': 34, 'font-weight': 700,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        pDr.textContent = 'DRAIN 935';
        svg.appendChild(pDr);

        // Gravity Safety Overflow elbow @ 660
        svg.appendChild(svgEl('rect', {
            x: -55, y: yOfZ(670), width: 58, height: 20, rx: 4,
            fill: '#f59e0b', stroke: '#fef08a', 'stroke-width': 4
        }));
        const pOv = svgEl('text', {
            x: -72, y: yOfZ(650), fill: '#fde047', 'font-size': 34, 'font-weight': 700,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        pOv.textContent = 'OVFL 660';
        svg.appendChild(pOv);

        // Right Height Dimensions (Total 1,140 mm & Salt Rim 870 mm)
        svg.appendChild(svgEl('line', { x1: D + 54, y1: yOfZ(H), x2: D + 54, y2: yOfZ(0), stroke: '#94a3b8', 'stroke-width': 7 }));
        svg.appendChild(svgEl('line', { x1: D + 36, y1: yOfZ(H), x2: D + 72, y2: yOfZ(H), stroke: '#94a3b8', 'stroke-width': 7 }));
        svg.appendChild(svgEl('line', { x1: D + 36, y1: yOfZ(0), x2: D + 72, y2: yOfZ(0), stroke: '#94a3b8', 'stroke-width': 7 }));
        const hTxt = svgEl('text', {
            x: D + 78, y: yOfZ(H * 0.5) + 14, fill: '#67e8f9', 'font-size': 44, 'font-weight': 800,
            'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace'
        });
        hTxt.textContent = `${H}`;
        svg.appendChild(hTxt);

        // Front salt tank height mark (870 mm)
        svg.appendChild(svgEl('line', { x1: D + 8, y1: yOfZ(saltH), x2: D + 44, y2: yOfZ(saltH), stroke: '#fde047', 'stroke-width': 5 }));
        const sTxt = svgEl('text', {
            x: D + 78, y: yOfZ(saltH) + 12, fill: '#fde047', 'font-size': 36, 'font-weight': 700,
            'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace'
        });
        sTxt.textContent = `Salt ${saltH}`;
        svg.appendChild(sTxt);

        const bTxt = svgEl('text', {
            x: D * 0.5, y: H + 96, fill: '#67e8f9', 'font-size': 42, 'font-weight': 700,
            'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
        });
        bTxt.textContent = `H: ${H} mm • Ports @ 970 mm`;
        svg.appendChild(bTxt);
        return svg;
    }

    global.PlumbingBlueprints = {
        createEl,
        svgEl,
        buildFittingThumbnailSvg,
        buildRecuperatorTopBlueprintSvg,
        buildRecuperatorFrontBlueprintSvg,
        buildHeatPumpTopBlueprintSvg,
        buildHeatPumpFrontBlueprintSvg,
        buildWaterSoftenerTopBlueprintSvg,
        buildWaterSoftenerSideBlueprintSvg
    };
})(typeof window !== 'undefined' ? window : globalThis);
