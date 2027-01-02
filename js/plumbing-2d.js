(function (global) {
    'use strict';

    const DuctBuilder = global.DuctBuilder || null;

    function create(deps) {
        const {
            catalog,
            ALL_WALLS,
            state,
            isTradeVisible,
            isTradeGhosted,
            getActiveFittingOpts,
            getEffectiveFittingPrimaryDn,
            nextUid,
            showToast,
            getActiveScope,
            createEl,
            svgEl,
            getUnattachedStartZMm,
            getEffectiveSecondaryDn,
            getOrCreateTargetPipeId,
            appendSegmentToPipe,
            ensureWallsVisibleForZ,
            buildActiveDuctProps,
            selectSegment,
            selectFitting,
            startRouteFromFittingPort,
            gl,
            wallOverlapsScope,
            render3D,
            setToolMode
        } = deps;
        let compiledPipes = [];

    // =================================================================
    // 2. ROOM SCOPE, 2D MIRROR (WEST-ON-LEFT) & CAMERA FRAMING
    // =================================================================
    // Canonical world X grows East (0) -> West (20,705 mm).
    // Match floor_plan.html & 3D North-facing view: West on Left, East on Right, North at Top.
    const SVG_X_MIRROR = 20420;
    function toSvgX(worldX) {
        return SVG_X_MIRROR - worldX;
    }
    function fromSvgX(svgX) {
        return SVG_X_MIRROR - svgX;
    }

    function isElevationView() {
        return state.view2DMode === 'front_xz' || state.view2DMode === 'side_yz';
    }

    function getElevDepthCoord() {
        return state.view2DMode === 'front_xz' ? state.elevCutY : state.elevCutX;
    }

    function setElevDepthCoord(mm, skipRender) {
        const sc = getActiveScope();
        const isFront = (state.view2DMode === 'front_xz');
        const lo = isFront ? sc.yMin : sc.xMin;
        const hi = isFront ? sc.yMax : sc.xMax;
        const clamped = Math.round(Math.max(lo - 200, Math.min(hi + 200, Number(mm) || 0)));
        if (isFront) state.elevCutY = clamped;
        else state.elevCutX = clamped;
        syncView2DSubbarUI();
        if (!skipRender) {
            render2DPlan();
            render3D();
        }
    }

    function worldToElevUV(x, y, z) {
        if (state.view2DMode === 'front_xz') {
            return [state.elevFlip ? x : toSvgX(x), -z];
        }
        return [state.elevFlip ? -y : y, -z];
    }

    function worldToElevDepth(x, y) {
        return state.view2DMode === 'front_xz' ? y : x;
    }

    function elevUVToWorld(u, v, depthOpt) {
        const d = (depthOpt !== undefined && depthOpt !== null) ? depthOpt : getElevDepthCoord();
        const z = -v;
        if (state.view2DMode === 'front_xz') {
            const x = state.elevFlip ? u : fromSvgX(u);
            return [x, d, z];
        }
        const y = state.elevFlip ? -u : u;
        return [d, y, z];
    }

    function getCeilingPlaneZ(floorOpt) {
        const fl = floorOpt || getActivePlanFloor();
        const halfH = (state.activeTrade === 'recuperation' && state.activeProfile !== 'round')
            ? (state.activeHeightMm * 0.5)
            : (state.activeDiameterMm * 0.5 + (state.activeTrade === 'water' ? (Number(state.activeLaggingMm) || 0) : 0));
        const iso = (state.activeTrade === 'recuperation' && state.activeInsulated) ? 22 : 0;
        const ceilTop = (fl === 'ground') ? PipeStore.CONCRETE_Z_BOT : PipeStore.UPPER_CEILING_Z;
        return Math.round(ceilTop - halfH - iso - 45);
    }

    function getWorkingPlanesForFloor(floorOpt) {
        const fl = floorOpt || getActivePlanFloor();
        const ceilZ = getCeilingPlaneZ(fl);
        const halfH = (state.activeTrade === 'recuperation' && state.activeProfile !== 'round')
            ? (state.activeHeightMm * 0.5)
            : (state.activeDiameterMm * 0.5 + (state.activeTrade === 'water' ? (Number(state.activeLaggingMm) || 0) : 0));
        if (state.activeSystem === 'sewage') {
            if (fl === 'ground') {
                const zInsul = PipeStore.getDefaultSewageHorizontalZ('ground', state.activeDiameterMm, state.routeSlopeDir);
                const zConc = Math.round(PipeStore.LOWER_CONCRETE_Z_TOP + halfH);
                const zScreed = (state.toolMode === 'elbow' && state.activeFittingType === 'elbow_88_floor')
                    ? PipeStore.LOWER_SCREED_Z_TOP
                    : PipeStore.getMaxSewageHorizontalCenterZ('ground', state.activeDiameterMm);
                return [
                    { id: 'insul', label: `🟨 Insul (${(zInsul / 1000).toFixed(2)}m)`, z: zInsul, hint: `Inside 13 cm Lower Insulation (-0.22..-0.09 m, Z=${zInsul} mm)` },
                    { id: 'floor', label: '⬜ Concrete', z: zConc, hint: `On Lower Concrete (-0.22 m, centerline Z=${zConc} mm)` },
                    { id: 'jastrych', label: state.toolMode === 'elbow' ? '🟧 Screed Top (-0.02m)' : `🟧 Screed Max (${zScreed})`, z: zScreed, hint: 'Lower Screed ceiling limit (max -0.02 m)' },
                    { id: 'ceiling', label: `⬆ Under Slab (+${(ceilZ / 1000).toFixed(2)}m)`, z: ceilZ, hint: `Collector under +2.96 m slab (Z=${ceilZ} mm)` }
                ];
            }
            if (fl === 'basement') {
                const zBase = PipeStore.getDefaultSewageHorizontalZ('basement', state.activeDiameterMm, state.routeSlopeDir);
                return [
                    { id: 'floor', label: '⬇ Floor', z: zBase, hint: `Basement floor (Z=${zBase} mm)` },
                    { id: 'ceiling', label: '⬆ Under Slab', z: -480, hint: 'Under ground concrete slab (-0.48 m)' }
                ];
            }
            const zInsul = PipeStore.getDefaultSewageHorizontalZ('first', state.activeDiameterMm, state.routeSlopeDir);
            const zScreed = (state.toolMode === 'elbow' && state.activeFittingType === 'elbow_88_floor')
                ? PipeStore.SCREED_Z_TOP
                : PipeStore.getMaxSewageHorizontalCenterZ('first', state.activeDiameterMm);
            const zUnder = Math.round(PipeStore.CONCRETE_Z_BOT - halfH - 20);
            return [
                { id: 'insul', label: `🟨 Insul (+${(zInsul / 1000).toFixed(2)}m)`, z: zInsul, hint: `Upper floor insulation layer (+3.16..+3.24 m, Z=${zInsul} mm)` },
                { id: 'jastrych', label: state.toolMode === 'elbow' ? '🟧 Screed Top (+3.31m)' : `🟧 Screed Max (+${(zScreed / 1000).toFixed(2)}m)`, z: zScreed, hint: 'Upper Screed limit (max +3.31 m; cannot exceed +3.33 m)' },
                { id: 'under_slab', label: `⬇ Under Slab (+${(zUnder / 1000).toFixed(2)}m)`, z: zUnder, hint: `Under +2.96 m concrete slab (Z=${zUnder} mm)` }
            ];
        }
        if (fl === 'ground') {
            const zLowerConcrete = Math.round(PipeStore.LOWER_CONCRETE_Z_TOP + halfH);
            return [
                { id: 'floor', label: '⬜ Concrete', z: zLowerConcrete, hint: `On Lower Concrete (-0.22 m, centerline Z=${zLowerConcrete} mm)` },
                { id: 'jastrych', label: '🟧 Jastrych', z: PipeStore.LOWER_SCREED_Z_TOP, hint: 'Lower Screed top (-0.02 m)' },
                { id: 'wall', label: '🧱 Wall/HRV', z: 1550, hint: 'Wall / HRV mount height (+1.55 m)' },
                { id: 'ceiling', label: `⬆ Ceiling (+${(ceilZ / 1000).toFixed(2)}m)`, z: ceilZ, hint: `Under +2.96 m ceiling soffit (Z=${ceilZ} mm)` }
            ];
        }
        if (fl === 'basement') {
            return [
                { id: 'floor', label: '⬇ Floor', z: -2320, hint: 'Basement floor (-2.32 m)' },
                { id: 'ceiling', label: '⬆ Ceiling', z: -220, hint: 'Under ground slab (-0.22 m)' }
            ];
        }
        return [
            { id: 'jastrych', label: '🟧 Jastrych', z: PipeStore.SCREED_Z_TOP, hint: 'Screed top (+3.31 m)' },
            { id: 'insul', label: '🟨 Insul', z: 3200, hint: 'Inside 8 cm thermal insulation (+3.20 m)' },
            { id: 'wall', label: '🧱 Wall', z: 4500, hint: 'Upper mid-wall (+4.50 m)' },
            { id: 'ceiling', label: `⬆ Ceiling (+${(ceilZ / 1000).toFixed(2)}m)`, z: ceilZ, hint: `Under +6.30 m ceiling soffit (Z=${ceilZ} mm)` }
        ];
    }

    function setWorkingPlaneZ(targetZ, labelOpt, opts) {
        const fl = getActivePlanFloor();
        let zVal = Math.round(Number(targetZ) || 0);
        let wasClamped = false;
        if (state.activeSystem === 'sewage') {
            const clamped = state.toolMode === 'elbow'
                ? PipeStore.clampSewageFittingZ(
                    zVal,
                    state.activeFittingType,
                    getEffectiveFittingPrimaryDn(state.activeFittingType),
                    getEffectiveSecondaryDn(),
                    state.fittingFlip,
                    getActiveFittingOpts()
                )
                : PipeStore.clampSewageHorizontalZ(zVal, state.activeDiameterMm, fl);
            if (clamped !== zVal) {
                zVal = clamped;
                wasClamped = true;
            }
        }
        state.routeZMm = zVal;
        state.customZOverride = true;
        const inp = document.getElementById('route-z-input');
        if (inp) inp.value = String(zVal);
        const jBtn = document.getElementById('z-preset-jastrych');
        if (jBtn) {
            const jTarget = fl === 'ground' ? PipeStore.LOWER_SCREED_Z_TOP : PipeStore.SCREED_Z_TOP;
            jBtn.classList.toggle('active', zVal === jTarget);
        }
        if ((fl === 'ground' && zVal >= 2200) || (fl === 'first' && zVal >= 4750)) {
            ensureWallsVisibleForZ(zVal);
        }
        syncView2DSubbarUI();
        if (!opts || !opts.silent) {
            render2DPlan();
            render3D();
            if (wasClamped) {
                showToast(`Sewage Working Plane clamped to Z = ${zVal} mm (max screed/floor limit)`);
            } else if (labelOpt) {
                showToast(`Working Plane: ${labelOpt} (Z = ${zVal} mm)`);
            }
        }
    }

    function getPreferredDepthForScope(modeOpt) {
        const mode = modeOpt || state.view2DMode;
        const isFront = (mode === 'front_xz');
        const sc = getActiveScope();
        const planFloor = getActivePlanFloor();
        const pickCoord = pt => Math.round(isFront ? pt[1] : pt[0]);

        if (state.activeChain && state.activeChain.pt) {
            return pickCoord(state.activeChain.pt);
        }
        if (state.selectedPipeId) {
            const sp = compiledPipes.find(p => p.id === state.selectedPipeId);
            if (sp) {
                if (state.selectedFittingId) {
                    const sf = (sp.fittings || []).find(f => f.id === state.selectedFittingId);
                    if (sf && sf.pos && isFittingOnPlanFloor(sf, planFloor)) return pickCoord(sf.pos);
                }
                if (state.selectedSegId) {
                    const ss = (sp.segments || []).find(s => s.id === state.selectedSegId);
                    if (ss && isSegmentOnPlanFloor(ss, planFloor)) {
                        return pickCoord([0.5 * (ss.p1[0] + ss.p2[0]), 0.5 * (ss.p1[1] + ss.p2[1]), 0]);
                    }
                }
            }
        }
        // Otherwise pick the first active-trade fitting or segment inside the active room scope!
        const pad = 250;
        const inScopeXY = (x, y) => x >= sc.xMin - pad && x <= sc.xMax + pad && y >= sc.yMin - pad && y <= sc.yMax + pad;
        for (let pass = 0; pass < 2; pass++) {
            for (let i = 0; i < compiledPipes.length; i++) {
                const pipe = compiledPipes[i];
                if (!isTradeVisible(pipe.trade)) continue;
                if (pass === 0 && pipe.trade !== state.activeTrade) continue;
                for (let j = 0; j < (pipe.fittings || []).length; j++) {
                    const f = pipe.fittings[j];
                    if (f && f.pos && isFittingOnPlanFloor(f, planFloor) && inScopeXY(f.pos[0], f.pos[1])) {
                        return pickCoord(f.pos);
                    }
                }
                for (let j = 0; j < (pipe.segments || []).length; j++) {
                    const s = pipe.segments[j];
                    if (s && isSegmentOnPlanFloor(s, planFloor)) {
                        const mx = 0.5 * (s.p1[0] + s.p2[0]), my = 0.5 * (s.p1[1] + s.p2[1]);
                        if (inScopeXY(mx, my)) return pickCoord([mx, my, 0]);
                    }
                }
            }
        }
        return Math.round(isFront ? 0.5 * (sc.yMin + sc.yMax) : 0.5 * (sc.xMin + sc.xMax));
    }

    function syncView2DSubbarUI() {
        const isElev = isElevationView();
        const planRow = document.getElementById('subbar-plan-planes');
        const elevRow = document.getElementById('subbar-elev-controls');
        if (planRow) planRow.classList.toggle('trade-hidden', isElev);
        if (elevRow) elevRow.classList.toggle('trade-hidden', !isElev);

        document.querySelectorAll('#view2d-tabs .view2d-tab').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-v2d') === state.view2DMode);
        });

        const sc = getActiveScope();
        const fl = getActivePlanFloor();

        if (!isElev) {
            const pillsWrap = document.getElementById('plan-plane-pills');
            const curZ = (state.activeChain && state.activeChain.pt) ? state.activeChain.pt[2] : state.routeZMm;
            if (pillsWrap) {
                pillsWrap.replaceChildren();
                const planes = getWorkingPlanesForFloor(fl);
                planes.forEach(pl => {
                    const isAct = Math.abs(curZ - pl.z) <= 65;
                    const b = createEl('button', 'plane-chip' + (isAct ? ' active' : ''), pl.label);
                    b.type = 'button';
                    b.title = pl.hint;
                    b.setAttribute('data-plane-id', pl.id);
                    b.addEventListener('click', () => {
                        setWorkingPlaneZ(pl.z, pl.label);
                    });
                    pillsWrap.appendChild(b);
                });
            }
            const zBadge = document.getElementById('plan-plane-z-badge');
            if (zBadge) zBadge.textContent = `Z = ${Math.round(curZ)} mm`;

            const ceilZ = getCeilingPlaneZ(fl);
            const btnCeil = document.getElementById('btn-jump-vert-ceiling');
            const btnFlr = document.getElementById('btn-jump-vert-floor');
            const btnSlab = document.getElementById('btn-jump-vert-other-floor');
            if (state.activeSystem === 'sewage') {
                const zIns = PipeStore.getDefaultSewageHorizontalZ(fl, state.activeDiameterMm, 'up');
                if (btnCeil) {
                    btnCeil.textContent = fl === 'ground'
                        ? (curZ < PipeStore.LOWER_SCREED_Z_TOP ? '⬆ Stub → Lower Screed (-0.02m)' : `⬆ Vertical → Slab (+${(ceilZ / 1000).toFixed(2)}m)`)
                        : '⬆ Stub → Screed Top (+3.31m)';
                }
                if (btnFlr) btnFlr.textContent = `⬇ Vertical → Insul (${zIns >= 0 ? '+' : ''}${(zIns / 1000).toFixed(2)}m)`;
            } else {
                if (btnCeil) btnCeil.textContent = `⬆ Vertical → Ceiling (+${(ceilZ / 1000).toFixed(2)}m)`;
                if (btnFlr) btnFlr.textContent = fl === 'ground' ? '⬇ Vertical → Floor (+0.15m)' : '⬇ Vertical → Floor (+3.20m)';
            }
            if (btnSlab) btnSlab.textContent = fl === 'ground' ? '🕳️ Thru Slab → 2nd Fl' : '🕳️ Thru Slab → 1st Fl';
        } else {
            const isFront = (state.view2DMode === 'front_xz');
            const lo = isFront ? sc.yMin : sc.xMin;
            const hi = isFront ? sc.yMax : sc.xMax;
            const depthVal = getElevDepthCoord();
            const lbl = document.getElementById('elev-cut-label');
            if (lbl) lbl.textContent = isFront ? 'CUT Y:' : 'CUT X:';
            const slider = document.getElementById('elev-cut-slider');
            if (slider) {
                slider.min = String(Math.round(lo));
                slider.max = String(Math.round(hi));
                slider.value = String(Math.round(Math.max(lo, Math.min(hi, depthVal))));
            }
            const ro = document.getElementById('elev-cut-readout');
            if (ro) ro.textContent = `${Math.round(depthVal)} mm`;
            const wA = document.getElementById('btn-elev-wall-a');
            const wB = document.getElementById('btn-elev-wall-b');
            if (wA) wA.textContent = isFront ? 'North Wall' : 'West Wall';
            if (wB) wB.textContent = isFront ? 'South Wall' : 'East Wall';
            const allBtn = document.getElementById('btn-elev-all-depth');
            if (allBtn) {
                allBtn.classList.toggle('active', !!state.elevShowAllDepth);
                allBtn.textContent = state.elevShowAllDepth ? '👁 All Depth: ON' : '👁 Slice Only';
            }
            const flipBtn = document.getElementById('btn-elev-flip');
            if (flipBtn) {
                flipBtn.classList.toggle('active', !!state.elevFlip);
                flipBtn.textContent = isFront
                    ? (state.elevFlip ? '↔ Looking South' : '↔ Looking North')
                    : (state.elevFlip ? '↔ Looking East' : '↔ Looking West');
            }
        }
    }

    function set2DViewMode(mode, opts) {
        const next = (mode === 'front_xz' || mode === 'side_yz') ? mode : 'plan';
        const prev = state.view2DMode;
        state.view2DMode = next;
        state.snappedPreview2D = null;
        state.elbowPreview = null;
        state.wallRiserPreview = null;
        state.measure.hoverPt = null;
        if (next !== 'plan') {
            const prefDepth = getPreferredDepthForScope(next);
            if (next === 'front_xz') state.elevCutY = prefDepth;
            else state.elevCutX = prefDepth;
        }
        fit2DToScope();
        syncView2DSubbarUI();
        render2DPlan();
        render3D();
        if ((!opts || !opts.silent) && prev !== next) {
            const names = {
                plan: 'Plan (Top X–Y)',
                front_xz: `Front Elevation (W↔E × Z @ Y=${state.elevCutY} mm)`,
                side_yz: `Side Elevation (N↔S × Z @ X=${state.elevCutX} mm)`
            };
            showToast(`2D View: ${names[next]}`);
        }
    }

    function jumpVerticalToElevation(targetZ, targetLabel) {
        let zT = Math.round(Number(targetZ) || 0);
        // Resolve current anchor point: activeChain -> selected segment P2 -> selected fitting top/outlet port
        let anchorPt = null;
        let targetPipeId = null;
        let segSys = state.activeSystem;
        let dn = state.activeDiameterMm;
        let ductProps = buildActiveDuctProps();

        if (state.activeChain && state.activeChain.pt) {
            anchorPt = state.activeChain.pt.slice();
            targetPipeId = state.activeChain.pipeId;
        } else if (state.selectedPipeId) {
            const sp = compiledPipes.find(p => p.id === state.selectedPipeId);
            if (sp) {
                if (state.selectedSegId) {
                    const ss = (sp.segments || []).find(s => s.id === state.selectedSegId);
                    if (ss) {
                        // Choose the end closest to current routeZMm if vertical, else p2
                        anchorPt = ss.p2.slice();
                        targetPipeId = sp.id;
                        segSys = ss.system || segSys;
                        dn = ss.diameterMm || dn;
                        if (ss.isRecuperation) {
                            ductProps = { profile: ss.profile || 'round', ductType: ss.ductType || 'peflex' };
                            if (ss.profile && ss.profile !== 'round') {
                                ductProps.widthMm = ss.widthMm;
                                ductProps.heightMm = ss.heightMm;
                                ductProps.profileAngleDeg = ss.profileAngleDeg || 0;
                            }
                            if (ss.insulated) ductProps.insulated = true;
                        } else if (ss.isWater && ss.laggingMm > 0) {
                            ductProps = { laggingMm: ss.laggingMm };
                        }
                    }
                } else if (state.selectedFittingId) {
                    const sf = (sp.fittings || []).find(f => f.id === state.selectedFittingId);
                    if (sf && sf.ports && sf.ports.length > 0) {
                        const port = sf.ports.find(p => p.system === state.activeSystem)
                            || sf.ports.find(p => p.id === 'outlet' || p.id === 'SUP')
                            || sf.ports[0];
                        anchorPt = [Math.round(port.pt[0]), Math.round(port.pt[1]), Math.round(port.pt[2])];
                        targetPipeId = sp.id;
                        segSys = port.system || sf.system || segSys;
                        dn = port.dn || sf.diameterMm || dn;
                    }
                }
            }
        }

        if (!anchorPt) {
            // No active chain or selection: just switch the active Working Plane Z cleanly!
            setWorkingPlaneZ(zT, targetLabel);
            return;
        }

        if (segSys === 'sewage') {
            const [, clampedEnd] = PipeStore.clampSewageSegmentPoints(anchorPt, [anchorPt[0], anchorPt[1], zT], dn);
            zT = clampedEnd[2];
        }

        if (Math.abs(zT - anchorPt[2]) < 20) {
            setWorkingPlaneZ(zT, targetLabel);
            state.activeChain = { pipeId: targetPipeId || getOrCreateTargetPipeId(), pt: [anchorPt[0], anchorPt[1], zT] };
            setToolMode('route');
            showToast(`Already at ${targetLabel} (Z = ${zT} mm) — click to continue routing!`);
            return;
        }

        const pipeId = targetPipeId || getOrCreateTargetPipeId();
        const sysSpec = PipeStore.getSystemSpec(segSys);
        const passesConcrete = (Math.min(anchorPt[2], zT) < PipeStore.CONCRETE_Z_TOP && Math.max(anchorPt[2], zT) > PipeStore.CONCRETE_Z_BOT);
        const seg = appendSegmentToPipe(pipeId, Object.assign({
            id: nextUid('SEG'),
            system: segSys,
            p1: anchorPt.slice(),
            p2: [anchorPt[0], anchorPt[1], zT],
            diameterMm: dn,
            kind: passesConcrete ? 'floor_penetration' : (segSys === 'sewage' ? 'riser' : 'wall_riser'),
            label: `${sysSpec.shortName} vertical (${(anchorPt[2] / 1000).toFixed(2)}m → ${(zT / 1000).toFixed(2)}m)`
        }, ductProps));

        if (seg) {
            const actualZ2 = seg.p2[2];
            ensureWallsVisibleForZ(Math.max(seg.p1[2], actualZ2));
            setWorkingPlaneZ(actualZ2, null, { silent: true });
            state.activeChain = { pipeId, pt: seg.p2.slice() };
            setToolMode('route');
            showToast(`Added vertical pipe (${(seg.p1[2] / 1000).toFixed(2)}m → ${(actualZ2 / 1000).toFixed(2)}m) — click to route along ${targetLabel}!`);
        }
    }

    function fit2DToScope() {
        const sc = getActiveScope();
        if (!isElevationView()) {
            const pad = 450;
            const w = (sc.xMax - sc.xMin) + pad * 2;
            const h = (sc.yMax - sc.yMin) + pad * 2;
            state.vb = { x: toSvgX(sc.xMax) - pad, y: sc.yMin - pad, w, h };
            return;
        }
        const isFront = (state.view2DMode === 'front_xz');
        let u0, u1;
        if (isFront) {
            const a = state.elevFlip ? sc.xMin : toSvgX(sc.xMax);
            const b = state.elevFlip ? sc.xMax : toSvgX(sc.xMin);
            u0 = Math.min(a, b);
            u1 = Math.max(a, b);
        } else {
            const a = state.elevFlip ? -sc.yMax : sc.yMin;
            const b = state.elevFlip ? -sc.yMin : sc.yMax;
            u0 = Math.min(a, b);
            u1 = Math.max(a, b);
        }
        const zLo = (sc.floor === 'first') ? 2680 : (sc.floor === 'basement' ? -2650 : -480);
        const zHi = (sc.floor === 'ground') ? 3480 : (sc.floor === 'basement' ? 280 : 6550);
        const padLeft = 720, padRight = 520, padVert = 280;
        state.vb = {
            x: u0 - padLeft,
            y: -zHi - padVert,
            w: (u1 - u0) + padLeft + padRight,
            h: (zHi - zLo) + padVert * 2
        };
    }

    function fit3DToScope(preset) {
        const sc = getActiveScope();
        const isFirst = (sc.floor === 'first');
        const isGround = (sc.floor === 'ground');
        const isBasement = (sc.floor === 'basement');

        const x0 = sc.xMin / 1000, x1 = sc.xMax / 1000;
        const y0 = sc.yMin / 1000, y1 = sc.yMax / 1000;

        if (preset === 'ceiling') {
            if (state.cutWallsLow) {
                state.cutWallsLow = false;
                const cw = document.getElementById('toggle-cut-walls');
                if (cw) cw.checked = false;
            }
            state.showCeilingGrid = true;
            const cg = document.getElementById('toggle-ceiling-grid');
            if (cg) cg.checked = true;
        }

        let z0 = isFirst ? 2.96 : (isBasement ? -2.47 : 0.0);
        let z1 = isFirst
            ? (state.cutWallsLow ? 4.85 : 6.30)
            : (isBasement ? 0.0 : (isGround ? (state.cutWallsLow ? 2.25 : 2.96) : 6.30));

        if (preset === 'layers') {
            state.yaw = 32 * Math.PI / 180;
            state.pitch = 10 * Math.PI / 180;
            if (isFirst) { z0 = 2.94; z1 = 3.65; }
            else if (isGround) { z0 = -0.44; z1 = 0.35; }
        } else if (preset === 'ceiling') {
            state.yaw = 42 * Math.PI / 180;
            state.pitch = -14 * Math.PI / 180;
            z0 = isGround ? 1.55 : 4.70;
            z1 = isGround ? 2.98 : 6.32;
        } else if (preset === 'under') {
            state.yaw = 42 * Math.PI / 180;
            state.pitch = -22 * Math.PI / 180;
            z0 = 2.00;
            z1 = 3.16;
        } else if (preset === 'top') {
            state.yaw = 90 * Math.PI / 180;
            state.pitch = 82 * Math.PI / 180;
        } else {
            state.yaw = 48 * Math.PI / 180;
            state.pitch = 32 * Math.PI / 180;
        }

        // Exact 8-corner perspective bounding-box framing using live 3D canvas aspect ratio
        // Guarantees the selected room is dead-center (NDC midX ≈ 0, midY ≈ 0) with zero clipping!
        const wrap = document.getElementById('gl-wrap');
        const aspect = (wrap && wrap.clientWidth > 20 && wrap.clientHeight > 20)
            ? (wrap.clientWidth / wrap.clientHeight)
            : 1.25;
        const fovRad = 44 * Math.PI / 180;
        const tanHalfY = Math.tan(fovRad * 0.5);
        const tanHalfX = tanHalfY * aspect;
        const fill = 0.80;

        const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
        const cyYaw = Math.cos(state.yaw), syYaw = Math.sin(state.yaw);
        // Unit vector from target -> eye
        const zx = cp * cyYaw, zy = cp * syYaw, zz = sp;
        // Camera screen-right = normalize(worldUp(0,0,1) x zVec) = normalize(-zy, zx, 0)
        let rx = -zy, ry = zx, rz = 0;
        const rl = Math.hypot(rx, ry) || 1;
        rx /= rl; ry /= rl;
        // Camera screen-up = zVec x right
        const ux = zy * rz - zz * ry;
        const uy = zz * rx - zx * rz;
        const uz = zx * ry - zy * rx;

        const corners = [];
        [x0, x1].forEach(cx => {
            [y0, y1].forEach(cy => {
                [z0, z1].forEach(cz => {
                    corners.push([cx, cy, cz]);
                });
            });
        });

        let tx = 0.5 * (x0 + x1);
        let ty = 0.5 * (y0 + y1);
        let tz = 0.5 * (z0 + z1);

        // Initial safe distance covering all 8 corners
        let dist = 3.2;
        corners.forEach(c => {
            const dx = c[0] - tx, dy = c[1] - ty, dz = c[2] - tz;
            const u = dx * rx + dy * ry + dz * rz;
            const v = dx * ux + dy * uy + dz * uz;
            const w = dx * zx + dy * zy + dz * zz;
            const req = Math.max(
                w + Math.abs(u) / (fill * tanHalfX),
                w + Math.abs(v) / (fill * tanHalfY)
            );
            if (req > dist) dist = req;
        });

        // 4 fast perspective centering + zoom refinement iterations
        for (let iter = 0; iter < 4; iter++) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            corners.forEach(c => {
                const dx = c[0] - tx, dy = c[1] - ty, dz = c[2] - tz;
                const u = dx * rx + dy * ry + dz * rz;
                const v = dx * ux + dy * uy + dz * uz;
                const w = dx * zx + dy * zy + dz * zz;
                const depth = Math.max(0.25, dist - w);
                const nx = u / (depth * tanHalfX);
                const ny = v / (depth * tanHalfY);
                if (nx < minX) minX = nx;
                if (nx > maxX) maxX = nx;
                if (ny < minY) minY = ny;
                if (ny > maxY) maxY = ny;
            });
            const midX = 0.5 * (minX + maxX);
            const midY = 0.5 * (minY + maxY);
            const shiftX = midX * dist * tanHalfX;
            const shiftY = midY * dist * tanHalfY;
            tx += shiftX * rx + shiftY * ux;
            ty += shiftX * ry + shiftY * uy;
            tz += shiftX * rz + shiftY * uz;

            const spanNdc = Math.max(maxX - minX, maxY - minY, 0.1);
            dist = Math.max(2.6, Math.min(48, dist * (spanNdc / (2 * fill))));
        }

        state.target = { x: tx, y: ty, z: tz };
        state.distance = dist;
        render3D();
    }

    // =================================================================
    // 3. INTERACTIVE 2D PLAN RENDERER & ROUTING ENGINE (SVG)
    // =================================================================
    function screenToSvg2D(clientX, clientY) {
        const svg = document.getElementById('plan-svg');
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return [0, 0];
        const scaleX = state.vb.w / rect.width;
        const scaleY = state.vb.h / rect.height;
        const scale = Math.max(scaleX, scaleY);
        const actualW = rect.width * scale;
        const actualH = rect.height * scale;
        const ox = state.vb.x - (actualW - state.vb.w) * 0.5;
        const oy = state.vb.y - (actualH - state.vb.h) * 0.5;
        return [
            ox + (clientX - rect.left) * scale,
            oy + (clientY - rect.top) * scale
        ];
    }

    function screenToWorld2D(clientX, clientY) {
        const [svgX, svgY] = screenToSvg2D(clientX, clientY);
        return [
            fromSvgX(svgX),
            svgY
        ];
    }

    function snapCoordToGrid(v) {
        const step = state.gridSnapMm || 1;
        return step <= 1 ? Math.round(v) : Math.round(v / step) * step;
    }

    /**
     * Find the closest interior/exterior wall face within maxDistMm for magnetic wall-mounting
     * (HRV unit, wall diffusers, grilles, vertical wall risers, and horizontal wall-hugging runs).
     * Returns wall-aligned yawDeg (where local +Y faces along the outward room normal!) and mountPt.
     */
    function findNearestWallFace2D(wx, wy, slice, maxDistMm, offsetMm) {
        if (!slice) return null;
        const walls = (slice.exteriorWalls || []).concat(slice.internalWalls || []);
        const off = Math.max(0, Number(offsetMm) || 0);
        let best = null;
        let bestDist = maxDistMm || 180;

        walls.forEach(w => {
            if (!w) return;
            const x1 = Math.min(w.x1, w.x2), x2 = Math.max(w.x1, w.x2);
            const y1 = Math.min(w.y1, w.y2), y2 = Math.max(w.y1, w.y2);
            // 4 faces of the wall rectangle with outward normals
            const faces = [
                { ax: 'x', a: x1, b: x2, fixed: y1, nx: 0, ny: -1 }, // North face (normal -Y)
                { ax: 'x', a: x1, b: x2, fixed: y2, nx: 0, ny: 1 },  // South face (normal +Y)
                { ax: 'y', a: y1, b: y2, fixed: x1, nx: -1, ny: 0 }, // East face (normal -X)
                { ax: 'y', a: y1, b: y2, fixed: x2, nx: 1, ny: 0 }   // West face (normal +X)
            ];
            faces.forEach(fc => {
                let fx, fy;
                if (fc.ax === 'x') {
                    if (wx < fc.a - 40 || wx > fc.b + 40) return;
                    fx = Math.max(fc.a, Math.min(fc.b, wx));
                    fy = fc.fixed;
                } else {
                    if (wy < fc.a - 40 || wy > fc.b + 40) return;
                    fx = fc.fixed;
                    fy = Math.max(fc.a, Math.min(fc.b, wy));
                }
                const d = Math.hypot(wx - fx, wy - fy);
                // Ensure cursor is on the outward side of this face (or right on it)
                const sideDot = (wx - fx) * fc.nx + (wy - fy) * fc.ny;
                if (sideDot < -12) return;
                if (d < bestDist) {
                    bestDist = d;
                    const yawDeg = Math.round((((Math.atan2(fc.ny, fc.nx) * 180 / Math.PI) - 90) % 360 + 360) % 360);
                    const profileAngleDeg = (fc.ax === 'x') ? 0 : 90;
                    best = {
                        wallId: w.id,
                        dist: Math.round(d),
                        facePt: [Math.round(fx), Math.round(fy)],
                        mountPt: [Math.round(fx + fc.nx * off), Math.round(fy + fc.ny * off)],
                        normal: [fc.nx, fc.ny],
                        axis: fc.ax,
                        yawDeg,
                        profileAngleDeg
                    };
                }
            });
        });
        return best;
    }

    function getActivePlanFloor() {
        const sc = getActiveScope();
        return sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
    }

    function isPointZOnPlanFloor(z, planFloor) {
        const zv = Number(z);
        if (!Number.isFinite(zv)) return true;
        if (planFloor === 'first') return zv >= PipeStore.CONCRETE_Z_BOT;
        if (planFloor === 'ground') return zv < PipeStore.CONCRETE_Z_BOT && zv >= -450;
        if (planFloor === 'basement') return zv < 50;
        return true;
    }

    function isSegmentOnPlanFloor(seg, planFloor) {
        if (!seg || !seg.p1 || !seg.p2) return false;
        const zMin = Math.min(seg.p1[2], seg.p2[2]);
        const zMax = Math.max(seg.p1[2], seg.p2[2]);
        if (planFloor === 'first') return zMax >= PipeStore.CONCRETE_Z_BOT;
        if (planFloor === 'ground') return zMin < PipeStore.CONCRETE_Z_BOT && zMax >= -450;
        if (planFloor === 'basement') return zMin < 50;
        return true;
    }

    function isFittingOnPlanFloor(fit, planFloor) {
        if (!fit || !Array.isArray(fit.pos)) return false;
        const zc = fit.pos[2];
        // Box on the upper slab, anemostat in the ceiling below: belongs to both plans
        if (fit.mount === 'floor' && zc < PipeStore.CONCRETE_Z_TOP && zc > 0) return planFloor === 'first' || planFloor === 'ground';
        if (planFloor === 'first') return zc >= PipeStore.CONCRETE_Z_BOT;
        if (planFloor === 'ground') return zc < PipeStore.CONCRETE_Z_BOT && zc >= -450;
        if (planFloor === 'basement') return zc < 50;
        return true;
    }

    function portTrade(sys) {
        return PipeStore.getTradeForSystem(sys);
    }

    function findPipeSnap2D(wx, wy, thresholdMm, targetSystem) {
        const thresh = thresholdMm || 72;
        const targetTrade = targetSystem ? PipeStore.getTradeForSystem(targetSystem) : null;
        const planFloor = getActivePlanFloor();
        // Disambiguate stacked vertical endpoints & stacked ports by active Working Plane Z!
        const preferredZ = (state.activeChain && state.activeChain.pt) ? state.activeChain.pt[2] : state.routeZMm;
        let best = null;
        let bestDist = thresh;
        let bestZDiff = Infinity;

        function isBetterSnap(d, zVal) {
            if (d >= thresh) return false;
            const zDiff = Math.abs(zVal - preferredZ);
            if (!best) return true;
            if (d < bestDist - 18) return true;
            if (Math.abs(d - bestDist) <= 18 && zDiff < bestZDiff - 5) return true;
            return false;
        }

        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            // 1. Snap to open ports of placed elbows, manifolds, HRV units, heat pump equipment & diffusers ON THE ACTIVE FLOOR
            (pipe.fittings || []).forEach(fit => {
                if (!isTradeVisible(fit.trade)) return;
                if (!isFittingOnPlanFloor(fit, planFloor)) return;
                const isMultiPortRecup = (fit.type === 'recup_unit' || (targetTrade === 'recuperation' && fit.trade === 'recuperation'));
                const isMultiPortHp = (fit.type === 'hp_nibe_s1157' || fit.type === 'hp_tank_bast9030' || fit.type === 'hp_buffer_ukv100') && targetTrade === 'water';
                const isMultiPortWs = (fit.type === 'ws_ecowater_400_boost') && (targetTrade === 'water' || targetTrade === 'sewage');
                if (targetSystem && !isMultiPortRecup && !isMultiPortHp && !isMultiPortWs && fit.system !== targetSystem) return;
                (fit.ports || []).forEach(port => {
                    const portSys = port.system || fit.system || 'sewage';
                    if (isMultiPortWs && PipeStore.getTradeForSystem(portSys) !== targetTrade) return;
                    if (targetSystem && !isMultiPortRecup && !isMultiPortHp && !isMultiPortWs && portSys !== targetSystem) return;
                    // In recuperation mode, allow snapping onto any HRV spigot (auto-switches air stream!) or matching air stream
                    if (targetTrade === 'recuperation' && fit.type !== 'recup_unit' && portSys !== targetSystem) return;
                    const reach = portTrade(portSys) === 'recuperation' ? Math.max(thresh, (port.dn || 0) * 0.5 + 12) : thresh;
                    const d = Math.hypot(wx - port.pt[0], wy - port.pt[1]) * thresh / reach;
                    if (isBetterSnap(d, port.pt[2])) {
                        bestDist = d;
                        bestZDiff = Math.abs(port.pt[2] - preferredZ);
                        best = {
                            kind: 'fitting_port',
                            pipeId: pipe.id,
                            fittingId: fit.id,
                            fittingType: fit.type,
                            fittingName: fit.typeShortName || fit.typeName || 'Fitting',
                            portId: port.id,
                            pt: port.pt.slice(),
                            dir: port.dir ? port.dir.slice() : [1, 0, 0],
                            system: portSys,
                            diameterMm: port.dn || fit.diameterMm,
                            profile: port.profile || 'round',
                            widthMm: port.widthMm || null,
                            heightMm: port.heightMm || null
                        };
                    }
                });
            });

            pipe.segments.forEach(seg => {
                if (!isTradeVisible(seg.trade)) return;
                if (!isSegmentOnPlanFloor(seg, planFloor)) return;
                if (targetSystem && seg.system !== targetSystem) return;
                const sdx = seg.p2[0] - seg.p1[0];
                const sdy = seg.p2[1] - seg.p1[1];
                const sdz = seg.p2[2] - seg.p1[2];
                const sLen = Math.hypot(sdx, sdy, sdz) || 1;

                // 2. Snap to segment endpoints with outgoing tangent direction
                // For vertical risers (both ends at same X,Y!), pick the end matching active Working Plane Z!
                const bothEnds = [seg.p1, seg.p2];
                const hasOnFloorEnd = bothEnds.some(pt => isPointZOnPlanFloor(pt[2], planFloor));
                bothEnds.forEach((pt, endIdx) => {
                    if (seg.isVertical && hasOnFloorEnd && !isPointZOnPlanFloor(pt[2], planFloor)) return;
                    const d = Math.hypot(wx - pt[0], wy - pt[1]);
                    if (isBetterSnap(d, pt[2])) {
                        bestDist = d;
                        bestZDiff = Math.abs(pt[2] - preferredZ);
                        const sign = endIdx === 1 ? 1 : -1;
                        const otherPt = endIdx === 1 ? seg.p1 : seg.p2;
                        const vertEndTag = seg.isVertical ? (pt[2] >= otherPt[2] ? 'TOP' : 'BOT') : null;
                        best = {
                            kind: 'endpoint',
                            pipeId: pipe.id,
                            segId: seg.id,
                            endIdx,
                            vertEndTag,
                            pt: pt.slice(),
                            dir: [sign * sdx / sLen, sign * sdy / sLen, sign * sdz / sLen],
                            system: seg.system || 'sewage',
                            diameterMm: seg.diameterMm,
                            profile: seg.profile || 'round',
                            widthMm: seg.widthMm || null,
                            heightMm: seg.heightMm || null
                        };
                    }
                });

                // 3. Snap to mid-segment barrel for branching tee (tight radius so nearby free clicks aren't hijacked)
                const len2 = sdx * sdx + sdy * sdy;
                if (len2 > 400 && !seg.flexPath) {
                    const t = Math.max(0.05, Math.min(0.95, ((wx - seg.p1[0]) * sdx + (wy - seg.p1[1]) * sdy) / len2));
                    const px = seg.p1[0] + t * sdx;
                    const py = seg.p1[1] + t * sdy;
                    const pz = seg.p1[2] + t * sdz;
                    const d = Math.hypot(wx - px, wy - py);
                    if (d < Math.min(bestDist * 0.65, 34)) {
                        bestDist = d;
                        bestZDiff = Math.abs(pz - preferredZ);
                        best = {
                            kind: 'branch_tee',
                            pipeId: pipe.id,
                            segId: seg.id,
                            pt: [Math.round(px), Math.round(py), Math.round(pz)],
                            dir: [sdx / sLen, sdy / sLen, sdz / sLen],
                            system: seg.system || 'sewage',
                            diameterMm: seg.diameterMm
                        };
                    }
                }
            });
        });

        return best;
    }

    // =================================================================
    // 3B. ELEVATION VIEW (FRONT W<->E x Z & SIDE N<->S x Z) SNAPPING & ENGINE
    // =================================================================
    function isElevPointInScope(x, y, sc) {
        const pad = 650;
        return x >= sc.xMin - pad && x <= sc.xMax + pad && y >= sc.yMin - pad && y <= sc.yMax + pad;
    }

    function findPipeSnapElev2D(uRaw, zRaw, thresholdMm, targetSystem) {
        const thresh = thresholdMm || 85;
        const targetTrade = targetSystem ? PipeStore.getTradeForSystem(targetSystem) : null;
        const sc = getActiveScope();
        const cutDepth = getElevDepthCoord();
        let best = null;
        let bestScore = thresh;

        function considerCandidate(pt, candidate) {
            if (!isElevPointInScope(pt[0], pt[1], sc)) return;
            const depthDiff = Math.abs(worldToElevDepth(pt[0], pt[1]) - cutDepth);
            if (!state.elevShowAllDepth && depthDiff > 450) return;
            const [pu] = worldToElevUV(pt[0], pt[1], pt[2]);
            const reach = portTrade(candidate.system) === 'recuperation' ? Math.max(thresh, (candidate.diameterMm || 0) * 0.5 + 12) : thresh;
            const d = Math.hypot(uRaw - pu, zRaw - pt[2]) * thresh / reach;
            if (d >= thresh) return;
            // Strongly prefer items near the active cut plane, while still allowing snapping to room-depth items
            const score = d + (depthDiff <= 450 ? 0 : 18);
            if (score < bestScore) {
                bestScore = score;
                best = Object.assign({ depthDiff }, candidate);
            }
        }

        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            (pipe.fittings || []).forEach(fit => {
                if (!isTradeVisible(fit.trade)) return;
                const isMultiPortRecup = (fit.type === 'recup_unit' || (targetTrade === 'recuperation' && fit.trade === 'recuperation'));
                const isMultiPortHp = (fit.type === 'hp_nibe_s1157' || fit.type === 'hp_tank_bast9030' || fit.type === 'hp_buffer_ukv100') && targetTrade === 'water';
                const isMultiPortWs = (fit.type === 'ws_ecowater_400_boost') && (targetTrade === 'water' || targetTrade === 'sewage');
                if (targetSystem && !isMultiPortRecup && !isMultiPortHp && !isMultiPortWs && fit.system !== targetSystem) return;
                (fit.ports || []).forEach(port => {
                    const portSys = port.system || fit.system || 'sewage';
                    if (isMultiPortWs && PipeStore.getTradeForSystem(portSys) !== targetTrade) return;
                    if (targetSystem && !isMultiPortRecup && !isMultiPortHp && !isMultiPortWs && portSys !== targetSystem) return;
                    if (targetTrade === 'recuperation' && fit.type !== 'recup_unit' && portSys !== targetSystem) return;
                    considerCandidate(port.pt, {
                        kind: 'fitting_port',
                        pipeId: pipe.id,
                        fittingId: fit.id,
                        fittingType: fit.type,
                        fittingName: fit.typeShortName || fit.typeName || 'Fitting',
                        portId: port.id,
                        pt: port.pt.slice(),
                        dir: port.dir ? port.dir.slice() : [0, 0, 1],
                        system: portSys,
                        diameterMm: port.dn || fit.diameterMm,
                        profile: port.profile || 'round',
                        widthMm: port.widthMm || null,
                        heightMm: port.heightMm || null
                    });
                });
            });

            (pipe.segments || []).forEach(seg => {
                if (!isTradeVisible(seg.trade)) return;
                if (targetSystem && seg.system !== targetSystem) return;
                const sdx = seg.p2[0] - seg.p1[0];
                const sdy = seg.p2[1] - seg.p1[1];
                const sdz = seg.p2[2] - seg.p1[2];
                const sLen = Math.hypot(sdx, sdy, sdz) || 1;
                [seg.p1, seg.p2].forEach((pt, endIdx) => {
                    const sign = endIdx === 1 ? 1 : -1;
                    considerCandidate(pt, {
                        kind: 'endpoint',
                        pipeId: pipe.id,
                        segId: seg.id,
                        endIdx,
                        pt: pt.slice(),
                        dir: [sign * sdx / sLen, sign * sdy / sLen, sign * sdz / sLen],
                        system: seg.system || 'sewage',
                        diameterMm: seg.diameterMm,
                        profile: seg.profile || 'round',
                        widthMm: seg.widthMm || null,
                        heightMm: seg.heightMm || null
                    });
                });
            });
        });

        return best;
    }

    function getElevDatumSnaps(planFloor) {
        const ceilGround = getCeilingPlaneZ('ground');
        if (state.activeSystem === 'sewage') {
            const zLowIns = PipeStore.getDefaultSewageHorizontalZ('ground', state.activeDiameterMm, state.routeSlopeDir);
            const zUpIns = PipeStore.getDefaultSewageHorizontalZ('first', state.activeDiameterMm, state.routeSlopeDir);
            const sewList = [
                { z: PipeStore.LOWER_CONCRETE_Z_TOP, label: 'Lower Concrete -0.22m' },
                { z: zLowIns, label: `Lower Insul ${(zLowIns / 1000).toFixed(2)}m` },
                { z: PipeStore.LOWER_SCREED_Z_TOP, label: 'Lower Screed Top -0.02m' },
                { z: ceilGround, label: `Ground Ceil +${(ceilGround / 1000).toFixed(2)}m` },
                { z: PipeStore.CONCRETE_Z_BOT, label: 'Slab Bot +2.96m' },
                { z: PipeStore.CONCRETE_Z_TOP, label: 'Concrete +3.16m' },
                { z: zUpIns, label: `Upper Insul +${(zUpIns / 1000).toFixed(2)}m` },
                { z: PipeStore.SCREED_Z_TOP, label: 'Screed Top +3.31m' }
            ];
            return planFloor === 'basement' ? [{ z: -2415, label: 'Basement Floor' }, { z: -480, label: 'Under Ground Slab' }].concat(sewList) : sewList;
        }
        const ceilFirst = getCeilingPlaneZ('first');
        const list = [
            { z: PipeStore.LOWER_CONCRETE_Z_TOP, label: 'Lower Concrete -0.22m' },
            { z: PipeStore.LOWER_INSULATION_Z_TOP, label: 'Lower Insul -0.09m' },
            { z: PipeStore.LOWER_SCREED_Z_TOP, label: 'Lower Jastrych -0.02m' },
            { z: 0, label: 'Ground Floor ±0.00m' },
            { z: 1550, label: 'HRV/Wall +1.55m' },
            { z: ceilGround, label: `Ceiling +${(ceilGround / 1000).toFixed(2)}m` },
            { z: PipeStore.CONCRETE_Z_BOT, label: 'Slab Bot +2.96m' },
            { z: PipeStore.CONCRETE_Z_TOP, label: 'Concrete +3.16m' },
            { z: 3200, label: 'Insul +3.20m' },
            { z: PipeStore.SCREED_Z_TOP, label: 'Jastrych +3.31m' },
            { z: 4500, label: 'Wall +4.50m' },
            { z: ceilFirst, label: `Upper Ceil +${(ceilFirst / 1000).toFixed(2)}m` }
        ];
        return planFloor === 'basement' ? [{ z: -2320, label: 'Basement Floor' }, { z: -220, label: 'Basement Ceil' }].concat(list) : list;
    }

    function computeSnappedTargetElev2D(uRaw, vRaw, bypassSnap) {
        const freeAlt = Boolean(bypassSnap || state.altFreeKey);
        const zRaw = -vRaw;
        if (!freeAlt && state.pipeSnap) {
            const hit = findPipeSnapElev2D(uRaw, zRaw, 88, state.activeSystem);
            if (hit) {
                return {
                    x: Math.round(hit.pt[0]),
                    y: Math.round(hit.pt[1]),
                    z: Math.round(hit.pt[2]),
                    snappedToPipe: hit,
                    snappedToWall: null,
                    datumLabel: null
                };
            }
        }

        // Preserve active chain's exact depth plane while chaining in elevation!
        const activeDepth = (state.activeChain && state.activeChain.pt)
            ? worldToElevDepth(state.activeChain.pt[0], state.activeChain.pt[1])
            : getElevDepthCoord();
        const rawW = elevUVToWorld(uRaw, vRaw, activeDepth);
        let wx = freeAlt ? Math.round(rawW[0]) : snapCoordToGrid(rawW[0]);
        let wy = freeAlt ? Math.round(rawW[1]) : snapCoordToGrid(rawW[1]);
        let wz = freeAlt ? Math.round(rawW[2]) : snapCoordToGrid(rawW[2]);
        let datumLabel = null;

        // Soft magnetic snap to architectural height datums (Floor, Wall, Ceiling, Concrete, Jastrych)
        if (!freeAlt) {
            const datums = getElevDatumSnaps(getActivePlanFloor());
            let bestD = 42;
            datums.forEach(dt => {
                const dd = Math.abs(wz - dt.z);
                if (dd < bestD) {
                    bestD = dd;
                    wz = dt.z;
                    datumLabel = dt.label;
                }
            });
        }

        // Smart Ortho Assist when chaining in Elevation (vertical riser or horizontal ceiling/floor run!)
        if (!freeAlt && state.activeChain && state.activeChain.pt) {
            const a = state.activeChain.pt;
            const [au] = worldToElevUV(a[0], a[1], a[2]);
            const [cu] = worldToElevUV(wx, wy, wz);
            const du = cu - au;
            const dz = wz - a[2];
            const dist = Math.hypot(du, dz);
            if (dist > 25) {
                const absDu = Math.abs(du), absDz = Math.abs(dz);
                if (absDu < 65 || (absDz > 80 && absDu / absDz < 0.09)) {
                    // Dead vertical riser!
                    wx = a[0];
                    wy = a[1];
                } else if (absDz < 65 || (absDu > 80 && absDz / absDu < 0.09)) {
                    // Dead horizontal run (with 2% gravity slope if sewage & slope > 0!)
                    if (state.activeSystem === 'sewage' && state.routeSlopePct > 0) {
                        const dirSign = state.routeSlopeDir === 'up' ? 1 : -1;
                        wz = Math.round(a[2] + dirSign * (absDu * (state.routeSlopePct / 100)));
                    } else {
                        wz = a[2];
                    }
                }
            }
        }

        if (state.activeSystem === 'sewage') {
            if (state.activeChain && state.activeChain.pt) {
                const [, clampedP2] = PipeStore.clampSewageSegmentPoints(
                    state.activeChain.pt,
                    [Math.round(wx), Math.round(wy), Math.round(wz)],
                    state.activeDiameterMm
                );
                wz = clampedP2[2];
            } else {
                wz = PipeStore.clampSewageHorizontalZ(wz, state.activeDiameterMm, getActivePlanFloor());
            }
        }

        return {
            x: Math.round(wx),
            y: Math.round(wy),
            z: Math.round(wz),
            snappedToPipe: null,
            snappedToWall: null,
            datumLabel
        };
    }

    function findInlinePipeSnapElev2D(uRaw, zRaw, thresholdMm, targetTrade) {
        const sc = getActiveScope();
        const cutDepth = getElevDepthCoord();
        const vRaw = -zRaw;
        let best = null;
        let bestDist = thresholdMm || 110;
        let bestDepthDiff = Infinity;

        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            (pipe.segments || []).forEach(seg => {
                if (!isTradeVisible(seg.trade)) return;
                if (targetTrade && seg.trade !== targetTrade) return;
                if (!isElevPointInScope(seg.p1[0], seg.p1[1], sc) && !isElevPointInScope(seg.p2[0], seg.p2[1], sc)) return;
                const dMid = 0.5 * (worldToElevDepth(seg.p1[0], seg.p1[1]) + worldToElevDepth(seg.p2[0], seg.p2[1]));
                const depthDiff = Math.abs(dMid - cutDepth);
                if (!state.elevShowAllDepth && depthDiff > 450) return;

                const [u1, v1] = worldToElevUV(seg.p1[0], seg.p1[1], seg.p1[2]);
                const [u2, v2] = worldToElevUV(seg.p2[0], seg.p2[1], seg.p2[2]);
                const du = u2 - u1, dv = v2 - v1;
                const len2 = du * du + dv * dv;
                let t = 0.5;
                let dist;
                if (len2 < 4) {
                    dist = Math.hypot(uRaw - u1, vRaw - v1);
                } else {
                    t = Math.max(0.02, Math.min(0.98, ((uRaw - u1) * du + (vRaw - v1) * dv) / len2));
                    dist = Math.hypot(uRaw - (u1 + t * du), vRaw - (v1 + t * dv));
                }
                if (dist > thresholdMm) return;
                const better = !best || (Math.abs(dist - bestDist) <= 14 ? (depthDiff < bestDepthDiff) : (dist < bestDist));
                if (better) {
                    bestDist = dist;
                    bestDepthDiff = depthDiff;
                    const px = Math.round(seg.p1[0] + t * (seg.p2[0] - seg.p1[0]));
                    const py = Math.round(seg.p1[1] + t * (seg.p2[1] - seg.p1[1]));
                    const pz = Math.round(seg.p1[2] + t * (seg.p2[2] - seg.p1[2]));
                    const dx = seg.p2[0] - seg.p1[0], dy = seg.p2[1] - seg.p1[1];
                    const hLen = Math.hypot(dx, dy);
                    const isVertSeg = Boolean(seg.isVertical || hLen < 20);
                    const yaw = isVertSeg
                        ? state.fittingYawDeg
                        : Math.round((((Math.atan2(dy, dx) * 180) / Math.PI) % 360 + 360) % 360);
                    best = {
                        kind: 'inline_pipe',
                        pipeId: pipe.id,
                        segmentId: seg.id,
                        pt: [px, py, pz],
                        yawDeg: yaw,
                        valveVertical: isVertSeg,
                        system: seg.system,
                        diameterMm: seg.diameterMm,
                        label: seg.label || `${seg.systemName || 'Water'} Ø${seg.diameterMm}`
                    };
                }
            });
        });
        return best;
    }

    function computeElbowPreviewElevAt(uRaw, vRaw, bypassSnap) {
        const freeAlt = Boolean(bypassSnap || state.altFreeKey);
        const fitType = state.activeFittingType;
        const primaryDn = getEffectiveFittingPrimaryDn(fitType);
        const secDn = getEffectiveSecondaryDn();
        const fitOpts = getActiveFittingOpts();

        // Inline Water Shut-Off Valve snaps anywhere along any existing horizontal or vertical water pipe!
        if (fitType === 'water_shutoff_valve' && !freeAlt && state.pipeSnap) {
            const inlineHit = findInlinePipeSnapElev2D(uRaw, -vRaw, 110, 'water');
            if (inlineHit) {
                const fittingObj = Object.assign({
                    id: 'PREVIEW',
                    type: fitType,
                    system: inlineHit.system,
                    diameterMm: inlineHit.diameterMm,
                    secondaryDiameterMm: secDn,
                    pos: inlineHit.pt.slice(),
                    yawDeg: inlineHit.yawDeg,
                    flip: state.fittingFlip,
                    valveVertical: inlineHit.valveVertical,
                    valveClosed: false,
                    hostSegmentId: inlineHit.segmentId
                }, fitOpts);
                return {
                    fitting: fittingObj,
                    geom: PipeStore.computeFittingWorldGeom(fittingObj),
                    snappedToPipe: inlineHit,
                    snappedToWall: null,
                    attachedPortId: null
                };
            }
        }

        const snap = computeSnappedTargetElev2D(uRaw, vRaw, bypassSnap);
        const ductFit = mateToDuctEnd(snap.snappedToPipe, fitType, fitOpts);
        if (ductFit) return ductFit;
        const yawDeg = state.fittingYawDeg;
        const elevPosZ = state.activeSystem === 'sewage'
            ? PipeStore.clampSewageFittingZ(snap.z, fitType, primaryDn, secDn, state.fittingFlip, fitOpts)
            : snap.z;
        const fittingObj = Object.assign({
            id: 'PREVIEW',
            type: fitType,
            system: state.activeSystem,
            diameterMm: primaryDn,
            secondaryDiameterMm: secDn,
            pos: [snap.x, snap.y, elevPosZ],
            yawDeg,
            flip: state.fittingFlip
        }, fitOpts);
        const geom = PipeStore.computeFittingWorldGeom(fittingObj);
        return {
            fitting: fittingObj,
            geom,
            snappedToPipe: snap.snappedToPipe,
            snappedToWall: null,
            attachedPortId: snap.snappedToPipe ? snap.snappedToPipe.portId : null
        };
    }

    function resolveMeasureSnapElev2D(uRaw, vRaw) {
        const zRaw = -vRaw;
        const pipeHit = findPipeSnapElev2D(uRaw, zRaw, 78, null);
        if (pipeHit) {
            return {
                x: Math.round(pipeHit.pt[0]),
                y: Math.round(pipeHit.pt[1]),
                z: Math.round(pipeHit.pt[2]),
                snapKind: 'pipe_center',
                label: pipeHit.kind === 'fitting_port' ? `${pipeHit.fittingName} ${pipeHit.portId}` : `Pipe End Ø${pipeHit.diameterMm}`
            };
        }
        const w = elevUVToWorld(uRaw, vRaw, getElevDepthCoord());
        let wz = Math.round(w[2]);
        let lbl = 'Point';
        const datums = getElevDatumSnaps(getActivePlanFloor());
        datums.forEach(dt => {
            if (Math.abs(wz - dt.z) < 35) {
                wz = dt.z;
                lbl = dt.label;
            }
        });
        return { x: Math.round(w[0]), y: Math.round(w[1]), z: wz, snapKind: 'free', label: lbl };
    }

    function computeSnappedTarget2D(rawX, rawY, bypassSnap) {
        const freeAlt = Boolean(bypassSnap || state.altFreeKey);
        if (!freeAlt && state.pipeSnap) {
            const hit = findPipeSnap2D(rawX, rawY, 76, state.activeSystem);
            if (hit) {
                return {
                    x: Math.round(hit.pt[0]),
                    y: Math.round(hit.pt[1]),
                    z: Math.round(hit.pt[2]),
                    snappedToPipe: hit,
                    snappedToWall: null
                };
            }
        }

        let gx = freeAlt ? Math.round(rawX) : snapCoordToGrid(rawX);
        let gy = freeAlt ? Math.round(rawY) : snapCoordToGrid(rawY);
        let gz = getUnattachedStartZMm();
        let wallHit = null;

        // Wall-face hugging snap for horizontal runs along walls (all 3 trades!)
        if (!freeAlt && state.wallSnap && (state.toolMode === 'route' || state.toolMode === 'penetrate')) {
            const sc = getActiveScope();
            const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
            const halfSpan = (state.activeTrade === 'recuperation' && state.activeProfile !== 'round')
                ? (state.activeWidthMm * 0.5)
                : (state.activeDiameterMm * 0.5 + (state.activeTrade === 'water' ? (Number(state.activeLaggingMm) || 0) : 0));
            const isoPad = (state.activeTrade === 'recuperation' && state.activeInsulated) ? 22 : 0;
            const wh = findNearestWallFace2D(rawX, rawY, getActivePlanSlice(planFloor), 92, halfSpan + isoPad + 14);
            if (wh) {
                wallHit = wh;
                gx = wh.mountPt[0];
                gy = wh.mountPt[1];
            }
        }

        if (state.activeChain && state.activeChain.pt) {
            const ax = state.activeChain.pt[0];
            const ay = state.activeChain.pt[1];
            const az = state.activeChain.pt[2];
            let dx = gx - ax;
            let dy = gy - ay;
            const dist = Math.hypot(dx, dy);

            if (!freeAlt && state.angleSnap && !wallHit && dist > 10) {
                const angle = Math.atan2(dy, dx);
                const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
                const projLen = snapCoordToGrid(dist);
                dx = Math.round(Math.cos(snappedAngle) * projLen);
                dy = Math.round(Math.sin(snappedAngle) * projLen);
                gx = ax + dx;
                gy = ay + dy;
            }

            const finalHoriz = Math.hypot(gx - ax, gy - ay);
            const dirSign = state.routeSlopeDir === 'up' ? 1 : -1;
            gz = Math.round(az + dirSign * (finalHoriz * (state.routeSlopePct / 100)));
        }

        if (state.activeSystem === 'sewage') {
            gz = PipeStore.clampSewageHorizontalZ(gz, state.activeDiameterMm, getActivePlanFloor());
        }

        return { x: gx, y: gy, z: gz, snappedToPipe: null, snappedToWall: wallHit };
    }

    function computeWallRiserPreviewAt(rawX, rawY, bypassSnap) {
        const freeAlt = Boolean(bypassSnap || state.altFreeKey);
        const sc = getActiveScope();
        const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
        const slice = getActivePlanSlice(planFloor);

        let x = freeAlt ? Math.round(rawX) : snapCoordToGrid(rawX);
        let y = freeAlt ? Math.round(rawY) : snapCoordToGrid(rawY);
        let z1 = Math.round(state.wallRiserZ1);
        let z2 = Math.round(state.wallRiserZ2);
        let profileAngleDeg = 0;
        let wallHit = null;
        let pipeHit = null;
        let pipeId = null;

        if (!freeAlt && state.pipeSnap) {
            const hit = findPipeSnap2D(rawX, rawY, 85, state.activeSystem);
            if (hit) {
                pipeHit = hit;
                pipeId = hit.pipeId;
                x = Math.round(hit.pt[0]);
                y = Math.round(hit.pt[1]);
                z1 = Math.round(hit.pt[2]);
            }
        }
        const wrSys = (pipeHit && pipeHit.system) ? pipeHit.system : state.activeSystem;
        if (wrSys === 'sewage') {
            const wrDn = (pipeHit && pipeHit.diameterMm) ? pipeHit.diameterMm : state.activeDiameterMm;
            const [c1, c2] = PipeStore.clampSewageSegmentPoints([x, y, z1], [x, y, z2], wrDn);
            z1 = c1[2];
            z2 = c2[2];
        }
        if (!pipeHit && !freeAlt && state.wallSnap) {
            const isFlat = (state.activeTrade === 'recuperation' && state.activeProfile !== 'round');
            // For flat/rect wall risers, the thin heightMm protrudes from the wall while wide widthMm hugs flat!
            const wallOff = (isFlat ? state.activeHeightMm * 0.5 : (state.activeDiameterMm * 0.5 + (state.activeTrade === 'water' ? (Number(state.activeLaggingMm) || 0) : 0)))
                + (state.activeTrade === 'recuperation' && state.activeInsulated ? 22 : 0) + 12;
            wallHit = findNearestWallFace2D(rawX, rawY, slice, 220, wallOff);
            if (wallHit) {
                x = wallHit.mountPt[0];
                y = wallHit.mountPt[1];
                profileAngleDeg = wallHit.profileAngleDeg;
            }
        }
        return { x, y, z1, z2, profileAngleDeg, wallHit, pipeHit, pipeId };
    }

    function findInlinePipeSnap2D(wx, wy, thresholdMm, targetTrade) {
        const planFloor = getActivePlanFloor();
        const preferredZ = Number(state.routeZMm) || 0;
        let best = null;
        let bestDist = thresholdMm || 110;
        let bestZDiff = Infinity;

        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            (pipe.segments || []).forEach(seg => {
                if (!isTradeVisible(seg.trade)) return;
                if (targetTrade && seg.trade !== targetTrade) return;
                if (!isSegmentOnPlanFloor(seg, planFloor)) return;

                if (seg.isVertical) {
                    const dist = Math.hypot(wx - seg.p1[0], wy - seg.p1[1]);
                    if (dist > thresholdMm) return;
                    const zLo = Math.min(seg.p1[2], seg.p2[2]);
                    const zHi = Math.max(seg.p1[2], seg.p2[2]);
                    const zMid = (zHi - zLo >= 140)
                        ? Math.round(Math.max(zLo + 65, Math.min(zHi - 65, preferredZ >= zLo && preferredZ <= zHi ? preferredZ : (0.5 * (zLo + zHi)))))
                        : Math.round(0.5 * (zLo + zHi));
                    const zDiff = Math.abs(zMid - preferredZ);
                    const better = !best || (Math.abs(dist - bestDist) <= 16 ? (zDiff < bestZDiff) : (dist < bestDist));
                    if (better) {
                        bestDist = dist;
                        bestZDiff = zDiff;
                        best = {
                            kind: 'inline_pipe',
                            pipeId: pipe.id,
                            segmentId: seg.id,
                            pt: [Math.round(seg.p1[0]), Math.round(seg.p1[1]), zMid],
                            yawDeg: state.fittingYawDeg,
                            valveVertical: true,
                            system: seg.system,
                            diameterMm: seg.diameterMm,
                            label: seg.label || `${seg.systemName || 'Water'} Ø${seg.diameterMm} riser`
                        };
                    }
                    return;
                }

                const dx = seg.p2[0] - seg.p1[0];
                const dy = seg.p2[1] - seg.p1[1];
                const len2 = dx * dx + dy * dy;
                if (len2 < 25) return;
                const t = Math.max(0.02, Math.min(0.98, ((wx - seg.p1[0]) * dx + (wy - seg.p1[1]) * dy) / len2));
                const px = seg.p1[0] + t * dx;
                const py = seg.p1[1] + t * dy;
                const pz = seg.p1[2] + t * (seg.p2[2] - seg.p1[2]);
                const dist = Math.hypot(wx - px, wy - py);
                if (dist > thresholdMm) return;
                const zDiff = Math.abs(pz - preferredZ);
                const better = !best || (Math.abs(dist - bestDist) <= 16 ? (zDiff < bestZDiff) : (dist < bestDist));
                if (better) {
                    bestDist = dist;
                    bestZDiff = zDiff;
                    best = {
                        kind: 'inline_pipe',
                        pipeId: pipe.id,
                        segmentId: seg.id,
                        pt: [Math.round(px), Math.round(py), Math.round(pz)],
                        yawDeg: Math.round((((Math.atan2(dy, dx) * 180) / Math.PI) % 360 + 360) % 360),
                        valveVertical: false,
                        system: seg.system,
                        diameterMm: seg.diameterMm,
                        label: seg.label || `${seg.systemName || 'Water'} Ø${seg.diameterMm}`
                    };
                }
            });
        });
        return best;
    }

    /** Preview of a ventilation part mounted on the snapped stub / duct end, or null when it does not apply. */
    function mateToDuctEnd(hit, fitType, fitOpts) {
        if (!hit || !DuctBuilder || fitType === 'recup_unit' || portTrade(hit.system) !== 'recuperation') return null;
        const end = {
            pt: hit.pt, dir: hit.dir, dn: hit.diameterMm, system: hit.system,
            profile: hit.profile, widthMm: hit.widthMm, heightMm: hit.heightMm
        };
        const upright = Math.abs(hit.dir[2]) > 0.9;
        const type = (fitType === 'recup_silencer_h' || fitType === 'recup_silencer_v')
            ? (upright ? 'recup_silencer_v' : 'recup_silencer_h')
            : fitType;
        const secondary = getEffectiveSecondaryDn();
        const m = DuctBuilder.mate(end, type, Object.assign({}, fitOpts, {
            flip: state.fittingFlip,
            yawDeg: state.fittingYawDeg,
            portOffset: state.fittingAttachPortOffset,
            secondaryDiameterMm: PipeStore.getFittingSpec(type).hasSecondaryDn && secondary !== end.dn ? secondary : undefined
        })) || DuctBuilder.mate(end, type, Object.assign({}, fitOpts, { yawDeg: state.fittingYawDeg }));
        if (!m) return null;
        const fitting = Object.assign({ id: 'PREVIEW' }, m.fitting);
        delete fitting.portOffset;
        return {
            fitting,
            geom: PipeStore.computeFittingWorldGeom(fitting),
            snappedToPipe: hit,
            snappedToWall: null,
            attachedPortId: m.inPortId
        };
    }

    function computeElbowPreviewAt(rawX, rawY, bypassSnap) {
        const freeAlt = Boolean(bypassSnap || state.altFreeKey);
        const fitType = state.activeFittingType;
        const fitSpec = PipeStore.getFittingSpec(fitType);
        const primaryDn = getEffectiveFittingPrimaryDn(fitType);
        const secDn = getEffectiveSecondaryDn();
        const fitOpts = getActiveFittingOpts();

        // Inline Water Shut-Off Valve snaps magnetically anywhere along ANY existing water pipe (horizontal or vertical)!
        if (fitType === 'water_shutoff_valve' && !freeAlt && state.pipeSnap) {
            const inlineHit = findInlinePipeSnap2D(rawX, rawY, 110, 'water');
            if (inlineHit) {
                const fitting = Object.assign({
                    id: 'PREVIEW',
                    type: fitType,
                    system: inlineHit.system,
                    diameterMm: inlineHit.diameterMm,
                    secondaryDiameterMm: secDn,
                    pos: inlineHit.pt.slice(),
                    yawDeg: inlineHit.yawDeg,
                    flip: state.fittingFlip,
                    valveVertical: inlineHit.valveVertical,
                    valveClosed: false,
                    hostSegmentId: inlineHit.segmentId
                }, fitOpts);
                return {
                    fitting,
                    geom: PipeStore.computeFittingWorldGeom(fitting),
                    snappedToPipe: inlineHit,
                    snappedToWall: null,
                    attachedPortId: null
                };
            }
        }

        let pos = [
            freeAlt ? Math.round(rawX) : snapCoordToGrid(rawX),
            freeAlt ? Math.round(rawY) : snapCoordToGrid(rawY),
            getUnattachedStartZMm()
        ];
        let yawDeg = state.fittingYawDeg;
        let hit = null;
        let wallHit = null;
        let attachedPortId = null;

        // Ventilation parts dropped on a stub or duct end take its size and line up with it (before any wall snapping)
        const ductFit = !freeAlt && state.pipeSnap ? mateToDuctEnd(findPipeSnap2D(rawX, rawY, 88, state.activeSystem), fitType, fitOpts) : null;
        if (ductFit) return ductFit;

        // 1. Wall-mount magnetic snap for HRV unit, heat pump equipment, wall diffusers, exterior grilles (and wall-hug manifolds!)
        const isFloorEquip = (fitType === 'hp_nibe_s1157' || fitType === 'hp_tank_bast9030' || fitType === 'hp_buffer_ukv100' || fitType === 'ws_ecowater_400_boost');
        if (!freeAlt && state.wallSnap && fitSpec && fitSpec.wallMountable) {
            const sc = getActiveScope();
            const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
            const localTmp = PipeStore.computeFittingLocalGeom(fitType, primaryDn, secDn, state.fittingFlip, fitOpts);
            const wallRange = (fitType === 'recup_unit' || isFloorEquip || fitType === 'recup_wall_diffuser' || fitType === 'recup_slot_diffuser' || fitType === 'recup_wall_grille') ? 320 : 140;
            const wh = findNearestWallFace2D(rawX, rawY, getActivePlanSlice(planFloor), wallRange, localTmp.mountDepthHalfMm || 40);
            if (wh) {
                wallHit = wh;
                pos = [wh.mountPt[0], wh.mountPt[1], pos[2]];
                // The slot diffuser blows along its own X axis, the other wall parts along Y
                yawDeg = fitType === 'recup_slot_diffuser' ? (wh.yawDeg + 90) % 360 : wh.yawDeg;
            }
        }

        // 2. Magnetic port-to-port snap onto existing pipes, elbows, HRV spigots & manifolds
        if (!wallHit && !freeAlt && state.pipeSnap && fitType !== 'recup_unit' && !isFloorEquip) {
            hit = findPipeSnap2D(rawX, rawY, 88, state.activeSystem);
            if (hit) {
                const local = PipeStore.computeFittingLocalGeom(fitType, primaryDn, secDn, state.fittingFlip, fitOpts);
                const allPorts = Array.isArray(local.ports) ? local.ports : [];
                const hitDir = hit.dir || [1, 0, 0];
                const hitHoriz = Math.hypot(hitDir[0], hitDir[1]);

                if (hitHoriz > 0.35) {
                    const horizPorts = allPorts.filter(p => Math.hypot(p.dir[0], p.dir[1]) > 0.35);
                    if (horizPorts.length > 0) {
                        const chosen = horizPorts[state.fittingAttachPortOffset % horizPorts.length];
                        attachedPortId = chosen.id;
                        const hitAng = Math.atan2(hitDir[1], hitDir[0]);
                        const portInwardAng = Math.atan2(-chosen.dir[1], -chosen.dir[0]);
                        yawDeg = Math.round((((hitAng - portInwardAng) * 180 / Math.PI) % 360 + 360) % 360);
                        const rad = yawDeg * Math.PI / 180;
                        const c = Math.cos(rad), s = Math.sin(rad);
                        const lp = chosen.pt;
                        pos = [
                            Math.round(hit.pt[0] - (lp[0] * c - lp[1] * s)),
                            Math.round(hit.pt[1] - (lp[0] * s + lp[1] * c)),
                            Math.round(hit.pt[2] - lp[2])
                        ];
                    } else {
                        pos = [Math.round(hit.pt[0]), Math.round(hit.pt[1]), Math.round(hit.pt[2])];
                    }
                } else {
                    const matchingVertPorts = allPorts.filter(p => (p.dir[2] * hitDir[2]) < -0.5);
                    const anyVertPorts = matchingVertPorts.length > 0
                        ? matchingVertPorts
                        : allPorts.filter(p => Math.abs(p.dir[2]) > 0.5);
                    if (anyVertPorts.length > 0) {
                        const chosen = anyVertPorts[state.fittingAttachPortOffset % anyVertPorts.length];
                        attachedPortId = chosen.id;
                        const rad = yawDeg * Math.PI / 180;
                        const c = Math.cos(rad), s = Math.sin(rad);
                        const lp = chosen.pt;
                        pos = [
                            Math.round(hit.pt[0] - (lp[0] * c - lp[1] * s)),
                            Math.round(hit.pt[1] - (lp[0] * s + lp[1] * c)),
                            Math.round(hit.pt[2] - lp[2])
                        ];
                    } else {
                        pos = [Math.round(hit.pt[0]), Math.round(hit.pt[1]), Math.round(hit.pt[2])];
                    }
                }
            }
        }

        const effSystem = (hit && hit.system) ? hit.system : state.activeSystem;
        if (effSystem === 'sewage') {
            pos = [
                pos[0],
                pos[1],
                PipeStore.clampSewageFittingZ(pos[2], fitType, primaryDn, secDn, state.fittingFlip, fitOpts)
            ];
        }

        const fitting = Object.assign({
            id: 'PREVIEW',
            type: fitType,
            system: effSystem,
            diameterMm: primaryDn,
            secondaryDiameterMm: secDn,
            pos,
            yawDeg,
            flip: state.fittingFlip
        }, fitOpts);
        return {
            fitting,
            geom: PipeStore.computeFittingWorldGeom(fitting),
            snappedToPipe: hit,
            snappedToWall: wallHit,
            attachedPortId
        };
    }

    // =================================================================
    // 3B. NEARBY WALL DISTANCES & 2-POINT PIPE-CENTER MEASURE ENGINE
    // =================================================================
    function getActivePlanSlice(planFloor) {
        const sliceFloor = planFloor === 'basement' ? 'ground' : planFloor;
        return WallService.getFloorPlanSlice(sliceFloor, 1200);
    }

    function computeNearbyWallDistances(wx, wy, slice, maxDistMm) {
        const limit = maxDistMm || 6000;
        const walls = (slice.exteriorWalls || []).concat(slice.internalWalls || []);
        let north = null, south = null, west = null, east = null;

        walls.forEach(w => {
            if (!w) return;
            const x1 = Math.min(w.x1, w.x2), x2 = Math.max(w.x1, w.x2);
            const y1 = Math.min(w.y1, w.y2), y2 = Math.max(w.y1, w.y2);

            // Horizontal span covers wx -> North (-Y) & South (+Y) rays
            if (wx >= x1 - 5 && wx <= x2 + 5) {
                if (y2 <= wy + 2) {
                    const d = wy - y2;
                    if (d >= 0 && d <= limit && (!north || d < north.dist)) {
                        north = { dir: 'N', wallId: w.id, dist: Math.round(d), hitX: wx, hitY: y2 };
                    }
                }
                if (y1 >= wy - 2) {
                    const d = y1 - wy;
                    if (d >= 0 && d <= limit && (!south || d < south.dist)) {
                        south = { dir: 'S', wallId: w.id, dist: Math.round(d), hitX: wx, hitY: y1 };
                    }
                }
            }

            // Vertical span covers wy -> West (+X, Left on 2D) & East (-X, Right on 2D) rays
            if (wy >= y1 - 5 && wy <= y2 + 5) {
                if (x1 >= wx - 2) {
                    const d = x1 - wx;
                    if (d >= 0 && d <= limit && (!west || d < west.dist)) {
                        west = { dir: 'W', wallId: w.id, dist: Math.round(d), hitX: x1, hitY: wy };
                    }
                }
                if (x2 <= wx + 2) {
                    const d = wx - x2;
                    if (d >= 0 && d <= limit && (!east || d < east.dist)) {
                        east = { dir: 'E', wallId: w.id, dist: Math.round(d), hitX: x2, hitY: wy };
                    }
                }
            }
        });

        return { north, south, west, east };
    }

    function formatCmMm(mm) {
        const cm = mm / 10;
        return Number.isInteger(cm) ? `${cm} cm` : `${cm.toFixed(1)} cm`;
    }

    function drawWallDistanceRulers2D(svg, wx, wy, dnMm, slice) {
        const dists = computeNearbyWallDistances(wx, wy, slice, 5500);
        const list = [dists.west, dists.east, dists.north, dists.south].filter(Boolean);
        if (list.length === 0) return dists;

        const sx0 = toSvgX(wx);
        const sy0 = wy;
        const radiusMm = (dnMm || 0) * 0.5;
        const rulersG = svgEl('g', { 'pointer-events': 'none' });

        // Identify nearest horizontal (W/E) and nearest vertical (N/S) walls for primary highlight
        const closestHoriz = (dists.west && dists.east)
            ? (dists.west.dist <= dists.east.dist ? dists.west : dists.east)
            : (dists.west || dists.east);
        const closestVert = (dists.north && dists.south)
            ? (dists.north.dist <= dists.south.dist ? dists.north : dists.south)
            : (dists.north || dists.south);

        list.forEach(hit => {
            if (hit.dist < 15) return;
            const sx1 = toSvgX(hit.hitX);
            const sy1 = hit.hitY;
            const isPrimary = (hit === closestHoriz || hit === closestVert);
            const color = isPrimary ? '#38bdf8' : 'rgba(148, 163, 184, 0.72)';
            const isHoriz = (hit.dir === 'W' || hit.dir === 'E');

            // Dimension ray from pipe center to wall face
            rulersG.appendChild(svgEl('line', {
                x1: sx0, y1: sy0, x2: sx1, y2: sy1,
                stroke: color,
                'stroke-width': isPrimary ? 11 : 7,
                'stroke-dasharray': isPrimary ? '36,22' : '24,24'
            }));

            // Wall face perpendicular tick
            const tick = isPrimary ? 46 : 30;
            if (isHoriz) {
                rulersG.appendChild(svgEl('line', {
                    x1: sx1, y1: sy1 - tick, x2: sx1, y2: sy1 + tick,
                    stroke: color, 'stroke-width': isPrimary ? 12 : 8
                }));
            } else {
                rulersG.appendChild(svgEl('line', {
                    x1: sx1 - tick, y1: sy1, x2: sx1 + tick, y2: sy1,
                    stroke: color, 'stroke-width': isPrimary ? 12 : 8
                }));
            }

            // Label pill at midpoint (with dark outline for clarity)
            const mx = 0.5 * (sx0 + sx1);
            const my = 0.5 * (sy0 + sy1);
            const clearEdge = Math.max(0, Math.round(hit.dist - radiusMm));
            const lblText = (isPrimary && radiusMm > 0 && hit.dist < 2200)
                ? `${hit.dir}: ${formatCmMm(hit.dist)} (clr ${formatCmMm(clearEdge)})`
                : `${hit.dir}: ${formatCmMm(hit.dist)}`;
            const lbl = svgEl('text', {
                x: isHoriz ? mx : (mx + 22),
                y: isHoriz ? (my - 26) : (my + 26),
                fill: isPrimary ? '#e0f2fe' : '#cbd5e1',
                stroke: '#070b14',
                'stroke-width': 26,
                'paint-order': 'stroke fill',
                'font-size': isPrimary ? 78 : 66,
                'font-weight': 700,
                'text-anchor': isHoriz ? 'middle' : 'start',
                'font-family': 'JetBrains Mono, monospace'
            });
            lbl.textContent = lblText;
            rulersG.appendChild(lbl);
        });

        svg.appendChild(rulersG);
        return dists;
    }

    function resolveMeasureSnap2D(rawX, rawY, slice, refPt1) {
        const isSameAsRef = (x, y) => (refPt1 && Math.hypot(x - refPt1.x, y - refPt1.y) < 10);
        const planFloor = getActivePlanFloor();

        // 1. PRIORITY 1: Pipe Centerline Snap (active floor & visible trades only!)
        // 1a. Vertical drop/riser pipe centers & placed fitting centers take top priority
        let bestDrop = null;
        let bestDropDist = 90;
        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            (pipe.fittings || []).forEach(fit => {
                if (!isTradeVisible(fit.trade) || !isFittingOnPlanFloor(fit, planFloor)) return;
                if (!fit.pos || isSameAsRef(fit.pos[0], fit.pos[1])) return;
                const d = Math.hypot(rawX - fit.pos[0], rawY - fit.pos[1]);
                const cap = Math.max(fit.diameterMm * 0.75, 55);
                if (d <= cap && d < bestDropDist) {
                    bestDropDist = d;
                    bestDrop = {
                        x: Math.round(fit.pos[0]),
                        y: Math.round(fit.pos[1]),
                        z: Math.round(fit.pos[2]),
                        snapKind: 'pipe_center',
                        diameterMm: fit.diameterMm,
                        label: `${fit.typeName} Center Ø${fit.diameterMm}`
                    };
                }
            });
            pipe.segments.forEach(seg => {
                if (!isTradeVisible(seg.trade) || !isSegmentOnPlanFloor(seg, planFloor)) return;
                if (!seg.isVertical) return;
                if (isSameAsRef(seg.p1[0], seg.p1[1])) return;
                const d = Math.hypot(rawX - seg.p1[0], rawY - seg.p1[1]);
                const cap = seg.isWater ? Math.max(seg.diameterMm * 1.4, 42) : Math.max(seg.diameterMm * 0.75, 80);
                if (d <= cap && d < bestDropDist) {
                    bestDropDist = d;
                    bestDrop = {
                        x: Math.round(seg.p1[0]),
                        y: Math.round(seg.p1[1]),
                        z: Math.round(seg.p1[2]),
                        snapKind: 'pipe_center',
                        diameterMm: seg.diameterMm,
                        label: `${seg.penetratesUpperConcrete ? 'Drop' : 'Riser'} Center Ø${seg.diameterMm} (${seg.id})`
                    };
                }
            });
        });
        if (bestDrop) return bestDrop;

        // 1b. Pipe joints/endpoints and horizontal pipe centerlines (active floor & visible trades only!)
        let bestJoint = null;
        let bestJointDist = 60;
        let bestPipe = null;
        let bestPipeDist = 85;

        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            pipe.segments.forEach(seg => {
                if (!isTradeVisible(seg.trade) || !isSegmentOnPlanFloor(seg, planFloor)) return;
                if (seg.isVertical) return;
                const jointCap = seg.isWater ? 45 : 65;

                // Segment endpoints / joints
                [seg.p1, seg.p2].forEach(pt => {
                    if (isSameAsRef(pt[0], pt[1])) return;
                    const d = Math.hypot(rawX - pt[0], rawY - pt[1]);
                    if (d <= jointCap && d < bestJointDist) {
                        bestJointDist = d;
                        bestJoint = {
                            x: Math.round(pt[0]),
                            y: Math.round(pt[1]),
                            z: Math.round(pt[2]),
                            snapKind: 'pipe_center',
                            diameterMm: seg.diameterMm,
                            label: `Pipe Joint Center Ø${seg.diameterMm} (${seg.id})`
                        };
                    }
                    if (d <= jointCap + 15 && d < bestPipeDist) {
                        bestPipeDist = d;
                        bestPipe = {
                            x: Math.round(pt[0]),
                            y: Math.round(pt[1]),
                            z: Math.round(pt[2]),
                            snapKind: 'pipe_center',
                            diameterMm: seg.diameterMm,
                            label: `Pipe Joint Center Ø${seg.diameterMm} (${seg.id})`
                        };
                    }
                });

                // Closest point along horizontal pipe barrel centerline
                const dx = seg.p2[0] - seg.p1[0];
                const dy = seg.p2[1] - seg.p1[1];
                const len2 = dx * dx + dy * dy;
                if (len2 > 200) {
                    if (refPt1) {
                        const tRef = ((refPt1.x - seg.p1[0]) * dx + (refPt1.y - seg.p1[1]) * dy) / len2;
                        if (tRef >= 0 && tRef <= 1) {
                            const rx = seg.p1[0] + tRef * dx;
                            const ry = seg.p1[1] + tRef * dy;
                            const rz = seg.p1[2] + tRef * (seg.p2[2] - seg.p1[2]);
                            const dRef = Math.hypot(rawX - rx, rawY - ry);
                            if (!isSameAsRef(rx, ry) && dRef < Math.min(bestPipeDist, 75)) {
                                bestPipeDist = dRef;
                                bestPipe = {
                                    x: Math.round(rx),
                                    y: Math.round(ry),
                                    z: Math.round(rz),
                                    snapKind: 'pipe_center',
                                    diameterMm: seg.diameterMm,
                                    label: `Pipe Center ⊥ Ø${seg.diameterMm} (${seg.id})`
                                };
                            }
                        }
                    }
                    const t = Math.max(0, Math.min(1, ((rawX - seg.p1[0]) * dx + (rawY - seg.p1[1]) * dy) / len2));
                    const px = seg.p1[0] + t * dx;
                    const py = seg.p1[1] + t * dy;
                    const pz = seg.p1[2] + t * (seg.p2[2] - seg.p1[2]);
                    const d = Math.hypot(rawX - px, rawY - py);
                    const cap = seg.isWater ? Math.max(seg.diameterMm * 1.4, 42) : Math.max(seg.diameterMm * 0.7, 75);
                    if (!isSameAsRef(px, py) && d <= cap && d < bestPipeDist) {
                        bestPipeDist = d;
                        bestPipe = {
                            x: Math.round(px),
                            y: Math.round(py),
                            z: Math.round(pz),
                            snapKind: 'pipe_center',
                            diameterMm: seg.diameterMm,
                            label: `Pipe Center Ø${seg.diameterMm} (${seg.id})`
                        };
                    }
                }
            });
        });
        if (bestJoint) return bestJoint;
        if (bestPipe) return bestPipe;

        // 2. PRIORITY 2: Wall Corner Snap
        const walls = (slice.exteriorWalls || []).concat(slice.internalWalls || []);
        let bestCorner = null;
        let bestCornerDist = 145;
        walls.forEach(w => {
            if (!w) return;
            const corners = [
                [w.x1, w.y1], [w.x2, w.y1], [w.x2, w.y2], [w.x1, w.y2]
            ];
            corners.forEach(c => {
                const d = Math.hypot(rawX - c[0], rawY - c[1]);
                if (d < bestCornerDist) {
                    bestCornerDist = d;
                    bestCorner = {
                        x: Math.round(c[0]),
                        y: Math.round(c[1]),
                        z: null,
                        snapKind: 'corner',
                        label: `Wall Corner (${w.id})`
                    };
                }
            });
        });
        if (bestCorner) return bestCorner;

        // 3. PRIORITY 3: Wall Face Snap (with 90-degree perpendicular foot from refPt1 when nearby)
        let bestWall = null;
        let bestWallDist = 135;
        walls.forEach(w => {
            if (!w) return;
            const x1 = Math.min(w.x1, w.x2), x2 = Math.max(w.x1, w.x2);
            const y1 = Math.min(w.y1, w.y2), y2 = Math.max(w.y1, w.y2);
            const edges = [
                { ax: 'x', a: x1, b: x2, fixed: y1 },
                { ax: 'x', a: x1, b: x2, fixed: y2 },
                { ax: 'y', a: y1, b: y2, fixed: x1 },
                { ax: 'y', a: y1, b: y2, fixed: x2 }
            ];
            edges.forEach(ed => {
                if (ed.ax === 'x') {
                    const cx = Math.max(ed.a, Math.min(ed.b, rawX));
                    const d = Math.hypot(rawX - cx, rawY - ed.fixed);
                    if (d < bestWallDist) {
                        let snapX = cx;
                        let perp = false;
                        if (refPt1 && refPt1.x >= ed.a && refPt1.x <= ed.b && Math.abs(rawX - refPt1.x) < 220) {
                            snapX = refPt1.x;
                            perp = true;
                        }
                        bestWallDist = d;
                        bestWall = {
                            x: Math.round(snapX),
                            y: Math.round(ed.fixed),
                            z: null,
                            snapKind: perp ? 'wall_perp' : 'wall',
                            label: `Wall ${perp ? '⊥ ' : ''}(${w.id})`
                        };
                    }
                } else {
                    const cy = Math.max(ed.a, Math.min(ed.b, rawY));
                    const d = Math.hypot(rawX - ed.fixed, rawY - cy);
                    if (d < bestWallDist) {
                        let snapY = cy;
                        let perp = false;
                        if (refPt1 && refPt1.y >= ed.a && refPt1.y <= ed.b && Math.abs(rawY - refPt1.y) < 220) {
                            snapY = refPt1.y;
                            perp = true;
                        }
                        bestWallDist = d;
                        bestWall = {
                            x: Math.round(ed.fixed),
                            y: Math.round(snapY),
                            z: null,
                            snapKind: perp ? 'wall_perp' : 'wall',
                            label: `Wall ${perp ? '⊥ ' : ''}(${w.id})`
                        };
                    }
                }
            });
        });
        if (bestWall) return bestWall;

        // 4. Fallback: 10 mm precision free snap
        return {
            x: Math.round(rawX / 10) * 10,
            y: Math.round(rawY / 10) * 10,
            z: null,
            snapKind: 'free',
            label: 'Point'
        };
    }

    function updateMeasureReadoutUI() {
        const box = document.getElementById('measure-readout-box');
        const mainEl = document.getElementById('measure-readout-main');
        const subEl = document.getElementById('measure-readout-sub');
        if (!box || !mainEl || !subEl) return;

        const m = state.measure;
        const active = (state.toolMode === 'measure' || !!m.pt1);
        box.classList.toggle('visible', active);
        if (!active) return;

        const p2 = m.pt2 || (state.toolMode === 'measure' ? m.hoverPt : null);
        if (!m.pt1) {
            mainEl.textContent = m.hoverPt
                ? `Hover: ${m.hoverPt.label} [${m.hoverPt.x}, ${m.hoverPt.y}]`
                : 'Click Point 1 (Pipe Center, Wall, or Corner)';
            subEl.textContent = 'Pipes snap automatically to exact centerline.';
            return;
        }
        if (!p2) {
            mainEl.textContent = `P1: ${m.pt1.label} — click Point 2`;
            subEl.textContent = `P1 = [${m.pt1.x}, ${m.pt1.y}] mm`;
            return;
        }

        const dx = Math.abs(p2.x - m.pt1.x);
        const dy = Math.abs(p2.y - m.pt1.y);
        const dist2D = Math.round(Math.hypot(dx, dy));
        let mainTxt = `${formatCmMm(dist2D)} (${dist2D} mm)`;
        if (m.pt1.z !== null && p2.z !== null) {
            const dz = Math.abs(p2.z - m.pt1.z);
            if (dz > 2) {
                const dist3D = Math.round(Math.hypot(dx, dy, dz));
                mainTxt += ` • 3D: ${formatCmMm(dist3D)}`;
            }
        }
        mainEl.textContent = mainTxt;
        subEl.textContent = `${m.pt1.label} → ${p2.label} | ΔX=${formatCmMm(dx)}, ΔY=${formatCmMm(dy)}`;
    }

    function drawMeasureOverlay2D(svg) {
        const m = state.measure;
        const p1 = m.pt1;
        const p2 = m.pt2 || (state.toolMode === 'measure' ? m.hoverPt : null);
        if (!p1 && !(state.toolMode === 'measure' && m.hoverPt)) return;

        const g = svgEl('g', { 'pointer-events': 'none' });

        function drawSnapMarker(pt, accent, tagPrefix) {
            const sx = toSvgX(pt.x);
            const sy = pt.y;
            const isPipe = pt.snapKind === 'pipe_center';
            g.appendChild(svgEl('circle', {
                cx: sx, cy: sy,
                r: isPipe ? 64 : 44,
                fill: isPipe ? 'rgba(251, 146, 60, 0.28)' : 'rgba(16, 185, 129, 0.25)',
                stroke: isPipe ? '#fb923c' : accent,
                'stroke-width': 12
            }));
            g.appendChild(svgEl('line', { x1: sx - 52, y1: sy, x2: sx + 52, y2: sy, stroke: '#ffffff', 'stroke-width': 9 }));
            g.appendChild(svgEl('line', { x1: sx, y1: sy - 52, x2: sx, y2: sy + 52, stroke: '#ffffff', 'stroke-width': 9 }));
            if (tagPrefix) {
                const t = svgEl('text', {
                    x: sx, y: sy + (isPipe ? 118 : 96),
                    fill: isPipe ? '#fed7aa' : '#a7f3d0',
                    stroke: '#070b14',
                    'stroke-width': 24,
                    'paint-order': 'stroke fill',
                    'font-size': 70,
                    'font-weight': 700,
                    'text-anchor': 'middle',
                    'font-family': 'JetBrains Mono, monospace'
                });
                t.textContent = `${tagPrefix}: ${pt.label}`;
                g.appendChild(t);
            }
        }

        if (!p1 && m.hoverPt) {
            drawSnapMarker(m.hoverPt, '#34d399', 'P1');
            svg.appendChild(g);
            return;
        }

        drawSnapMarker(p1, '#34d399', 'P1');
        if (p2) {
            const sx1 = toSvgX(p1.x), sy1 = p1.y;
            const sx2 = toSvgX(p2.x), sy2 = p2.y;
            const dx = Math.abs(p2.x - p1.x);
            const dy = Math.abs(p2.y - p1.y);
            const dist2D = Math.round(Math.hypot(dx, dy));

            // Faint ΔX / ΔY right-triangle projection guides if angled
            if (dx >= 25 && dy >= 25) {
                g.appendChild(svgEl('line', {
                    x1: sx1, y1: sy1, x2: sx2, y2: sy1,
                    stroke: 'rgba(52, 211, 153, 0.45)', 'stroke-width': 8, 'stroke-dasharray': '24,20'
                }));
                g.appendChild(svgEl('line', {
                    x1: sx2, y1: sy1, x2: sx2, y2: sy2,
                    stroke: 'rgba(52, 211, 153, 0.45)', 'stroke-width': 8, 'stroke-dasharray': '24,20'
                }));
                const dxLbl = svgEl('text', {
                    x: 0.5 * (sx1 + sx2), y: sy1 - 24,
                    fill: '#6ee7b7', stroke: '#070b14', 'stroke-width': 22, 'paint-order': 'stroke fill',
                    'font-size': 64, 'font-weight': 700, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
                });
                dxLbl.textContent = `ΔX ${formatCmMm(dx)}`;
                g.appendChild(dxLbl);

                const dyLbl = svgEl('text', {
                    x: sx2 + 24, y: 0.5 * (sy1 + sy2) + 22,
                    fill: '#6ee7b7', stroke: '#070b14', 'stroke-width': 22, 'paint-order': 'stroke fill',
                    'font-size': 64, 'font-weight': 700, 'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace'
                });
                dyLbl.textContent = `ΔY ${formatCmMm(dy)}`;
                g.appendChild(dyLbl);
            }

            // Primary dimension line (dark halo + bright emerald stroke)
            g.appendChild(svgEl('line', {
                x1: sx1, y1: sy1, x2: sx2, y2: sy2,
                stroke: '#070b14', 'stroke-width': 28, 'stroke-linecap': 'round'
            }));
            g.appendChild(svgEl('line', {
                x1: sx1, y1: sy1, x2: sx2, y2: sy2,
                stroke: '#10b981', 'stroke-width': 14, 'stroke-linecap': 'round',
                'stroke-dasharray': m.pt2 ? 'none' : '40,22'
            }));

            drawSnapMarker(p2, '#34d399', m.pt2 ? 'P2' : 'TO');

            // Main distance label at midpoint
            const mx = 0.5 * (sx1 + sx2);
            const my = 0.5 * (sy1 + sy2);
            const mainLbl = svgEl('text', {
                x: mx, y: my - 42,
                fill: '#ffffff',
                stroke: '#064e3b',
                'stroke-width': 34,
                'paint-order': 'stroke fill',
                'font-size': 96,
                'font-weight': 800,
                'text-anchor': 'middle',
                'font-family': 'JetBrains Mono, monospace'
            });
            mainLbl.textContent = `${formatCmMm(dist2D)} (${dist2D} mm)`;
            g.appendChild(mainLbl);
        }

        svg.appendChild(g);
    }

    function insetSegEndpoints3D(p1, p2, insetStartMm, insetEndMm) {
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = p2[2] - p1[2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 1 || (insetStartMm <= 0 && insetEndMm <= 0)) return [p1, p2];
        const s = Math.min(Math.max(0, insetStartMm), len * 0.44);
        const e = Math.min(Math.max(0, insetEndMm), len * 0.44);
        if (s + e >= len - 2) return [p1, p2];
        const ux = dx / len, uy = dy / len, uz = dz / len;
        return [
            [p1[0] + ux * s, p1[1] + uy * s, p1[2] + uz * s],
            [p2[0] - ux * e, p2[1] - uy * e, p2[2] - uz * e]
        ];
    }

    function drawDevicePortElbow2D(parentG, el, projectFn, opts) {
        if (!el || !Array.isArray(el.arcPts) || el.arcPts.length < 2) return;
        const o = opts || {};
        const isSel = !!o.isSelected;
        const isGhosted = !!o.isGhosted;
        const sysSpec = PipeStore.getSystemSpec(el.segSys);
        const isWater = !!sysSpec.isWater;
        const pts2D = el.arcPts.map(projectFn);
        const avgDn = 0.5 * ((el.portDn || 25) + (el.segDn || 25));
        const sw = isWater ? Math.max(avgDn + 4, 24) : Math.max(avgDn + 4, 44);
        const g = svgEl('g', {
            opacity: isGhosted ? '0.24' : '1',
            'pointer-events': 'none',
            'data-device-elbow': `${el.fittingId}:${el.portId}`,
            'data-seg-id': el.segId || ''
        });

        let maxSpan = 0;
        for (let i = 1; i < pts2D.length; i++) {
            const d = Math.hypot(pts2D[i][0] - pts2D[0][0], pts2D[i][1] - pts2D[0][1]);
            if (d > maxSpan) maxSpan = d;
        }

        if (maxSpan < 4) {
            const [cx, cy] = pts2D[0];
            g.appendChild(svgEl('circle', {
                cx: cx.toFixed(1), cy: cy.toFixed(1),
                r: (sw * 0.55).toFixed(1),
                fill: el.socketColorHex || sysSpec.socketColorHex,
                stroke: isSel ? '#ffffff' : (el.borderHex || sysSpec.borderHex),
                'stroke-width': isSel ? 12 : 7
            }));
            parentG.appendChild(g);
            return;
        }

        const dStr = pts2D.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
        g.appendChild(svgEl('path', {
            d: dStr,
            fill: 'none',
            stroke: isSel ? '#ffffff' : (el.borderHex || '#070b14'),
            'stroke-width': sw + (isSel ? 18 : 10),
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round'
        }));
        g.appendChild(svgEl('path', {
            d: dStr,
            fill: 'none',
            stroke: isSel ? sysSpec.highlightHex : (el.socketColorHex || sysSpec.socketColorHex),
            'stroke-width': sw,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round'
        }));
        g.appendChild(svgEl('path', {
            d: dStr,
            fill: 'none',
            stroke: '#ffffff',
            'stroke-width': Math.max(4, sw * 0.16),
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            opacity: '0.42'
        }));

        // Crisp union / press collar ticks at both elbow ends (E0 on device stub, E1 on pipe)
        const ends = [
            { a: pts2D[0], b: pts2D[1], halfW: Math.max((el.portDn || 25) * 0.5 + 7, 16) },
            { a: pts2D[pts2D.length - 1], b: pts2D[pts2D.length - 2], halfW: Math.max((el.segDn || 25) * 0.5 + 7, 16) }
        ];
        ends.forEach(en => {
            const tx = en.b[0] - en.a[0], ty = en.b[1] - en.a[1];
            const tl = Math.hypot(tx, ty);
            if (tl < 1.5) return;
            const nx = -ty / tl, ny = tx / tl;
            g.appendChild(svgEl('line', {
                x1: (en.a[0] - nx * en.halfW).toFixed(1),
                y1: (en.a[1] - ny * en.halfW).toFixed(1),
                x2: (en.a[0] + nx * en.halfW).toFixed(1),
                y2: (en.a[1] + ny * en.halfW).toFixed(1),
                stroke: '#0f172a',
                'stroke-width': isWater ? 11 : 16,
                'stroke-linecap': 'round'
            }));
            g.appendChild(svgEl('line', {
                x1: (en.a[0] - nx * (en.halfW - 2)).toFixed(1),
                y1: (en.a[1] - ny * (en.halfW - 2)).toFixed(1),
                x2: (en.a[0] + nx * (en.halfW - 2)).toFixed(1),
                y2: (en.a[1] + ny * (en.halfW - 2)).toFixed(1),
                stroke: '#e2e8f0',
                'stroke-width': isWater ? 5 : 8,
                'stroke-linecap': 'round'
            }));
        });

        parentG.appendChild(g);
    }

    function drawShutoffValveSymbol2D(fg, fit, geom, projectFn, isSel, isPrev) {
        const ports = Array.isArray(geom.ports) ? geom.ports : [];
        const pCenter = projectFn(fit.pos);
        const pA = ports[0] ? projectFn(ports[0].pt) : pCenter;
        const pB = ports[1] ? projectFn(ports[1].pt) : pCenter;
        const dx = pB[0] - pA[0];
        const dy = pB[1] - pA[1];
        const span = Math.hypot(dx, dy);
        const sysSpec = PipeStore.getSystemSpec(fit.system);
        const handleCol = fit.system === 'hot_water'
            ? '#ef4444'
            : (fit.system === 'recirculation' ? '#a855f7' : '#3b82f6');
        const brassFill = isSel ? '#fde047' : '#eab308';
        const brassStroke = isSel ? '#ffffff' : '#422006';
        const cursorStyle = (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : '';
        const vG = svgEl('g', {
            'data-valve-symbol': isPrev ? 'preview' : (fit.id || 'valve'),
            style: cursorStyle
        });

        if (span >= 14) {
            // Standard ISO MEP Inline Shut-Off Valve Bowtie Symbol (▷◁) + Color-Coded Lever Handle!
            const ux = dx / span, uy = dy / span;
            const nx = -uy, ny = ux;
            const halfLen = Math.max(span * 0.55, 36);
            const halfW = Math.max((fit.diameterMm || 20) * 1.05, 30);
            const ax = pCenter[0] - ux * halfLen, ay = pCenter[1] - uy * halfLen;
            const bx = pCenter[0] + ux * halfLen, by = pCenter[1] + uy * halfLen;

            const t1Pts = `${(ax - nx * halfW).toFixed(1)},${(ay - ny * halfW).toFixed(1)} ${(ax + nx * halfW).toFixed(1)},${(ay + ny * halfW).toFixed(1)} ${pCenter[0].toFixed(1)},${pCenter[1].toFixed(1)}`;
            const t2Pts = `${(bx - nx * halfW).toFixed(1)},${(by - ny * halfW).toFixed(1)} ${(bx + nx * halfW).toFixed(1)},${(by + ny * halfW).toFixed(1)} ${pCenter[0].toFixed(1)},${pCenter[1].toFixed(1)}`;

            vG.appendChild(svgEl('polygon', {
                points: t1Pts,
                fill: brassFill, stroke: brassStroke,
                'stroke-width': isSel ? 12 : 8, 'stroke-linejoin': 'round'
            }));
            vG.appendChild(svgEl('polygon', {
                points: t2Pts,
                fill: brassFill, stroke: brassStroke,
                'stroke-width': isSel ? 12 : 8, 'stroke-linejoin': 'round'
            }));

            const sSign = fit.flip ? -1 : 1;
            const stemLen = halfW + 24;
            const sx = pCenter[0] + nx * sSign * stemLen;
            const sy = pCenter[1] + ny * sSign * stemLen;
            vG.appendChild(svgEl('line', {
                x1: pCenter[0].toFixed(1), y1: pCenter[1].toFixed(1),
                x2: sx.toFixed(1), y2: sy.toFixed(1),
                stroke: brassStroke, 'stroke-width': 12, 'stroke-linecap': 'round'
            }));
            const levHalf = Math.max(halfLen * 0.92, 34);
            const lx1 = fit.valveClosed ? (sx - nx * sSign * 14) : (sx - ux * (levHalf * 0.28));
            const ly1 = fit.valveClosed ? (sy - ny * sSign * 14) : (sy - uy * (levHalf * 0.28));
            const lx2 = fit.valveClosed ? (sx + nx * sSign * levHalf) : (sx + ux * sSign * levHalf);
            const ly2 = fit.valveClosed ? (sy + ny * sSign * levHalf) : (sy + uy * sSign * levHalf);
            vG.appendChild(svgEl('line', {
                x1: lx1.toFixed(1), y1: ly1.toFixed(1),
                x2: lx2.toFixed(1), y2: ly2.toFixed(1),
                stroke: '#070b14', 'stroke-width': 22, 'stroke-linecap': 'round'
            }));
            vG.appendChild(svgEl('line', {
                x1: lx1.toFixed(1), y1: ly1.toFixed(1),
                x2: lx2.toFixed(1), y2: ly2.toFixed(1),
                stroke: handleCol, 'stroke-width': 13, 'stroke-linecap': 'round'
            }));
            vG.appendChild(svgEl('circle', {
                cx: pCenter[0].toFixed(1), cy: pCenter[1].toFixed(1), r: 12,
                fill: handleCol, stroke: '#ffffff', 'stroke-width': 4
            }));
        } else {
            // End-on projection (vertical riser valve seen in Top-Down 2D Plan) -> crisp brass collar + protruding lever!
            const rC = Math.max((fit.diameterMm || 20) * 0.92, 26);
            vG.appendChild(svgEl('circle', {
                cx: pCenter[0].toFixed(1), cy: pCenter[1].toFixed(1), r: rC.toFixed(1),
                fill: brassFill, stroke: brassStroke, 'stroke-width': isSel ? 12 : 8
            }));
            const rad = ((Number(fit.yawDeg) || 0) * Math.PI) / 180;
            const sSign = fit.flip ? -1 : 1;
            const dirWorldX = -Math.sin(rad) * sSign;
            const dirWorldY = Math.cos(rad) * sSign;
            const pTip = projectFn([fit.pos[0] + dirWorldX * (rC + 42), fit.pos[1] + dirWorldY * (rC + 42), fit.pos[2]]);
            vG.appendChild(svgEl('line', {
                x1: pCenter[0].toFixed(1), y1: pCenter[1].toFixed(1),
                x2: pTip[0].toFixed(1), y2: pTip[1].toFixed(1),
                stroke: '#070b14', 'stroke-width': 22, 'stroke-linecap': 'round'
            }));
            vG.appendChild(svgEl('line', {
                x1: pCenter[0].toFixed(1), y1: pCenter[1].toFixed(1),
                x2: pTip[0].toFixed(1), y2: pTip[1].toFixed(1),
                stroke: handleCol, 'stroke-width': 13, 'stroke-linecap': 'round'
            }));
            vG.appendChild(svgEl('circle', {
                cx: pCenter[0].toFixed(1), cy: pCenter[1].toFixed(1), r: 11,
                fill: sysSpec.colorHex, stroke: '#ffffff', 'stroke-width': 4
            }));
        }

        if (isPrev) {
            vG.appendChild(svgEl('circle', {
                cx: pCenter[0].toFixed(1), cy: pCenter[1].toFixed(1),
                r: Math.max((fit.diameterMm || 20) * 1.45, 48).toFixed(1),
                fill: 'rgba(250, 204, 21, 0.14)', stroke: '#facc15',
                'stroke-width': 8, 'stroke-dasharray': '18,12', 'pointer-events': 'none'
            }));
        }
        fg.appendChild(vG);
    }

    function render2DElevation(svg, sc, planFloor) {
        const isFront = (state.view2DMode === 'front_xz');
        const cutDepth = getElevDepthCoord();
        svg.setAttribute('data-view2d', state.view2DMode);

        // Horizontal extent of the active room in elevation U-coordinates
        const uRoomA = isFront
            ? (state.elevFlip ? sc.xMin : toSvgX(sc.xMax))
            : (state.elevFlip ? -sc.yMax : sc.yMin);
        const uRoomB = isFront
            ? (state.elevFlip ? sc.xMax : toSvgX(sc.xMin))
            : (state.elevFlip ? -sc.yMin : sc.yMax);
        const uMinRoom = Math.min(uRoomA, uRoomB);
        const uMaxRoom = Math.max(uRoomA, uRoomB);

        // 1. Elevation Grid (500 mm major, 100 mm minor when zoomed)
        const gridG = svgEl('g', { opacity: '0.48', 'pointer-events': 'none' });
        const step = state.vb.w < 4200 ? 100 : 500;
        const uStart = Math.floor((state.vb.x - 500) / step) * step;
        const uEnd = Math.ceil((state.vb.x + state.vb.w + 500) / step) * step;
        const vStart = Math.floor((state.vb.y - 500) / step) * step;
        const vEnd = Math.ceil((state.vb.y + state.vb.h + 500) / step) * step;
        for (let u = uStart; u <= uEnd; u += step) {
            const isMaj = (Math.abs(u) % 500 === 0);
            gridG.appendChild(svgEl('line', {
                x1: u, y1: vStart, x2: u, y2: vEnd,
                stroke: isMaj ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.06)',
                'stroke-width': isMaj ? 7 : 3.5
            }));
        }
        for (let v = vStart; v <= vEnd; v += step) {
            const isMaj = (Math.abs(v) % 500 === 0);
            gridG.appendChild(svgEl('line', {
                x1: uStart, y1: v, x2: uEnd, y2: v,
                stroke: isMaj ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.06)',
                'stroke-width': isMaj ? 7 : 3.5
            }));
        }
        svg.appendChild(gridG);

        // 2. Architectural Floor Slabs & Ceiling Datum Bands
        const bandsG = svgEl('g', { 'pointer-events': 'none', 'data-layer': 'elev-slabs' });
        const bandU0 = uMinRoom - 320;
        const bandU1 = uMaxRoom + 320;
        const bandW = bandU1 - bandU0;

        // Lower Floor Concrete + Insulation + Screed + Flooring Bands (-420..0 mm: 20+13+7+2 = 42 cm)
        const lowerBands = [
            { z0: -420, z1: -220, fill: 'rgba(100, 116, 139, 0.56)', stroke: '#94a3b8', sw: 10 },
            { z0: -220, z1: -90, fill: 'rgba(250, 204, 21, 0.22)', stroke: '#facc15', sw: 7 },
            { z0: -90, z1: -20, fill: 'rgba(203, 213, 225, 0.20)', stroke: '#cbd5e1', sw: 7 },
            { z0: -20, z1: 0, fill: 'rgba(245, 158, 11, 0.36)', stroke: '#f59e0b', sw: 6 }
        ];
        lowerBands.forEach(bd => {
            bandsG.appendChild(svgEl('rect', {
                x: bandU0, y: -bd.z1, width: bandW, height: bd.z1 - bd.z0,
                fill: bd.fill, stroke: bd.stroke, 'stroke-width': bd.sw
            }));
        });

        // Upper Concrete + Insulation + Screed + Flooring Bands (2960..3330 mm)
        const upperBands = [
            { z0: 2960, z1: 3160, fill: 'rgba(100, 116, 139, 0.56)', stroke: '#94a3b8', sw: 10 },
            { z0: 3160, z1: 3240, fill: 'rgba(250, 204, 21, 0.20)', stroke: '#facc15', sw: 7 },
            { z0: 3240, z1: 3310, fill: 'rgba(203, 213, 225, 0.18)', stroke: '#cbd5e1', sw: 7 },
            { z0: 3310, z1: 3330, fill: 'rgba(245, 158, 11, 0.34)', stroke: '#f59e0b', sw: 6 }
        ];
        upperBands.forEach(bd => {
            bandsG.appendChild(svgEl('rect', {
                x: bandU0, y: -bd.z1, width: bandW, height: bd.z1 - bd.z0,
                fill: bd.fill, stroke: bd.stroke, 'stroke-width': bd.sw
            }));
        });

        // Upper Ceiling Soffit (+6300 mm)
        bandsG.appendChild(svgEl('line', {
            x1: bandU0, y1: -PipeStore.UPPER_CEILING_Z, x2: bandU1, y2: -PipeStore.UPPER_CEILING_Z,
            stroke: '#38bdf8', 'stroke-width': 12, 'stroke-dasharray': '60,36'
        }));

        // Active Ceiling Route Guide Line (Ground +2.82m or Upper +6.08m)
        const activeCeilZ = getCeilingPlaneZ(planFloor);
        bandsG.appendChild(svgEl('line', {
            x1: bandU0, y1: -activeCeilZ, x2: bandU1, y2: -activeCeilZ,
            stroke: 'rgba(34, 211, 238, 0.45)', 'stroke-width': 7, 'stroke-dasharray': '36,28'
        }));

        // Left-Edge Elevation Datum Labels
        const datumMarks = [
            { z: -420, text: '-0.42m Conc Bot', col: '#94a3b8' },
            { z: -220, text: '-0.22m Concrete', col: '#cbd5e1' },
            { z: -90, text: '-0.09m Insul', col: '#facc15' },
            { z: 0, text: '±0.00m Floor', col: '#fbbf24' },
            { z: 1550, text: '+1.55m Wall/HRV', col: '#64748b' },
            { z: getCeilingPlaneZ('ground'), text: `+${(getCeilingPlaneZ('ground') / 1000).toFixed(2)}m Ceil Duct`, col: '#38bdf8' },
            { z: 2960, text: '+2.96m Concrete', col: '#cbd5e1' },
            { z: 3160, text: '+3.16m Insul', col: '#facc15' },
            { z: 3310, text: '+3.31m Jastrych', col: '#fbbf24' },
            { z: getCeilingPlaneZ('first'), text: `+${(getCeilingPlaneZ('first') / 1000).toFixed(2)}m Ceil Duct`, col: '#38bdf8' },
            { z: 6300, text: '+6.30m Ceiling', col: '#7dd3fc' }
        ];
        datumMarks.forEach(dm => {
            const vy = -dm.z;
            if (vy < state.vb.y - 120 || vy > state.vb.y + state.vb.h + 120) return;
            const t = svgEl('text', {
                x: uMinRoom - 345, y: vy + 24,
                fill: dm.col, 'font-size': 70, 'font-weight': 700,
                'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
            });
            t.textContent = dm.text;
            bandsG.appendChild(t);
        });

        // Direction Header Tag (West<->East or North<->South)
        const leftDir = isFront ? (state.elevFlip ? '← EAST (-X)' : '← WEST (+X)') : (state.elevFlip ? '← SOUTH (+Y)' : '← NORTH (-Y)');
        const rightDir = isFront ? (state.elevFlip ? 'WEST (+X) →' : 'EAST (-X) →') : (state.elevFlip ? 'NORTH (-Y) →' : 'SOUTH (+Y) →');
        const dirY = state.vb.y + 140;
        const dL = svgEl('text', {
            x: uMinRoom + 40, y: dirY, fill: '#7dd3fc', 'font-size': 86, 'font-weight': 800,
            'text-anchor': 'start', 'font-family': 'JetBrains Mono, monospace'
        });
        dL.textContent = leftDir;
        bandsG.appendChild(dL);
        const dR = svgEl('text', {
            x: uMaxRoom - 40, y: dirY, fill: '#7dd3fc', 'font-size': 86, 'font-weight': 800,
            'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace'
        });
        dR.textContent = rightDir;
        bandsG.appendChild(dR);
        svg.appendChild(bandsG);

        // 3. Walls in Section (Cut by Plane) & Background Elevation Walls with True Door/Window Openings
        const bgWallsG = svgEl('g', { 'pointer-events': 'none', 'data-layer': 'elev-bg-walls' });
        const secWallsG = svgEl('g', { 'pointer-events': 'none', 'data-layer': 'elev-sec-walls' });
        ALL_WALLS.forEach(w => {
            if (!w || w.id === 'WALL_BAND') return;
            if (!wallOverlapsScope(w, sc)) return;
            if (planFloor === 'ground' && w.floor === 'basement') return;
            if (planFloor === 'first' && w.floor === 'basement') return;
            const zBot = (w.zBottom !== undefined) ? w.zBottom : 0;
            const zTop = (w.zTop !== undefined) ? w.zTop : 2960;
            const isParallel = isFront ? (w.axis === 'x') : (w.axis === 'y');

            if (!isParallel) {
                // Perpendicular wall: check if cutDepth slices through this wall's length!
                const dMin = isFront ? w.y1 : w.x1;
                const dMax = isFront ? w.y2 : w.x2;
                if (cutDepth < dMin - 180 || cutDepth > dMax + 180) return;
                const a = isFront ? worldToElevUV(w.x1, cutDepth, zTop)[0] : worldToElevUV(cutDepth, w.y1, zTop)[0];
                const b = isFront ? worldToElevUV(w.x2, cutDepth, zTop)[0] : worldToElevUV(cutDepth, w.y2, zTop)[0];
                const rx = Math.min(a, b), rw = Math.max(20, Math.abs(b - a));
                const isActiveFl = (w.floor === planFloor || sc.floor === 'all');
                secWallsG.appendChild(svgEl('rect', {
                    x: rx, y: -zTop, width: rw, height: zTop - zBot,
                    fill: isActiveFl ? '#334155' : 'rgba(51, 65, 85, 0.24)',
                    stroke: isActiveFl ? '#94a3b8' : 'rgba(148, 163, 184, 0.26)',
                    'stroke-width': isActiveFl ? 10 : 6
                }));
            } else {
                // Parallel wall: draw architectural backdrop + real 3D door & window openings!
                const wDepthMid = isFront ? 0.5 * (w.y1 + w.y2) : 0.5 * (w.x1 + w.x2);
                const inRoomDepth = isFront
                    ? (wDepthMid >= sc.yMin - 300 && wDepthMid <= sc.yMax + 300)
                    : (wDepthMid >= sc.xMin - 300 && wDepthMid <= sc.xMax + 300);
                if (!inRoomDepth) return;
                const isActiveFl = (w.floor === planFloor || sc.floor === 'all');
                if (!isActiveFl) return;
                const s0 = Math.max(isFront ? sc.xMin : sc.yMin, isFront ? w.x1 : w.y1);
                const s1 = Math.min(isFront ? sc.xMax : sc.yMax, isFront ? w.x2 : w.y2);
                if (s1 - s0 < 40) return;
                const uA = isFront ? worldToElevUV(s0, wDepthMid, zTop)[0] : worldToElevUV(wDepthMid, s0, zTop)[0];
                const uB = isFront ? worldToElevUV(s1, wDepthMid, zTop)[0] : worldToElevUV(wDepthMid, s1, zTop)[0];
                const nearCut = Math.abs(wDepthMid - cutDepth) <= 420;
                bgWallsG.appendChild(svgEl('rect', {
                    x: Math.min(uA, uB), y: -zTop, width: Math.abs(uB - uA), height: zTop - zBot,
                    fill: nearCut ? 'rgba(51, 65, 85, 0.24)' : 'rgba(30, 41, 59, 0.14)',
                    stroke: nearCut ? 'rgba(148, 163, 184, 0.35)' : 'rgba(148, 163, 184, 0.16)',
                    'stroke-width': 6
                }));
                // Draw real Door & Window openings on this wall
                (w.openings || []).filter(op => op && op.active !== false).forEach(op => {
                    const os0 = Math.max(s0, Math.min(op.start, op.end));
                    const os1 = Math.min(s1, Math.max(op.start, op.end));
                    if (os1 - os0 < 40) return;
                    const oz0 = (op.zMin !== undefined) ? op.zMin : zBot;
                    const oz1 = (op.zMax !== undefined) ? op.zMax : zTop;
                    const ouA = isFront ? worldToElevUV(os0, wDepthMid, oz1)[0] : worldToElevUV(wDepthMid, os0, oz1)[0];
                    const ouB = isFront ? worldToElevUV(os1, wDepthMid, oz1)[0] : worldToElevUV(wDepthMid, os1, oz1)[0];
                    const isWin = (op.kind === 'window');
                    bgWallsG.appendChild(svgEl('rect', {
                        x: Math.min(ouA, ouB), y: -oz1,
                        width: Math.abs(ouB - ouA), height: Math.max(20, oz1 - oz0),
                        fill: isWin ? 'rgba(56, 189, 248, 0.16)' : 'rgba(251, 191, 36, 0.11)',
                        stroke: isWin ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 191, 36, 0.52)',
                        'stroke-width': 8,
                        'stroke-dasharray': isWin ? 'none' : '32,20'
                    }));
                });
            }
        });
        svg.appendChild(bgWallsG);
        svg.appendChild(secWallsG);

        // 4. Pipes, Ducts, Elbows, HRV Wall Units & Manifolds in True Elevation!
        const pipesG = svgEl('g', { 'data-layer': 'pipes' });
        const flatSegEntries = [];
        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            const isSelPipe = pipe.id === state.selectedPipeId;
            (pipe.segments || []).forEach(seg => {
                if (!isTradeVisible(seg.trade)) return;
                if (!isElevPointInScope(seg.p1[0], seg.p1[1], sc) && !isElevPointInScope(seg.p2[0], seg.p2[1], sc)) return;
                const dMid = 0.5 * (worldToElevDepth(seg.p1[0], seg.p1[1]) + worldToElevDepth(seg.p2[0], seg.p2[1]));
                const depthDiff = Math.abs(dMid - cutDepth);
                if (!state.elevShowAllDepth && depthDiff > 450) return;
                const isNear = depthDiff <= 450;
                flatSegEntries.push({ pipe, seg, isSelPipe, isNear, depthDiff, order: (isNear ? 100 : 0) + (seg.trade === state.activeTrade ? 20 : 0) });
            });
        });
        flatSegEntries.sort((a, b) => a.order - b.order);

        flatSegEntries.forEach(({ pipe, seg, isSelPipe, isNear }) => {
            const isSelSeg = isSelPipe && seg.id === state.selectedSegId;
            const sysSpec = PipeStore.getSystemSpec(seg.system);
            const isWater = !!sysSpec.isWater;
            const isRecup = !!sysSpec.isRecuperation;
            const isFlat = (seg.profile === 'oval' || seg.profile === 'rect');
            const isGhosted = isTradeGhosted(seg.trade) || !isNear;
            const opVal = isGhosted ? (isNear ? 0.24 : 0.22) : 1;
            const [uFull1, vFull1] = worldToElevUV(seg.p1[0], seg.p1[1], seg.p1[2]);
            const [uFull2, vFull2] = worldToElevUV(seg.p2[0], seg.p2[1], seg.p2[2]);
            const spanUV = Math.hypot(uFull2 - uFull1, vFull2 - vFull1);
            const p1D = seg.drawP1 || seg.p1;
            const p2D = seg.drawP2 || seg.p2;
            const [u1, v1] = worldToElevUV(p1D[0], p1D[1], p1D[2]);
            const [u2, v2] = worldToElevUV(p2D[0], p2D[1], p2D[2]);
            const segLag = (isWater && seg.laggingMm > 0) ? seg.laggingMm : 0;
            const segOuterDia = segLag > 0 ? (seg.outerDiameterMm || (seg.diameterMm + 2 * segLag)) : seg.diameterMm;
            const strokeW = isFlat
                ? Math.max(seg.heightMm || 52, 46)
                : (isWater
                    ? (segLag > 0 ? seg.diameterMm : Math.max(seg.diameterMm * 1.15, 22))
                    : Math.max(seg.diameterMm, 44));

            if (spanUV < 16 && !seg.flexPath) {
                // Pipe runs perpendicular to elevation view (into/out of screen) -> cross-section circle/rect!
                const cx = 0.5 * (uFull1 + uFull2), cy = 0.5 * (vFull1 + vFull2);
                const r = isWater
                    ? (segLag > 0 ? (seg.diameterMm * 0.5) : Math.max(seg.diameterMm * 0.72, 16))
                    : Math.max(seg.diameterMm * 0.5, 28);
                const cG = svgEl('g', { opacity: String(opVal), 'data-seg-id': seg.id });
                if (isRecup && seg.insulated) {
                    cG.appendChild(svgEl('circle', { cx, cy, r: r + 22, fill: 'rgba(51,65,85,0.55)', stroke: '#94a3b8', 'stroke-width': 8, 'pointer-events': 'none' }));
                } else if (segLag > 0) {
                    cG.appendChild(svgEl('circle', {
                        cx, cy, r: segOuterDia * 0.5,
                        fill: 'rgba(71, 85, 105, 0.72)',
                        stroke: isSelSeg ? '#ffffff' : '#cbd5e1',
                        'stroke-width': isSelSeg ? 10 : 4,
                        'data-lagging-for': seg.id,
                        'data-outer-dia': String(segOuterDia),
                        'pointer-events': 'none'
                    }));
                }
                const circ = svgEl('circle', {
                    cx, cy, r,
                    fill: isSelSeg ? sysSpec.highlightHex : sysSpec.colorHex,
                    stroke: isSelSeg ? '#ffffff' : sysSpec.borderHex,
                    'stroke-width': segLag > 0 ? 4 : (isSelSeg ? 14 : 9),
                    style: 'cursor: pointer;'
                });
                circ.addEventListener('click', ev => {
                    ev.stopPropagation();
                    if (state.toolMode === 'select') selectSegment(pipe.id, seg.id);
                });
                cG.appendChild(circ);
                const cr = r * 0.52;
                cG.appendChild(svgEl('line', { x1: cx - cr, y1: cy - cr, x2: cx + cr, y2: cy + cr, stroke: '#fff', 'stroke-width': 7, 'pointer-events': 'none' }));
                cG.appendChild(svgEl('line', { x1: cx + cr, y1: cy - cr, x2: cx - cr, y2: cy + cr, stroke: '#fff', 'stroke-width': 7, 'pointer-events': 'none' }));
                pipesG.appendChild(cG);
            } else {
                const cap = (isFlat || (isRecup && seg.isVertical)) ? 'butt' : 'round';
                const hasElevCurve = Array.isArray(seg.centerline3D) && seg.centerline3D.length > 2;
                let elevPathD = '';
                if (hasElevCurve) {
                    elevPathD = seg.centerline3D.map((pt, pIdx) => {
                        const [eu, ev] = worldToElevUV(pt[0], pt[1], pt[2]);
                        return `${pIdx === 0 ? 'M' : 'L'} ${eu.toFixed(1)} ${ev.toFixed(1)}`;
                    }).join(' ');
                }
                if (isRecup && seg.insulated) {
                    pipesG.appendChild(svgEl('line', {
                        x1: u1, y1: v1, x2: u2, y2: v2,
                        stroke: '#475569', 'stroke-width': strokeW + 44, 'stroke-linecap': cap,
                        opacity: String(0.62 * opVal), 'pointer-events': 'none'
                    }));
                } else if (segLag > 0) {
                    const [lp1, lp2] = (seg.trimStartMm > 0 || seg.trimEndMm > 0)
                        ? insetSegEndpoints3D(p1D, p2D, seg.trimStartMm > 0 ? 10 : 0, seg.trimEndMm > 0 ? 10 : 0)
                        : [p1D, p2D];
                    const [lu1, lv1] = worldToElevUV(lp1[0], lp1[1], lp1[2]);
                    const [lu2, lv2] = worldToElevUV(lp2[0], lp2[1], lp2[2]);
                    pipesG.appendChild(svgEl(hasElevCurve ? 'path' : 'line', hasElevCurve ? {
                        d: elevPathD, fill: 'none',
                        stroke: isSelSeg ? '#ffffff' : '#94a3b8',
                        'stroke-width': segOuterDia + (isSelSeg ? 12 : 4), 'stroke-linecap': cap, 'stroke-linejoin': 'round',
                        opacity: String(0.9 * opVal), 'pointer-events': 'none'
                    } : {
                        x1: lu1, y1: lv1, x2: lu2, y2: lv2,
                        stroke: isSelSeg ? '#ffffff' : '#94a3b8',
                        'stroke-width': segOuterDia + (isSelSeg ? 12 : 4), 'stroke-linecap': cap,
                        opacity: String(0.9 * opVal), 'pointer-events': 'none'
                    }));
                    pipesG.appendChild(svgEl(hasElevCurve ? 'path' : 'line', hasElevCurve ? {
                        d: elevPathD, fill: 'none',
                        stroke: '#475569',
                        'stroke-width': segOuterDia, 'stroke-linecap': cap, 'stroke-linejoin': 'round',
                        opacity: String(0.86 * opVal),
                        'data-lagging-for': seg.id,
                        'data-outer-dia': String(segOuterDia),
                        'pointer-events': 'none'
                    } : {
                        x1: lu1, y1: lv1, x2: lu2, y2: lv2,
                        stroke: '#475569',
                        'stroke-width': segOuterDia, 'stroke-linecap': cap,
                        opacity: String(0.86 * opVal),
                        'data-lagging-for': seg.id,
                        'data-outer-dia': String(segOuterDia),
                        'pointer-events': 'none'
                    }));
                }
                pipesG.appendChild(svgEl(hasElevCurve ? 'path' : 'line', hasElevCurve ? {
                    d: elevPathD, fill: 'none',
                    stroke: isSelSeg ? '#ffffff' : sysSpec.borderHex,
                    'stroke-width': segLag > 0 ? (strokeW + 4) : (strokeW + (isSelSeg ? 20 : 12)), 'stroke-linecap': cap, 'stroke-linejoin': 'round',
                    opacity: String(opVal), 'pointer-events': 'none'
                } : {
                    x1: u1, y1: v1, x2: u2, y2: v2,
                    stroke: isSelSeg ? '#ffffff' : sysSpec.borderHex,
                    'stroke-width': segLag > 0 ? (strokeW + 4) : (strokeW + (isSelSeg ? 20 : 12)), 'stroke-linecap': cap,
                    opacity: String(opVal), 'pointer-events': 'none'
                }));
                const mainLine = svgEl(hasElevCurve ? 'path' : 'line', hasElevCurve ? {
                    d: elevPathD, fill: 'none',
                    stroke: isSelSeg ? sysSpec.highlightHex : sysSpec.colorHex,
                    'stroke-width': strokeW, 'stroke-linecap': cap, 'stroke-linejoin': 'round',
                    opacity: String(opVal),
                    'data-seg-id': seg.id,
                    style: 'cursor: pointer;'
                } : {
                    x1: u1, y1: v1, x2: u2, y2: v2,
                    stroke: isSelSeg ? sysSpec.highlightHex : sysSpec.colorHex,
                    'stroke-width': strokeW, 'stroke-linecap': cap,
                    opacity: String(opVal),
                    'data-seg-id': seg.id,
                    style: 'cursor: pointer;'
                });
                mainLine.addEventListener('click', ev => {
                    ev.stopPropagation();
                    if (state.toolMode === 'select') selectSegment(pipe.id, seg.id);
                });
                pipesG.appendChild(mainLine);

                // Draggable elevation endpoint handles in Select mode (move vertically Z and horizontally X/Y!)
                if (!isGhosted) {
                    [seg.p1, seg.p2].forEach(pt => {
                        const [hu, hv] = worldToElevUV(pt[0], pt[1], pt[2]);
                        const h = svgEl('circle', {
                            cx: hu, cy: hv,
                            r: isSelSeg ? (isWater ? 26 : 38) : (isWater ? 14 : 24),
                            fill: isSelSeg ? '#fde047' : sysSpec.highlightHex,
                            stroke: '#0f172a', 'stroke-width': isWater ? 6 : 9,
                            style: state.toolMode === 'select' ? 'cursor: grab;' : 'pointer-events: none;'
                        });
                        if (state.toolMode === 'select') {
                            h.addEventListener('mousedown', ev => {
                                ev.stopPropagation();
                                selectSegment(pipe.id, seg.id);
                                PipeStore.beginBatch();
                                state.draggingNode = { pipeId: pipe.id, origPt: pt.slice(), inElev: true };
                            });
                        }
                        pipesG.appendChild(h);
                    });
                }
            }
        });

        // 4b. Render Fittings, HRV Wall Units, Manifolds, Silencers & Diffusers in Elevation!
        function drawFittingElev2D(parentG, fit, geom, opts) {
            if (!fit || !geom) return;
            const o = opts || {};
            const isPrev = !!o.isPreview;
            const isSel = !!o.isSelected;
            const isGhosted = !!o.isGhosted;
            const sysSpec = PipeStore.getSystemSpec(fit.system);
            const isWater = !!sysSpec.isWater;
            const fg = svgEl('g', {
                opacity: isPrev ? '0.84' : (isGhosted ? '0.22' : '1'),
                'pointer-events': isPrev ? 'none' : 'auto',
                'data-fit-id': isPrev ? 'preview' : (fit.id || '')
            });

            if (fit.type === 'water_shutoff_valve') {
                drawShutoffValveSymbol2D(fg, fit, geom, p => worldToElevUV(p[0], p[1], p[2]), isSel, isPrev);
            } else {
            (geom.boxes || []).forEach(bx => {
                if (!Array.isArray(bx.poly2D) || bx.poly2D.length < 3) return;
                let uMin = Infinity, uMax = -Infinity;
                bx.poly2D.forEach(p => {
                    const [pu] = worldToElevUV(p[0], p[1], bx.zMin);
                    if (pu < uMin) uMin = pu;
                    if (pu > uMax) uMax = pu;
                });
                const z0 = bx.zMin, z1 = bx.zMax;
                const fillC = bx.useSystemColor ? sysSpec.colorHex : (bx.fillHex || '#475569');
                const strokeC = isSel ? '#fde047' : (bx.strokeHex || sysSpec.highlightHex);
                fg.appendChild(svgEl('rect', {
                    x: uMin.toFixed(1), y: (-z1).toFixed(1),
                    width: Math.max(24, uMax - uMin).toFixed(1),
                    height: Math.max(24, z1 - z0).toFixed(1),
                    rx: 12,
                    fill: fillC, stroke: strokeC,
                    'stroke-width': isSel ? 18 : (bx.isMainBody ? 14 : 8),
                    'stroke-dasharray': isPrev ? '40,20' : 'none',
                    style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                }));
            });

            (geom.branches || []).forEach(br => {
                const brPts = Array.isArray(br.drawPts) ? br.drawPts : br.pts;
                if (!brPts || brPts.length < 2) return;
                const brSpec = br.system ? PipeStore.getSystemSpec(br.system) : sysSpec;
                const brColor = br.colorHex || (br.colorRgb
                    ? `rgb(${Math.round(br.colorRgb[0] * 255)},${Math.round(br.colorRgb[1] * 255)},${Math.round(br.colorRgb[2] * 255)})`
                    : brSpec.colorHex);
                const uvPts = brPts.map(p => worldToElevUV(p[0], p[1], p[2]));
                if (br.isTankBody) {
                    if (br.radii && uvPts.length >= 2) {
                        const leftE = [], rightE = [];
                        for (let k = 0; k < uvPts.length; k++) {
                            const rk = br.radii[k];
                            leftE.push(`${(uvPts[k][0] - rk).toFixed(1)},${uvPts[k][1].toFixed(1)}`);
                            rightE.unshift(`${(uvPts[k][0] + rk).toFixed(1)},${uvPts[k][1].toFixed(1)}`);
                        }
                        fg.appendChild(svgEl('polygon', {
                            points: leftE.concat(rightE).join(' '),
                            fill: brColor,
                            stroke: isSel ? '#fde047' : '#64748b',
                            'stroke-width': isSel ? 16 : 9,
                            'stroke-linejoin': 'round',
                            style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                        }));
                    } else {
                        const uC = uvPts[0][0];
                        const vTop = Math.min(uvPts[0][1], uvPts[uvPts.length - 1][1]);
                        const vBot = Math.max(uvPts[0][1], uvPts[uvPts.length - 1][1]);
                        fg.appendChild(svgEl('rect', {
                            x: (uC - br.dn * 0.5).toFixed(1),
                            y: vTop.toFixed(1),
                            width: br.dn.toFixed(1),
                            height: Math.max(12, vBot - vTop).toFixed(1),
                            rx: br.isMainTank ? 8 : 4,
                            fill: brColor,
                            stroke: isSel ? '#fde047' : (br.isMainTank ? '#38bdf8' : '#475569'),
                            'stroke-width': isSel ? 18 : (br.isMainTank ? 12 : 7),
                            'stroke-dasharray': isPrev ? '40,20' : 'none',
                            style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                        }));
                    }
                    return;
                }
                const sw = br.isEquipDetail
                    ? Math.max(br.dn, 24)
                    : (isWater ? Math.max(br.dn * 1.15, 22) : Math.max(br.dn, 44));
                const dStr = uvPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
                fg.appendChild(svgEl('path', {
                    d: dStr, fill: 'none',
                    stroke: isSel ? '#ffffff' : (br.isEquipDetail ? '#0f172a' : brSpec.borderHex),
                    'stroke-width': sw + (isSel ? 20 : (br.isEquipDetail ? 8 : 12)),
                    'stroke-linecap': (br.isEquipDetail || brSpec.isRecuperation) ? 'butt' : 'round', 'stroke-linejoin': 'round'
                }));
                fg.appendChild(svgEl('path', {
                    d: dStr, fill: 'none',
                    stroke: (isSel && !br.isEquipDetail) ? brSpec.highlightHex : brColor,
                    'stroke-width': sw,
                    'stroke-linecap': (br.isEquipDetail || brSpec.isRecuperation) ? 'butt' : 'round', 'stroke-linejoin': 'round',
                    style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                }));
            });
            }

            // HRV Unit / Heat Pump / Storage Tank color-coded port badges (open ports only; connected ports get smooth elbows!)
            const connPortSet = new Set(Array.isArray(fit.connectedPortIds) ? fit.connectedPortIds : []);
            if (fit.type === 'recup_unit') {
                (geom.ports || []).forEach(port => {
                    if (connPortSet.has(port.id)) return;
                    const [pu, pv] = worldToElevUV(port.pt[0], port.pt[1], port.pt[2]);
                    fg.appendChild(svgEl('circle', {
                        cx: pu, cy: pv, r: Math.max(port.dn * 0.36, 44),
                        fill: port.colorHex || '#38bdf8', stroke: '#ffffff', 'stroke-width': 9, 'pointer-events': 'none'
                    }));
                    const pTxt = svgEl('text', {
                        x: pu, y: pv + 16, fill: port.id === 'ETB' ? '#f8fafc' : '#070b14', 'font-size': 46, 'font-weight': 800,
                        'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                    });
                    pTxt.textContent = port.id;
                    fg.appendChild(pTxt);
                });
            } else if (fit.type === 'hp_nibe_s1157' || fit.type === 'hp_tank_bast9030' || fit.type === 'hp_buffer_ukv100' || fit.type === 'ws_ecowater_400_boost') {
                (geom.ports || []).forEach(port => {
                    if (connPortSet.has(port.id)) return;
                    const [pu, pv] = worldToElevUV(port.pt[0], port.pt[1], port.pt[2]);
                    fg.appendChild(svgEl('circle', {
                        cx: pu, cy: pv, r: 24,
                        fill: port.colorHex || '#38bdf8', stroke: '#ffffff', 'stroke-width': 6, 'pointer-events': 'none'
                    }));
                    const pTxt = svgEl('text', {
                        x: pu, y: pv + 10, fill: '#ffffff', 'font-size': 26, 'font-weight': 800,
                        'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                    });
                    pTxt.textContent = port.id;
                    fg.appendChild(pTxt);
                });
            } else if (isPrev || isSel || state.toolMode === 'route' || state.toolMode === 'elbow') {
                (geom.ports || []).forEach((port, pIdx) => {
                    const [pu, pv] = worldToElevUV(port.pt[0], port.pt[1], port.pt[2]);
                    fg.appendChild(svgEl('circle', {
                        cx: pu, cy: pv, r: isWater ? 14 : 22,
                        fill: port.colorHex || (pIdx === 0 ? '#38bdf8' : '#34d399'),
                        stroke: '#070b14', 'stroke-width': 6, 'pointer-events': 'none'
                    }));
                });
            }

            if (!isPrev && o.pipeId) {
                fg.addEventListener('click', ev => {
                    ev.stopPropagation();
                    if (state.toolMode === 'select') selectFitting(o.pipeId, fit.id);
                });
                if (state.toolMode === 'select' && !isGhosted) {
                    fg.addEventListener('mousedown', ev => {
                        ev.stopPropagation();
                        selectFitting(o.pipeId, fit.id);
                        const [su, sv] = screenToSvg2D(ev.clientX, ev.clientY);
                        const [fu, fv] = worldToElevUV(fit.pos[0], fit.pos[1], fit.pos[2]);
                        PipeStore.beginBatch();
                        state.draggingFitting = {
                            pipeId: o.pipeId,
                            fittingId: fit.id,
                            inElev: true,
                            offsetU: fu - su,
                            offsetV: fv - sv
                        };
                    });
                }
            }
            parentG.appendChild(fg);
        }

        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            const isSelPipe = pipe.id === state.selectedPipeId;
            (pipe.fittings || []).forEach(fit => {
                if (!isTradeVisible(fit.trade) || !fit.pos) return;
                if (!isElevPointInScope(fit.pos[0], fit.pos[1], sc)) return;
                const depthDiff = Math.abs(worldToElevDepth(fit.pos[0], fit.pos[1]) - cutDepth);
                if (!state.elevShowAllDepth && depthDiff > 450) return;
                drawFittingElev2D(pipesG, fit, fit, {
                    pipeId: pipe.id,
                    isSelected: isSelPipe && fit.id === state.selectedFittingId,
                    isPreview: false,
                    isGhosted: isTradeGhosted(fit.trade) || depthDiff > 450
                });
            });
            (pipe.devicePortElbows || []).forEach(el => {
                if (!isTradeVisible(el.segTrade)) return;
                if (!isElevPointInScope(el.portPt[0], el.portPt[1], sc)) return;
                const depthDiff = Math.abs(worldToElevDepth(el.portPt[0], el.portPt[1]) - cutDepth);
                if (!state.elevShowAllDepth && depthDiff > 450) return;
                const isSelEl = (pipe.id === state.selectedPipeId && el.fittingId === state.selectedFittingId)
                    || (el.segPipeId === state.selectedPipeId && el.segId === state.selectedSegId);
                drawDevicePortElbow2D(pipesG, el, p => worldToElevUV(p[0], p[1], p[2]), {
                    isSelected: isSelEl,
                    isGhosted: isTradeGhosted(el.segTrade) || depthDiff > 450
                });
            });
        });

        // 4c. Glowing Magnetic Snap Target Rings in Elevation
        if (state.pipeSnap && (state.toolMode === 'route' || state.toolMode === 'elbow')) {
            const snapG = svgEl('g', { 'pointer-events': 'none' });
            compiledPipes.forEach(pipe => {
                if (!isTradeVisible(pipe.trade)) return;
                (pipe.fittings || []).forEach(fit => {
                    if (!isTradeVisible(fit.trade) || !fit.pos || !isElevPointInScope(fit.pos[0], fit.pos[1], sc)) return;
                    const showPorts = (fit.system === state.activeSystem)
                        || (state.activeTrade === 'recuperation' && fit.type === 'recup_unit')
                        || (state.activeTrade === 'water' && (fit.type === 'hp_nibe_s1157' || fit.type === 'hp_tank_bast9030' || fit.type === 'hp_buffer_ukv100' || fit.type === 'ws_ecowater_400_boost'))
                        || (state.activeTrade === 'sewage' && fit.type === 'ws_ecowater_400_boost');
                    if (!showPorts) return;
                    const near = Math.abs(worldToElevDepth(fit.pos[0], fit.pos[1]) - cutDepth) <= 450;
                    if (!state.elevShowAllDepth && !near) return;
                    (fit.ports || []).forEach(port => {
                        const [pu, pv] = worldToElevUV(port.pt[0], port.pt[1], port.pt[2]);
                        snapG.appendChild(svgEl('circle', {
                            cx: pu, cy: pv, r: fit.isWater ? 26 : 42,
                            fill: 'rgba(52, 211, 153, 0.14)',
                            stroke: port.colorHex || '#34d399', 'stroke-width': 7, 'stroke-dasharray': '16,12',
                            opacity: near ? '1' : '0.45'
                        }));
                    });
                });
                (pipe.segments || []).forEach(seg => {
                    if (!isTradeVisible(seg.trade) || seg.system !== state.activeSystem) return;
                    if (!isElevPointInScope(seg.p1[0], seg.p1[1], sc) && !isElevPointInScope(seg.p2[0], seg.p2[1], sc)) return;
                    const near = Math.abs(0.5 * (worldToElevDepth(seg.p1[0], seg.p1[1]) + worldToElevDepth(seg.p2[0], seg.p2[1])) - cutDepth) <= 450;
                    if (!state.elevShowAllDepth && !near) return;
                    [seg.p1, seg.p2].forEach(pt => {
                        const [pu, pv] = worldToElevUV(pt[0], pt[1], pt[2]);
                        snapG.appendChild(svgEl('circle', {
                            cx: pu, cy: pv, r: seg.isWater ? 22 : 34,
                            fill: 'rgba(56, 189, 248, 0.12)', stroke: 'rgba(56, 189, 248, 0.72)', 'stroke-width': 6,
                            opacity: near ? '1' : '0.45'
                        }));
                    });
                });
            });
            pipesG.appendChild(snapG);
        }
        svg.appendChild(pipesG);

        // 5. Live Route / Elbow / Measure Preview in Elevation
        const activeSysSpec = PipeStore.getSystemSpec(state.activeSystem);
        if (state.toolMode === 'elbow' && state.elbowPreview && state.elbowPreview.geom) {
            const ep = state.elbowPreview;
            const epG = svgEl('g', { 'pointer-events': 'none' });
            drawFittingElev2D(epG, ep.fitting, ep.geom, { isPreview: true, isSelected: false });
            const [eu, ev] = worldToElevUV(ep.fitting.pos[0], ep.fitting.pos[1], ep.fitting.pos[2]);
            epG.appendChild(svgEl('circle', {
                cx: eu, cy: ev, r: 44,
                fill: ep.snappedToPipe ? 'rgba(52,211,153,0.3)' : 'rgba(253,224,71,0.22)',
                stroke: ep.snappedToPipe ? '#34d399' : '#fde047', 'stroke-width': 11
            }));
            svg.appendChild(epG);
        } else if (state.snappedPreview2D && state.toolMode === 'route') {
            const pv = state.snappedPreview2D;
            const [pvu, pvv] = worldToElevUV(pv.x, pv.y, pv.z);
            const prevG = svgEl('g', { 'pointer-events': 'none' });
            if (state.activeChain && state.activeChain.pt) {
                const a = state.activeChain.pt;
                const [au, av] = worldToElevUV(a[0], a[1], a[2]);
                const len3D = Math.hypot(pv.x - a[0], pv.y - a[1], pv.z - a[2]);
                const dz = pv.z - a[2];
                const activeLag = activeSysSpec.isWater ? (Number(state.activeLaggingMm) || 0) : 0;
                const activeOuterDia = state.activeDiameterMm + 2 * activeLag;
                if (activeLag > 0) {
                    prevG.appendChild(svgEl('line', {
                        x1: au, y1: av, x2: pvu, y2: pvv,
                        stroke: '#64748b',
                        'stroke-width': activeOuterDia,
                        'stroke-linecap': 'round', 'stroke-dasharray': '70,40', opacity: '0.58'
                    }));
                }
                prevG.appendChild(svgEl('line', {
                    x1: au, y1: av, x2: pvu, y2: pvv,
                    stroke: activeSysSpec.colorHex,
                    'stroke-width': activeSysSpec.isWater
                        ? (activeLag > 0 ? state.activeDiameterMm : Math.max(state.activeDiameterMm * 1.15, 22))
                        : Math.max(state.activeDiameterMm, 44),
                    'stroke-linecap': 'round', 'stroke-dasharray': '70,40', opacity: '0.82'
                }));
                const lbl = svgEl('text', {
                    x: 0.5 * (au + pvu), y: 0.5 * (av + pvv) - 70,
                    fill: '#fef08a', stroke: '#070b14', 'stroke-width': 26, 'paint-order': 'stroke fill',
                    'font-size': 82, 'font-weight': 700, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
                });
                const dirTag = Math.hypot(pv.x - a[0], pv.y - a[1]) < 15
                    ? (dz >= 0 ? '⬆ VERT UP' : '⬇ VERT DOWN')
                    : (Math.abs(dz) < 15 ? '↔ HORIZ' : `ΔZ:${dz >= 0 ? '+' : ''}${Math.round(dz)}mm`);
                const dnTxt = activeLag > 0 ? `Ø${state.activeDiameterMm}+${activeLag}mm (Ø${activeOuterDia})` : `Ø${state.activeDiameterMm}`;
                lbl.textContent = `${activeSysSpec.code} ${dnTxt} • ${(len3D / 10).toFixed(1)} cm • ${dirTag} (Z=${pv.z})`;
                prevG.appendChild(lbl);
            }
            prevG.appendChild(svgEl('circle', {
                cx: pvu, cy: pvv, r: pv.snappedToPipe ? 56 : 38,
                fill: pv.snappedToPipe ? 'rgba(52,211,153,0.35)' : 'rgba(56,189,248,0.28)',
                stroke: pv.snappedToPipe ? '#34d399' : '#38bdf8', 'stroke-width': 12
            }));
            if (pv.datumLabel) {
                const dtLbl = svgEl('text', {
                    x: pvu + 60, y: pvv + 24, fill: '#7dd3fc', stroke: '#070b14', 'stroke-width': 22, 'paint-order': 'stroke fill',
                    'font-size': 68, 'font-weight': 700, 'font-family': 'JetBrains Mono, monospace'
                });
                dtLbl.textContent = `[${pv.datumLabel}]`;
                prevG.appendChild(dtLbl);
            }
            svg.appendChild(prevG);
        }

        drawDuctEndMarker(svg, p => worldToElevUV(p[0], p[1], p[2]));

        // 6. 2-Point Elevation Measure Overlay (Total, ΔHoriz, ΔZ!)
        const m = state.measure;
        if (m && (m.pt1 || (state.toolMode === 'measure' && m.hoverPt))) {
            const mg = svgEl('g', { 'pointer-events': 'none' });
            const p1 = m.pt1;
            const p2 = m.pt2 || (p1 && state.toolMode === 'measure' ? m.hoverPt : null);
            if (p1) {
                const [u1, v1] = worldToElevUV(p1.x, p1.y, p1.z);
                mg.appendChild(svgEl('circle', { cx: u1, cy: v1, r: 34, fill: 'rgba(16,185,129,0.28)', stroke: '#34d399', 'stroke-width': 10 }));
                if (p2) {
                    const [u2, v2] = worldToElevUV(p2.x, p2.y, p2.z);
                    const dh = Math.round(Math.abs(u2 - u1));
                    const dz = Math.round(Math.abs(p2.z - p1.z));
                    const tot = Math.round(Math.hypot(dh, dz));
                    mg.appendChild(svgEl('line', { x1: u1, y1: v1, x2: u2, y2: v2, stroke: '#10b981', 'stroke-width': 14 }));
                    mg.appendChild(svgEl('circle', { cx: u2, cy: v2, r: 34, fill: 'rgba(16,185,129,0.28)', stroke: '#34d399', 'stroke-width': 10 }));
                    const ml = svgEl('text', {
                        x: 0.5 * (u1 + u2), y: 0.5 * (v1 + v2) - 42,
                        fill: '#ffffff', stroke: '#064e3b', 'stroke-width': 32, 'paint-order': 'stroke fill',
                        'font-size': 88, 'font-weight': 800, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
                    });
                    ml.textContent = `${formatCmMm(tot)} (H:${formatCmMm(dh)} ΔZ:${formatCmMm(dz)})`;
                    mg.appendChild(ml);
                }
            }
            svg.appendChild(mg);
        }

        // 7. Active Chain HUD Banner
        const chainHud = document.getElementById('plan-chain-hud');
        chainHud.replaceChildren();
        if (state.activeChain && state.activeChain.pt) {
            const p = state.activeChain.pt;
            chainHud.style.display = 'flex';
            chainHud.appendChild(createEl('span', '', `Active Chain (${state.activeChain.pipeId}) @ [${p[0]}, ${p[1]}, Z=${p[2]}] • Click next point or Esc`));
        } else {
            chainHud.style.display = 'none';
        }
    }

    /** Ring and arrow on the open duct end that the duct builder is working on. */
    function drawDuctEndMarker(svg, projectFn) {
        const end = state.ductEnd;
        if (!end || state.activeTrade !== 'recuperation') return;
        const [u, v] = projectFn(end.pt);
        const [u2, v2] = projectFn([end.pt[0] + end.dir[0] * 100, end.pt[1] + end.dir[1] * 100, end.pt[2] + end.dir[2] * 100]);
        const r = Math.max(end.dn * 0.5 + 24, 70);
        const g = svgEl('g', { 'pointer-events': 'none' });
        g.appendChild(svgEl('circle', { cx: u, cy: v, r, fill: 'none', stroke: '#fde047', 'stroke-width': 16, 'stroke-dasharray': '46,24' }));
        const len = Math.hypot(u2 - u, v2 - v);
        if (len > 20) {
            const dx = (u2 - u) / len, dy = (v2 - v) / len, tip = r + 130, base = r + 50;
            g.appendChild(svgEl('polygon', {
                points: [[u + dx * tip, v + dy * tip], [u + dx * base - dy * 45, v + dy * base + dx * 45], [u + dx * base + dy * 45, v + dy * base - dx * 45]]
                    .map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
                fill: '#fde047', stroke: '#070b14', 'stroke-width': 6
            }));
        }
        svg.appendChild(g);
    }

    function render2DPlan() {
        const svg = document.getElementById('plan-svg');
        if (!svg) return;
        svg.setAttribute('viewBox', `${state.vb.x} ${state.vb.y} ${state.vb.w} ${state.vb.h}`);
        svg.classList.toggle('select-mode', state.toolMode === 'select');
        svg.replaceChildren();

        const sc = getActiveScope();
        const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
        document.getElementById('plan-room-label').textContent = `${sc.code} (${planFloor === 'first' ? 'Piętro' : (planFloor === 'ground' ? 'Parter' : 'Piwnica')})`;
        syncView2DSubbarUI();

        if (isElevationView()) {
            render2DElevation(svg, sc, planFloor);
            return;
        }
        svg.setAttribute('data-view2d', 'plan');

        // 1. CAD Grid (500 mm major, 100 mm minor when zoomed in — aligned to canonical world mm)
        const gridG = svgEl('g', { opacity: '0.5' });
        const step = state.vb.w < 4500 ? 100 : 500;
        const wxStart = Math.floor((fromSvgX(state.vb.x + state.vb.w) - 1000) / step) * step;
        const wxEnd = Math.ceil((fromSvgX(state.vb.x) + 1000) / step) * step;
        const yStart = Math.floor((state.vb.y - 1000) / step) * step;
        const yEnd = Math.ceil((state.vb.y + state.vb.h + 1000) / step) * step;
        const sxLeft = toSvgX(wxEnd);
        const sxRight = toSvgX(wxStart);
        for (let wx = wxStart; wx <= wxEnd; wx += step) {
            const isMajor = (wx % 500 === 0);
            const sx = toSvgX(wx);
            gridG.appendChild(svgEl('line', {
                x1: sx, y1: yStart, x2: sx, y2: yEnd,
                stroke: isMajor ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.06)',
                'stroke-width': isMajor ? 8 : 4
            }));
        }
        for (let y = yStart; y <= yEnd; y += step) {
            const isMajor = (y % 500 === 0);
            gridG.appendChild(svgEl('line', {
                x1: sxLeft, y1: y, x2: sxRight, y2: y,
                stroke: isMajor ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.06)',
                'stroke-width': isMajor ? 8 : 4
            }));
        }
        svg.appendChild(gridG);

        // 2. Concrete Slab Outline (FLOOR_UPPER_CONCRETE on First Floor / FLOOR_LOWER_CONCRETE excl. basement on Ground Floor)
        const slabG = svgEl('g');
        if (planFloor === 'ground') {
            const lowerConc = WallService.getFloor3DById('FLOOR_LOWER_CONCRETE');
            if (lowerConc && Array.isArray(lowerConc.footprint2D) && lowerConc.footprint2D.length >= 3) {
                slabG.appendChild(svgEl('polygon', {
                    points: lowerConc.footprint2D.map(p => `${toSvgX(p[0])},${p[1]}`).join(' '),
                    fill: 'rgba(100, 116, 139, 0.10)',
                    stroke: 'rgba(148, 163, 184, 0.42)',
                    'stroke-width': 14,
                    'stroke-dasharray': '70,40'
                }));
            }
        }
        const ptsAttr = PipeStore.UPPER_SLAB_FOOTPRINT.map(p => `${toSvgX(p[0])},${p[1]}`).join(' ');
        slabG.appendChild(svgEl('polygon', {
            points: ptsAttr,
            fill: planFloor === 'first' ? 'rgba(148, 163, 184, 0.10)' : 'rgba(148, 163, 184, 0.02)',
            stroke: planFloor === 'first' ? 'rgba(148, 163, 184, 0.45)' : 'rgba(148, 163, 184, 0.22)',
            'stroke-width': 14,
            'stroke-dasharray': '70,40'
        }));
        svg.appendChild(slabG);

        // 3. Highlight Active Room Section Box
        svg.appendChild(svgEl('rect', {
            x: toSvgX(sc.xMax), y: sc.yMin,
            width: sc.xMax - sc.xMin, height: sc.yMax - sc.yMin,
            fill: 'rgba(56, 189, 248, 0.04)',
            stroke: 'rgba(56, 189, 248, 0.42)',
            'stroke-width': 14,
            'stroke-dasharray': '90,45'
        }));

        // 4. Floor-Below Ghost Walls (when on Upper Floor & Reference Walls ON)
        if (planFloor === 'first' && state.showFloorBelow) {
            const belowSlice = WallService.getFloorPlanSlice('ground', 1200);
            const belowG = svgEl('g', { opacity: '0.26', 'pointer-events': 'none', 'data-ref-walls': 'ground' });
            (belowSlice.internalWalls || []).concat(belowSlice.exteriorWalls || []).forEach(w => {
                const polys = (Array.isArray(w.solidPolygons2D) && w.solidPolygons2D.length > 0)
                    ? w.solidPolygons2D
                    : (w.footprint2D ? [w.footprint2D] : []);
                polys.forEach(poly => {
                    belowG.appendChild(svgEl('polygon', {
                        points: poly.map(p => `${toSvgX(p[0])},${p[1]}`).join(' '),
                        fill: 'none',
                        stroke: '#38bdf8',
                        'stroke-width': 10,
                        'stroke-dasharray': '40,30'
                    }));
                });
            });
            svg.appendChild(belowG);
        }

        // 5. Active Floor Walls + Door & Window Openings from WallService
        const sliceFloor = planFloor === 'basement' ? 'ground' : planFloor;
        const slice = WallService.getFloorPlanSlice(sliceFloor, 1200);
        const wallsG = svgEl('g');
        const openings2DG = svgEl('g', { 'pointer-events': 'none' });

        function drawWallOpenings2D(w) {
            const ops = (w.openings || []).filter(op => op && op.active !== false);
            if (ops.length === 0) return;
            const doorsById = {};
            (w.doors || []).forEach(d => { if (d && d.id) doorsById[d.id] = d; });
            const isXAxis = (w.axis === 'x');
            const t0 = isXAxis ? w.y1 : w.x1;
            const t1 = isXAxis ? w.y2 : w.x2;
            const tMid = 0.5 * (t0 + t1);

            ops.forEach(op => {
                const s0 = Math.min(op.start, op.end);
                const s1 = Math.max(op.start, op.end);
                const span = s1 - s0;
                if (span < 40) return;
                const sMid = 0.5 * (s0 + s1);
                const isWindow = (op.kind === 'window');

                const rectX = isXAxis ? toSvgX(s1) : toSvgX(t1);
                const rectY = isXAxis ? t0 : s0;
                const rectW = isXAxis ? span : (t1 - t0);
                const rectH = isXAxis ? (t1 - t0) : span;

                if (isWindow) {
                    // Window opening glass band + crisp double sill/glazing lines
                    openings2DG.appendChild(svgEl('rect', {
                        x: rectX, y: rectY, width: rectW, height: rectH,
                        fill: 'rgba(56, 189, 248, 0.22)',
                        stroke: '#38bdf8',
                        'stroke-width': 10
                    }));
                    // Glazing center bar
                    openings2DG.appendChild(svgEl('line', {
                        x1: toSvgX(isXAxis ? s0 : tMid),
                        y1: isXAxis ? tMid : s0,
                        x2: toSvgX(isXAxis ? s1 : tMid),
                        y2: isXAxis ? tMid : s1,
                        stroke: '#7dd3fc',
                        'stroke-width': 16
                    }));
                    if (state.showDrawingLabels) {
                        const wLbl = svgEl('text', {
                            x: toSvgX(isXAxis ? sMid : tMid),
                            y: (isXAxis ? t0 - 45 : sMid + 24),
                            fill: '#7dd3fc',
                            'font-size': 82,
                            'font-weight': 700,
                            'text-anchor': 'middle',
                            'font-family': 'JetBrains Mono, monospace'
                        });
                        wLbl.textContent = op.id;
                        openings2DG.appendChild(wLbl);
                    }
                } else {
                    // Door opening threshold + open door leaf + quarter-circle swing arc
                    openings2DG.appendChild(svgEl('rect', {
                        x: rectX, y: rectY, width: rectW, height: rectH,
                        fill: 'rgba(251, 191, 36, 0.14)',
                        stroke: '#fbbf24',
                        'stroke-width': 8,
                        'stroke-dasharray': '28,18'
                    }));

                    const doorMeta = doorsById[op.id] || op;
                    const swingDir = (doorMeta && typeof doorMeta.swingDir === 'number' && doorMeta.swingDir !== 0)
                        ? Math.sign(doorMeta.swingDir)
                        : 1;
                    const hingeStart = Boolean(doorMeta && doorMeta.hingeStart);
                    const leafLen = Math.min(span, 1100);
                    const hAxis = hingeStart ? s0 : s1;
                    const hOrtho = swingDir > 0 ? t1 : t0;
                    const openOrtho = hOrtho + swingDir * leafLen;

                    // Door leaf line
                    openings2DG.appendChild(svgEl('line', {
                        x1: toSvgX(isXAxis ? hAxis : hOrtho),
                        y1: isXAxis ? hOrtho : hAxis,
                        x2: toSvgX(isXAxis ? hAxis : openOrtho),
                        y2: isXAxis ? openOrtho : hAxis,
                        stroke: '#fbbf24',
                        'stroke-width': 16,
                        'stroke-linecap': 'round'
                    }));

                    // Quarter-circle swing arc (10-segment polyline)
                    const arcPts = [];
                    const dirAxis = hingeStart ? 1 : -1;
                    for (let k = 0; k <= 10; k++) {
                        const ang = (k / 10) * (Math.PI * 0.5);
                        const aCoord = hAxis + dirAxis * leafLen * Math.cos(ang);
                        const oCoord = hOrtho + swingDir * leafLen * Math.sin(ang);
                        arcPts.push(isXAxis
                            ? `${toSvgX(aCoord).toFixed(1)},${oCoord.toFixed(1)}`
                            : `${toSvgX(oCoord).toFixed(1)},${aCoord.toFixed(1)}`);
                    }
                    openings2DG.appendChild(svgEl('polyline', {
                        points: arcPts.join(' '),
                        fill: 'none',
                        stroke: 'rgba(251, 191, 36, 0.65)',
                        'stroke-width': 9,
                        'stroke-dasharray': '24,18'
                    }));

                    if (state.showDrawingLabels) {
                        const dLbl = svgEl('text', {
                            x: toSvgX(isXAxis ? sMid : (tMid + (swingDir * 140))),
                            y: isXAxis ? (tMid + (swingDir * 120)) : sMid + 24,
                            fill: '#fde68a',
                            'font-size': 72,
                            'font-weight': 700,
                            'text-anchor': 'middle',
                            'font-family': 'JetBrains Mono, monospace'
                        });
                        dLbl.textContent = op.id;
                        openings2DG.appendChild(dLbl);
                    }
                }
            });
        }

        (slice.exteriorWalls || []).forEach(w => {
            const polys = (Array.isArray(w.solidPolygons2D) && w.solidPolygons2D.length > 0)
                ? w.solidPolygons2D
                : (w.footprint2D ? [w.footprint2D] : []);
            polys.forEach(poly => {
                wallsG.appendChild(svgEl('polygon', {
                    points: poly.map(p => `${toSvgX(p[0])},${p[1]}`).join(' '),
                    fill: '#334155',
                    stroke: '#64748b',
                    'stroke-width': 10
                }));
            });
            drawWallOpenings2D(w);
        });
        (slice.internalWalls || []).forEach(w => {
            const polys = (Array.isArray(w.solidPolygons2D) && w.solidPolygons2D.length > 0)
                ? w.solidPolygons2D
                : (w.footprint2D ? [w.footprint2D] : []);
            polys.forEach(poly => {
                wallsG.appendChild(svgEl('polygon', {
                    points: poly.map(p => `${toSvgX(p[0])},${p[1]}`).join(' '),
                    fill: '#475569',
                    stroke: '#94a3b8',
                    'stroke-width': 8
                }));
            });
            drawWallOpenings2D(w);
        });
        svg.appendChild(wallsG);
        svg.appendChild(openings2DG);

        // 5b. Barely Visible Upper-Floor ("Second Floor") Wall Skeleton for reference when viewing Ground Floor!
        if (planFloor === 'ground' && state.showFloorBelow) {
            const upperSlice = WallService.getFloorPlanSlice('first', 1200);
            const upperRefG = svgEl('g', { opacity: '0.20', 'pointer-events': 'none', 'data-ref-walls': 'first' });
            (upperSlice.internalWalls || []).concat(upperSlice.exteriorWalls || []).forEach(w => {
                const polys = (Array.isArray(w.solidPolygons2D) && w.solidPolygons2D.length > 0)
                    ? w.solidPolygons2D
                    : (w.footprint2D ? [w.footprint2D] : []);
                polys.forEach(poly => {
                    upperRefG.appendChild(svgEl('polygon', {
                        points: poly.map(p => `${toSvgX(p[0])},${p[1]}`).join(' '),
                        fill: 'none',
                        stroke: '#cbd5e1',
                        'stroke-width': 7,
                        'stroke-dasharray': '44,36'
                    }));
                });
            });
            svg.appendChild(upperRefG);
        }

        // 6. Room Labels (only when Show Drawing Labels is enabled)
        if (state.showDrawingLabels) {
            const roomLabels = [
                { text: '1.01 Sypialnia', x: 8535, y: 5055, f: 'first' },
                { text: '1.02 Łazienka', x: 11875, y: 5055, f: 'first' },
                { text: '1.03 Łazienka', x: 14305, y: 5055, f: 'first' },
                { text: '1.05 Pokój', x: 17940, y: 5055, f: 'first' },
                { text: '1.06 Korytarz', x: 13115, y: 7850, f: 'first' },
                { text: '1.08 Garderoba', x: 8535, y: 9160, f: 'first' },
                { text: '1.04 Pokój', x: 18150, y: 9750, f: 'first' },
                { text: '0.13 Kuchnia', x: 9310, y: 4660, f: 'ground' },
                { text: '0.03 Kotłownia', x: 13095, y: 4700, f: 'ground' },
                { text: '0.06 WC', x: 13095, y: 7325, f: 'ground' },
                { text: '0.08 Pralnia', x: 18340, y: 12350, f: 'ground' },
                { text: '0.09 Łazienka', x: 19075, y: 14275, f: 'ground' }
            ];
            const lblG = svgEl('g', { 'pointer-events': 'none' });
            roomLabels.filter(r => r.f === sliceFloor).forEach(r => {
                const t = svgEl('text', {
                    x: toSvgX(r.x), y: r.y,
                    fill: 'rgba(148, 163, 184, 0.50)',
                    'font-size': 170,
                    'font-weight': 700,
                    'text-anchor': 'middle',
                    'font-family': 'Outfit, sans-serif'
                });
                t.textContent = r.text;
                lblG.appendChild(t);
            });
            svg.appendChild(lblG);
        }

        // 7. Placed Sewage & Domestic Water Pipes + 3-Pipe Rectangular Concrete Slot Openings
        const pipesG = svgEl('g', { 'data-layer': 'pipes' });

        function build2DPathWithCrossovers(sx1, sy1, sx2, sy2, crossovers) {
            const dx = sx2 - sx1, dy = sy2 - sy1;
            const len = Math.hypot(dx, dy);
            if (len < 1 || !Array.isArray(crossovers) || crossovers.length === 0) {
                return `M ${sx1.toFixed(1)} ${sy1.toFixed(1)} L ${sx2.toFixed(1)} ${sy2.toFixed(1)}`;
            }
            const ux = dx / len, uy = dy / len;
            // Consistent visual hop side (upward/leftward on screen)
            let px = -uy, py = ux;
            if (py > 0.1 || (Math.abs(py) <= 0.1 && px > 0)) { px = -px; py = -py; }

            let d = `M ${sx1.toFixed(1)} ${sy1.toFixed(1)}`;
            let curS = 0;
            crossovers.forEach(cr => {
                const items = Array.isArray(cr.crossedItems) && cr.crossedItems.length > 0 ? cr.crossedItems : null;
                const baseDia = cr.crossedOuterDiaMm || cr.coldDiameterMm || 20;
                if (items && items.length >= 2) {
                    // Wide smooth overpass bridge spanning across ALL side-by-side crossed pipes (e.g. Cold + Hot)
                    const sVals = items.map(it => (toSvgX(it.x) - sx1) * ux + (it.y - sy1) * uy).sort((a, b) => a - b);
                    const pad = Math.max(baseDia * 1.1, 26);
                    const sA = Math.max(curS, sVals[0] - pad);
                    const sB = Math.min(len, sVals[sVals.length - 1] + pad);
                    if (sB - sA < 16) return;
                    const hopH = Math.min(Math.max(baseDia * 1.45, 42), 78);
                    const ax = sx1 + ux * sA, ay = sy1 + uy * sA;
                    const bx = sx1 + ux * sB, by = sy1 + uy * sB;
                    const c1x = sx1 + ux * sVals[0] + px * hopH * 1.35;
                    const c1y = sy1 + uy * sVals[0] + py * hopH * 1.35;
                    const c2x = sx1 + ux * sVals[sVals.length - 1] + px * hopH * 1.35;
                    const c2y = sy1 + uy * sVals[sVals.length - 1] + py * hopH * 1.35;
                    d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
                    curS = sB;
                    return;
                }
                const scx = toSvgX(cr.x), scy = cr.y;
                const sMid = (scx - sx1) * ux + (scy - sy1) * uy;
                const hopR = Math.min(Math.max(baseDia * 1.25, 28), Math.max(12, Math.min(sMid - curS, len - sMid) * 0.92));
                if (hopR < 8) return;
                const sA = Math.max(curS, sMid - hopR);
                const sB = Math.min(len, sMid + hopR);
                const ax = sx1 + ux * sA, ay = sy1 + uy * sA;
                const bx = sx1 + ux * sB, by = sy1 + uy * sB;
                const ctrlX = sx1 + ux * sMid + px * hopR * 1.85;
                const ctrlY = sy1 + uy * sMid + py * hopR * 1.85;
                d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
                curS = sB;
            });
            d += ` L ${sx2.toFixed(1)} ${sy2.toFixed(1)}`;
            return d;
        }

        // 7a. Render 3-Pipe Rectangular Concrete Slot Openings underneath pipes (only on First & Ground floors)
        if (planFloor === 'first' || planFloor === 'ground') {
            compiledPipes.forEach(pipe => {
                if (!isTradeVisible(pipe.trade)) return;
                const trAlpha = isTradeGhosted(pipe.trade) ? '0.24' : '1';
                (pipe.penetrations || []).forEach(pen => {
                    if (pen.kind !== 'triple_water_slot') return;
                    const sxCenter = toSvgX(pen.x);
                    const syCenter = pen.y;
                    const rx = sxCenter - pen.xSpanMm * 0.5;
                    const ry = syCenter - pen.ySpanMm * 0.5;
                    pipesG.appendChild(svgEl('rect', {
                        x: rx, y: ry,
                        width: pen.xSpanMm, height: pen.ySpanMm,
                        rx: 12,
                        fill: 'rgba(219, 39, 119, 0.20)',
                        stroke: '#f472b6',
                        'stroke-width': 12,
                        'stroke-dasharray': '24,14',
                        opacity: trAlpha
                    }));
                    if (state.showDrawingLabels) {
                        const slotLbl = svgEl('text', {
                            x: sxCenter + pen.xSpanMm * 0.5 + 32,
                            y: syCenter + 22,
                            fill: '#f9a8d4',
                            stroke: '#070b14',
                            'stroke-width': 24,
                            'paint-order': 'stroke fill',
                            'font-size': 74,
                            'font-weight': 700,
                            'font-family': 'JetBrains Mono, monospace',
                            'pointer-events': 'none',
                            opacity: trAlpha
                        });
                        slotLbl.textContent = `▭ 3-PIPE SLOT ${pen.slotLengthMm}×${pen.slotWidthMm}`;
                        pipesG.appendChild(slotLbl);
                    }
                });
            });
        }

        // 7b. Sort all segments ON THE ACTIVE FLOOR bottom-to-top: Sewage -> Water -> Recuperation -> Active Trade on top -> Vertical drops/risers
        const sysLayerOrder = {
            sewage: 0,
            cold_water: 1, hot_water: 2, recirculation: 3,
            recup_exhaust: 4, recup_intake: 5, recup_extract: 6, recup_supply: 7
        };
        const flatSegEntries = [];
        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            const isSelPipe = pipe.id === state.selectedPipeId;
            pipe.segments.forEach(seg => {
                if (!isTradeVisible(seg.trade)) return;
                if (!isSegmentOnPlanFloor(seg, planFloor)) return;
                const baseRank = sysLayerOrder[seg.system] !== undefined ? sysLayerOrder[seg.system] : 0;
                const activeBoost = (seg.trade === state.activeTrade) ? 20 : 0;
                flatSegEntries.push({ pipe, seg, isSelPipe, order: activeBoost + (seg.isVertical ? 10 : 0) + baseRank });
            });
        });
        flatSegEntries.sort((a, b) => a.order - b.order);

        flatSegEntries.forEach(({ pipe, seg, isSelPipe }) => {
                const isSelSeg = isSelPipe && seg.id === state.selectedSegId;
                const sysSpec = PipeStore.getSystemSpec(seg.system);
                const isWater = !!sysSpec.isWater;
                const isRecup = !!sysSpec.isRecuperation;
                const isFlat = (seg.profile === 'oval' || seg.profile === 'rect');
                const isGhosted = isTradeGhosted(seg.trade);
                const baseOp = isGhosted ? 0.22 : 1;
                const segLag = (isWater && seg.laggingMm > 0) ? seg.laggingMm : 0;
                const segOuterDia = segLag > 0 ? (seg.outerDiameterMm || (seg.diameterMm + 2 * segLag)) : seg.diameterMm;
                const strokeW = isFlat
                    ? Math.max(seg.widthMm || seg.diameterMm, 60)
                    : (isWater
                        ? (segLag > 0 ? seg.diameterMm : Math.max(seg.diameterMm * 1.15, 22))
                        : Math.max(seg.diameterMm, 44));
                const isBelowSlab = Math.max(seg.p1[2], seg.p2[2]) <= PipeStore.CONCRETE_Z_BOT + 10;
                const isCeilingZone = (planFloor === 'first' && Math.min(seg.p1[2], seg.p2[2]) >= 5650)
                    || (planFloor === 'ground' && Math.min(seg.p1[2], seg.p2[2]) >= 2450 && Math.max(seg.p1[2], seg.p2[2]) <= PipeStore.CONCRETE_Z_BOT + 20);

                if (seg.isVertical) {
                    const cx = toSvgX(seg.p1[0]);
                    const cy = seg.p1[1];
                    const r = isWater
                        ? (segLag > 0 ? (seg.diameterMm * 0.5) : Math.max(seg.diameterMm * 0.72, 16))
                        : Math.max(seg.diameterMm * 0.5, 28);
                    const outerRDraw = segLag > 0 ? (segOuterDia * 0.5) : r;
                    const vG = svgEl('g', { opacity: String(baseOp), 'data-seg-id': seg.id });
                    if (seg.penetratesUpperConcrete && !seg.slotGroupId) {
                        vG.appendChild(svgEl('circle', {
                            cx, cy, r: outerRDraw + (isWater ? 18 : 26),
                            fill: 'rgba(225, 29, 72, 0.25)',
                            stroke: '#fb7185',
                            'stroke-width': 12,
                            'stroke-dasharray': '22,14'
                        }));
                    }
                    if (isFlat) {
                        const wV = seg.widthMm || 117, hV = seg.heightMm || 52;
                        const angDeg = seg.profileAngleDeg || 0;
                        const rectEl = svgEl('rect', {
                            x: (cx - wV * 0.5).toFixed(1), y: (cy - hV * 0.5).toFixed(1),
                            width: wV, height: hV,
                            rx: seg.profile === 'oval' ? Math.round(hV * 0.48) : 6,
                            transform: `rotate(${-angDeg} ${cx.toFixed(1)} ${cy.toFixed(1)})`,
                            fill: isSelSeg ? sysSpec.highlightHex : sysSpec.colorHex,
                            stroke: isSelSeg ? '#ffffff' : sysSpec.borderHex,
                            'stroke-width': isSelSeg ? 14 : 10,
                            style: 'cursor: pointer;'
                        });
                        rectEl.addEventListener('click', ev => {
                            ev.stopPropagation();
                            if (state.toolMode === 'select') selectSegment(pipe.id, seg.id);
                        });
                        vG.appendChild(rectEl);
                    } else {
                        if (isRecup && seg.insulated) {
                            vG.appendChild(svgEl('circle', {
                                cx, cy, r: r + 22,
                                fill: 'rgba(51, 65, 85, 0.55)',
                                stroke: '#94a3b8', 'stroke-width': 8, 'pointer-events': 'none'
                            }));
                        } else if (segLag > 0) {
                            vG.appendChild(svgEl('circle', {
                                cx, cy, r: outerRDraw,
                                fill: 'rgba(71, 85, 105, 0.72)',
                                stroke: isSelSeg ? '#ffffff' : '#cbd5e1',
                                'stroke-width': isSelSeg ? 10 : 4,
                                'data-lagging-for': seg.id,
                                'data-outer-dia': String(segOuterDia),
                                'pointer-events': 'none'
                            }));
                        }
                        const circ = svgEl('circle', {
                            cx, cy, r,
                            fill: isSelSeg ? sysSpec.highlightHex : sysSpec.colorHex,
                            stroke: isSelSeg ? '#ffffff' : sysSpec.borderHex,
                            'stroke-width': segLag > 0 ? 4 : (isSelSeg ? 14 : (isWater ? 7 : 10)),
                            style: 'cursor: pointer;'
                        });
                        circ.addEventListener('click', ev => {
                            ev.stopPropagation();
                            if (state.toolMode === 'select') selectSegment(pipe.id, seg.id);
                        });
                        vG.appendChild(circ);
                    }

                    // Crosshair inside vertical riser (or up-arrow dot for wall riser)
                    const cr = isFlat ? Math.min(seg.widthMm, seg.heightMm) * 0.36 : r * 0.55;
                    vG.appendChild(svgEl('line', {
                        x1: cx - cr, y1: cy - cr, x2: cx + cr, y2: cy + cr,
                        stroke: '#ffffff', 'stroke-width': isWater ? 6 : 10, 'pointer-events': 'none'
                    }));
                    vG.appendChild(svgEl('line', {
                        x1: cx + cr, y1: cy - cr, x2: cx - cr, y2: cy + cr,
                        stroke: '#ffffff', 'stroke-width': isWater ? 6 : 10, 'pointer-events': 'none'
                    }));

                    if (state.showDrawingLabels && !seg.slotGroupId) {
                        const penLbl = svgEl('text', {
                            x: cx + r + 35, y: cy - 10,
                            fill: seg.penetratesUpperConcrete ? '#fda4af' : sysSpec.highlightHex,
                            'font-size': isWater ? 68 : 82,
                            'font-weight': 700,
                            'font-family': 'JetBrains Mono, monospace',
                            'pointer-events': 'none'
                        });
                        penLbl.textContent = seg.penetratesUpperConcrete
                            ? `⊗ ${sysSpec.code} ${seg.sizeLabel || `Ø${seg.diameterMm}`} DROP`
                            : `↕ ${sysSpec.code} ${seg.sizeLabel || `Ø${seg.diameterMm}`}`;
                        vG.appendChild(penLbl);
                    }
                    pipesG.appendChild(vG);
                } else {
                    const p1D = seg.drawP1 || seg.p1;
                    const p2D = seg.drawP2 || seg.p2;
                    const sx1 = toSvgX(p1D[0]), sy1 = p1D[1];
                    const sx2 = toSvgX(p2D[0]), sy2 = p2D[1];
                    const isFlexible = !!seg.flexPath && Array.isArray(seg.centerline3D);
                    const hasArc = isFlexible || (Array.isArray(seg.crossovers) && seg.crossovers.length > 0);
                    const pathD = isFlexible
                        ? seg.centerline3D.map((p, k) => `${k === 0 ? 'M' : 'L'} ${toSvgX(p[0]).toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
                        : build2DPathWithCrossovers(sx1, sy1, sx2, sy2, seg.crossovers);
                    const lineCap = isFlat ? 'butt' : 'round';
                    const segOp = String((isBelowSlab && planFloor === 'first' ? 0.65 : 1) * baseOp);

                    // Insulated outer thermal/acoustic jacket halo (Recuperation) OR exact Pipe Lagging (Water) in 2D
                    if (isRecup && seg.insulated) {
                        pipesG.appendChild(svgEl('line', {
                            x1: sx1, y1: sy1, x2: sx2, y2: sy2,
                            stroke: '#475569',
                            'stroke-width': strokeW + 44,
                            'stroke-linecap': lineCap,
                            opacity: String(0.65 * baseOp),
                            'pointer-events': 'none'
                        }));
                    } else if (segLag > 0) {
                        // Outer lagging contour + exact drawn width = diameterMm + 2 * laggingMm (trimmed 10 mm back from device elbows)
                        const [lp1, lp2] = (seg.trimStartMm > 0 || seg.trimEndMm > 0)
                            ? insetSegEndpoints3D(p1D, p2D, seg.trimStartMm > 0 ? 10 : 0, seg.trimEndMm > 0 ? 10 : 0)
                            : [p1D, p2D];
                        const lsx1 = toSvgX(lp1[0]), lsy1 = lp1[1];
                        const lsx2 = toSvgX(lp2[0]), lsy2 = lp2[1];
                        const lagPathD = hasArc ? build2DPathWithCrossovers(lsx1, lsy1, lsx2, lsy2, seg.crossovers) : '';
                        pipesG.appendChild(svgEl(hasArc ? 'path' : 'line', hasArc ? {
                            d: lagPathD,
                            fill: 'none',
                            stroke: isSelSeg ? '#ffffff' : '#94a3b8',
                            'stroke-width': segOuterDia + (isSelSeg ? 14 : 5),
                            'stroke-linecap': lineCap,
                            'stroke-linejoin': 'round',
                            opacity: segOp,
                            'pointer-events': 'none'
                        } : {
                            x1: lsx1, y1: lsy1,
                            x2: lsx2, y2: lsy2,
                            stroke: isSelSeg ? '#ffffff' : '#94a3b8',
                            'stroke-width': segOuterDia + (isSelSeg ? 14 : 5),
                            'stroke-linecap': lineCap,
                            opacity: segOp,
                            'pointer-events': 'none'
                        }));
                        pipesG.appendChild(svgEl(hasArc ? 'path' : 'line', hasArc ? {
                            d: lagPathD,
                            fill: 'none',
                            stroke: '#475569',
                            'stroke-width': segOuterDia,
                            'stroke-linecap': lineCap,
                            'stroke-linejoin': 'round',
                            opacity: String((isBelowSlab && planFloor === 'first' ? 0.58 : 0.88) * baseOp),
                            'data-lagging-for': seg.id,
                            'data-outer-dia': String(segOuterDia),
                            'pointer-events': 'none'
                        } : {
                            x1: lsx1, y1: lsy1,
                            x2: lsx2, y2: lsy2,
                            stroke: '#475569',
                            'stroke-width': segOuterDia,
                            'stroke-linecap': lineCap,
                            opacity: String((isBelowSlab && planFloor === 'first' ? 0.58 : 0.88) * baseOp),
                            'data-lagging-for': seg.id,
                            'data-outer-dia': String(segOuterDia),
                            'pointer-events': 'none'
                        }));
                    }

                    // Outer border for crisp pipe/duct contrast
                    pipesG.appendChild(svgEl(hasArc ? 'path' : 'line', hasArc ? {
                        d: pathD,
                        fill: 'none',
                        stroke: isSelSeg ? '#ffffff' : '#070b14',
                        'stroke-width': segLag > 0 ? (strokeW + 4) : (strokeW + (isSelSeg ? 22 : (isWater ? 14 : 16))),
                        'stroke-linecap': lineCap,
                        'stroke-linejoin': 'round',
                        opacity: segOp
                    } : {
                        x1: sx1, y1: sy1,
                        x2: sx2, y2: sy2,
                        stroke: isSelSeg ? '#ffffff' : sysSpec.borderHex,
                        'stroke-width': segLag > 0 ? (strokeW + 4) : (strokeW + (isSelSeg ? 20 : (isWater ? 10 : 14))),
                        'stroke-linecap': lineCap,
                        opacity: segOp
                    }));
                    const mainLine = svgEl(hasArc ? 'path' : 'line', hasArc ? {
                        d: pathD,
                        fill: 'none',
                        stroke: isSelSeg ? sysSpec.highlightHex : sysSpec.colorHex,
                        'stroke-width': strokeW,
                        'stroke-linecap': lineCap,
                        'stroke-linejoin': 'round',
                        'stroke-dasharray': (isBelowSlab && planFloor === 'first') ? '80,40' : 'none',
                        opacity: segOp,
                        'data-seg-id': seg.id,
                        style: 'cursor: pointer;'
                    } : {
                        x1: sx1, y1: sy1,
                        x2: sx2, y2: sy2,
                        stroke: isSelSeg ? sysSpec.highlightHex : sysSpec.colorHex,
                        'stroke-width': strokeW,
                        'stroke-linecap': lineCap,
                        'stroke-dasharray': (isBelowSlab && planFloor === 'first') ? '80,40' : 'none',
                        opacity: segOp,
                        'data-seg-id': seg.id,
                        style: 'cursor: pointer;'
                    });
                    mainLine.addEventListener('click', ev => {
                        ev.stopPropagation();
                        if (state.toolMode === 'select') {
                            selectSegment(pipe.id, seg.id);
                        }
                    });
                    pipesG.appendChild(mainLine);

                    // Overhead ceiling / duct centerline highlight stripe for crisp visual elevation reading
                    if (isFlexible) {
                        pipesG.appendChild(svgEl('path', {
                            d: pathD, fill: 'none', stroke: sysSpec.highlightHex, 'stroke-width': 10,
                            opacity: String(0.75 * baseOp), 'pointer-events': 'none'
                        }));
                    } else if (isRecup) {
                        pipesG.appendChild(svgEl('line', {
                            x1: sx1, y1: sy1, x2: sx2, y2: sy2,
                            stroke: sysSpec.highlightHex,
                            'stroke-width': Math.max(8, Math.round(strokeW * 0.14)),
                            'stroke-dasharray': isCeilingZone ? '70,45' : 'none',
                            opacity: String(0.75 * baseOp),
                            'pointer-events': 'none'
                        }));
                    }

                    // Center highlight + diameter/length tag (only when Show Drawing Labels is enabled)
                    if (state.showDrawingLabels && (!isWater || isSelSeg || seg.horizLenMm >= 600)) {
                        const mx = 0.5 * (sx1 + sx2);
                        const my = 0.5 * (sy1 + sy2);
                        const tag = svgEl('text', {
                            x: mx, y: my - strokeW * 0.65 - 16,
                            fill: isSelSeg ? '#ffffff' : sysSpec.highlightHex,
                            stroke: '#070b14',
                            'stroke-width': 20,
                            'paint-order': 'stroke fill',
                            'font-size': isWater ? 62 : 76,
                            'font-weight': 700,
                            'text-anchor': 'middle',
                            'font-family': 'JetBrains Mono, monospace',
                            'pointer-events': 'none',
                            opacity: String(baseOp)
                        });
                        tag.textContent = `${(isWater || isRecup) ? sysSpec.code + ' ' : ''}${seg.sizeLabel || `Ø${seg.diameterMm}`} • ${(seg.totalLenMm / 10).toFixed(0)}cm${seg.slopePct > 0 ? ` (${seg.slopePct}%)` : ''}`;
                        pipesG.appendChild(tag);
                    }
                }

                // Interactive Endpoint Handles (draggable in Select mode, hidden on ghosted trades)
                if (!isGhosted) {
                    [seg.p1, seg.p2].forEach(pt => {
                        const h = svgEl('circle', {
                            cx: toSvgX(pt[0]), cy: pt[1],
                            r: isSelSeg ? (isWater ? 26 : 38) : (isWater ? 14 : 26),
                            fill: isSelSeg ? '#fde047' : sysSpec.highlightHex,
                            stroke: '#0f172a',
                            'stroke-width': isWater ? 6 : 10,
                            style: state.toolMode === 'select' ? 'cursor: grab;' : 'pointer-events: none;'
                        });
                        if (state.toolMode === 'select') {
                            h.addEventListener('mousedown', ev => {
                                ev.stopPropagation();
                                selectSegment(pipe.id, seg.id);
                                PipeStore.beginBatch();
                                state.draggingNode = {
                                    pipeId: pipe.id,
                                    origPt: pt.slice()
                                };
                            });
                        }
                        pipesG.appendChild(h);
                    });
                }
        });

        // 7c. Helper to draw a hydraulic elbow, manifold, HRV unit, or diffuser in 2D SVG
        function drawFitting2D(parentG, fit, geom, opts) {
            if (!fit || !geom) return;
            const o = opts || {};
            const isPrev = !!o.isPreview;
            const isSel = !!o.isSelected;
            const isGhosted = !!o.isGhosted;
            const sysSpec = PipeStore.getSystemSpec(fit.system);
            const isWater = !!sysSpec.isWater;
            const fg = svgEl('g', {
                opacity: isPrev ? '0.84' : (isGhosted ? '0.24' : '1'),
                'pointer-events': (isPrev || isGhosted) ? 'none' : 'auto',
                'data-fit-id': isPrev ? 'preview' : (fit.id || '')
            });

            const isHpEquip = (fit.type === 'hp_nibe_s1157' || fit.type === 'hp_tank_bast9030' || fit.type === 'hp_buffer_ukv100' || fit.type === 'ws_ecowater_400_boost');
            if (fit.type === 'water_shutoff_valve') {
                drawShutoffValveSymbol2D(fg, fit, geom, p => [toSvgX(p[0]), p[1]], isSel, isPrev);
            } else {
            // Draw Equipment Cabinets / Manifold Plenums / Diffuser Boxes first
            (geom.boxes || []).forEach(bx => {
                if (!Array.isArray(bx.poly2D) || bx.poly2D.length < 3) return;
                const ptsStr = bx.poly2D.map(p => `${toSvgX(p[0]).toFixed(1)},${p[1].toFixed(1)}`).join(' ');
                const fillC = bx.useSystemColor ? sysSpec.colorHex : (bx.fillHex || '#475569');
                const strokeC = isSel ? '#fde047' : (bx.strokeHex || sysSpec.highlightHex);
                fg.appendChild(svgEl('polygon', {
                    points: ptsStr,
                    fill: fillC,
                    stroke: strokeC,
                    'stroke-width': isSel ? 18 : (bx.isMainBody ? 14 : 8),
                    'stroke-linejoin': 'round',
                    'stroke-dasharray': isPrev ? '40,20' : 'none',
                    style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                }));
            });

            // Draw curved / straight branches & spigots
            (geom.branches || []).forEach(br => {
                const brPts = Array.isArray(br.drawPts) ? br.drawPts : br.pts;
                if (!brPts || brPts.length < 2) return;
                if (isHpEquip && br.isEquipDetail) return;
                if (br.isTankBody && !br.isMainTank) return;
                const brSpec = br.system ? PipeStore.getSystemSpec(br.system) : sysSpec;
                const brColor = br.colorHex || (br.colorRgb
                    ? `rgb(${Math.round(br.colorRgb[0] * 255)},${Math.round(br.colorRgb[1] * 255)},${Math.round(br.colorRgb[2] * 255)})`
                    : brSpec.colorHex);
                const isFlatBr = (br.profile === 'oval' || br.profile === 'rect');
                const sw = isFlatBr
                    ? Math.max(br.widthMm || br.dn, 60)
                    : (isWater ? Math.max(br.dn * 1.15, 22) : Math.max(br.dn, 44));
                const p0 = brPts[0], pLast = brPts[brPts.length - 1];
                const planarSpan = Math.hypot(pLast[0] - p0[0], pLast[1] - p0[1]);

                if (planarSpan < 8) {
                    // Pure vertical spigot, cylindrical storage/buffer tank body, or ceiling anemostat cone in 2D top-down view
                    const cx = toSvgX(p0[0]), cy = p0[1];
                    const rC = br.isTankBody ? (br.dn * 0.5) : Math.max(br.dn * 0.48, 22);
                    const isUkv = (fit.type === 'hp_buffer_ukv100');
                    fg.appendChild(svgEl('circle', {
                        cx: cx.toFixed(1), cy: cy.toFixed(1), r: rC.toFixed(1),
                        fill: brColor,
                        stroke: isSel ? '#fde047' : (br.isTankBody ? (isUkv ? '#10b981' : '#38bdf8') : brSpec.borderHex),
                        'stroke-width': isSel ? 16 : (br.isTankBody ? 14 : 10),
                        'stroke-dasharray': (br.isTankBody && isPrev) ? '40,20' : 'none',
                        style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                    }));
                    if (br.isMainTank) {
                        // Inner steel vessel dashed circle + crisp architectural tank badge
                        fg.appendChild(svgEl('circle', {
                            cx: cx.toFixed(1), cy: cy.toFixed(1), r: (rC * 0.784).toFixed(1),
                            fill: 'rgba(15, 23, 42, 0.25)', stroke: isUkv ? '#6ee7b7' : '#7dd3fc', 'stroke-width': 8,
                            'stroke-dasharray': '28,18', 'pointer-events': 'none'
                        }));
                        if (!isUkv) {
                            fg.appendChild(svgEl('circle', {
                                cx: cx.toFixed(1), cy: cy.toFixed(1), r: 22,
                                fill: '#d97706', stroke: '#fef08a', 'stroke-width': 6, 'pointer-events': 'none'
                            }));
                        }
                        const tkLbl = svgEl('text', {
                            x: cx.toFixed(1), y: (cy + (isUkv ? 22 : 95)).toFixed(1),
                            fill: '#f8fafc', stroke: '#070b14', 'stroke-width': 20, 'paint-order': 'stroke fill',
                            'font-size': isUkv ? 54 : 64, 'font-weight': 800, 'text-anchor': 'middle',
                            'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                        });
                        tkLbl.textContent = isUkv ? 'UKV 100' : 'BA-ST 300L';
                        fg.appendChild(tkLbl);
                    }
                    if (/^recup_anemostat_/.test(fit.type) && br.dn >= 160 && br.dn <= 170) {
                        fg.appendChild(svgEl('line', { x1: cx - rC * 0.6, y1: cy, x2: cx + rC * 0.6, y2: cy, stroke: '#0f172a', 'stroke-width': 7, 'pointer-events': 'none' }));
                        fg.appendChild(svgEl('line', { x1: cx, y1: cy - rC * 0.6, x2: cx, y2: cy + rC * 0.6, stroke: '#0f172a', 'stroke-width': 7, 'pointer-events': 'none' }));
                    }
                    return;
                }

                const dStr = brPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(p[0]).toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
                if (br.radii && brPts.length >= 2) {
                    const leftEdge = [], rightEdge = [];
                    for (let k = 0; k < brPts.length; k++) {
                        const pCur = [toSvgX(brPts[k][0]), brPts[k][1]];
                        const pPrev = k > 0 ? [toSvgX(brPts[k - 1][0]), brPts[k - 1][1]] : pCur;
                        const pNext = k + 1 < brPts.length ? [toSvgX(brPts[k + 1][0]), brPts[k + 1][1]] : pCur;
                        const tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1];
                        const tl = Math.hypot(tx, ty) || 1;
                        const nx = -ty / tl, ny = tx / tl;
                        const rVis = isWater ? Math.max(br.radii[k] * 1.15, 12) : Math.max(br.radii[k], 22);
                        leftEdge.push(`${(pCur[0] + nx * rVis).toFixed(1)},${(pCur[1] + ny * rVis).toFixed(1)}`);
                        rightEdge.unshift(`${(pCur[0] - nx * rVis).toFixed(1)},${(pCur[1] - ny * rVis).toFixed(1)}`);
                    }
                    fg.appendChild(svgEl('polygon', {
                        points: leftEdge.concat(rightEdge).join(' '),
                        fill: isSel ? brSpec.highlightHex : brColor,
                        stroke: isSel ? '#ffffff' : brSpec.borderHex,
                        'stroke-width': isSel ? 16 : 10,
                        'stroke-linejoin': 'round',
                        style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                    }));
                } else {
                    const cap = isFlatBr ? 'butt' : 'round';
                    fg.appendChild(svgEl('path', {
                        d: dStr, fill: 'none',
                        stroke: isSel ? '#ffffff' : brSpec.borderHex,
                        'stroke-width': sw + (isSel ? 22 : (isWater ? 12 : 16)),
                        'stroke-linecap': cap, 'stroke-linejoin': 'round',
                        'stroke-dasharray': isPrev ? '50,26' : 'none'
                    }));
                    fg.appendChild(svgEl('path', {
                        d: dStr, fill: 'none',
                        stroke: isSel ? brSpec.highlightHex : brColor,
                        'stroke-width': sw,
                        'stroke-linecap': cap, 'stroke-linejoin': 'round',
                        style: (!isPrev && state.toolMode === 'select') ? 'cursor: grab;' : ''
                    }));
                    fg.appendChild(svgEl('path', {
                        d: dStr, fill: 'none',
                        stroke: brSpec.highlightHex,
                        'stroke-width': Math.max(6, sw * 0.2),
                        'stroke-linecap': cap, 'stroke-linejoin': 'round',
                        opacity: '0.68',
                        'pointer-events': 'none'
                    }));
                }
            });
            }

            // Flared Socket Bell collars & dark EPDM rings at horizontal ports; vertical drop/rise ring at vertical ports
            if (fit.type !== 'recup_unit' && !isHpEquip) {
                (geom.sockets || []).forEach(sk => {
                    const skSpec = sk.system ? PipeStore.getSystemSpec(sk.system) : sysSpec;
                    const sx = toSvgX(sk.pt[0]), sy = sk.pt[1];
                    const isVertPort = Math.abs(sk.dir[2]) > 0.65;
                    const rVis = isWater ? Math.max(sk.dn * 0.72, 16) : Math.max(sk.dn * 0.56, 30);
                    if (isVertPort) {
                        const goingDown = sk.dir[2] > 0;
                        fg.appendChild(svgEl('circle', {
                            cx: sx, cy: sy, r: rVis + 10,
                            fill: goingDown ? 'rgba(225, 29, 72, 0.24)' : 'rgba(56, 189, 248, 0.24)',
                            stroke: goingDown ? '#fb7185' : '#38bdf8',
                            'stroke-width': 10,
                            'stroke-dasharray': '18,12',
                            'pointer-events': 'none'
                        }));
                        fg.appendChild(svgEl('circle', {
                            cx: sx, cy: sy, r: rVis * 0.65,
                            fill: skSpec.socketColorHex,
                            stroke: '#ffffff', 'stroke-width': 7,
                            'pointer-events': 'none'
                        }));
                    } else {
                        const ux = -sk.dir[0], uy = sk.dir[1];
                        const ul = Math.hypot(ux, uy) || 1;
                        const nx = -uy / ul, ny = ux / ul;
                        const collarHalf = rVis + (isWater ? 6 : 12);
                        fg.appendChild(svgEl('line', {
                            x1: (sx - nx * collarHalf).toFixed(1), y1: (sy - ny * collarHalf).toFixed(1),
                            x2: (sx + nx * collarHalf).toFixed(1), y2: (sy + ny * collarHalf).toFixed(1),
                            stroke: isSel ? '#fde047' : '#0f172a',
                            'stroke-width': isWater ? 14 : 22,
                            'stroke-linecap': 'round',
                            'pointer-events': 'none'
                        }));
                        fg.appendChild(svgEl('line', {
                            x1: (sx - nx * (collarHalf - 3)).toFixed(1), y1: (sy - ny * (collarHalf - 3)).toFixed(1),
                            x2: (sx + nx * (collarHalf - 3)).toFixed(1), y2: (sy + ny * (collarHalf - 3)).toFixed(1),
                            stroke: skSpec.socketColorHex,
                            'stroke-width': isWater ? 8 : 13,
                            'stroke-linecap': 'round',
                            'pointer-events': 'none'
                        }));
                    }
                });
            }

            // Cleanout threaded inspection cap
            (geom.caps || []).forEach(cp => {
                const cx = toSvgX(cp.pt[0]), cy = cp.pt[1];
                const rCap = Math.max(cp.dn * 0.5, 22);
                fg.appendChild(svgEl('circle', {
                    cx, cy, r: rCap,
                    fill: '#1e293b', stroke: '#e2e8f0', 'stroke-width': 9,
                    'pointer-events': 'none'
                }));
                fg.appendChild(svgEl('line', {
                    x1: cx - rCap * 0.5, y1: cy, x2: cx + rCap * 0.5, y2: cy,
                    stroke: '#f8fafc', 'stroke-width': 8, 'pointer-events': 'none'
                }));
            });

            // Compact architectural glyph inside HRV Unit (ODA/EHA/SUP/ETA) & Heat Pump / Tank (open ports only; connected ports get smooth elbows!)
            const connPortSet2D = new Set(Array.isArray(fit.connectedPortIds) ? fit.connectedPortIds : []);
            if (fit.type === 'recup_unit') {
                (geom.ports || []).forEach(port => {
                    if (connPortSet2D.has(port.id)) return;
                    const pCol = port.colorHex || '#38bdf8';
                    const px = toSvgX(port.pt[0]), py = port.pt[1];
                    fg.appendChild(svgEl('circle', {
                        cx: px, cy: py, r: Math.max(port.dn * 0.36, 44),
                        fill: pCol, stroke: '#ffffff', 'stroke-width': 9, 'pointer-events': 'none'
                    }));
                    const pTxt = svgEl('text', {
                        x: px, y: py + 18, fill: port.id === 'ETB' ? '#f8fafc' : '#070b14', 'font-size': 48, 'font-weight': 800,
                        'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                    });
                    pTxt.textContent = port.id;
                    fg.appendChild(pTxt);
                });
            } else if (fit.type === 'hp_nibe_s1157') {
                const cx = toSvgX(fit.pos[0]), cy = fit.pos[1];
                const nbLbl = svgEl('text', {
                    x: cx.toFixed(1), y: (cy + 36).toFixed(1),
                    fill: '#0f172a', stroke: '#f8fafc', 'stroke-width': 16, 'paint-order': 'stroke fill',
                    'font-size': 62, 'font-weight': 800, 'text-anchor': 'middle',
                    'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                });
                nbLbl.textContent = 'NIBE S1157-13';
                fg.appendChild(nbLbl);
                (geom.ports || []).forEach(port => {
                    if (connPortSet2D.has(port.id)) return;
                    const px = toSvgX(port.pt[0]), py = port.pt[1];
                    fg.appendChild(svgEl('circle', {
                        cx: px, cy: py, r: 24,
                        fill: port.colorHex || '#f97316', stroke: '#ffffff', 'stroke-width': 6, 'pointer-events': 'none'
                    }));
                    const pTxt = svgEl('text', {
                        x: px, y: py + 9, fill: '#ffffff', 'font-size': 24, 'font-weight': 800,
                        'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                    });
                    pTxt.textContent = port.id;
                    fg.appendChild(pTxt);
                });
            } else if (fit.type === 'ws_ecowater_400_boost') {
                const wsLbl = svgEl('text', {
                    x: toSvgX(fit.pos[0]), y: fit.pos[1] + 28,
                    fill: '#cffafe', stroke: '#070b14', 'stroke-width': 20, 'paint-order': 'stroke fill',
                    'font-size': 48, 'font-weight': 800, 'text-anchor': 'middle',
                    'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                });
                wsLbl.textContent = 'EcoWater 400';
                fg.appendChild(wsLbl);
                (geom.ports || []).forEach(port => {
                    if (connPortSet2D.has(port.id)) return;
                    const px = toSvgX(port.pt[0]), py = port.pt[1];
                    fg.appendChild(svgEl('circle', {
                        cx: px, cy: py, r: 22,
                        fill: port.colorHex || '#06b6d4', stroke: '#ffffff', 'stroke-width': 5, 'pointer-events': 'none'
                    }));
                    const pTxt = svgEl('text', {
                        x: px, y: py + 8, fill: '#ffffff', 'font-size': 20, 'font-weight': 800,
                        'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace', 'pointer-events': 'none'
                    });
                    pTxt.textContent = port.id;
                    fg.appendChild(pTxt);
                });
            }

            // Port connection snap dots (visible during preview, route mode, wall riser mode, or when selected)
            if (isPrev || isSel || state.toolMode === 'route' || state.toolMode === 'elbow' || state.toolMode === 'wall_riser') {
                (geom.ports || []).forEach((port, pIdx) => {
                    if (fit.type === 'recup_unit' || fit.type === 'hp_nibe_s1157' || fit.type === 'ws_ecowater_400_boost') return; // Already have color-coded labeled port circles above
                    fg.appendChild(svgEl('circle', {
                        cx: toSvgX(port.pt[0]), cy: port.pt[1],
                        r: isWater ? 14 : 22,
                        fill: port.colorHex || (pIdx === 0 ? '#38bdf8' : '#34d399'),
                        stroke: '#070b14', 'stroke-width': 6,
                        'pointer-events': 'none'
                    }));
                });
            }

            // Click & drag interaction for placed fittings in Select mode
            if (!isPrev && !isGhosted && o.pipeId) {
                fg.addEventListener('click', ev => {
                    ev.stopPropagation();
                    if (state.toolMode === 'select') {
                        selectFitting(o.pipeId, fit.id);
                    }
                });
                if (state.toolMode === 'select') {
                    fg.addEventListener('mousedown', ev => {
                        ev.stopPropagation();
                        selectFitting(o.pipeId, fit.id);
                        const [wx, wy] = screenToWorld2D(ev.clientX, ev.clientY);
                        PipeStore.beginBatch();
                        state.draggingFitting = {
                            pipeId: o.pipeId,
                            fittingId: fit.id,
                            offsetX: fit.pos[0] - wx,
                            offsetY: fit.pos[1] - wy
                        };
                    });
                }
            }

            parentG.appendChild(fg);
        }

        // Render all placed fittings, manifolds, HRV units & diffusers ON THE ACTIVE FLOOR
        compiledPipes.forEach(pipe => {
            if (!isTradeVisible(pipe.trade)) return;
            const isSelPipe = pipe.id === state.selectedPipeId;
            (pipe.fittings || []).forEach(fit => {
                if (!isTradeVisible(fit.trade)) return;
                if (!isFittingOnPlanFloor(fit, planFloor)) return;
                const isSelFit = isSelPipe && fit.id === state.selectedFittingId;
                drawFitting2D(pipesG, fit, fit, {
                    pipeId: pipe.id,
                    isSelected: isSelFit,
                    isPreview: false,
                    isGhosted: isTradeGhosted(fit.trade)
                });
            });
            // Automatic smooth curved elbows connecting device ports to terminating pipes
            (pipe.devicePortElbows || []).forEach(el => {
                if (!isTradeVisible(el.segTrade)) return;
                if (!isPointZOnPlanFloor(el.portPt[2], planFloor)) return;
                const isSelEl = (pipe.id === state.selectedPipeId && el.fittingId === state.selectedFittingId)
                    || (el.segPipeId === state.selectedPipeId && el.segId === state.selectedSegId);
                drawDevicePortElbow2D(pipesG, el, p => [toSvgX(p[0]), p[1]], {
                    isSelected: isSelEl,
                    isGhosted: isTradeGhosted(el.segTrade)
                });
            });
        });

        // Glowing magnetic snap target rings on active-floor, active-trade pipe endpoints, HRV spigots & manifold ports
        if (state.pipeSnap && (state.toolMode === 'elbow' || state.toolMode === 'route' || state.toolMode === 'wall_riser')) {
            const snapTargetsG = svgEl('g', { 'pointer-events': 'none' });
            compiledPipes.forEach(pipe => {
                if (!isTradeVisible(pipe.trade)) return;
                (pipe.fittings || []).forEach(fit => {
                    if (!isTradeVisible(fit.trade) || !isFittingOnPlanFloor(fit, planFloor)) return;
                    const showPorts = (fit.system === state.activeSystem)
                        || (state.activeTrade === 'recuperation' && fit.type === 'recup_unit')
                        || (state.activeTrade === 'water' && (fit.type === 'hp_nibe_s1157' || fit.type === 'hp_tank_bast9030' || fit.type === 'hp_buffer_ukv100' || fit.type === 'ws_ecowater_400_boost'))
                        || (state.activeTrade === 'sewage' && fit.type === 'ws_ecowater_400_boost');
                    if (!showPorts) return;
                    (fit.ports || []).forEach(port => {
                        snapTargetsG.appendChild(svgEl('circle', {
                            cx: toSvgX(port.pt[0]), cy: port.pt[1],
                            r: fit.isWater ? 26 : 40,
                            fill: 'rgba(52, 211, 153, 0.14)',
                            stroke: port.colorHex || '#34d399',
                            'stroke-width': 7,
                            'stroke-dasharray': '16,12'
                        }));
                    });
                });
                (pipe.segments || []).forEach(seg => {
                    if (!isTradeVisible(seg.trade) || !isSegmentOnPlanFloor(seg, planFloor) || seg.system !== state.activeSystem) return;
                    [seg.p1, seg.p2].forEach(pt => {
                        if (seg.isVertical && !isPointZOnPlanFloor(pt[2], planFloor)) return;
                        snapTargetsG.appendChild(svgEl('circle', {
                            cx: toSvgX(pt[0]), cy: pt[1],
                            r: seg.isWater ? 22 : 34,
                            fill: 'rgba(56, 189, 248, 0.10)',
                            stroke: 'rgba(56, 189, 248, 0.65)',
                            'stroke-width': 6
                        }));
                    });
                });
            });
            pipesG.appendChild(snapTargetsG);
        }

        svg.appendChild(pipesG);

        // 8. Live Nearby-Wall Distance Rulers + Routing/Wall-Riser/Elbow/HRV/Drop Previews + 2-Point Measure Overlay
        const activeSysSpec = PipeStore.getSystemSpec(state.activeSystem);
        if (state.toolMode === 'wall_riser' && state.wallRiserPreview) {
            const wr = state.wallRiserPreview;
            drawWallDistanceRulers2D(svg, wr.x, wr.y, state.activeDiameterMm, slice);
            const wrG = svgEl('g', { 'pointer-events': 'none' });
            const wxS = toSvgX(wr.x), wyS = wr.y;
            if (wr.wallHit) {
                const fx = toSvgX(wr.wallHit.facePt[0]), fy = wr.wallHit.facePt[1];
                wrG.appendChild(svgEl('line', {
                    x1: fx, y1: fy, x2: wxS, y2: wyS,
                    stroke: '#38bdf8', 'stroke-width': 12
                }));
                wrG.appendChild(svgEl('circle', {
                    cx: fx, cy: fy, r: 24, fill: '#38bdf8', stroke: '#070b14', 'stroke-width': 6
                }));
            }
            const isFlat = (state.activeTrade === 'recuperation' && state.activeProfile !== 'round');
            if (isFlat) {
                wrG.appendChild(svgEl('rect', {
                    x: wxS - state.activeWidthMm * 0.5, y: wyS - state.activeHeightMm * 0.5,
                    width: state.activeWidthMm, height: state.activeHeightMm,
                    rx: state.activeProfile === 'oval' ? Math.round(state.activeHeightMm * 0.48) : 6,
                    transform: `rotate(${-wr.profileAngleDeg} ${wxS} ${wyS})`,
                    fill: activeSysSpec.colorHex, stroke: '#ffffff', 'stroke-width': 12
                }));
            } else {
                const r = activeSysSpec.isWater ? Math.max(state.activeDiameterMm * 0.72, 18) : Math.max(state.activeDiameterMm * 0.5, 32);
                wrG.appendChild(svgEl('circle', {
                    cx: wxS, cy: wyS, r: r + 20,
                    fill: 'rgba(56, 189, 248, 0.25)', stroke: '#38bdf8', 'stroke-width': 10, 'stroke-dasharray': '20,12'
                }));
                wrG.appendChild(svgEl('circle', {
                    cx: wxS, cy: wyS, r, fill: activeSysSpec.colorHex, stroke: '#ffffff', 'stroke-width': 10
                }));
            }
            const wrLbl = svgEl('text', {
                x: wxS, y: wyS - Math.max(state.activeDiameterMm * 0.6, 55) - 28,
                fill: '#7dd3fc', stroke: '#070b14', 'stroke-width': 26, 'paint-order': 'stroke fill',
                'font-size': 76, 'font-weight': 700, 'text-anchor': 'middle', 'font-family': 'JetBrains Mono, monospace'
            });
            const wallNote = wr.pipeHit ? ' [PORT SNAP]' : (wr.wallHit ? ` [WALL ${wr.wallHit.wallId}]` : '');
            wrLbl.textContent = `⬆️ WALL RISER ${activeSysSpec.code} Z:${(wr.z1 / 1000).toFixed(2)}→${(wr.z2 / 1000).toFixed(2)}m${wallNote}`;
            wrG.appendChild(wrLbl);
            svg.appendChild(wrG);
        } else if (state.toolMode === 'elbow' && state.elbowPreview && state.elbowPreview.geom) {
            const ep = state.elbowPreview;
            drawWallDistanceRulers2D(svg, ep.fitting.pos[0], ep.fitting.pos[1], ep.fitting.diameterMm, slice);
            const epG = svgEl('g', { 'pointer-events': 'none' });
            drawFitting2D(epG, ep.fitting, ep.geom, { isPreview: true, isSelected: false });
            const cx = toSvgX(ep.fitting.pos[0]), cy = ep.fitting.pos[1];
            if (ep.snappedToWall) {
                const fx = toSvgX(ep.snappedToWall.facePt[0]), fy = ep.snappedToWall.facePt[1];
                epG.appendChild(svgEl('circle', {
                    cx: fx, cy: fy, r: 34, fill: 'rgba(56, 189, 248, 0.35)', stroke: '#38bdf8', 'stroke-width': 12
                }));
            } else if (ep.snappedToPipe) {
                const spx = toSvgX(ep.snappedToPipe.pt[0]), spy = ep.snappedToPipe.pt[1];
                epG.appendChild(svgEl('circle', {
                    cx: spx, cy: spy, r: 62,
                    fill: 'rgba(52, 211, 153, 0.30)',
                    stroke: '#34d399', 'stroke-width': 14
                }));
            } else {
                epG.appendChild(svgEl('circle', {
                    cx, cy, r: 34,
                    fill: 'rgba(253, 224, 71, 0.22)',
                    stroke: '#fde047', 'stroke-width': 10, 'stroke-dasharray': '20,12'
                }));
            }
            const elLbl = svgEl('text', {
                x: cx, y: cy - Math.max(ep.geom.boundingR || 80, 70) - 32,
                fill: ep.snappedToWall ? '#7dd3fc' : (ep.snappedToPipe ? '#6ee7b7' : '#fef08a'),
                stroke: '#070b14', 'stroke-width': 26, 'paint-order': 'stroke fill',
                'font-size': 76, 'font-weight': 700, 'text-anchor': 'middle',
                'font-family': 'JetBrains Mono, monospace'
            });
            const snapDesc = ep.snappedToWall
                ? ` [WALL MOUNT ${ep.snappedToWall.wallId} Z=${ep.fitting.pos[2]}]`
                : (ep.snappedToPipe
                    ? ` [SNAP→${ep.snappedToPipe.kind === 'fitting_port' ? `${ep.snappedToPipe.fittingName} ${ep.snappedToPipe.portId}` : 'Pipe End'} Z=${Math.round(ep.snappedToPipe.pt[2])}]`
                    : ` • Z=${ep.fitting.pos[2]}${ep.fitting.pos[2] === PipeStore.SCREED_Z_TOP ? ' (Jastrych)' : ''}`);
            elLbl.textContent = `${ep.geom.spec.name} Ø${ep.fitting.diameterMm} • ${Math.round(ep.fitting.yawDeg)}°${snapDesc}`;
            epG.appendChild(elLbl);
            svg.appendChild(epG);
        } else if (state.snappedPreview2D && state.toolMode === 'route') {
            const pv = state.snappedPreview2D;
            const activeLag = activeSysSpec.isWater ? (Number(state.activeLaggingMm) || 0) : 0;
            const effW = (state.activeTrade === 'recuperation' && state.activeProfile !== 'round')
                ? state.activeWidthMm
                : (state.activeDiameterMm + 2 * activeLag);
            drawWallDistanceRulers2D(svg, pv.x, pv.y, effW, slice);
            const pvx = toSvgX(pv.x);
            const prevG = svgEl('g', { 'pointer-events': 'none' });
            if (pv.snappedToWall) {
                const fx = toSvgX(pv.snappedToWall.facePt[0]), fy = pv.snappedToWall.facePt[1];
                prevG.appendChild(svgEl('line', {
                    x1: fx, y1: fy, x2: pvx, y2: pv.y, stroke: '#38bdf8', 'stroke-width': 10
                }));
            }
            if (state.activeChain && state.activeChain.pt) {
                const a = state.activeChain.pt;
                const ax = toSvgX(a[0]);
                const dist = Math.hypot(pv.x - a[0], pv.y - a[1]);
                if (activeLag > 0) {
                    prevG.appendChild(svgEl('line', {
                        x1: ax, y1: a[1], x2: pvx, y2: pv.y,
                        stroke: '#64748b',
                        'stroke-width': effW,
                        'stroke-linecap': 'round',
                        'stroke-dasharray': '70,40',
                        opacity: '0.58'
                    }));
                }
                prevG.appendChild(svgEl('line', {
                    x1: ax, y1: a[1], x2: pvx, y2: pv.y,
                    stroke: activeSysSpec.colorHex,
                    'stroke-width': activeSysSpec.isWater
                        ? (activeLag > 0 ? state.activeDiameterMm : Math.max(state.activeDiameterMm * 1.15, 22))
                        : Math.max(effW, 44),
                    'stroke-linecap': (state.activeTrade === 'recuperation' && state.activeProfile !== 'round') ? 'butt' : 'round',
                    'stroke-dasharray': '70,40',
                    opacity: '0.78'
                }));
                // Visual High -> Low gravity flow chevron when slope > 0%
                if (state.routeSlopePct > 0 && dist > 60) {
                    const mx = 0.5 * (ax + pvx), my = 0.5 * (a[1] + pv.y);
                    const highToLowSign = (state.routeSlopeDir === 'up') ? -1 : 1;
                    const ux = highToLowSign * (pvx - ax) / (dist || 1);
                    const uy = highToLowSign * (pv.y - a[1]) / (dist || 1);
                    const nx = -uy, ny = ux;
                    const tipX = mx + ux * 55, tipY = my + uy * 55;
                    const b1x = mx - ux * 35 + nx * 42, b1y = my - uy * 35 + ny * 42;
                    const b2x = mx - ux * 35 - nx * 42, b2y = my - uy * 35 - ny * 42;
                    prevG.appendChild(svgEl('polygon', {
                        points: `${tipX.toFixed(1)},${tipY.toFixed(1)} ${b1x.toFixed(1)},${b1y.toFixed(1)} ${b2x.toFixed(1)},${b2y.toFixed(1)}`,
                        fill: '#fef08a', stroke: '#070b14', 'stroke-width': 10
                    }));
                }
                const angDeg = Math.round(((Math.atan2(pv.y - a[1], pvx - ax) * 180 / Math.PI) + 360) % 360);
                const slopeTxt = state.routeSlopePct > 0
                    ? ` • ${state.routeSlopeDir === 'up' ? '↗' : '↘'}${state.routeSlopePct}% (Z:${a[2]}→${pv.z})`
                    : ` • Z:${a[2]}mm`;
                const sizeTxt = (state.activeTrade === 'recuperation' && state.activeProfile !== 'round')
                    ? `${state.activeHeightMm}×${state.activeWidthMm}`
                    : (activeLag > 0 ? `Ø${state.activeDiameterMm}+${activeLag}mm (Ø${effW})` : `Ø${state.activeDiameterMm}`);
                const lbl = svgEl('text', {
                    x: 0.5 * (ax + pvx),
                    y: 0.5 * (a[1] + pv.y) - 82,
                    fill: '#fef08a',
                    stroke: '#070b14',
                    'stroke-width': 26,
                    'paint-order': 'stroke fill',
                    'font-size': 82,
                    'font-weight': 700,
                    'text-anchor': 'middle',
                    'font-family': 'JetBrains Mono, monospace'
                });
                lbl.textContent = `${activeSysSpec.code} ${sizeTxt} • ${(dist / 10).toFixed(1)} cm • ${angDeg}°${slopeTxt}`;
                prevG.appendChild(lbl);
            }
            prevG.appendChild(svgEl('circle', {
                cx: pvx, cy: pv.y,
                r: (pv.snappedToPipe || pv.snappedToWall) ? 56 : 38,
                fill: pv.snappedToPipe ? 'rgba(52, 211, 153, 0.35)' : (pv.snappedToWall ? 'rgba(56, 189, 248, 0.35)' : 'rgba(251, 146, 60, 0.30)'),
                stroke: pv.snappedToPipe ? '#34d399' : (pv.snappedToWall ? '#38bdf8' : activeSysSpec.highlightHex),
                'stroke-width': 12
            }));
            svg.appendChild(prevG);
        } else if (state.snappedPreview2D && state.toolMode === 'penetrate') {
            const pv = state.snappedPreview2D;
            drawWallDistanceRulers2D(svg, pv.x, pv.y, state.activeDiameterMm, slice);
            const pvx = toSvgX(pv.x);
            const penG = svgEl('g', { 'pointer-events': 'none' });
            const r = activeSysSpec.isWater ? Math.max(state.activeDiameterMm * 0.72, 18) : Math.max(state.activeDiameterMm * 0.5, 32);
            penG.appendChild(svgEl('circle', {
                cx: pvx, cy: pv.y, r: r + 24,
                fill: 'rgba(225, 29, 72, 0.25)',
                stroke: '#fb7185', 'stroke-width': 12, 'stroke-dasharray': '24,14'
            }));
            penG.appendChild(svgEl('circle', {
                cx: pvx, cy: pv.y, r,
                fill: activeSysSpec.colorHex,
                stroke: '#ffffff', 'stroke-width': 10
            }));
            if (state.showDrawingLabels) {
                const lbl = svgEl('text', {
                    x: pvx + r + 42, y: pv.y + 25,
                    fill: '#fecdd3', 'font-size': 82, 'font-weight': 700,
                    'font-family': 'JetBrains Mono, monospace'
                });
                lbl.textContent = `DROP ${activeSysSpec.code} Ø${state.activeDiameterMm} → Z=${state.dropTargetZMm}`;
                penG.appendChild(lbl);
            }
            svg.appendChild(penG);
        } else if (state.snappedPreview2D && state.toolMode === 'triple_drop') {
            const pv = state.snappedPreview2D;
            const slotSpec = catalog.tripleSlotSpec || {};
            const basePitch = Number(state.tripleSlotPitchMm) || slotSpec.pitchMm || 90;
            const minGap = slotSpec.minGapMm || 40;
            const margin = slotSpec.marginMm || 42;
            const minLong = slotSpec.minLengthMm || 260;
            const minShort = slotSpec.minWidthMm || 100;
            const lagMm = Number(state.activeLaggingMm) || 0;
            const maxDn = Math.max(state.tripleColdDn, state.tripleHotDn, state.tripleRecircDn);
            const maxOuter = maxDn + 2 * lagMm;
            const pitch = Math.max(basePitch, Math.ceil((maxOuter + minGap) / 5) * 5);
            const longSpan = Math.max(minLong, Math.ceil((pitch * 2 + maxOuter + margin * 2) / 10) * 10);
            const shortSpan = Math.max(minShort, Math.ceil((maxOuter + margin * 2) / 10) * 10);
            const xSpan = state.tripleSlotAxis === 'x' ? longSpan : shortSpan;
            const ySpan = state.tripleSlotAxis === 'y' ? longSpan : shortSpan;

            drawWallDistanceRulers2D(svg, pv.x, pv.y, shortSpan, slice);
            const pvx = toSvgX(pv.x);
            const pvy = pv.y;
            const slotG = svgEl('g', { 'pointer-events': 'none' });

            slotG.appendChild(svgEl('rect', {
                x: pvx - xSpan * 0.5, y: pvy - ySpan * 0.5,
                width: xSpan, height: ySpan, rx: 12,
                fill: 'rgba(219, 39, 119, 0.26)',
                stroke: '#f472b6', 'stroke-width': 12, 'stroke-dasharray': '24,14'
            }));

            const triPipes = [
                { off: -pitch, col: '#2563eb', dn: state.tripleColdDn },
                { off: 0, col: '#dc2626', dn: state.tripleHotDn },
                { off: pitch, col: '#9333ea', dn: state.tripleRecircDn }
            ];
            triPipes.forEach(tp => {
                const tx = state.tripleSlotAxis === 'x' ? toSvgX(pv.x + tp.off) : pvx;
                const ty = state.tripleSlotAxis === 'y' ? (pvy + tp.off) : pvy;
                if (lagMm > 0) {
                    slotG.appendChild(svgEl('circle', {
                        cx: tx, cy: ty, r: (tp.dn * 0.5 + lagMm),
                        fill: 'rgba(71, 85, 105, 0.72)', stroke: '#cbd5e1', 'stroke-width': 4
                    }));
                }
                slotG.appendChild(svgEl('circle', {
                    cx: tx, cy: ty, r: lagMm > 0 ? (tp.dn * 0.5) : Math.max(tp.dn * 0.72, 16),
                    fill: tp.col, stroke: '#ffffff', 'stroke-width': lagMm > 0 ? 4 : 7
                }));
            });

            if (state.showDrawingLabels) {
                const lbl = svgEl('text', {
                    x: pvx + xSpan * 0.5 + 36, y: pvy + 22,
                    fill: '#f5d0fe', stroke: '#070b14', 'stroke-width': 26, 'paint-order': 'stroke fill',
                    'font-size': 78, 'font-weight': 700, 'font-family': 'JetBrains Mono, monospace'
                });
                lbl.textContent = `3-PIPE SLOT ${longSpan}×${shortSpan} (T: Rotate)`;
                slotG.appendChild(lbl);
            }
            svg.appendChild(slotG);
        } else if (state.toolMode === 'select') {
            // Show live nearby-wall rulers from center of selected vertical drop pipe (or dragged node)
            if (state.draggingNode && state.draggingNode.origPt) {
                const dp = state.draggingNode.origPt;
                drawWallDistanceRulers2D(svg, dp[0], dp[1], state.activeDiameterMm, slice);
            } else if (state.selectedPipeId && state.selectedFittingId) {
                const sp = compiledPipes.find(p => p.id === state.selectedPipeId);
                const sf = sp && (sp.fittings || []).find(f => f.id === state.selectedFittingId);
                if (sf && sf.pos && isTradeVisible(sf.trade) && isFittingOnPlanFloor(sf, planFloor)) {
                    drawWallDistanceRulers2D(svg, sf.pos[0], sf.pos[1], sf.diameterMm, slice);
                }
            } else if (state.selectedPipeId && state.selectedSegId) {
                const sp = compiledPipes.find(p => p.id === state.selectedPipeId);
                const ss = sp && sp.segments.find(s => s.id === state.selectedSegId);
                if (ss && ss.isVertical && isTradeVisible(ss.trade) && isSegmentOnPlanFloor(ss, planFloor)) {
                    drawWallDistanceRulers2D(svg, ss.p1[0], ss.p1[1], ss.diameterMm, slice);
                }
            }
        }

        if (state.ductEnd && isPointZOnPlanFloor(state.ductEnd.pt[2], planFloor)) {
            drawDuctEndMarker(svg, p => [toSvgX(p[0]), p[1]]);
        }

        // 9. 2-Point Distance Check Overlay (persists until cleared)
        drawMeasureOverlay2D(svg);
        updateMeasureReadoutUI();

        // Update Active Chain / Post-Elbow Quick-Attach HUD Banner
        const chainHud = document.getElementById('plan-chain-hud');
        chainHud.replaceChildren();
        if (state.activeChain && state.activeChain.pt) {
            const p = state.activeChain.pt;
            chainHud.style.display = 'flex';
            chainHud.appendChild(createEl('span', '', `Active Chain (${state.activeChain.pipeId}) @ [${p[0]}, ${p[1]}, Z=${p[2]}] • Click next point, D to drop, or Esc`));
        } else if (state.lastPlacedFitting) {
            const lpPipe = compiledPipes.find(p => p.id === state.lastPlacedFitting.pipeId);
            const lpFit = lpPipe && (lpPipe.fittings || []).find(f => f.id === state.lastPlacedFitting.fittingId);
            if (lpFit && lpFit.ports && lpFit.ports.length > 0 && isTradeVisible(lpFit.trade) && isFittingOnPlanFloor(lpFit, planFloor)) {
                const outPort = lpFit.ports.find(pt => pt.id === 'outlet')
                    || lpFit.ports.find(pt => Math.hypot(pt.dir[0], pt.dir[1]) > 0.35)
                    || lpFit.ports[lpFit.ports.length - 1];
                chainHud.style.display = 'flex';
                chainHud.appendChild(createEl('span', '', `↪️ ${lpFit.typeName} Ø${lpFit.diameterMm} (${outPort.id} Z=${Math.round(outPort.pt[2])} mm)`));
                const attachPipeBtn = createEl('button', 'mini-btn', '✏️ Attach Pipe to Outlet');
                attachPipeBtn.type = 'button';
                attachPipeBtn.id = 'hud-attach-pipe-btn';
                attachPipeBtn.addEventListener('click', () => {
                    startRouteFromFittingPort(lpPipe.id, lpFit.id, outPort.id);
                });
                chainHud.appendChild(attachPipeBtn);
            } else {
                if (!lpFit) state.lastPlacedFitting = null;
                chainHud.style.display = 'none';
            }
        } else {
            chainHud.style.display = 'none';
        }
    }

        return {
            toSvgX,
            fromSvgX,
            isElevationView,
            getElevDepthCoord,
            setElevDepthCoord,
            worldToElevUV,
            worldToElevDepth,
            elevUVToWorld,
            getCeilingPlaneZ,
            getWorkingPlanesForFloor,
            setWorkingPlaneZ,
            getPreferredDepthForScope,
            syncView2DSubbarUI,
            set2DViewMode,
            jumpVerticalToElevation,
            fit2DToScope,
            fit3DToScope,
            screenToSvg2D,
            screenToWorld2D,
            snapCoordToGrid,
            findNearestWallFace2D,
            getActivePlanFloor,
            isPointZOnPlanFloor,
            isSegmentOnPlanFloor,
            isFittingOnPlanFloor,
            findPipeSnap2D,
            findPipeSnapElev2D,
            findInlinePipeSnap2D,
            findInlinePipeSnapElev2D,
            computeSnappedTargetElev2D,
            computeElbowPreviewElevAt,
            resolveMeasureSnapElev2D,
            computeSnappedTarget2D,
            computeWallRiserPreviewAt,
            computeElbowPreviewAt,
            getActivePlanSlice,
            computeNearbyWallDistances,
            formatCmMm,
            resolveMeasureSnap2D,
            updateMeasureReadoutUI,
            render2DPlan,
            setCompiledPipes(list) {
                compiledPipes = Array.isArray(list) ? list : [];
            }
        };
    }

    global.Plumbing2D = { create };
})(typeof window !== 'undefined' ? window : globalThis);
