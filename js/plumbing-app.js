(function () {
    'use strict';

    const _bp = (typeof PlumbingBlueprints !== 'undefined' ? PlumbingBlueprints : (typeof window !== 'undefined' && window.PlumbingBlueprints));
    const _p3d = (typeof Plumbing3D !== 'undefined' ? Plumbing3D : (typeof window !== 'undefined' && window.Plumbing3D));
    const _p2d = (typeof Plumbing2D !== 'undefined' ? Plumbing2D : (typeof window !== 'undefined' && window.Plumbing2D));
    if (typeof WallService === 'undefined' || typeof PipeStore === 'undefined' || !_bp || !_p3d || !_p2d) {
        return;
    }

    const {
        createEl,
        svgEl,
        buildFittingThumbnailSvg,
        buildRecuperatorTopBlueprintSvg,
        buildRecuperatorFrontBlueprintSvg,
        buildHeatPumpTopBlueprintSvg,
        buildHeatPumpFrontBlueprintSvg,
        buildWaterSoftenerTopBlueprintSvg,
        buildWaterSoftenerSideBlueprintSvg
    } = _bp;

    const catalog = PipeStore.getCatalog();
    const ROOM_SCOPES = catalog.roomScopes || [];
    const UPPER_LAYERS = catalog.upperFloorLayers || [];
    const FITTINGS_CATALOG = catalog.fittingsCatalog || PipeStore.getFittingsCatalog() || [];
    const DUCT_PRESETS = catalog.ductPresets || PipeStore.getDuctPresets() || [];
    const RECUPERATOR_MODELS = catalog.recuperatorModels || (PipeStore.getRecuperatorModels ? PipeStore.getRecuperatorModels() : []);
    const HEATPUMP_MODELS = catalog.heatPumpModels || (PipeStore.getHeatPumpModels ? PipeStore.getHeatPumpModels() : []);
    const WATERSOFTENER_MODELS = catalog.waterSoftenerModels || (PipeStore.getWaterSoftenerModels ? PipeStore.getWaterSoftenerModels() : []);
    const ALL_WALLS = WallService.getWalls();
    const ALL_FLOORS = WallService.getFloors3D();

    // =================================================================
    // 1. APPLICATION STATE (MULTI-TRADE MEP: SEWAGE + WATER + RECUPERATION)
    // =================================================================
    const state = {
        layoutMode: 'split', // 'split' | '2d' | '3d'
        roomScopeId: '1.02_1.03',
        showFloorBelow: true,
        showWalls3D: true,
        cutWallsLow: true,
        ghostWalls: false,
        showDrawingLabels: false, // Clean drawings by default (toggleable)
        showCeilingGrid: false,
        // Upper Floor 37 cm layers: ONLY concrete solid by default + wall highlights ON!
        showConcreteSolid: true,
        showWallLayerGuides: true,
        showInsulationSolid: false,
        showScreedSolid: false,
        showFlooringSolid: false,

        // Multi-Trade Switcher & Visibility Coordination
        activeTrade: 'sewage', // 'sewage' | 'water' | 'recuperation'
        visibleTrades: { sewage: true, water: true, recuperation: true },
        ghostInactiveTrades: false,
        listOnlyActiveTrade: false,
        lastSystemByTrade: { sewage: 'sewage', water: 'cold_water', recuperation: 'recup_supply' },
        lastFittingByTrade: { sewage: 'elbow_88_floor', water: 'elbow_90', recuperation: 'recup_unit' },

        toolMode: 'route', // 'route' | 'elbow' | 'wall_riser' | 'penetrate' | 'triple_drop' | 'select' | 'measure'
        activeSystem: 'sewage',
        activeDiameterMm: 110,
        activeLaggingMm: 0, // Water pipe thermal lagging wall thickness on each side (outer Ø = diameterMm + 2 * laggingMm)
        // Recuperation duct profile state
        activeDuctGroup: 'peflex', // 'peflex' | 'spiro' | 'oval' | 'rect'
        activeDuctPresetId: 'peflex_75',
        activeProfile: 'round', // 'round' | 'oval' | 'rect'
        activeWidthMm: 75,
        activeHeightMm: 75,
        activeDuctType: 'peflex',
        activeInsulated: false,

        routeZMm: 3215, // Default sewage insulation/concrete Z (+3.215 m for Ø110; Ø50/Ø75 inside 8 cm insulation)
        customZOverride: false,
        routeSlopePct: 2,
        routeSlopeDir: 'down', // 'down' (1st point higher -> 2nd point lower) | 'up' (1st lower -> 2nd higher)
        dropTargetZMm: 2840,
        tripleSlotAxis: 'y', // 'y' (N-S) | 'x' (E-W)
        tripleSlotPitchMm: 90, // Center-to-center spacing between Cold / Hot / Recirc inside 3-pipe slot
        tripleColdDn: 20,
        tripleHotDn: 20,
        tripleRecircDn: 16,
        gridSnapMm: 1,     // Default 1 mm = full free placement anywhere (1 | 10 | 50)
        angleSnap: false,  // Default OFF for full angle flexibility
        pipeSnap: true,
        wallSnap: true,    // Wall-face magnetic hugging for HRV units, wall risers & wall runs

        // Vertical Wall Riser state (available across ALL 3 trades)
        wallRiserZ1: 3215,
        wallRiserZ2: 3310,
        wallRiserPreview: null,

        // Fittings & Recuperation Equipment catalog state
        activeFittingType: 'elbow_88_floor',
        fittingCategoryFilter: 'all',
        fittingYawDeg: 0,
        fittingFlip: false,
        fittingAttachPortOffset: 0,
        fittingSecondaryDn: null,
        lastPlacedFitting: null,

        // Recuperation parametric equipment config
        manifoldBranchCount: 8,
        manifoldTrunkDn: 200,
        manifoldBranchDn: 75,
        manifoldInletStyle: 'end',
        manifoldBoxRows: 1,
        hrvDeviceModelId: (RECUPERATOR_MODELS[0] && RECUPERATOR_MODELS[0].id) || 'custom',
        hrvUnitWidthMm: (RECUPERATOR_MODELS[0] && RECUPERATOR_MODELS[0].widthMm) || 720,
        hrvUnitDepthMm: (RECUPERATOR_MODELS[0] && RECUPERATOR_MODELS[0].depthMm) || 560,
        hrvUnitHeightMm: (RECUPERATOR_MODELS[0] && RECUPERATOR_MODELS[0].heightMm) || 840,
        hrvSpigotDn: (RECUPERATOR_MODELS[0] && RECUPERATOR_MODELS[0].primarySpigotDn) || 200,
        hrvPortLayout: 'top',
        silencerLengthMm: 600,
        recuperatorsTabOpen: false,
        heatPumpTabOpen: false,
        waterSoftenerTabOpen: false,

        // 2-Point Distance Check state (snaps to pipe center, wall face ⊥, or room corner)
        measure: {
            pt1: null,
            pt2: null,
            hoverPt: null
        },

        selectedPipeId: null,
        selectedSegId: null,
        selectedFittingId: null,
        activeChain: null,
        hoverWorld2D: null,
        snappedPreview2D: null,
        elbowPreview: null,
        draggingNode: null,
        draggingFitting: null,
        altFreeKey: false,

        // Duct builder (js/duct-builder.js): the open duct end being worked on
        ductEnd: null,
        ductEndBefore: null,
        ductWarning: '',
        anemostatMount: 'ceiling', // 'ceiling' | 'floor' (box on the slab, for the room below)
        moveDuctsWithDevice: true,

        // 2D Multi-View Mode: 'plan' (Top X-Y) | 'front_xz' (W<->E x Z) | 'side_yz' (N<->S x Z)
        view2DMode: 'plan',
        elevCutY: 3800,
        elevCutX: 13000,
        elevFlip: false,
        elevShowAllDepth: true,

        // 2D SVG Pan/Zoom viewBox in canonical mm
        vb: { x: 10100, y: 2400, w: 6000, h: 5200 },
        pan2D: null,

        // 3D Camera (meters, Z-up spherical orbit)
        yaw: 48 * Math.PI / 180,
        pitch: 32 * Math.PI / 180,
        distance: 6.4,
        target: { x: 12.9, y: 4.9, z: 3.15 }
    };

    function isTradeVisible(trade) {
        return state.visibleTrades[trade || 'sewage'] !== false;
    }

    function isTradeGhosted(trade) {
        return Boolean(state.ghostInactiveTrades && (trade || 'sewage') !== state.activeTrade);
    }

    function getActiveFittingOpts() {
        const t = state.activeFittingType;
        if (t === 'recup_manifold') {
            return {
                branchCount: state.manifoldBranchCount,
                branchDn: state.manifoldBranchDn,
                inletStyle: state.manifoldInletStyle,
                boxRows: state.manifoldBoxRows
            };
        }
        if (t === 'recup_unit') {
            const devModel = PipeStore.getRecuperatorModel && PipeStore.getRecuperatorModel(state.hrvDeviceModelId);
            if (devModel) {
                return {
                    deviceModelId: devModel.id,
                    unitWidthMm: devModel.widthMm,
                    unitDepthMm: devModel.depthMm,
                    unitHeightMm: devModel.heightMm,
                    unitPortLayout: devModel.unitPortLayout || 'top'
                };
            }
            return {
                unitWidthMm: state.hrvUnitWidthMm,
                unitDepthMm: state.hrvUnitDepthMm,
                unitHeightMm: state.hrvUnitHeightMm,
                unitPortLayout: state.hrvPortLayout
            };
        }
        if (t === 'hp_nibe_s1157') {
            return { deviceModelId: 'nibe_s1157_13' };
        }
        if (t === 'hp_tank_bast9030') {
            return { deviceModelId: 'biawar_bast_9030_1fedc' };
        }
        if (t === 'hp_buffer_ukv100') {
            return { deviceModelId: 'nibe_ukv_100' };
        }
        if (t === 'ws_ecowater_400_boost') {
            return { deviceModelId: 'ecowater_evolution_400_boost' };
        }
        if (t === 'recup_silencer_h' || t === 'recup_silencer_v') {
            return { silencerLengthMm: state.silencerLengthMm };
        }
        if (t === 'recup_anemostat_2' || t === 'recup_anemostat_3') {
            return { mount: state.anemostatMount };
        }
        if (t === 'recup_anemostat_1' || t === 'recup_wall_diffuser') {
            return { branchDn: state.activeDiameterMm === 90 ? 90 : 75 };
        }
        if (t === 'recup_oval_round' || t === 'recup_flat_elbow_90' || t === 'recup_flat_elbow_v') {
            return {
                profile: state.activeProfile === 'rect' ? 'rect' : 'oval',
                widthMm: state.activeProfile !== 'round' ? state.activeWidthMm : 117,
                heightMm: state.activeProfile !== 'round' ? state.activeHeightMm : 52
            };
        }
        return {};
    }

    function getEffectiveFittingPrimaryDn(type) {
        if (type === 'recup_unit') {
            const devModel = PipeStore.getRecuperatorModel && PipeStore.getRecuperatorModel(state.hrvDeviceModelId);
            return devModel ? devModel.primarySpigotDn : (state.hrvSpigotDn || 200);
        }
        if (type === 'hp_nibe_s1157') return 28;
        if (type === 'hp_tank_bast9030' || type === 'hp_buffer_ukv100' || type === 'ws_ecowater_400_boost') return 25;
        if (type === 'recup_manifold') return state.manifoldTrunkDn || 200;
        if (type === 'recup_slot_diffuser' || type === 'recup_anemostat_2' || type === 'recup_anemostat_3') return 75;
        if (type === 'recup_manifold_flat') return 160;
        if (type === 'recup_silencer_h' || type === 'recup_silencer_v' || type === 'recup_wall_grille') {
            return Math.max(125, state.activeDiameterMm);
        }
        return state.activeDiameterMm;
    }

    let compiledPipes = [];
    let toastTimer = null;
    let localUidSeq = 1;
    function nextUid(prefix) {
        return `${prefix}_${Date.now().toString(36).slice(-4)}_${localUidSeq++}`;
    }

    function showToast(msg) {
        const el = document.getElementById('status-toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('visible');
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('visible'), 2600);
    }

    function getActiveScope() {
        return ROOM_SCOPES.find(r => r.id === state.roomScopeId) || ROOM_SCOPES[0];
    }

    let hasInitializedSelection = false;
    function syncUndoButtons() {
        const uBtn = document.getElementById('plan-undo-btn');
        const rBtn = document.getElementById('plan-redo-btn');
        if (uBtn) uBtn.disabled = !PipeStore.canUndo();
        if (rBtn) rBtn.disabled = !PipeStore.canRedo();
    }

    function refreshPipesFromStore() {
        compiledPipes = PipeStore.getAllCompiled3D();
        if (engine2D) engine2D.setCompiledPipes(compiledPipes);
        if (engine3D) engine3D.setCompiledPipes(compiledPipes);
        const selPipe = state.selectedPipeId ? compiledPipes.find(p => p.id === state.selectedPipeId) : null;
        if (!selPipe) {
            state.selectedPipeId = null;
            state.selectedSegId = null;
            state.selectedFittingId = null;
        } else {
            if (state.selectedSegId && !selPipe.segments.some(s => s.id === state.selectedSegId)) {
                state.selectedSegId = null;
            }
            if (state.selectedFittingId && !(selPipe.fittings || []).some(f => f.id === state.selectedFittingId)) {
                state.selectedFittingId = null;
            }
        }
        if (state.activeChain && state.activeChain.pipeId && !compiledPipes.some(p => p.id === state.activeChain.pipeId)) {
            state.activeChain = null;
        }
        if (!hasInitializedSelection && !state.selectedPipeId && compiledPipes.length > 0) {
            hasInitializedSelection = true;
            state.selectedPipeId = compiledPipes[0].id;
            if (compiledPipes[0].segments[0]) {
                state.selectedSegId = compiledPipes[0].segments[0].id;
                state.selectedFittingId = null;
            } else if (compiledPipes[0].fittings && compiledPipes[0].fittings[0]) {
                state.selectedSegId = null;
                state.selectedFittingId = compiledPipes[0].fittings[0].id;
            }
        } else if (compiledPipes.length > 0) {
            hasInitializedSelection = true;
        }
        syncUndoButtons();
        renderAll();
    }


    // Initialize Modular 3D Cutaway & 2D Plan/Elevation Engines
    const engine3D = _p3d.create({
        ALL_WALLS,
        ALL_FLOORS,
        state,
        isTradeVisible,
        isTradeGhosted,
        getActiveScope
    });
    const { glCanvas, gl, initWebGL, wallOverlapsScope, render3D } = engine3D;

    const engine2D = _p2d.create({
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
    });
    const {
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
        render2DPlan
    } = engine2D;

    const ductBuilder = window.DuctBuilder.createPanel({
        state,
        createEl,
        showToast,
        nextUid,
        selectFitting,
        selectSegment,
        setActiveSystem,
        setToolMode,
        pickEquipment: id => pickCatalogFitting(PipeStore.getFittingSpec(id)),
        getWallsForZ: z => {
            const slice = getActivePlanSlice(z < PipeStore.CONCRETE_Z_BOT ? 'ground' : 'first');
            return (slice.exteriorWalls || []).concat(slice.internalWalls || []);
        },
        getSlabForZ: z => {
            const floor = z >= PipeStore.CONCRETE_Z_TOP - 10 && z <= PipeStore.FLOORING_Z_TOP + 100 ? WallService.getFloor3DById('FLOOR_UPPER_INSULATION') : null;
            return floor ? floor.footprint2D : null;
        },
        render2DPlan,
        render3D
    });
    document.getElementById('recup-system-block').before(ductBuilder.panel);

    /** Select tool: clicking an open stub or duct end makes it the end to build from. */
    function pickDuctEndAt(clientX, clientY) {
        const elev = isElevationView();
        const [u, v] = elev ? screenToSvg2D(clientX, clientY) : screenToWorld2D(clientX, clientY);
        const planFloor = getActivePlanFloor();
        const cutDepth = getElevDepthCoord();
        let best = null, bestD = Infinity;
        window.DuctBuilder.openEnds(PipeStore.getAll()).forEach(end => {
            if (!elev && !isPointZOnPlanFloor(end.pt[2], planFloor)) return;
            if (elev && !state.elevShowAllDepth && Math.abs(worldToElevDepth(end.pt[0], end.pt[1]) - cutDepth) > 450) return;
            const [eu, ev] = elev ? worldToElevUV(end.pt[0], end.pt[1], end.pt[2]) : [end.pt[0], end.pt[1]];
            const d = Math.hypot(eu - u, ev - v);
            // Stubs in line with each other (side view): the bigger one is the one you see
            const closer = best && Math.abs(d - bestD) < 20 ? end.dn > best.dn : d < bestD;
            if (d <= Math.max(end.dn / 2 + 10, 60) && closer) {
                best = end;
                bestD = d;
            }
        });
        if (!best || (state.ductEnd && state.ductEnd.key === best.key)) return;
        // Select its part as well: the redraw below would swallow the browser's own click on it
        if (best.fittingId) selectFitting(best.pipeId, best.fittingId);
        else selectSegment(best.pipeId, best.ownerId);
        ductBuilder.setEnd(best);
    }

    /** Move or turn a placed part. A recuperator takes the ducts joined to it along, so nothing comes apart. */
    function moveFitting(pipeId, fit, patch) {
        if (fit.type !== 'recup_unit' || !state.moveDuctsWithDevice) {
            PipeStore.updateFitting(pipeId, fit.id, patch);
            return;
        }
        const pos = patch.pos || fit.pos;
        const next = window.DuctBuilder.moveWithDucts(PipeStore.getAll(), pipeId, fit.id, {
            dx: pos[0] - fit.pos[0],
            dy: pos[1] - fit.pos[1],
            dz: pos[2] - fit.pos[2],
            dyaw: patch.yawDeg === undefined ? 0 : patch.yawDeg - fit.yawDeg
        });
        if (next) PipeStore.saveAll(next);
    }

    /** Route tool: leave an upright stub sideways through a real 90° bend. True when the click was handled. */
    function routeOffUprightDuctEnd(x, y) {
        if (state.activeTrade !== 'recuperation' || !state.activeChain) return false;
        const end = ductBuilder.routeFromUprightEnd(state.activeChain, x, y);
        if (!end) return false;
        const pt = end.pt.map(Math.round);
        ensureWallsVisibleForZ(pt[2]);
        state.activeChain = { pipeId: end.pipeId, pt };
        state.routeZMm = pt[2];
        state.customZOverride = true;
        document.getElementById('route-z-input').value = String(pt[2]);
        render2DPlan();
        render3D();
        return true;
    }

    function getActiveEffectiveHalfHeightMm() {
        if (state.activeTrade === 'recuperation') {
            const base = state.activeProfile !== 'round' ? (state.activeHeightMm * 0.5) : (state.activeDiameterMm * 0.5);
            return base + (state.activeInsulated ? 22 : 0);
        }
        if (state.activeTrade === 'water') {
            return state.activeDiameterMm * 0.5 + (Number(state.activeLaggingMm) || 0);
        }
        return state.activeDiameterMm * 0.5;
    }

    function getUnattachedStartZMm() {
        const sc = getActiveScope();
        const isFirstLike = !sc || sc.floor === 'first' || sc.floor === 'all';
        const isBasement = sc && sc.floor === 'basement';
        const fl = isBasement ? 'basement' : (sc && sc.floor === 'ground' ? 'ground' : 'first');
        if (state.customZOverride) {
            if (state.activeSystem === 'sewage') {
                if (state.toolMode === 'elbow') {
                    return PipeStore.clampSewageFittingZ(
                        state.routeZMm,
                        state.activeFittingType,
                        getEffectiveFittingPrimaryDn(state.activeFittingType),
                        getEffectiveSecondaryDn(),
                        state.fittingFlip,
                        getActiveFittingOpts()
                    );
                }
                return PipeStore.clampSewageHorizontalZ(state.routeZMm, state.activeDiameterMm, fl);
            }
            return state.routeZMm;
        }
        // Floor-standing equipment (Heat Pump, Tanks, Water Softener) ALWAYS stands directly on the finished flooring!
        if (state.toolMode === 'elbow' && (state.activeFittingType === 'hp_nibe_s1157' || state.activeFittingType === 'hp_tank_bast9030' || state.activeFittingType === 'ws_ecowater_400_boost')) {
            if (isBasement) return -2470;
            if (sc && sc.floor === 'ground') return PipeStore.LOWER_FLOORING_Z_TOP; // 0 mm (on FLOOR_LOWER_FLOORING)
            return isFirstLike ? PipeStore.FLOORING_Z_TOP : PipeStore.LOWER_FLOORING_Z_TOP;
        }
        // Wall-mounted buffer tank
        if (state.toolMode === 'elbow' && state.activeFittingType === 'hp_buffer_ukv100') {
            if (isBasement) return -1050;
            if (sc && sc.floor === 'ground') return 1750; // Wall-mounted center height (+1.75 m -> 1.24..2.26 m on wall!)
            return isFirstLike ? 4980 : 1750;
        }
        if (state.activeTrade === 'recuperation') {
            if (state.toolMode === 'elbow') {
                if (state.activeFittingType === 'recup_unit') return isFirstLike ? 4650 : 1550;
                if (state.activeFittingType === 'recup_anemostat_2' || state.activeFittingType === 'recup_anemostat_3') {
                    // Ceiling face: 100 mm under the slab, or its underside when the box lies on the slab above
                    return state.anemostatMount === 'floor' ? PipeStore.CONCRETE_Z_BOT : (isFirstLike ? PipeStore.UPPER_CEILING_Z : PipeStore.CONCRETE_Z_BOT) - 100;
                }
                if (state.activeFittingType === 'recup_anemostat_1') {
                    return isFirstLike ? 6050 : 2760;
                }
                if (state.activeFittingType === 'recup_wall_diffuser' || state.activeFittingType === 'recup_slot_diffuser') return isFirstLike ? 5850 : 2580;
                if (state.activeFittingType === 'recup_wall_grille') return isFirstLike ? 5600 : 2350;
            }
            if (isFirstLike) {
                // PE-FLEX Ø75 or flat 52/60mm ducts fit inside 8 cm insulation; larger trunks run under ceiling!
                const hMm = state.activeProfile !== 'round' ? state.activeHeightMm : state.activeDiameterMm;
                return hMm <= 78 ? 3198 : 6080;
            }
            return 2820; // Ground floor ceiling void
        }
        const effHalfMm = getActiveEffectiveHalfHeightMm();
        if (state.activeSystem === 'sewage') {
            // Vertical floor-entry elbow (toilet / bathtub / shower stub): mouth sits at exact screed top (+3,310 / -20 mm)
            if (state.toolMode === 'elbow' && state.activeFittingType === 'elbow_88_floor') {
                if (isBasement) return Math.round(-2470 + effHalfMm);
                return fl === 'ground' ? PipeStore.LOWER_SCREED_Z_TOP : PipeStore.SCREED_Z_TOP;
            }
            // Horizontal sewage pipes & fittings default inside the floor thermal insulation layer
            // (resting on concrete when Ø > insulation thickness, e.g. Ø110/Ø160 on 8 cm upper insulation)
            const defHorizZ = PipeStore.getDefaultSewageHorizontalZ(fl, state.activeDiameterMm, state.routeSlopeDir);
            if (state.toolMode === 'elbow') {
                return PipeStore.clampSewageFittingZ(
                    defHorizZ,
                    state.activeFittingType,
                    getEffectiveFittingPrimaryDn(state.activeFittingType),
                    getEffectiveSecondaryDn(),
                    state.fittingFlip,
                    getActiveFittingOpts()
                );
            }
            return defHorizZ;
        }
        if (isFirstLike) {
            // Water lines inside 8 cm thermal insulation (respecting lagging so outer lagging never clips into concrete below +3,160 mm)
            return Math.max(3200, Math.round(PipeStore.CONCRETE_Z_TOP + effHalfMm));
        }
        if (isBasement) {
            return Math.round(-2470 + effHalfMm);
        }
        // Ground Floor (Parter): Water pipes rest directly on FLOOR_LOWER_CONCRETE (Z = -220 mm)!
        return Math.round(PipeStore.LOWER_CONCRETE_Z_TOP + effHalfMm);
    }

    function syncDefaultRouteZForUnattached() {
        if (state.customZOverride || state.activeChain) return;
        const defZ = getUnattachedStartZMm();
        state.routeZMm = defZ;
        const inp = document.getElementById('route-z-input');
        if (inp) inp.value = String(defZ);
        const fl = getActivePlanFloor();
        const jBtn = document.getElementById('z-preset-jastrych');
        if (jBtn) {
            const jTarget = fl === 'ground' ? PipeStore.LOWER_SCREED_Z_TOP : PipeStore.SCREED_Z_TOP;
            jBtn.classList.toggle('active', defZ === jTarget);
        }
    }

    function syncFloorLayerSidebarUI() {
        const fl = getActivePlanFloor();
        const isGround = (fl === 'ground');

        const secTitle = document.getElementById('layer-section-title');
        const secRatio = document.getElementById('layer-section-ratio');
        const concLabel = document.getElementById('layer-concrete-label');
        const concRange = document.getElementById('layer-concrete-range');
        const insulLabel = document.getElementById('layer-insul-label');
        const insulRange = document.getElementById('layer-insul-range');
        const screedRange = document.getElementById('layer-screed-range');
        const flooringRange = document.getElementById('layer-flooring-range');

        if (secTitle) secTitle.textContent = isGround ? '4. Lower Floor Layers (42 cm)' : '4. Upper Floor Layers (37 cm)';
        if (secRatio) secRatio.textContent = isGround ? '20+13+7+2' : '20+8+7+2';
        if (concLabel) concLabel.textContent = isGround ? 'Concrete Slab (20 cm, excl. basement)' : 'Concrete Block (20 cm, Solid)';
        if (concRange) concRange.textContent = isGround ? '-42..-22' : '296..316';
        if (insulLabel) insulLabel.textContent = isGround ? 'Solid Thermal Insulation (13 cm)' : 'Solid Thermal Insulation (8 cm)';
        if (insulRange) insulRange.textContent = isGround ? '-22..-9' : '316..324';
        if (screedRange) screedRange.textContent = isGround ? '-9..-2' : '324..331';
        if (flooringRange) flooringRange.textContent = isGround ? '-2..0' : '331..333';

        const jBtn = document.getElementById('z-preset-jastrych');
        const insBtn = document.getElementById('z-preset-insulation');
        const concBtn = document.getElementById('z-preset-concrete');
        const wallBtn = document.getElementById('z-preset-wall');
        const ceilBtn = document.getElementById('z-preset-ceiling');
        const gndBtn = document.getElementById('z-preset-ground');

        if (jBtn) jBtn.textContent = isGround ? '🟨 Jastrych (-0.02m)' : '🟨 Jastrych (+3.31m)';
        if (insBtn) insBtn.textContent = isGround ? '🧱 Floor Insul (-0.16m)' : '🧱 Floor Insul (+3.20m)';
        if (concBtn) concBtn.textContent = isGround ? '⬜ On Concrete (-0.22m)' : '⬜ On Concrete (+3.16m)';
        if (wallBtn) wallBtn.textContent = isGround ? '🧱 Wall/HRV (+1.55m)' : '🧱 Wall Mid (+4.50m)';
        if (ceilBtn) ceilBtn.textContent = isGround ? '⬆️ Ceiling (+2.82m)' : '⬆️ Ceiling (+6.10m)';
        if (gndBtn) gndBtn.textContent = isGround ? '🏠 Finished Floor (±0.00m)' : '🏠 Lower Concrete (-0.22m)';
    }

    function getEffectiveSecondaryDn() {
        const spec = PipeStore.getFittingSpec(state.activeFittingType);
        if (!spec || !spec.hasSecondaryDn) return state.activeDiameterMm;
        const sysSpec = PipeStore.getSystemSpec(state.activeSystem);
        const dns = sysSpec.diameters || [50, 75, 110, 160];
        if (state.fittingSecondaryDn && dns.includes(state.fittingSecondaryDn)) {
            return state.fittingSecondaryDn;
        }
        return PipeStore.getDefaultSecondaryDn(state.activeDiameterMm, state.activeSystem, state.activeFittingType);
    }

    function syncEquipmentConfigPanels() {
        const t = state.activeFittingType;
        const manBox = document.getElementById('manifold-config-box');
        const hrvBox = document.getElementById('hrv-config-box');
        const silBox = document.getElementById('silencer-config-box');
        if (manBox) manBox.classList.toggle('trade-hidden', !(state.activeTrade === 'recuperation' && t === 'recup_manifold'));
        if (hrvBox) hrvBox.classList.toggle('trade-hidden', !(state.activeTrade === 'recuperation' && t === 'recup_unit'));
        if (silBox) silBox.classList.toggle('trade-hidden', !(state.activeTrade === 'recuperation' && (t === 'recup_silencer_h' || t === 'recup_silencer_v')));
    }

    function syncElbowOrientationUI() {
        const spec = PipeStore.getFittingSpec(state.activeFittingType);
        const tag = document.getElementById('elbow-active-tag');
        if (tag && spec) tag.textContent = spec.name;
        const read = document.getElementById('elbow-orient-readout');
        if (read) {
            read.textContent = `${Math.round(state.fittingYawDeg)}°${state.fittingFlip ? ' • Flip' : ''}`;
        }
        const hint = document.getElementById('elbow-desc-hint');
        if (hint && spec) {
            hint.textContent = `${spec.description}. Click on 2D plan to place (T: rotate, F: flip, Q: port).`;
        }
        const secRow = document.getElementById('elbow-secondary-dn-row');
        const secSel = document.getElementById('elbow-secondary-dn-select');
        if (secRow && secSel) {
            if (spec && spec.hasSecondaryDn) {
                secRow.style.display = 'flex';
                const sysSpec = PipeStore.getSystemSpec(state.activeSystem);
                const dns = sysSpec.diameters || [50, 75, 110, 160];
                const curSec = getEffectiveSecondaryDn();
                secSel.replaceChildren();
                dns.forEach(dn => {
                    const opt = document.createElement('option');
                    opt.value = String(dn);
                    opt.textContent = `Ø ${dn} mm`;
                    if (dn === curSec) opt.selected = true;
                    secSel.appendChild(opt);
                });
            } else {
                secRow.style.display = 'none';
            }
        }
        syncEquipmentConfigPanels();
    }

    function getCatalogItemsForActiveTrade() {
        return FITTINGS_CATALOG.filter(f => !Array.isArray(f.trades) || f.trades.includes(state.activeTrade));
    }

    function renderCatalogFilterBar() {
        const bar = document.getElementById('elbow-filter-bar');
        if (!bar) return;
        bar.replaceChildren();
        const tradeItems = getCatalogItemsForActiveTrade();
        const cats = state.activeTrade === 'recuperation'
            ? [
                ['all', `All (${tradeItems.length})`],
                ['equipment', 'HRV & Manifolds'],
                ['diffuser', 'Diffusers'],
                ['horizontal', 'Horiz Bends'],
                ['vertical', 'Vert Bends'],
                ['branch', 'Tees & Y'],
                ['special', 'Transitions']
            ]
            : (state.activeTrade === 'water'
                ? [
                    ['all', `All (${tradeItems.length})`],
                    ['valve', '🔒 Valves'],
                    ['equipment', 'Heat Pump & Tank'],
                    ['horizontal', 'Horizontal'],
                    ['vertical', 'Vertical'],
                    ['branch', 'Tees & Wyes'],
                    ['special', 'Special']
                ]
                : [
                    ['all', `All (${tradeItems.length})`],
                    ['horizontal', 'Horizontal'],
                    ['vertical', 'Vertical'],
                    ['branch', 'Tees & Wyes'],
                    ['special', 'Special']
                ]);
        if (!cats.some(c => c[0] === state.fittingCategoryFilter)) {
            state.fittingCategoryFilter = 'all';
        }
        cats.forEach(([catId, lbl]) => {
            const btn = createEl('button', 'filter-pill' + (catId === state.fittingCategoryFilter ? ' active' : ''), lbl);
            btn.type = 'button';
            btn.setAttribute('data-cat', catId);
            btn.addEventListener('click', () => {
                state.fittingCategoryFilter = catId;
                renderCatalogFilterBar();
                renderElbowCatalogMenu();
            });
            bar.appendChild(btn);
        });
    }

    /** Select a part from the catalog and switch to placing it in the plan. */
    function pickCatalogFitting(fit) {
        state.activeFittingType = fit.id;
        state.lastFittingByTrade[state.activeTrade] = fit.id;
        state.fittingAttachPortOffset = 0;
        state.fittingSecondaryDn = PipeStore.getDefaultSecondaryDn(state.activeDiameterMm, state.activeSystem, fit.id);
        if ((state.activeSystem === 'sewage' && !state.activeChain) || /^recup_anemostat_[23]$/.test(fit.id)) {
            state.customZOverride = false;
        }
        setToolMode('elbow');
        if (!state.customZOverride) syncDefaultRouteZForUnattached();
        syncView2DSubbarUI();
        renderElbowCatalogMenu();
        showToast(fit.id === 'water_shutoff_valve'
            ? 'Selected Water Shut-Off Valve — click onto any existing water pipe to place (T: rotate, F: flip lever)'
            : `Selected ${fit.name} — click on 2D plan to place (hover walls/ports to auto-snap; T: rotate, F: flip)`);
    }

    function renderElbowCatalogMenu() {
        const grid = document.getElementById('elbow-catalog-grid');
        if (!grid) return;
        grid.replaceChildren();
        const sysSpec = PipeStore.getSystemSpec(state.activeSystem);
        const tradeItems = getCatalogItemsForActiveTrade();
        if (!tradeItems.some(f => f.id === state.activeFittingType) && tradeItems.length > 0) {
            state.activeFittingType = tradeItems[0].id;
        }
        const items = tradeItems.filter(f =>
            state.fittingCategoryFilter === 'all' || f.category === state.fittingCategoryFilter
        );
        items.forEach(fit => {
            const card = createEl('button', 'elbow-card' + (fit.id === state.activeFittingType ? ' active' : ''));
            card.type = 'button';
            card.setAttribute('data-fit-type', fit.id);
            card.title = fit.description;
            const wrap = createEl('div', 'elbow-svg-wrap');
            wrap.appendChild(buildFittingThumbnailSvg(fit.id, sysSpec));
            card.appendChild(wrap);
            card.appendChild(createEl('span', 'elbow-card-label', fit.name));
            card.addEventListener('click', () => pickCatalogFitting(fit));
            grid.appendChild(card);
        });
        syncElbowOrientationUI();
        const valveQuickBtn = document.getElementById('tool-shutoff-valve-btn');
        if (valveQuickBtn) {
            valveQuickBtn.classList.toggle('active', state.toolMode === 'elbow' && state.activeFittingType === 'water_shutoff_valve');
        }
    }

    // =================================================================
    // 4. PIPE BUILDING & FLOOR PENETRATION ACTIONS
    // =================================================================
    function getOrCreateTargetPipeId() {
        if (state.activeChain && state.activeChain.pipeId && PipeStore.getById(state.activeChain.pipeId)) {
            return state.activeChain.pipeId;
        }
        const activeTrade = PipeStore.getTradeForSystem(state.activeSystem);
        if (state.selectedPipeId) {
            const selPipe = PipeStore.getById(state.selectedPipeId);
            if (selPipe) {
                const selTrade = PipeStore.getTradeForSystem(selPipe.system || 'sewage');
                if (selTrade === activeTrade) {
                    return state.selectedPipeId;
                }
            }
        }
        const sc = getActiveScope();
        const seq = PipeStore.getAll().length + 1;
        const sysPrefix = activeTrade === 'recuperation' ? 'RECUP' : (activeTrade === 'water' ? 'WATER' : 'SEWAGE');
        return `PIPE_${sysPrefix}_${sc.id.replace(/[^A-Za-z0-9]/g, '_')}_${seq}`;
    }

    function appendSegmentToPipe(pipeId, segObj) {
        const segSys = segObj.system || state.activeSystem || 'sewage';
        const sysSpec = PipeStore.getSystemSpec(segSys);
        const payload = Object.assign({ system: segSys }, segObj);
        const existing = PipeStore.getById(pipeId);
        if (existing) {
            const created = PipeStore.addSegment(pipeId, payload);
            if (created) {
                selectSegment(pipeId, created.id);
            }
            return created;
        }
        const sc = getActiveScope();
        const createdPipe = PipeStore.addPipe({
            id: pipeId,
            name: `${sc.code} ${sysSpec.isRecuperation ? 'Recuperation' : sysSpec.shortName} Run #${PipeStore.getAll().length + 1}`,
            system: sysSpec.isRecuperation ? 'recuperation' : segSys,
            roomId: sc.id,
            floor: sc.floor === 'all' ? 'first' : sc.floor,
            segments: [payload]
        });
        if (createdPipe && createdPipe.segments[0]) {
            selectSegment(createdPipe.id, createdPipe.segments[0].id);
            return createdPipe.segments[0];
        }
        return null;
    }

    function ensureWallsVisibleForZ(zVal) {
        const sc = getActiveScope();
        const clipZ = (sc.floor === 'ground') ? 2150 : 4750;
        if (zVal > clipZ && state.cutWallsLow) {
            state.cutWallsLow = false;
            const cw = document.getElementById('toggle-cut-walls');
            if (cw) cw.checked = false;
        }
    }

    function buildActiveDuctProps() {
        if (state.activeTrade === 'water') {
            return (Number(state.activeLaggingMm) > 0) ? { laggingMm: Number(state.activeLaggingMm) } : {};
        }
        if (state.activeTrade !== 'recuperation') return {};
        const p = {
            profile: state.activeProfile || 'round',
            ductType: state.activeDuctType || 'peflex'
        };
        if (p.profile !== 'round') {
            p.widthMm = state.activeWidthMm;
            p.heightMm = state.activeHeightMm;
        }
        if (state.activeInsulated) p.insulated = true;
        return p;
    }

    function placeWallRiserAt(wx, wy, bypassSnap) {
        const wr = computeWallRiserPreviewAt(wx, wy, bypassSnap);
        if (!wr) return;
        if (Math.abs(wr.z2 - wr.z1) < 20) {
            showToast('Wall Riser Start Z1 and End Z2 must differ by at least 20 mm');
            return;
        }
        const segSys = (wr.pipeHit && wr.pipeHit.system) ? wr.pipeHit.system : state.activeSystem;
        const sysSpec = PipeStore.getSystemSpec(segSys);
        const dn = (wr.pipeHit && wr.pipeHit.diameterMm) ? wr.pipeHit.diameterMm : state.activeDiameterMm;
        const targetPipeId = wr.pipeId || getOrCreateTargetPipeId();
        const passesConcrete = (Math.min(wr.z1, wr.z2) < PipeStore.CONCRETE_Z_TOP && Math.max(wr.z1, wr.z2) > PipeStore.CONCRETE_Z_BOT);
        const extraProps = buildActiveDuctProps();
        if (extraProps.profile && extraProps.profile !== 'round') {
            extraProps.profileAngleDeg = wr.profileAngleDeg || 0;
        }
        const seg = appendSegmentToPipe(targetPipeId, Object.assign({
            id: nextUid('SEG'),
            system: segSys,
            p1: [wr.x, wr.y, wr.z1],
            p2: [wr.x, wr.y, wr.z2],
            diameterMm: dn,
            kind: passesConcrete ? 'floor_penetration' : 'wall_riser',
            label: `${sysSpec.shortName} wall riser (${(wr.z1 / 1000).toFixed(2)}m → ${(wr.z2 / 1000).toFixed(2)}m)`
        }, extraProps));
        if (seg) {
            const actualZ1 = seg.p1[2];
            const actualZ2 = seg.p2[2];
            ensureWallsVisibleForZ(Math.max(actualZ1, actualZ2));
            state.routeZMm = actualZ2;
            state.customZOverride = true;
            const inp = document.getElementById('route-z-input');
            if (inp) inp.value = String(actualZ2);
            state.activeChain = { pipeId: targetPipeId, pt: seg.p2.slice() };
            setToolMode('route');
            showToast(`Placed ${sysSpec.shortName} vertical wall riser (${(actualZ1 / 1000).toFixed(2)}m → ${(actualZ2 / 1000).toFixed(2)}m) — click to continue horizontal run!`);
        }
    }

    function dropVerticalThroughFloorAt(x, y, zTopStart, pipeIdOpt, systemOpt, dnOpt) {
        const zTop = Math.round(zTopStart);
        const zBot = Math.round(state.dropTargetZMm);
        if (Math.abs(zTop - zBot) < 20) {
            showToast('Target drop elevation must be below current pipe Z');
            return;
        }
        const segSys = systemOpt || state.activeSystem || 'sewage';
        const sysSpec = PipeStore.getSystemSpec(segSys);
        const dn = dnOpt || state.activeDiameterMm;
        const targetPipeId = pipeIdOpt || getOrCreateTargetPipeId();
        const segId = nextUid('SEG');
        const passesConcrete = (Math.min(zTop, zBot) < PipeStore.CONCRETE_Z_TOP && Math.max(zTop, zBot) > PipeStore.CONCRETE_Z_BOT);
        const segPayload = {
            id: segId,
            system: segSys,
            p1: [Math.round(x), Math.round(y), zTop],
            p2: [Math.round(x), Math.round(y), zBot],
            diameterMm: dn,
            kind: passesConcrete ? 'floor_penetration' : 'riser',
            label: passesConcrete
                ? `${sysSpec.shortName} Ø${dn} floor drop (${(zTop / 1000).toFixed(2)}m → ${(zBot / 1000).toFixed(2)}m)`
                : `${sysSpec.shortName} Ø${dn} vertical riser`
        };
        if (sysSpec.isWater && Number(state.activeLaggingMm) > 0) {
            segPayload.laggingMm = Number(state.activeLaggingMm);
        }
        const seg = appendSegmentToPipe(targetPipeId, segPayload);
        if (seg) {
            state.activeChain = { pipeId: targetPipeId, pt: [Math.round(x), Math.round(y), zBot] };
            state.routeZMm = zBot;
            document.getElementById('route-z-input').value = String(zBot);
            showToast(`Added ${sysSpec.shortName} Ø${dn} mm vertical floor drop to Z = ${zBot} mm`);
        }
    }

    function dropTripleWaterSlotAt(x, y) {
        const sc = getActiveScope();
        const zTop = Math.max(PipeStore.CONCRETE_Z_TOP + 30, Math.round(state.routeZMm));
        const zBot = Math.round(state.dropTargetZMm);
        if (zTop <= zBot + 40) {
            showToast('Start Z must be above the lower-floor target Z for a 3-pipe drop');
            return;
        }
        const res = PipeStore.addTripleWaterDrop({
            x: Math.round(x),
            y: Math.round(y),
            zTop,
            zBottom: zBot,
            slotAxis: state.tripleSlotAxis,
            pitchMm: state.tripleSlotPitchMm,
            coldDn: state.tripleColdDn,
            hotDn: state.tripleHotDn,
            recircDn: state.tripleRecircDn,
            laggingMm: state.activeLaggingMm,
            roomId: sc.id,
            roomName: sc.code,
            floor: sc.floor === 'all' ? 'first' : sc.floor
        });
        if (res && res.pipeId) {
            selectSegment(res.pipeId, res.segments[0] ? res.segments[0].id : null);
            showToast(`Added 3-Pipe Water Drop (🔵Ø${state.tripleColdDn} / 🔴Ø${state.tripleHotDn} / 🟣Ø${state.tripleRecircDn}) through 20 cm concrete slot!`);
        }
    }

    function handleDropActiveNodeThroughFloor() {
        if (state.activeChain && state.activeChain.pt) {
            const p = state.activeChain.pt;
            dropVerticalThroughFloorAt(p[0], p[1], p[2], state.activeChain.pipeId, state.activeSystem, state.activeDiameterMm);
            return;
        }
        if (state.selectedPipeId && state.selectedSegId) {
            const pipe = PipeStore.getById(state.selectedPipeId);
            const seg = pipe && pipe.segments.find(s => s.id === state.selectedSegId);
            if (seg) {
                dropVerticalThroughFloorAt(seg.p2[0], seg.p2[1], seg.p2[2], pipe.id, seg.system, seg.diameterMm);
                return;
            }
        }
        showToast('Click a start point on the 2D plan or select a segment first, or use the Drop tools');
    }

    function selectSegment(pipeId, segId) {
        state.selectedPipeId = pipeId;
        state.selectedSegId = segId;
        state.selectedFittingId = null;
        render2DPlan();
        render3D();
        renderInspector();
    }

    function selectFitting(pipeId, fittingId) {
        state.selectedPipeId = pipeId;
        state.selectedSegId = null;
        state.selectedFittingId = fittingId;
        render2DPlan();
        render3D();
        renderInspector();
    }

    function handleDeleteSelected() {
        if (state.selectedPipeId && state.selectedSegId) {
            const pipeId = state.selectedPipeId;
            const segId = state.selectedSegId;
            const pipeBefore = PipeStore.getById(pipeId);
            const segBefore = pipeBefore && pipeBefore.segments.find(s => s.id === segId);
            if (PipeStore.deleteSegment(pipeId, segId)) {
                if (state.activeChain && state.activeChain.pipeId === pipeId && segBefore) {
                    const stillHasPipe = !!PipeStore.getById(pipeId);
                    const atDeletedEnd = Math.hypot(
                        state.activeChain.pt[0] - segBefore.p2[0],
                        state.activeChain.pt[1] - segBefore.p2[1],
                        state.activeChain.pt[2] - segBefore.p2[2]
                    ) < 5;
                    if (stillHasPipe && atDeletedEnd) {
                        state.activeChain.pt = segBefore.p1.slice();
                        state.routeZMm = segBefore.p1[2];
                        document.getElementById('route-z-input').value = String(segBefore.p1[2]);
                        render2DPlan();
                        render3D();
                    } else if (!stillHasPipe) {
                        state.activeChain = null;
                    }
                }
                showToast(`Deleted segment ${segId} (⌘Z to undo)`);
                return true;
            }
        }
        if (state.selectedPipeId && state.selectedFittingId) {
            const pipeId = state.selectedPipeId;
            const fitId = state.selectedFittingId;
            const pipeBefore = PipeStore.getById(pipeId);
            const fitBefore = pipeBefore && (pipeBefore.fittings || []).find(f => f.id === fitId);
            if (PipeStore.deleteFitting(pipeId, fitId)) {
                const lbl = fitBefore ? PipeStore.getFittingSpec(fitBefore.type).name : fitId;
                showToast(`Deleted ${lbl} (⌘Z to undo)`);
                return true;
            }
        }
        if (state.activeChain) {
            state.activeChain = null;
            render2DPlan();
            render3D();
            showToast('Cancelled active start point');
            return true;
        }
        return false;
    }

    function handleUndo() {
        if (PipeStore.undo()) {
            state.activeChain = null;
            syncUndoButtons();
            render2DPlan();
            render3D();
            showToast('Undid last change (⇧⌘Z to redo)');
            return true;
        }
        if (state.activeChain) {
            state.activeChain = null;
            render2DPlan();
            render3D();
            showToast('Cancelled active start point');
            return true;
        }
        showToast('Nothing to undo');
        return false;
    }

    function handleRedo() {
        if (PipeStore.redo()) {
            state.activeChain = null;
            syncUndoButtons();
            render2DPlan();
            render3D();
            showToast('Redid change');
            return true;
        }
        showToast('Nothing to redo');
        return false;
    }

    function startRouteFromFittingPort(pipeId, fittingId, portIdOpt) {
        const pipe = compiledPipes.find(p => p.id === pipeId);
        const fit = pipe && (pipe.fittings || []).find(f => f.id === fittingId);
        if (!pipe || !fit || !fit.ports || fit.ports.length === 0) return false;
        const port = (portIdOpt ? fit.ports.find(p => p.id === portIdOpt) : null)
            || fit.ports.find(p => p.id === 'outlet')
            || fit.ports.find(p => Math.hypot(p.dir[0], p.dir[1]) > 0.35)
            || fit.ports[0];
        if (!port) return false;
        const targetSys = port.system || fit.system;
        const targetTrade = PipeStore.getTradeForSystem(targetSys);
        if (targetTrade !== state.activeTrade) {
            setActiveTrade(targetTrade, true);
        }
        setActiveSystem(targetSys, port.dn || fit.diameterMm);
        if (targetTrade === 'recuperation') {
            if (port.profile && port.profile !== 'round') {
                state.activeProfile = port.profile;
                state.activeWidthMm = port.widthMm || 117;
                state.activeHeightMm = port.heightMm || 52;
                state.activeDuctGroup = port.profile;
            } else {
                state.activeProfile = 'round';
                state.activeDuctType = (port.dn || fit.diameterMm) <= 90 ? 'peflex' : 'spiro';
                state.activeDuctGroup = state.activeDuctType;
            }
            renderDuctPresetButtons();
        }
        if (targetSys === 'sewage') {
            setSlopeDirection('down');
        }
        state.lastPlacedFitting = null;
        setToolMode('route');
        const rPt = [Math.round(port.pt[0]), Math.round(port.pt[1]), Math.round(port.pt[2])];
        state.routeZMm = rPt[2];
        state.customZOverride = true;
        document.getElementById('route-z-input').value = String(rPt[2]);
        state.activeChain = { pipeId: pipe.id, pt: rPt };
        const ductEnd = targetTrade === 'recuperation' && ductBuilder.endAt(pipe.id, fit.id, port.id);
        if (ductEnd) ductBuilder.setEnd(ductEnd);
        render2DPlan();
        render3D();
        showToast(`Attached ${PipeStore.getSystemSpec(targetSys).code} route to ${fit.typeName} ${port.id} (Ø${port.dn || fit.diameterMm}, Z=${rPt[2]} mm)`);
        return true;
    }

    function placeElbowAt(wx, wy, bypassSnap) {
        const ep = computeElbowPreviewAt(wx, wy, bypassSnap);
        if (!ep || !ep.fitting) return;
        const sc = getActiveScope();
        const targetPipeId = (ep.snappedToPipe && ep.snappedToPipe.pipeId)
            ? ep.snappedToPipe.pipeId
            : getOrCreateTargetPipeId();
        const fitId = nextUid('FIT');
        const spec = PipeStore.getFittingSpec(ep.fitting.type);
        const devModel = ep.fitting.type === 'recup_unit' && ep.fitting.deviceModelId && PipeStore.getRecuperatorModel
            ? PipeStore.getRecuperatorModel(ep.fitting.deviceModelId)
            : null;
        const hpModel = (ep.fitting.type === 'hp_nibe_s1157' || ep.fitting.type === 'hp_tank_bast9030' || ep.fitting.type === 'hp_buffer_ukv100') && PipeStore.getHeatPumpModel
            ? PipeStore.getHeatPumpModel(ep.fitting.deviceModelId || (ep.fitting.type === 'hp_nibe_s1157' ? 'nibe_s1157_13' : (ep.fitting.type === 'hp_buffer_ukv100' ? 'nibe_ukv_100' : 'biawar_bast_9030_1fedc')))
            : null;
        const wsModel = ep.fitting.type === 'ws_ecowater_400_boost' && PipeStore.getWaterSoftenerModel
            ? PipeStore.getWaterSoftenerModel(ep.fitting.deviceModelId || 'ecowater_evolution_400_boost')
            : null;
        const payload = Object.assign({}, ep.fitting, {
            id: fitId,
            label: ep.fitting.type === 'recup_manifold'
                ? `Manifold Ø${ep.fitting.diameterMm}→${ep.fitting.branchCount || 8}×Ø${ep.fitting.branchDn || 75}`
                : (ep.fitting.type === 'recup_unit'
                    ? (devModel
                        ? `${devModel.name} (${devModel.widthMm}×${devModel.depthMm}×${devModel.heightMm})`
                        : `HRV Unit (${ep.fitting.unitWidthMm || 720}×${ep.fitting.unitDepthMm || 560}, 4×Ø${ep.fitting.diameterMm})`)
                    : (hpModel
                        ? ((hpModel.kind === 'storage_tank' || hpModel.kind === 'buffer_tank')
                            ? `${hpModel.name} (Ø${hpModel.diameterMm}×${hpModel.heightMm})`
                            : `${hpModel.name} (${hpModel.widthMm}×${hpModel.depthMm}×${hpModel.heightMm})`)
                        : (wsModel
                            ? `${wsModel.name} (${wsModel.widthMm}×${wsModel.depthMm}×${wsModel.heightMm})`
                            : `${spec.name} Ø${ep.fitting.diameterMm}`)))
        });
        const res = PipeStore.addFitting(targetPipeId, payload, {
            roomId: sc.id,
            roomName: sc.code,
            floor: sc.floor === 'all' ? 'first' : sc.floor
        });
        if (res && res.fitting) {
            const topExtra = hpModel
                ? (hpModel.wallMounted ? Math.round(hpModel.heightMm * 0.5 + 80) : (hpModel.heightMm + 80))
                : (wsModel ? (wsModel.heightMm + 80) : (ep.fitting.type === 'recup_unit' ? 420 : 100));
            ensureWallsVisibleForZ(res.fitting.pos[2] + topExtra);
            state.lastPlacedFitting = { pipeId: res.pipeId, fittingId: res.fitting.id };
            selectFitting(res.pipeId, res.fitting.id);
            const snapNote = ep.snappedToWall
                ? ` (mounted on ${ep.snappedToWall.wallId})`
                : (ep.snappedToPipe
                    ? (ep.snappedToPipe.kind === 'inline_pipe'
                        ? ` (mounted inline on ${PipeStore.getSystemSpec(ep.fitting.system).code} Ø${ep.fitting.diameterMm} pipe)`
                        : ' (attached to port)')
                    : (res.fitting.pos[2] === PipeStore.SCREED_Z_TOP
                        ? ' @ Jastrych +3.31m'
                        : (res.fitting.pos[2] === PipeStore.LOWER_SCREED_Z_TOP ? ' @ Lower Jastrych -0.02m' : '')));
            showToast(`Placed ${payload.label}${snapNote}!`);
        }
    }

    // =================================================================
    // 6. RIGHT INSPECTOR, EQUIPMENT CONFIG & MULTI-TRADE MEP BOM
    // =================================================================
    function renderInspector() {
        const listEl = document.getElementById('pipe-list-container');
        listEl.replaceChildren();

        let totalSegs = 0;
        let totalFittings = 0;
        let grandLenMm = 0;
        const bomBySpecKey = Object.create(null);
        const bomFittings = Object.create(null);
        let totalJoints = 0;
        let totalCorePens = 0;
        let totalSlotPens = 0;
        let shownCount = 0;

        compiledPipes.forEach(pipe => {
            totalSegs += pipe.segments.length;
            totalFittings += (pipe.fittings || []).length;
            grandLenMm += pipe.totalLengthMm;
            totalJoints += pipe.jointCount;
            (pipe.penetrations || []).forEach(pen => {
                if (pen.kind === 'triple_water_slot') totalSlotPens += 1;
                else totalCorePens += 1;
            });
            Object.keys(pipe.lengthBySpecKey || {}).forEach(k => {
                bomBySpecKey[k] = (bomBySpecKey[k] || 0) + pipe.lengthBySpecKey[k];
            });
            Object.keys(pipe.fittingsByTypeDn || {}).forEach(k => {
                bomFittings[k] = (bomFittings[k] || 0) + pipe.fittingsByTypeDn[k];
            });

            if (state.listOnlyActiveTrade && pipe.trade !== state.activeTrade) return;
            shownCount += 1;

            const isSelPipe = pipe.id === state.selectedPipeId;
            const card = createEl('div', 'pipe-item-card' + (isSelPipe ? ' selected' : ''));
            const hdr = createEl('div', 'pipe-item-header');
            hdr.appendChild(createEl('span', '', `${pipe.systemIcon || '🟠'} ${pipe.name}`));
            const delBtn = createEl('button', 'mini-btn', '✕');
            delBtn.type = 'button';
            delBtn.title = 'Delete run';
            delBtn.addEventListener('click', ev => {
                ev.stopPropagation();
                PipeStore.deletePipe(pipe.id);
                if (state.activeChain && state.activeChain.pipeId === pipe.id) state.activeChain = null;
                showToast(`Deleted ${pipe.id}`);
            });
            hdr.appendChild(delBtn);
            card.appendChild(hdr);

            const fitCountHere = (pipe.fittings || []).length;
            card.appendChild(createEl(
                'div',
                'pipe-item-meta',
                `${pipe.segments.length} segs${fitCountHere > 0 ? ` • ${fitCountHere} item(s)` : ''} • ${(pipe.totalLengthMm / 1000).toFixed(2)} m${pipe.penetrations.length > 0 ? ` • ${pipe.penetrations.length} drop(s)` : ''}`
            ));

            pipe.segments.forEach((seg, idx) => {
                const isSelSeg = isSelPipe && seg.id === state.selectedSegId;
                const row = createEl('div', 'seg-row' + (isSelSeg ? ' selected' : ''));
                const shapeIcon = seg.slotGroupId ? '▭' : (seg.penetratesUpperConcrete ? '🕳️' : (seg.isVertical ? '⬆️' : '━'));
                row.appendChild(createEl('span', '', `${seg.systemIcon || '🟠'} ${shapeIcon} #${idx + 1} ${seg.sizeLabel || `Ø${seg.diameterMm}`} (${(seg.totalLenMm / 10).toFixed(0)} cm)`));
                row.appendChild(createEl('span', 'meta-tag', `Z:${seg.p1[2]}→${seg.p2[2]}`));
                row.addEventListener('click', ev => {
                    ev.stopPropagation();
                    selectSegment(pipe.id, seg.id);
                });
                card.appendChild(row);
            });

            (pipe.fittings || []).forEach(fit => {
                const isSelFit = isSelPipe && fit.id === state.selectedFittingId;
                const row = createEl('div', 'seg-row' + (isSelFit ? ' selected' : ''));
                const dnTxt = fit.type === 'recup_manifold'
                    ? `Ø${fit.diameterMm}→${fit.branchCount || 8}×Ø${fit.branchDn || 75}`
                    : (fit.type === 'recup_unit'
                        ? (fit.deviceModelId === 'komfovent_domekt_r900v' ? '4×Ø250+Ø125' : `4×Ø${fit.diameterMm}`)
                        : (fit.type === 'hp_nibe_s1157'
                            ? '600×620×1500 • 13kW'
                            : (fit.type === 'hp_tank_bast9030'
                                ? 'Ø673×1655 • 3.85m²'
                                : (fit.type === 'hp_buffer_ukv100'
                                    ? 'Ø450×1012 • Wall 100L'
                                    : (fit.type === 'ws_ecowater_400_boost'
                                        ? '355×510×1140 • 110kg Salt'
                                        : (fit.hasSecondaryDn && fit.secondaryDiameterMm !== fit.diameterMm
                                            ? `Ø${fit.diameterMm}→${fit.secondaryDiameterMm}`
                                            : `Ø${fit.diameterMm}`))))));
                const fIcon = fit.type === 'recup_unit'
                    ? '🌀'
                    : (fit.type === 'recup_manifold'
                        ? '📦'
                        : (fit.type === 'hp_nibe_s1157' ? '🔥' : (fit.type === 'hp_tank_bast9030' ? '🛢️' : (fit.type === 'hp_buffer_ukv100' ? '🌡️' : (fit.type === 'ws_ecowater_400_boost' ? '💧' : '↪️')))));
                row.appendChild(createEl('span', '', `${fit.systemIcon || '🟠'} ${fIcon} ${fit.typeName} ${dnTxt}`));
                row.appendChild(createEl('span', 'meta-tag', `${Math.round(fit.yawDeg)}° Z:${fit.pos[2]}`));
                row.addEventListener('click', ev => {
                    ev.stopPropagation();
                    selectFitting(pipe.id, fit.id);
                });
                card.appendChild(row);
            });

            card.addEventListener('click', () => {
                if (pipe.segments[0]) selectSegment(pipe.id, pipe.segments[0].id);
                else if (pipe.fittings && pipe.fittings[0]) selectFitting(pipe.id, pipe.fittings[0].id);
            });
            listEl.appendChild(card);
        });

        if (shownCount === 0) {
            listEl.appendChild(createEl('div', 'small-hint', state.listOnlyActiveTrade
                ? `No ${state.activeTrade} runs yet. Use Route (R), Equip/Elbows, or Wall Riser (V) to start modeling!`
                : 'No runs yet. Pick a trade above (1/2/3) and start routing on floor, walls, or ceiling!'));
        }

        // Header pill & Multi-Trade BOM
        const totalPens = totalCorePens + totalSlotPens;
        document.getElementById('header-stats-pill').textContent =
            `${compiledPipes.length} run(s) • ${totalSegs} segs • ${totalFittings} equip/fit • ${(grandLenMm / 1000).toFixed(2)} m`;

        const bomEl = document.getElementById('bom-container');
        bomEl.replaceChildren();
        document.getElementById('bom-total-tag').textContent = `${(grandLenMm / 1000).toFixed(2)} m`;
        Object.keys(bomBySpecKey).sort().forEach(k => {
            const lenMm = bomBySpecKey[k] || 0;
            if (lenMm <= 0) return;
            const [sysId, sizeLbl] = k.split('|');
            const sp = PipeStore.getSystemSpec(sysId);
            const r = createEl('div', 'bom-row');
            r.appendChild(createEl('span', '', `${sp.icon} ${sp.shortName} ${sizeLbl}`));
            r.appendChild(createEl('span', 'meta-tag', `${(lenMm / 1000).toFixed(2)} m`));
            bomEl.appendChild(r);
        });
        Object.keys(bomFittings).forEach(k => {
            const parts = k.split(':');
            const sp = PipeStore.getSystemSpec(parts[0]);
            const fSpec = PipeStore.getFittingSpec(parts[1]);
            const dn = parts.slice(2).join(':');
            const r = createEl('div', 'bom-row');
            const icon = fSpec.id === 'recup_unit'
                ? '🌀'
                : (fSpec.id === 'recup_manifold'
                    ? '📦'
                    : (fSpec.id === 'hp_nibe_s1157' ? '🔥' : (fSpec.id === 'hp_tank_bast9030' ? '🛢️' : (fSpec.id === 'hp_buffer_ukv100' ? '🌡️' : (fSpec.id === 'ws_ecowater_400_boost' ? '💧' : '↪️')))));
            r.appendChild(createEl('span', '', `${sp.icon} ${icon} ${fSpec.name} ${dn}`));
            r.appendChild(createEl('span', 'meta-tag', `${bomFittings[k]} pcs`));
            bomEl.appendChild(r);
        });
        if (totalJoints > 0) {
            const rJoints = createEl('div', 'bom-row');
            rJoints.appendChild(createEl('span', '', 'Auto Pipe Couplings / Hubs'));
            rJoints.appendChild(createEl('span', 'meta-tag', `${totalJoints} pcs`));
            bomEl.appendChild(rJoints);
        }
        if (totalCorePens > 0) {
            const rCores = createEl('div', 'bom-row');
            rCores.appendChild(createEl('span', '', 'Circular Concrete Cores (20 cm)'));
            rCores.appendChild(createEl('span', 'meta-tag', `${totalCorePens} core(s)`));
            bomEl.appendChild(rCores);
        }
        if (totalSlotPens > 0) {
            const rSlots = createEl('div', 'bom-row');
            rSlots.appendChild(createEl('span', '', '3-Pipe Water Concrete Slots (20 cm)'));
            rSlots.appendChild(createEl('span', 'meta-tag', `${totalSlotPens} slot(s)`));
            bomEl.appendChild(rSlots);
        }

        // Selected Equipment / Fitting OR Pipe/Duct Segment Inspector
        const body = document.getElementById('segment-inspector-body');
        const badge = document.getElementById('sel-seg-badge');
        body.replaceChildren();

        const selPipe = compiledPipes.find(p => p.id === state.selectedPipeId);
        const selFit = selPipe && state.selectedFittingId && (selPipe.fittings || []).find(f => f.id === state.selectedFittingId);
        if (selPipe && selFit) {
            const fitSysSpec = PipeStore.getSystemSpec(selFit.system);
            const isHRV = selFit.type === 'recup_unit';
            const isHeatPumpEquip = (selFit.type === 'hp_nibe_s1157' || selFit.type === 'hp_tank_bast9030' || selFit.type === 'hp_buffer_ukv100');
            const isWaterSoftenerEquip = (selFit.type === 'ws_ecowater_400_boost');
            const isManifold = selFit.type === 'recup_manifold';
            const isSilencer = selFit.type === 'recup_silencer_h' || selFit.type === 'recup_silencer_v';
            badge.textContent = selFit.type === 'hp_nibe_s1157'
                ? '🔥 NIBE S1157-13 • 600×620×1500'
                : (selFit.type === 'hp_tank_bast9030'
                    ? '🛢️ BA-ST 9030-1FEDC • Ø673×1655'
                    : (selFit.type === 'hp_buffer_ukv100'
                        ? '🌡️ NIBE UKV 100 • Ø450×1012 (Wall)'
                        : (isWaterSoftenerEquip
                            ? '💧 EcoWater 400 Boost • 355×510×1140'
                            : `${fitSysSpec.icon} ${selFit.typeShortName} • Ø${selFit.diameterMm}`)));

            // Summary & outer Z box
            const clr = createEl('div', 'clearance-box ok');
            const selDevModel = isHRV && selFit.deviceModelId && PipeStore.getRecuperatorModel
                ? PipeStore.getRecuperatorModel(selFit.deviceModelId)
                : null;
            const selHpModel = isHeatPumpEquip && PipeStore.getHeatPumpModel
                ? PipeStore.getHeatPumpModel(selFit.deviceModelId || (selFit.type === 'hp_nibe_s1157' ? 'nibe_s1157_13' : (selFit.type === 'hp_buffer_ukv100' ? 'nibe_ukv_100' : 'biawar_bast_9030_1fedc')))
                : null;
            const selWsModel = isWaterSoftenerEquip && PipeStore.getWaterSoftenerModel
                ? PipeStore.getWaterSoftenerModel(selFit.deviceModelId || 'ecowater_evolution_400_boost')
                : null;
            const tEl = createEl('div', '', isHRV
                ? (selDevModel
                    ? `${selDevModel.name} (${selDevModel.widthMm}×${selDevModel.depthMm}×${selDevModel.heightMm} mm)`
                    : `HRV Central Unit (${selFit.unitWidthMm || 720}×${selFit.unitDepthMm || 560}×${selFit.unitHeightMm || 840} mm)`)
                : (selHpModel
                    ? ((selHpModel.kind === 'storage_tank' || selHpModel.kind === 'buffer_tank')
                        ? `${selHpModel.name} (Ø${selHpModel.diameterMm}×${selHpModel.heightMm} mm)`
                        : `${selHpModel.name} (${selHpModel.widthMm}×${selHpModel.depthMm}×${selHpModel.heightMm} mm)`)
                    : (selWsModel
                        ? `${selWsModel.name} (${selWsModel.widthMm}×${selWsModel.depthMm}×${selWsModel.heightMm} mm)`
                        : (isManifold
                            ? `Distribution Manifold (1×Ø${selFit.diameterMm} → ${selFit.branchCount || 8}×Ø${selFit.branchDn || 75})`
                            : `${selFit.typeName} (${fitSysSpec.shortName})`))));
            tEl.style.fontWeight = '700';
            clr.appendChild(tEl);
            clr.appendChild(createEl(
                'div',
                'meta-tag',
                `Rot: ${Math.round(selFit.yawDeg)}°${selFit.flip ? ' (Mirrored L/R)' : ''} • Outer Z: ${selFit.zOuterMin}..${selFit.zOuterMax} mm`
            ));
            if (selDevModel && selDevModel.specs) {
                clr.appendChild(createEl(
                    'div',
                    'meta-tag',
                    `${selDevModel.exchangerShort} • ${selDevModel.specs.maxAirflowM3h} m³/h • ${selDevModel.specs.weightKg} kg • ${selDevModel.specs.spigotSummary}`
                ));
            } else if (selHpModel && selHpModel.specs) {
                clr.appendChild(createEl(
                    'div',
                    'meta-tag',
                    selHpModel.kind === 'storage_tank'
                        ? `${selHpModel.specs.capacity} • ${selHpModel.specs.coils} • ${selHpModel.specs.weightKg}`
                        : (selHpModel.kind === 'buffer_tank'
                            ? `${selHpModel.specs.capacity} • ${selHpModel.specs.workingLimits} • ${selHpModel.specs.weightKg}`
                            : `${selHpModel.specs.heatingOutput} • ${selHpModel.specs.refrigerant} • SCOP ${selHpModel.specs.scop}`)
                ));
            }
            body.appendChild(clr);

            // Nearby wall distances
            const sc = getActiveScope();
            const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
            const wd = computeNearbyWallDistances(selFit.pos[0], selFit.pos[1], getActivePlanSlice(planFloor), 6000);
            const wdBox = createEl('div', 'wall-dist-grid');
            [['W (Left)', wd.west], ['E (Right)', wd.east], ['N (Top)', wd.north], ['S (Bottom)', wd.south]].forEach(([lbl, hit]) => {
                wdBox.appendChild(createEl('span', '', hit ? `${lbl}: ${formatCmMm(hit.dist)}` : `${lbl}: —`));
            });
            body.appendChild(wdBox);

            // Dedicated HRV Wall Unit Configurator
            if (isHRV) {
                const hrvBox = createEl('div', 'sub-config-box cyan');
                hrvBox.style.marginTop = '6px';
                hrvBox.appendChild(createEl('div', 'meta-tag', '🌀 RECUPERATOR MODEL & CABINET SPEC'));

                const mSel = createEl('select', 'form-select');
                RECUPERATOR_MODELS.forEach(dm => {
                    const o = document.createElement('option');
                    o.value = dm.id;
                    o.textContent = `${dm.name} (${dm.widthMm}×${dm.depthMm}×${dm.heightMm})`;
                    if (dm.id === selFit.deviceModelId) o.selected = true;
                    mSel.appendChild(o);
                });
                const custOpt = document.createElement('option');
                custOpt.value = 'custom';
                custOpt.textContent = 'Custom Generic HRV Size';
                if (!selDevModel) custOpt.selected = true;
                mSel.appendChild(custOpt);
                mSel.addEventListener('change', () => {
                    const nextM = PipeStore.getRecuperatorModel(mSel.value);
                    if (nextM) {
                        PipeStore.updateFitting(selPipe.id, selFit.id, {
                            deviceModelId: nextM.id,
                            unitWidthMm: nextM.widthMm,
                            unitDepthMm: nextM.depthMm,
                            unitHeightMm: nextM.heightMm,
                            diameterMm: nextM.primarySpigotDn,
                            unitPortLayout: nextM.unitPortLayout || 'top',
                            label: `${nextM.name} (${nextM.widthMm}×${nextM.depthMm}×${nextM.heightMm})`
                        });
                        showToast(`Switched unit to ${nextM.name}`);
                    } else {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { deviceModelId: null });
                        showToast('Switched unit to Custom HRV dimensions');
                    }
                });
                hrvBox.appendChild(mSel);

                if (!selDevModel) {
                    const dGrid = createEl('div', 'coord-grid');
                    [
                        ['W (mm)', 'unitWidthMm', selFit.unitWidthMm || 720],
                        ['D (mm)', 'unitDepthMm', selFit.unitDepthMm || 560],
                        ['H (mm)', 'unitHeightMm', selFit.unitHeightMm || 840]
                    ].forEach(([lbl, key, val]) => {
                        const f = createEl('div', 'coord-field');
                        f.appendChild(createEl('label', '', lbl));
                        const inp = createEl('input', 'form-input mono');
                        inp.type = 'number'; inp.step = '10'; inp.value = String(val);
                        inp.addEventListener('change', () => {
                            PipeStore.updateFitting(selPipe.id, selFit.id, { [key]: Math.round(Number(inp.value) || val) });
                        });
                        f.appendChild(inp);
                        dGrid.appendChild(f);
                    });
                    hrvBox.appendChild(dGrid);

                    const row2 = createEl('div', 'btn-grid-2');
                    const spSel = createEl('select', 'form-select');
                    [160, 200, 250].forEach(dn => {
                        const o = document.createElement('option');
                        o.value = String(dn); o.textContent = `4× Ø${dn} Spigots`;
                        if (dn === selFit.diameterMm) o.selected = true;
                        spSel.appendChild(o);
                    });
                    spSel.addEventListener('change', () => {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { diameterMm: Number(spSel.value) || 200 });
                    });
                    row2.appendChild(spSel);

                    const laySel = createEl('select', 'form-select');
                    [['top', '4 Top Spigots'], ['top_bottom', '2 Top + 2 Bot']].forEach(([v, l]) => {
                        const o = document.createElement('option');
                        o.value = v; o.textContent = l;
                        if (v === (selFit.unitPortLayout || 'top')) o.selected = true;
                        laySel.appendChild(o);
                    });
                    laySel.addEventListener('change', () => {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { unitPortLayout: laySel.value });
                    });
                    row2.appendChild(laySel);
                    hrvBox.appendChild(row2);
                }

                const snapWallBtn = createEl('button', 'ctrl-btn wall-riser-tool', '🧲 Re-Snap Flush Against Nearest Wall');
                snapWallBtn.type = 'button';
                snapWallBtn.addEventListener('click', () => {
                    const wh = findNearestWallFace2D(selFit.pos[0], selFit.pos[1], getActivePlanSlice(planFloor), 1800, selFit.mountDepthHalfMm || 294);
                    if (wh) {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { pos: [wh.mountPt[0], wh.mountPt[1], selFit.pos[2]], yawDeg: wh.yawDeg });
                        showToast(`Mounted HRV flush onto wall ${wh.wallId} (${wh.yawDeg}°)`);
                    } else {
                        showToast('No wall found within 1.8 m');
                    }
                });
                hrvBox.appendChild(snapWallBtn);
                body.appendChild(hrvBox);
            }

            // Dedicated Distribution Manifold 1->N Configurator
            if (isManifold) {
                const mBox = createEl('div', 'sub-config-box cyan');
                mBox.style.marginTop = '6px';
                mBox.appendChild(createEl('div', 'meta-tag', '📦 MANIFOLD PORTS (1 TRUNK IN → N BRANCHES OUT)'));
                const mGrid = createEl('div', 'coord-grid');
                const brSel = createEl('select', 'form-select');
                [4, 6, 8, 10, 12, 16].forEach(n => {
                    const o = document.createElement('option');
                    o.value = String(n); o.textContent = `${n}× OUT`;
                    if (n === (selFit.branchCount || 8)) o.selected = true;
                    brSel.appendChild(o);
                });
                brSel.addEventListener('change', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { branchCount: Number(brSel.value) || 8 });
                });
                mGrid.appendChild(brSel);

                const trSel = createEl('select', 'form-select');
                [160, 200, 250].forEach(dn => {
                    const o = document.createElement('option');
                    o.value = String(dn); o.textContent = `IN Ø${dn}`;
                    if (dn === selFit.diameterMm) o.selected = true;
                    trSel.appendChild(o);
                });
                trSel.addEventListener('change', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { diameterMm: Number(trSel.value) || 200 });
                });
                mGrid.appendChild(trSel);

                const bDnSel = createEl('select', 'form-select');
                [75, 90].forEach(dn => {
                    const o = document.createElement('option');
                    o.value = String(dn); o.textContent = `OUT Ø${dn}`;
                    if (dn === (selFit.branchDn || 75)) o.selected = true;
                    bDnSel.appendChild(o);
                });
                bDnSel.addEventListener('change', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { branchDn: Number(bDnSel.value) || 75 });
                });
                mGrid.appendChild(bDnSel);
                mBox.appendChild(mGrid);

                const mRow2 = createEl('div', 'btn-grid-2');
                const inSel = createEl('select', 'form-select');
                [['end', 'Back End Entry'], ['side', 'Side 90° Entry'], ['top', 'Top/Vert Entry']].forEach(([v, l]) => {
                    const o = document.createElement('option');
                    o.value = v; o.textContent = l;
                    if (v === (selFit.inletStyle || 'end')) o.selected = true;
                    inSel.appendChild(o);
                });
                inSel.addEventListener('change', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { inletStyle: inSel.value });
                });
                mRow2.appendChild(inSel);

                const rowSel = createEl('select', 'form-select');
                [['1', '1 Row (Slim)'], ['2', '2 Rows (Compact)']].forEach(([v, l]) => {
                    const o = document.createElement('option');
                    o.value = v; o.textContent = l;
                    if (Number(v) === (selFit.boxRows || 1)) o.selected = true;
                    rowSel.appendChild(o);
                });
                rowSel.addEventListener('change', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { boxRows: Number(rowSel.value) || 1 });
                });
                mRow2.appendChild(rowSel);
                mBox.appendChild(mRow2);
                body.appendChild(mBox);
            }

            if (selFit.mount && /^recup_anemostat_/.test(selFit.type)) {
                const aBox = createEl('div', 'sub-config-box cyan');
                aBox.id = 'anemostat-config';
                aBox.style.marginTop = '6px';
                aBox.appendChild(createEl('div', 'meta-tag', 'HOW IT IS MOUNTED'));
                const aGrid = createEl('div', 'btn-grid-2');
                const upper = selFit.pos[2] > PipeStore.FLOORING_Z_TOP;
                [['ceiling', 'Under the ceiling'], ['floor', 'On the slab, for the room below']].forEach(([m, txt]) => {
                    const b = createEl('button', `ctrl-btn${selFit.mount === m ? ' active' : ''}`, txt);
                    b.type = 'button';
                    b.addEventListener('click', () => PipeStore.updateFitting(selPipe.id, selFit.id, {
                        mount: m, dropMm: m === 'floor' ? 200 : 40,
                        pos: [selFit.pos[0], selFit.pos[1], m === 'floor' ? PipeStore.CONCRETE_Z_BOT : (upper ? PipeStore.UPPER_CEILING_Z : PipeStore.CONCRETE_Z_BOT) - 100]
                    }));
                    aGrid.appendChild(b);
                });
                aBox.appendChild(aGrid);
                aBox.appendChild(createEl('div', 'meta-tag', 'CEILING FACE BELOW THE BOX (MM)'));
                const dropIn = createEl('input', 'form-input mono');
                dropIn.type = 'number';
                dropIn.min = '40';
                dropIn.max = '1500';
                dropIn.value = String(selFit.dropMm);
                dropIn.setAttribute('aria-label', 'Distance from the box down to the ceiling face in mm');
                dropIn.addEventListener('change', () => {
                    // The box stays where it is, the anemostat moves down or up
                    const d = Math.max(40, Math.min(1500, Math.round(Number(dropIn.value)) || selFit.dropMm));
                    PipeStore.updateFitting(selPipe.id, selFit.id, { dropMm: d, pos: [selFit.pos[0], selFit.pos[1], selFit.pos[2] + selFit.dropMm - d] });
                });
                aBox.appendChild(dropIn);
                aBox.appendChild(createEl('div', 'small-hint', selFit.mount === 'floor' ? '200 goes through the slab to its underside. Add the gap to a suspended ceiling.' : '40 is the collar itself. More means an extension Ø125.'));
                body.appendChild(aBox);
            }

            if (isSilencer) {
                const sBox = createEl('div', 'sub-config-box cyan');
                sBox.style.marginTop = '6px';
                sBox.appendChild(createEl('div', 'meta-tag', 'SILENCER ACOUSTIC LENGTH'));
                const sSel = createEl('select', 'form-select');
                [600, 900, 1000].forEach(l => {
                    const o = document.createElement('option');
                    o.value = String(l); o.textContent = `${l} mm`;
                    if (l === (selFit.silencerLengthMm || 600)) o.selected = true;
                    sSel.appendChild(o);
                });
                sSel.addEventListener('change', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { silencerLengthMm: Number(sSel.value) || 600 });
                });
                sBox.appendChild(sSel);
                body.appendChild(sBox);
            }

            // Dedicated Heat Pump / Storage Tank Actions Box
            if (isHeatPumpEquip) {
                const hpBox = createEl('div', 'sub-config-box');
                hpBox.style.marginTop = '6px';
                hpBox.style.borderColor = selFit.type === 'hp_nibe_s1157'
                    ? 'rgba(249, 115, 22, 0.45)'
                    : (selFit.type === 'hp_buffer_ukv100' ? 'rgba(16, 185, 129, 0.45)' : 'rgba(56, 189, 248, 0.45)');
                hpBox.appendChild(createEl('div', 'meta-tag', selFit.type === 'hp_nibe_s1157'
                    ? '🔥 NIBE S1157-13 (13 kW) HEAT PUMP CONTROLS'
                    : (selFit.type === 'hp_buffer_ukv100'
                        ? '🌡️ NIBE UKV 100 (088207) WALL BUFFER CONTROLS'
                        : '🛢️ BA-ST 9030-1FEDC STORAGE TANK CONTROLS')));
                const snapHpWallBtn = createEl('button', 'ctrl-btn wall-riser-tool', '🧲 Re-Snap Flush Against Nearest Wall');
                snapHpWallBtn.type = 'button';
                snapHpWallBtn.addEventListener('click', () => {
                    const wh = findNearestWallFace2D(selFit.pos[0], selFit.pos[1], getActivePlanSlice(planFloor), 1800, selFit.mountDepthHalfMm || 326);
                    if (wh) {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { pos: [wh.mountPt[0], wh.mountPt[1], selFit.pos[2]], yawDeg: wh.yawDeg });
                        showToast(`Aligned ${selFit.typeShortName} flush against wall ${wh.wallId} (${wh.yawDeg}°)`);
                    } else {
                        showToast('No wall found within 1.8 m');
                    }
                });
                hpBox.appendChild(snapHpWallBtn);

                const openHpDocsBtn = createEl('button', 'ctrl-btn blue', '🔥 Open Heat Pump Specs & Blueprints (5)');
                openHpDocsBtn.type = 'button';
                openHpDocsBtn.addEventListener('click', () => openHeatPumpTab());
                hpBox.appendChild(openHpDocsBtn);
                body.appendChild(hpBox);
            }

            // Dedicated Water Softener Actions Box
            if (isWaterSoftenerEquip) {
                const wsBox = createEl('div', 'sub-config-box');
                wsBox.style.marginTop = '6px';
                wsBox.style.borderColor = 'rgba(34, 211, 238, 0.48)';
                wsBox.appendChild(createEl('div', 'meta-tag', '💧 ECOWATER eVOLUTION 400 BOOST CONTROLS'));
                const snapWsWallBtn = createEl('button', 'ctrl-btn wall-riser-tool', '🧲 Re-Snap Flush Against Nearest Wall');
                snapWsWallBtn.type = 'button';
                snapWsWallBtn.addEventListener('click', () => {
                    const wh = findNearestWallFace2D(selFit.pos[0], selFit.pos[1], getActivePlanSlice(planFloor), 1800, selFit.mountDepthHalfMm || 355);
                    if (wh) {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { pos: [wh.mountPt[0], wh.mountPt[1], selFit.pos[2]], yawDeg: wh.yawDeg });
                        showToast(`Aligned ${selFit.typeShortName} flush against wall ${wh.wallId} (${wh.yawDeg}°)`);
                    } else {
                        showToast('No wall found within 1.8 m');
                    }
                });
                wsBox.appendChild(snapWsWallBtn);

                const openWsDocsBtn = createEl('button', 'ctrl-btn blue', '💧 Open Water Softening Specs & Blueprints (6)');
                openWsDocsBtn.type = 'button';
                openWsDocsBtn.addEventListener('click', () => openWaterSofteningTab());
                wsBox.appendChild(openWsDocsBtn);
                body.appendChild(wsBox);
            }

            // Fitting Type dropdown (filtered to same trade)
            if (!isHRV && !isManifold && !isHeatPumpEquip && !isWaterSoftenerEquip) {
                const typeWrap = createEl('div');
                typeWrap.style.marginTop = '6px';
                typeWrap.appendChild(createEl('div', 'meta-tag', 'FITTING / COMPONENT TYPE'));
                const typeSel = createEl('select', 'form-select');
                typeSel.style.marginTop = '3px';
                FITTINGS_CATALOG.filter(fc => !Array.isArray(fc.trades) || fc.trades.includes(selFit.trade)).forEach(fc => {
                    const opt = document.createElement('option');
                    opt.value = fc.id;
                    opt.textContent = `${fc.name} — ${fc.description}`;
                    if (fc.id === selFit.type) opt.selected = true;
                    typeSel.appendChild(opt);
                });
                typeSel.addEventListener('change', () => {
                    const nextType = typeSel.value;
                    const nextSec = PipeStore.getDefaultSecondaryDn(selFit.diameterMm, selFit.system, nextType);
                    PipeStore.updateFitting(selPipe.id, selFit.id, { type: nextType, secondaryDiameterMm: nextSec });
                    showToast(`Changed component to ${PipeStore.getFittingSpec(nextType).name}`);
                });
                typeWrap.appendChild(typeSel);
                body.appendChild(typeWrap);
            }

            // System / Air Stream selector (trade-appropriate)
            if (!isHRV && !isHeatPumpEquip && !isWaterSoftenerEquip) {
                const sysWrap = createEl('div');
                sysWrap.style.marginTop = '6px';
                sysWrap.appendChild(createEl('div', 'meta-tag', selFit.isRecuperation ? 'AIR STREAM' : 'PIPE SYSTEM'));
                const sysGrid = createEl('div', 'btn-grid-2');
                sysGrid.style.marginTop = '4px';
                const sysList = selFit.isRecuperation
                    ? ['recup_supply', 'recup_extract', 'recup_intake', 'recup_exhaust']
                    : ['sewage', 'cold_water', 'hot_water', 'recirculation'];
                sysList.forEach(sysId => {
                    const sp = PipeStore.getSystemSpec(sysId);
                    const b = createEl('button', `ctrl-btn sys-${sysId}` + (selFit.system === sysId ? ' active' : ''), `${sp.icon} ${sp.shortName}`);
                    b.type = 'button';
                    b.addEventListener('click', () => {
                        const nextDn = (sp.diameters || []).includes(selFit.diameterMm) ? selFit.diameterMm : sp.defaultDiameterMm;
                        const nextSec = PipeStore.getDefaultSecondaryDn(nextDn, sysId, selFit.type);
                        PipeStore.updateFitting(selPipe.id, selFit.id, { system: sysId, diameterMm: nextDn, secondaryDiameterMm: nextSec });
                    });
                    sysGrid.appendChild(b);
                });
                sysWrap.appendChild(sysGrid);
                body.appendChild(sysWrap);
            }

            // Primary Diameter selector (when not HRV/Manifold/HeatPump/WaterSoftener which have fixed equipment specs)
            if (!isHRV && !isManifold && !isHeatPumpEquip && !isWaterSoftenerEquip) {
                const dnWrap = createEl('div');
                dnWrap.style.marginTop = '6px';
                dnWrap.appendChild(createEl('div', 'meta-tag', `DIAMETER (${fitSysSpec.code}, MM)`));
                const fitDns = fitSysSpec.diameters || [50, 75, 110, 160];
                const dnGrid = createEl('div', fitDns.length === 5 ? 'btn-grid-5' : 'btn-grid-4');
                dnGrid.style.marginTop = '4px';
                fitDns.forEach(dn => {
                    const b = createEl('button', 'ctrl-btn' + (selFit.diameterMm === dn ? ' active' : ''), `Ø${dn}`);
                    b.type = 'button';
                    b.addEventListener('click', () => {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { diameterMm: dn });
                    });
                    dnGrid.appendChild(b);
                });
                dnWrap.appendChild(dnGrid);
                body.appendChild(dnWrap);
            }

            if (selFit.hasSecondaryDn) {
                const secWrap = createEl('div');
                secWrap.style.marginTop = '6px';
                secWrap.appendChild(createEl('div', 'meta-tag', selFit.type === 'reducer' ? 'REDUCED OUTLET Ø (MM)' : 'BRANCH Ø (MM)'));
                const secDns = fitSysSpec.diameters || [50, 75, 110, 160];
                const secGrid = createEl('div', secDns.length === 5 ? 'btn-grid-5' : 'btn-grid-4');
                secGrid.style.marginTop = '4px';
                secDns.forEach(dn => {
                    const b = createEl('button', 'ctrl-btn' + (selFit.secondaryDiameterMm === dn ? ' active' : ''), `Ø${dn}`);
                    b.type = 'button';
                    b.addEventListener('click', () => {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { secondaryDiameterMm: dn });
                    });
                    secGrid.appendChild(b);
                });
                secWrap.appendChild(secGrid);
                body.appendChild(secWrap);
            }

            if (selFit.type === 'water_shutoff_valve') {
                const vBox = createEl('div');
                vBox.style.marginTop = '6px';
                vBox.appendChild(createEl('div', 'meta-tag', 'SHUT-OFF VALVE STATE & MOUNTING'));
                const vGrid = createEl('div', 'btn-grid-2');
                vGrid.style.marginTop = '4px';
                const openBtn = createEl('button', 'ctrl-btn' + (!selFit.valveClosed ? ' emerald active' : ''), '🟢 Open (Flow)');
                openBtn.type = 'button';
                openBtn.addEventListener('click', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { valveClosed: false });
                });
                const closedBtn = createEl('button', 'ctrl-btn' + (selFit.valveClosed ? ' danger active' : ''), '🔴 Closed (Shut Off)');
                closedBtn.type = 'button';
                closedBtn.addEventListener('click', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { valveClosed: true });
                });
                const horizBtn = createEl('button', 'ctrl-btn' + (!selFit.valveVertical ? ' active' : ''), '━ Horizontal Pipe');
                horizBtn.type = 'button';
                horizBtn.addEventListener('click', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { valveVertical: false });
                });
                const vertBtn = createEl('button', 'ctrl-btn' + (selFit.valveVertical ? ' active' : ''), '┃ Vertical Riser');
                vertBtn.type = 'button';
                vertBtn.addEventListener('click', () => {
                    PipeStore.updateFitting(selPipe.id, selFit.id, { valveVertical: true });
                });
                vGrid.appendChild(openBtn);
                vGrid.appendChild(closedBtn);
                vGrid.appendChild(horizBtn);
                vGrid.appendChild(vertBtn);
                vBox.appendChild(vGrid);

                if (!selFit.valveVertical) {
                    const hsGrid = createEl('div', 'btn-grid-2');
                    hsGrid.style.marginTop = '4px';
                    const topLBtn = createEl('button', 'ctrl-btn' + (selFit.valveHandleSide !== 'side' ? ' blue active' : ''), '⬆ Top Lever');
                    topLBtn.type = 'button';
                    topLBtn.addEventListener('click', () => {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { valveHandleSide: 'top' });
                    });
                    const sideLBtn = createEl('button', 'ctrl-btn' + (selFit.valveHandleSide === 'side' ? ' blue active' : ''), '➡ Side Lever');
                    sideLBtn.type = 'button';
                    sideLBtn.addEventListener('click', () => {
                        PipeStore.updateFitting(selPipe.id, selFit.id, { valveHandleSide: 'side' });
                    });
                    hsGrid.appendChild(topLBtn);
                    hsGrid.appendChild(sideLBtn);
                    vBox.appendChild(hsGrid);
                }
                body.appendChild(vBox);
            }

            // Exact Center X / Y / Z coordinates
            const posBox = createEl('div');
            posBox.style.marginTop = '6px';
            posBox.appendChild(createEl('div', 'meta-tag', isHRV
                ? 'HRV UNIT CENTER / WALL HEIGHT (MM)'
                : (selFit.type === 'hp_buffer_ukv100'
                    ? 'WALL-MOUNT CENTER / HEIGHT Z (MM)'
                    : ((isHeatPumpEquip || isWaterSoftenerEquip) ? 'FLOOR BASE POSITION (MM)' : 'CENTER POSITION (MM)'))));
            const posGrid = createEl('div', 'coord-grid');
            posGrid.style.marginTop = '3px';
            ['X', 'Y', 'Z'].forEach((axisLbl, idx) => {
                const fld = createEl('div', 'coord-field');
                fld.appendChild(createEl('label', '', `${axisLbl} (mm)`));
                const inp = createEl('input', 'form-input mono');
                inp.type = 'number'; inp.step = '1';
                inp.value = String(Math.round(selFit.pos[idx]));
                inp.addEventListener('change', () => {
                    const nextPos = selFit.pos.slice();
                    nextPos[idx] = Math.round(Number(inp.value) || 0);
                    moveFitting(selPipe.id, selFit, { pos: nextPos });
                });
                fld.appendChild(inp);
                posGrid.appendChild(fld);
            });
            posBox.appendChild(posGrid);
            body.appendChild(posBox);

            // Rotation Angle & Flip Controls
            const rotBox = createEl('div');
            rotBox.style.marginTop = '6px';
            rotBox.appendChild(createEl('div', 'meta-tag', 'ORIENTATION (ROTATE / MIRROR)'));
            const rotGrid = createEl('div', 'btn-grid-4');
            rotGrid.style.marginTop = '4px';
            const rotInput = createEl('input', 'form-input mono');
            rotInput.type = 'number'; rotInput.step = '1';
            rotInput.value = String(Math.round(selFit.yawDeg));
            rotInput.addEventListener('change', () => {
                moveFitting(selPipe.id, selFit, { yawDeg: Number(rotInput.value) || 0 });
            });
            rotGrid.appendChild(rotInput);
            [['-45°', -45], ['+15°', 15], ['+45°', 45]].forEach(([lbl, delta]) => {
                const rb = createEl('button', 'ctrl-btn', lbl);
                rb.type = 'button';
                rb.addEventListener('click', () => {
                    moveFitting(selPipe.id, selFit, { yawDeg: (selFit.yawDeg + delta + 360) % 360 });
                });
                rotGrid.appendChild(rb);
            });
            rotBox.appendChild(rotGrid);
            if (isHRV) {
                const followRow = createEl('label', 'checkbox-row');
                followRow.style.marginTop = '5px';
                const followLeft = createEl('span', 'checkbox-left');
                const followCb = createEl('input');
                followCb.type = 'checkbox';
                followCb.checked = state.moveDuctsWithDevice;
                followCb.addEventListener('change', () => { state.moveDuctsWithDevice = followCb.checked; });
                followLeft.appendChild(followCb);
                followLeft.appendChild(createEl('span', '', 'Move all connected ducts with the device'));
                followRow.appendChild(followLeft);
                rotBox.appendChild(followRow);
            }
            body.appendChild(rotBox);

            // Route out of Ports (color-coded for HRV, compact grid for 1->N Manifold!)
            const portsWrap = createEl('div');
            portsWrap.style.marginTop = '7px';
            portsWrap.appendChild(createEl('div', 'meta-tag', `CONNECT DUCT / PIPE TO PORTS (${(selFit.ports || []).length})`));
            const pGrid = createEl('div', 'port-btn-grid' + ((selFit.ports || []).length > 6 ? ' compact' : ''));
            (selFit.ports || []).forEach(port => {
                const pSys = port.system || selFit.system;
                const pSpec = PipeStore.getSystemSpec(pSys);
                const lbl = (isHRV || isHeatPumpEquip) ? `${pSpec.icon} ${port.id}` : (isManifold ? (port.id === 'trunk_in' ? `IN Ø${port.dn}` : port.id.replace('out_', '#')) : `➕ ${port.id}`);
                const pb = createEl('button', `ctrl-btn${(isHRV || isHeatPumpEquip) ? ` sys-${pSys} active` : ''}`, lbl);
                pb.type = 'button';
                pb.title = `Route ${pSpec.shortName} Ø${port.dn || selFit.diameterMm} from port ${port.id} (Z=${Math.round(port.pt[2])} mm)`;
                pb.addEventListener('click', () => {
                    startRouteFromFittingPort(selPipe.id, selFit.id, port.id);
                });
                pGrid.appendChild(pb);
            });
            portsWrap.appendChild(pGrid);
            body.appendChild(portsWrap);

            // Actions: Flip, Drop, Delete
            const fActGrid = createEl('div', 'btn-grid-2');
            fActGrid.style.marginTop = '7px';

            const flipBtn = createEl('button', 'ctrl-btn', '⇄ Flip Left / Right');
            flipBtn.type = 'button';
            flipBtn.addEventListener('click', () => {
                PipeStore.updateFitting(selPipe.id, selFit.id, { flip: !selFit.flip });
            });
            fActGrid.appendChild(flipBtn);

            const dropFitBtn = createEl('button', 'ctrl-btn penetration', '⬇️ Drop Through Floor');
            dropFitBtn.type = 'button';
            dropFitBtn.addEventListener('click', () => {
                const vertPort = (selFit.ports || []).find(p => p.dir && p.dir[2] < -0.5);
                const pt = vertPort ? vertPort.pt : selFit.pos;
                dropVerticalThroughFloorAt(pt[0], pt[1], pt[2], selPipe.id, selFit.system, selFit.diameterMm);
            });
            fActGrid.appendChild(dropFitBtn);

            const delFitBtn = createEl('button', 'ctrl-btn danger', '🗑 Delete Component');
            delFitBtn.type = 'button';
            delFitBtn.style.gridColumn = 'span 2';
            delFitBtn.addEventListener('click', () => {
                PipeStore.deleteFitting(selPipe.id, selFit.id);
                state.selectedFittingId = null;
                showToast(`Deleted ${selFit.typeName}`);
            });
            fActGrid.appendChild(delFitBtn);

            body.appendChild(fActGrid);
            return;
        }

        const selSeg = selPipe && selPipe.segments.find(s => s.id === state.selectedSegId);
        if (!selPipe || !selSeg) {
            badge.textContent = 'None';
            body.appendChild(createEl('div', 'small-hint', 'Select any pipe, ventilation duct, HRV unit, manifold, or elbow to edit its properties.'));
            return;
        }

        const selSysSpec = PipeStore.getSystemSpec(selSeg.system);
        badge.textContent = `${selSysSpec.icon} ${selSeg.id} • ${selSeg.sizeLabel || `Ø${selSeg.diameterMm}`}`;

        // Floor Layer / Ceiling / Wall Clearance Card
        const clr = createEl('div', `clearance-box ${selSeg.layerSeverity}`);
        const clrTitle = createEl('div', '', selSeg.layerBadge);
        clrTitle.style.fontWeight = '700';
        clr.appendChild(clrTitle);
        clr.appendChild(createEl(
            'div',
            'meta-tag',
            `${selSysSpec.name} • ${selSeg.isWater && selSeg.laggingMm > 0 ? `Pipe Ø${selSeg.diameterMm} + ${selSeg.laggingMm}mm lag = Drawn Ø${selSeg.outerDiameterMm} mm • ` : ''}Outer Z: ${selSeg.zOuterMin}..${selSeg.zOuterMax} mm • Len: ${(selSeg.totalLenMm / 10).toFixed(1)} cm`
        ));
        if (!selSeg.isVertical) {
            const dzSeg = selSeg.p2[2] - selSeg.p1[2];
            const dirSummary = dzSeg < 0
                ? `↘ Slope ${selSeg.slopePct}% (P1 High ${selSeg.p1[2]} → P2 Low ${selSeg.p2[2]} mm)`
                : (dzSeg > 0
                    ? `↗ Slope ${selSeg.slopePct}% (P1 Low ${selSeg.p1[2]} → P2 High ${selSeg.p2[2]} mm)`
                    : `━ Level 0% (Z = ${selSeg.p1[2]} mm)`);
            clr.appendChild(createEl('div', 'meta-tag', dirSummary));
        }
        if (selSeg.slotGroupId) {
            const slotPen = (selPipe.penetrations || []).find(p => p.slotGroupId === selSeg.slotGroupId);
            if (slotPen) {
                clr.appendChild(createEl('div', 'meta-tag', `▭ ${slotPen.label} (${slotPen.slotAxis === 'x' ? 'E–W' : 'N–S'} • pitch ${selSeg.slotPitchMm || 90} mm)`));
            }
        }
        if (Array.isArray(selSeg.crossovers) && selSeg.crossovers.length > 0) {
            const maxLift = Math.max(...selSeg.crossovers.map(c => Number(c.liftMm) || 0));
            const maxApex = Math.max(...selSeg.crossovers.map(c => Number(c.zApex) || 0));
            const crossedSet = new Set();
            selSeg.crossovers.forEach(c => {
                (Array.isArray(c.crossedSystems) && c.crossedSystems.length > 0 ? c.crossedSystems : ['cold_water']).forEach(s => crossedSet.add(s));
            });
            const overLabel = (crossedSet.has('cold_water') && crossedSet.has('hot_water'))
                ? 'Cold + Hot Water'
                : (crossedSet.has('hot_water') ? 'Hot Water' : 'Cold Water');
            clr.appendChild(createEl(
                'div',
                'meta-tag',
                `⤴ ${selSeg.crossovers.length} crossover arc(s) over ${overLabel} (crest +${maxLift} mm → Z=${maxApex} mm)`
            ));
        }
        body.appendChild(clr);

        // Insert a part into the middle of a straight ventilation duct
        if (selSeg.flexPath) {
            const flex = PipeStore.flexInfo(selSeg);
            body.appendChild(createEl('div', 'small-hint', `Flexible duct, ${(flex.lengthMm / 1000).toFixed(1)} m, tightest bend ${Math.round(flex.minBendMm)} mm. After moving the manifold or a diffuser, press "Connect" under Flexible ducts again.`));
        }
        if (selSeg.isRecuperation && !selSeg.flexPath && (!selSeg.profile || selSeg.profile === 'round')) {
            const upright = Math.hypot(selSeg.p2[0] - selSeg.p1[0], selSeg.p2[1] - selSeg.p1[1]) < 1;
            const silencer = upright ? 'recup_silencer_v' : 'recup_silencer_h';
            const insBox = createEl('div');
            insBox.id = 'duct-insert-box';
            insBox.style.marginTop = '6px';
            insBox.appendChild(createEl('div', 'meta-tag', 'INSERT INTO THIS DUCT'));
            const insGrid = createEl('div', 'btn-grid-2');
            insGrid.style.marginTop = '4px';
            [
                ['🔇 Silencer 600', silencer, { silencerLengthMm: 600 }, 'a 600 mm silencer'],
                ['🔇 Silencer 900', silencer, { silencerLengthMm: 900 }, 'a 900 mm silencer'],
                ['Damper', 'recup_damper', {}, 'a damper']
            ].forEach(([lbl, type, opts, what]) => {
                const b = createEl('button', 'ctrl-btn', lbl);
                b.type = 'button';
                b.addEventListener('click', () => ductBuilder.insertIntoDuct(selPipe.id, selSeg.id, type, opts, what));
                insGrid.appendChild(b);
            });
            insBox.appendChild(insGrid);

            // Split: this duct goes on, a new one leaves it at 90°
            const DIRS = window.DuctBuilder.DIRECTIONS;
            const len = Math.hypot(...[0, 1, 2].map(k => selSeg.p2[k] - selSeg.p1[k])) || 1;
            const ways = Object.keys(DIRS).filter(k => Math.abs([0, 1, 2].reduce((sum, i) => sum + DIRS[k][i] * (selSeg.p2[i] - selSeg.p1[i]), 0)) / len < 0.02);
            insBox.appendChild(createEl('div', 'meta-tag', `SPLIT WITH A 90° BRANCH TO${upright ? ' (UNDER THE CEILING IF IT REACHES)' : ''}`));
            const splitGrid = createEl('div', 'btn-grid-4');
            splitGrid.style.marginTop = '4px';
            ways.forEach(k => {
                const b = createEl('button', 'ctrl-btn', k.charAt(0).toUpperCase() + k.slice(1));
                b.type = 'button';
                b.addEventListener('click', () => ductBuilder.insertIntoDuct(selPipe.id, selSeg.id, 'recup_split_90', { toward: DIRS[k] }, `a split to ${k}`));
                splitGrid.appendChild(b);
            });
            insBox.appendChild(splitGrid);
            body.appendChild(insBox);
        }

        // 3-Pipe Slot Pipe Spacing (Pitch) Editor when any pipe inside a 3-pipe slot is selected
        if (selSeg.slotGroupId && typeof PipeStore.updateTripleSlotSpacing === 'function') {
            const spBox = createEl('div', 'sub-config-box');
            spBox.style.marginTop = '6px';
            spBox.style.borderColor = 'rgba(219, 39, 119, 0.45)';
            spBox.style.background = 'rgba(131, 24, 67, 0.20)';
            const curPitch = Number(selSeg.slotPitchMm) || 90;
            spBox.appendChild(createEl('div', 'meta-tag', `3-PIPE SLOT SPACING (CENTER-TO-CENTER: ${curPitch} MM)`));
            const spGrid = createEl('div', 'btn-grid-5');
            [75, 90, 105, 120, 140].forEach(pMm => {
                const pb = createEl('button', 'ctrl-btn' + (curPitch === pMm ? ' active' : ''), `${pMm}`);
                pb.type = 'button';
                pb.addEventListener('click', () => {
                    PipeStore.updateTripleSlotSpacing(selPipe.id, selSeg.slotGroupId, pMm);
                    showToast(`Updated 3-pipe slot spacing to ${pMm} mm`);
                });
                spGrid.appendChild(pb);
            });
            spBox.appendChild(spGrid);
            body.appendChild(spBox);
        }

        // Nearby Wall Distances Card for vertical risers/drops
        if (selSeg.isVertical) {
            const sc = getActiveScope();
            const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
            const wd = computeNearbyWallDistances(selSeg.p1[0], selSeg.p1[1], getActivePlanSlice(planFloor), 6000);
            const halfD = (selSeg.outerDiameterMm || selSeg.diameterMm) * 0.5;
            const wdBox = createEl('div', 'wall-dist-grid');
            [['W (Left)', wd.west], ['E (Right)', wd.east], ['N (Top)', wd.north], ['S (Bottom)', wd.south]].forEach(([lbl, hit]) => {
                const txt = hit
                    ? `${lbl}: ${formatCmMm(hit.dist)} (clr ${formatCmMm(Math.max(0, Math.round(hit.dist - halfD)))})`
                    : `${lbl}: —`;
                wdBox.appendChild(createEl('span', '', txt));
            });
            body.appendChild(wdBox);
        }

        // System / Air Stream Selector for Selected Segment
        const sysWrap = createEl('div');
        sysWrap.style.marginTop = '6px';
        sysWrap.appendChild(createEl('div', 'meta-tag', selSeg.isRecuperation ? 'AIR STREAM' : 'PIPE SYSTEM'));
        const sysGrid = createEl('div', 'btn-grid-2');
        sysGrid.style.marginTop = '4px';
        const segSysChoices = selSeg.isRecuperation
            ? ['recup_supply', 'recup_extract', 'recup_intake', 'recup_exhaust']
            : ['sewage', 'cold_water', 'hot_water', 'recirculation'];
        segSysChoices.forEach(sysId => {
            const sp = PipeStore.getSystemSpec(sysId);
            const b = createEl('button', `ctrl-btn sys-${sysId}` + (selSeg.system === sysId ? ' active' : ''), `${sp.icon} ${sp.shortName}`);
            b.type = 'button';
            b.addEventListener('click', () => {
                const nextDn = (sp.diameters || []).includes(selSeg.diameterMm) ? selSeg.diameterMm : sp.defaultDiameterMm;
                PipeStore.updateSegment(selPipe.id, selSeg.id, { system: sysId, diameterMm: nextDn });
                showToast(`Changed ${selSeg.id} to ${sp.shortName}`);
            });
            sysGrid.appendChild(b);
        });
        sysWrap.appendChild(sysGrid);
        body.appendChild(sysWrap);

        // Duct Profile / Size Selector (for Recuperation) OR Diameter Selector (Sewage/Water)
        if (selSeg.isRecuperation) {
            const profWrap = createEl('div');
            profWrap.style.marginTop = '6px';
            profWrap.appendChild(createEl('div', 'meta-tag', 'DUCT CROSS-SECTION & INSULATION'));
            const profSel = createEl('select', 'form-select');
            profSel.style.marginTop = '3px';
            DUCT_PRESETS.forEach(pr => {
                const opt = document.createElement('option');
                opt.value = pr.id;
                opt.textContent = `${pr.label} — ${pr.usage}`;
                const isMatch = (pr.profile === (selSeg.profile || 'round')) &&
                    (pr.profile === 'round' ? pr.diameterMm === selSeg.diameterMm : (pr.widthMm === selSeg.widthMm && pr.heightMm === selSeg.heightMm));
                if (isMatch) opt.selected = true;
                profSel.appendChild(opt);
            });
            profSel.addEventListener('change', () => {
                const pr = DUCT_PRESETS.find(p => p.id === profSel.value);
                if (pr) {
                    PipeStore.updateSegment(selPipe.id, selSeg.id, {
                        profile: pr.profile,
                        diameterMm: pr.diameterMm,
                        widthMm: pr.widthMm,
                        heightMm: pr.heightMm,
                        ductType: pr.ductType
                    });
                    showToast(`Changed ${selSeg.id} to ${pr.label}`);
                }
            });
            profWrap.appendChild(profSel);

            const isoLbl = createEl('label', 'checkbox-row');
            const isoLeft = createEl('span', 'checkbox-left');
            const isoCb = document.createElement('input');
            isoCb.type = 'checkbox';
            isoCb.checked = !!selSeg.insulated;
            isoCb.addEventListener('change', () => {
                PipeStore.updateSegment(selPipe.id, selSeg.id, { insulated: isoCb.checked });
            });
            isoLeft.appendChild(isoCb);
            isoLeft.appendChild(createEl('span', '', '🧥 Insulated Jacket (+22 mm)'));
            isoLbl.appendChild(isoLeft);
            profWrap.appendChild(isoLbl);
            body.appendChild(profWrap);
        } else {
            const dnWrap = createEl('div');
            dnWrap.style.marginTop = '6px';
            dnWrap.appendChild(createEl('div', 'meta-tag', `SEGMENT PIPE DIAMETER (${selSysSpec.code}, MM)`));
            const segDns = selSysSpec.diameters || [50, 75, 110, 160];
            const dnGrid = createEl('div', segDns.length === 5 ? 'btn-grid-5' : 'btn-grid-4');
            dnGrid.style.marginTop = '4px';
            segDns.forEach(dn => {
                const b = createEl('button', 'ctrl-btn' + (selSeg.diameterMm === dn ? ' active' : ''), `Ø${dn}`);
                b.type = 'button';
                b.addEventListener('click', () => {
                    PipeStore.updateSegment(selPipe.id, selSeg.id, { diameterMm: dn });
                    showToast(`Changed ${selSeg.id} to Ø${dn} mm`);
                });
                dnGrid.appendChild(b);
            });
            dnWrap.appendChild(dnGrid);

            if (selSeg.isWater) {
                const curLag = Number(selSeg.laggingMm) || 0;
                const curOuter = Math.round((selSeg.diameterMm + 2 * curLag) * 10) / 10;

                const dimRow = createEl('div', 'btn-grid-2');
                dimRow.style.marginTop = '6px';

                const fPipe = createEl('div', 'coord-field');
                fPipe.appendChild(createEl('label', '', 'Pipe Ø (mm)'));
                const inpPipe = createEl('input', 'form-input mono');
                inpPipe.type = 'number'; inpPipe.min = '10'; inpPipe.max = '110'; inpPipe.step = '1';
                inpPipe.value = String(selSeg.diameterMm);
                inpPipe.addEventListener('change', () => {
                    const nextDn = Math.max(10, Math.min(110, Math.round(Number(inpPipe.value) || selSeg.diameterMm)));
                    PipeStore.updateSegment(selPipe.id, selSeg.id, { diameterMm: nextDn });
                    showToast(`${selSeg.id}: Pipe Ø${nextDn} + ${curLag}mm lag = Drawn Ø${nextDn + 2 * curLag} mm`);
                });
                fPipe.appendChild(inpPipe);

                const fLag = createEl('div', 'coord-field');
                fLag.appendChild(createEl('label', '', 'Lagging Wall (mm)'));
                const inpLag = createEl('input', 'form-input mono');
                inpLag.type = 'number'; inpLag.min = '0'; inpLag.max = '50'; inpLag.step = '1';
                inpLag.value = String(curLag);
                inpLag.addEventListener('change', () => {
                    const rawLag = Number(inpLag.value);
                    const nextLag = Number.isFinite(rawLag) ? Math.max(0, Math.min(50, Math.round(rawLag * 10) / 10)) : 0;
                    PipeStore.updateSegment(selPipe.id, selSeg.id, { laggingMm: nextLag });
                    showToast(`${selSeg.id}: Pipe Ø${selSeg.diameterMm} + ${nextLag}mm lag = Drawn Ø${selSeg.diameterMm + 2 * nextLag} mm`);
                });
                fLag.appendChild(inpLag);

                dimRow.appendChild(fPipe);
                dimRow.appendChild(fLag);
                dnWrap.appendChild(dimRow);

                const lagMeta = createEl('div', 'meta-tag', `PIPE LAGGING • FINAL DRAWN Ø = ${curOuter} MM (${selSeg.diameterMm} + 2×${curLag})`);
                lagMeta.style.marginTop = '6px';
                lagMeta.style.color = '#fde047';
                dnWrap.appendChild(lagMeta);

                const lagGrid = createEl('div', 'btn-grid-3');
                lagGrid.style.marginTop = '4px';
                [0, 4, 6, 9, 13, 20].forEach(lagVal => {
                    const lb = createEl('button', 'ctrl-btn' + (Math.abs(curLag - lagVal) < 0.05 ? ' active' : ''), `${lagVal} mm`);
                    lb.type = 'button';
                    lb.addEventListener('click', () => {
                        PipeStore.updateSegment(selPipe.id, selSeg.id, { laggingMm: lagVal });
                        showToast(`${selSeg.id}: Lagging ${lagVal} mm → Drawn Ø${selSeg.diameterMm + 2 * lagVal} mm`);
                    });
                    lagGrid.appendChild(lb);
                });
                dnWrap.appendChild(lagGrid);
            }
            body.appendChild(dnWrap);
        }

        // Start P1 & End P2 Coordinates
        function makeCoordRow(titleText, ptKey, ptVal) {
            const box = createEl('div');
            box.style.marginTop = '6px';
            box.appendChild(createEl('div', 'meta-tag', titleText));
            const grid = createEl('div', 'coord-grid');
            grid.style.marginTop = '3px';
            ['X', 'Y', 'Z'].forEach((axisLbl, idx) => {
                const fld = createEl('div', 'coord-field');
                fld.appendChild(createEl('label', '', `${axisLbl} (mm)`));
                const inp = createEl('input', 'form-input mono');
                inp.type = 'number'; inp.step = '1';
                inp.value = String(ptVal[idx]);
                inp.addEventListener('change', () => {
                    const nextPt = ptVal.slice();
                    nextPt[idx] = Math.round(Number(inp.value) || 0);
                    PipeStore.updateSegment(selPipe.id, selSeg.id, { [ptKey]: nextPt });
                });
                fld.appendChild(inp);
                grid.appendChild(fld);
            });
            box.appendChild(grid);
            return box;
        }
        body.appendChild(makeCoordRow('START POINT P1 (CENTERLINE)', 'p1', selSeg.p1));
        body.appendChild(makeCoordRow('END POINT P2 (CENTERLINE)', 'p2', selSeg.p2));

        // Quick Segment Actions
        const actGrid = createEl('div', 'btn-grid-2');
        actGrid.style.marginTop = '8px';

        if (!selSeg.isRecuperation) {
            const restBtn = createEl('button', 'ctrl-btn', 'Rest on Concrete');
            restBtn.type = 'button';
            restBtn.addEventListener('click', () => {
                const isLowerSeg = Math.min(selSeg.p1[2], selSeg.p2[2]) < PipeStore.CONCRETE_Z_BOT;
                const concTop = isLowerSeg ? PipeStore.LOWER_CONCRETE_Z_TOP : PipeStore.CONCRETE_Z_TOP;
                const outerDia = selSeg.outerDiameterMm || (selSeg.diameterMm + 2 * (Number(selSeg.laggingMm) || 0));
                const zBase = Math.round(concTop + outerDia * 0.5);
                const zRise = Math.round(zBase + (selSeg.horizLenMm * (state.routeSlopePct / 100)));
                const isUp = state.routeSlopeDir === 'up';
                PipeStore.updateSegment(selPipe.id, selSeg.id, {
                    p1: [selSeg.p1[0], selSeg.p1[1], isUp ? zBase : zRise],
                    p2: [selSeg.p2[0], selSeg.p2[1], isUp ? zRise : zBase]
                });
                showToast(`Set ${selSeg.id} (Ø${outerDia} mm outer) flush on ${isLowerSeg ? 'Lower Concrete (-0.22 m)' : 'Upper Concrete (+3.16 m)'}`);
            });
            actGrid.appendChild(restBtn);
        }

        if (!selSeg.isVertical && !selSeg.isRecuperation) {
            const flipSlopeBtn = createEl('button', 'ctrl-btn blue', '⇄ Flip Slope (P1↔P2 Z)');
            flipSlopeBtn.type = 'button';
            flipSlopeBtn.addEventListener('click', () => {
                let z1 = selSeg.p1[2], z2 = selSeg.p2[2];
                if (Math.abs(z1 - z2) < 2) {
                    const pct = state.routeSlopePct > 0 ? state.routeSlopePct : 2;
                    const dz = Math.round(selSeg.horizLenMm * (pct / 100));
                    z2 = z1 + (state.routeSlopeDir === 'up' ? dz : -dz);
                } else {
                    const tmp = z1; z1 = z2; z2 = tmp;
                }
                PipeStore.updateSegment(selPipe.id, selSeg.id, {
                    p1: [selSeg.p1[0], selSeg.p1[1], z1],
                    p2: [selSeg.p2[0], selSeg.p2[1], z2]
                });
                showToast(`Flipped slope: P1 Z=${z1} mm → P2 Z=${z2} mm`);
            });
            actGrid.appendChild(flipSlopeBtn);
        }

        const contBtn = createEl('button', 'ctrl-btn', '➕ Route from P2');
        contBtn.type = 'button';
        contBtn.addEventListener('click', () => {
            const segTrade = PipeStore.getTradeForSystem(selSeg.system);
            if (segTrade !== state.activeTrade) setActiveTrade(segTrade, true);
            setActiveSystem(selSeg.system || 'sewage', selSeg.diameterMm);
            if (selSeg.isWater) {
                state.activeLaggingMm = Number(selSeg.laggingMm) || 0;
                syncWaterDimensionsUI();
            }
            setToolMode('route');
            state.routeZMm = selSeg.p2[2];
            state.customZOverride = true;
            document.getElementById('route-z-input').value = String(selSeg.p2[2]);
            state.activeChain = { pipeId: selPipe.id, pt: selSeg.p2.slice() };
            render2DPlan();
            render3D();
            showToast(`Routing ${selSysSpec.shortName} continued from ${selSeg.id} end P2`);
        });
        actGrid.appendChild(contBtn);

        const riseP2Btn = createEl('button', 'ctrl-btn wall-riser-tool', selSeg.system === 'sewage' ? '⬆️ Floor Stub from P2' : '⬆️ Wall Riser from P2');
        riseP2Btn.type = 'button';
        riseP2Btn.addEventListener('click', () => {
            const targetZ = selSeg.system === 'sewage'
                ? (selSeg.p2[2] < 2500 ? PipeStore.LOWER_SCREED_Z_TOP : PipeStore.SCREED_Z_TOP)
                : (selSeg.p2[2] < 2500 ? 2820 : (selSeg.p2[2] < 4800 ? 6080 : 3200));
            const segProps = selSeg.isRecuperation ? {
                profile: selSeg.profile || 'round',
                widthMm: selSeg.widthMm,
                heightMm: selSeg.heightMm,
                ductType: selSeg.ductType,
                insulated: !!selSeg.insulated
            } : (selSeg.isWater && selSeg.laggingMm > 0 ? { laggingMm: selSeg.laggingMm } : {});
            const created = appendSegmentToPipe(selPipe.id, Object.assign({
                id: nextUid('SEG'),
                system: selSeg.system,
                p1: selSeg.p2.slice(),
                p2: [selSeg.p2[0], selSeg.p2[1], targetZ],
                diameterMm: selSeg.diameterMm,
                kind: selSeg.system === 'sewage' ? 'riser' : 'wall_riser',
                label: selSeg.system === 'sewage'
                    ? `${selSysSpec.shortName} vertical floor stub`
                    : `${selSysSpec.shortName} vertical wall riser`
            }, segProps));
            if (created) {
                const endZ = created.p2[2];
                ensureWallsVisibleForZ(Math.max(created.p1[2], endZ));
                state.routeZMm = endZ;
                state.customZOverride = true;
                document.getElementById('route-z-input').value = String(endZ);
                state.activeChain = { pipeId: selPipe.id, pt: created.p2.slice() };
                setToolMode('route');
                showToast(`Added vertical ${selSeg.system === 'sewage' ? 'floor stub' : 'wall riser'} from P2 to Z=${endZ} mm`);
            }
        });
        actGrid.appendChild(riseP2Btn);

        const attachElbowBtn = createEl('button', 'ctrl-btn elbow-tool', '↪️ Attach Fitting to P2');
        attachElbowBtn.type = 'button';
        attachElbowBtn.addEventListener('click', () => {
            const segTrade = PipeStore.getTradeForSystem(selSeg.system);
            if (segTrade !== state.activeTrade) setActiveTrade(segTrade, true);
            setActiveSystem(selSeg.system || 'sewage', selSeg.diameterMm);
            if (state.activeFittingType === 'elbow_88_floor' || state.activeFittingType === 'recup_unit' || state.activeFittingType === 'hp_nibe_s1157' || state.activeFittingType === 'hp_tank_bast9030' || state.activeFittingType === 'hp_buffer_ukv100' || state.activeFittingType === 'ws_ecowater_400_boost') {
                state.activeFittingType = 'elbow_45';
                renderElbowCatalogMenu();
            }
            setToolMode('elbow');
            state.elbowPreview = computeElbowPreviewAt(selSeg.p2[0], selSeg.p2[1], false);
            render2DPlan();
            render3D();
            showToast(`Click on P2 (or pick any fitting) to attach onto ${selSeg.id} end!`);
        });
        actGrid.appendChild(attachElbowBtn);

        const dropBtn = createEl('button', 'ctrl-btn penetration', '⬇️ Drop Through Floor');
        dropBtn.type = 'button';
        dropBtn.addEventListener('click', () => {
            dropVerticalThroughFloorAt(selSeg.p2[0], selSeg.p2[1], selSeg.p2[2], selPipe.id, selSeg.system, selSeg.diameterMm);
        });
        actGrid.appendChild(dropBtn);

        const delSegBtn = createEl('button', 'ctrl-btn danger', '🗑 Delete Segment');
        delSegBtn.type = 'button';
        delSegBtn.style.gridColumn = 'span 2';
        delSegBtn.addEventListener('click', () => {
            PipeStore.deleteSegment(selPipe.id, selSeg.id);
            showToast(`Deleted segment ${selSeg.id}`);
        });
        actGrid.appendChild(delSegBtn);

        body.appendChild(actGrid);
    }

    function renderAll() {
        ductBuilder.refresh();
        render2DPlan();
        render3D();
        renderInspector();
    }

    // =================================================================
    // 7. EVENT WIRING (CONTROLS, 2D SVG MOUSE, 3D WEBGL ORBIT)
    // =================================================================
    function populateRoomDropdown() {
        const sel = document.getElementById('room-scope-select');
        sel.replaceChildren();
        const groups = [
            { label: 'Upper Floor (Piętro — Concrete + Wall Layer Marks)', items: ROOM_SCOPES.filter(r => r.floor === 'first') },
            { label: 'Ground Floor (Parter — Wet Rooms)', items: ROOM_SCOPES.filter(r => r.floor === 'ground') },
            { label: 'Basement & Full Building', items: ROOM_SCOPES.filter(r => r.floor === 'basement' || r.floor === 'all') }
        ];
        groups.forEach(g => {
            const og = document.createElement('optgroup');
            og.label = g.label;
            g.items.forEach(r => {
                const opt = document.createElement('option');
                opt.value = r.id;
                opt.textContent = (r.wetRoom ? '💧 ' : '') + r.name;
                if (r.id === state.roomScopeId) opt.selected = true;
                og.appendChild(opt);
            });
            sel.appendChild(og);
        });
    }

    function syncWaterDimensionsUI() {
        const lagMm = Math.max(0, Math.min(50, Number(state.activeLaggingMm) || 0));
        const pipeDn = Math.max(10, Number(state.activeDiameterMm) || 20);
        const outerDia = Math.round((pipeDn + 2 * lagMm) * 10) / 10;

        const dnInp = document.getElementById('water-diameter-input');
        if (dnInp) dnInp.value = String(pipeDn);
        const lagInp = document.getElementById('water-lagging-input');
        if (lagInp) lagInp.value = String(lagMm);
        const readout = document.getElementById('water-final-dia-readout');
        if (readout) {
            readout.textContent = lagMm > 0
                ? `Drawn Ø${outerDia} mm (${pipeDn}+2×${lagMm})`
                : `Drawn Ø${pipeDn} mm (bare)`;
        }
        document.querySelectorAll('#water-lagging-btn-group .ctrl-btn').forEach(btn => {
            const val = Number(btn.getAttribute('data-lag'));
            btn.classList.toggle('active', Math.abs(val - lagMm) < 0.05);
        });
    }

    function applyActivePipeDimensions(nextDn, nextLagOpt) {
        const prevHalf = getActiveEffectiveHalfHeightMm();
        if (nextDn !== undefined && nextDn !== null) {
            state.activeDiameterMm = nextDn;
        }
        if (nextLagOpt !== undefined && nextLagOpt !== null) {
            const rawLag = Number(nextLagOpt);
            state.activeLaggingMm = Number.isFinite(rawLag) ? Math.max(0, Math.min(50, Math.round(rawLag * 10) / 10)) : 0;
        }
        state.fittingSecondaryDn = PipeStore.getDefaultSecondaryDn(state.activeDiameterMm, state.activeSystem, state.activeFittingType);
        const nextHalf = getActiveEffectiveHalfHeightMm();
        if (state.customZOverride) {
            if (Math.abs(state.routeZMm - (PipeStore.CONCRETE_Z_TOP + prevHalf)) <= 8) {
                state.routeZMm = Math.round(PipeStore.CONCRETE_Z_TOP + nextHalf);
            } else if (Math.abs(state.routeZMm - (PipeStore.LOWER_CONCRETE_Z_TOP + prevHalf)) <= 8) {
                state.routeZMm = Math.round(PipeStore.LOWER_CONCRETE_Z_TOP + nextHalf);
            }
            if (state.activeSystem === 'sewage') {
                const fl = getActivePlanFloor();
                state.routeZMm = state.toolMode === 'elbow'
                    ? PipeStore.clampSewageFittingZ(
                        state.routeZMm,
                        state.activeFittingType,
                        getEffectiveFittingPrimaryDn(state.activeFittingType),
                        getEffectiveSecondaryDn(),
                        state.fittingFlip,
                        getActiveFittingOpts()
                    )
                    : PipeStore.clampSewageHorizontalZ(state.routeZMm, state.activeDiameterMm, fl);
            }
            document.getElementById('route-z-input').value = String(state.routeZMm);
        } else if (!state.activeChain) {
            syncDefaultRouteZForUnattached();
        }
        syncDiameterButtons();
        syncWaterDimensionsUI();
        syncView2DSubbarUI();
        syncElbowOrientationUI();
        if (state.hoverWorld2D && state.toolMode === 'elbow') {
            state.elbowPreview = computeElbowPreviewAt(state.hoverWorld2D[0], state.hoverWorld2D[1]);
        }
        render2DPlan();
    }

    function syncDiameterButtons() {
        const sysSpec = PipeStore.getSystemSpec(state.activeSystem);
        const dns = sysSpec.diameters || [50, 75, 110, 160];
        const grp = document.getElementById('diameter-btn-group');
        const lbl = document.getElementById('diameter-group-label');
        const sysTag = document.getElementById('active-system-tag');
        if (lbl) lbl.textContent = `PIPE DIAMETER (${sysSpec.shortName.toUpperCase()})`;
        if (sysTag) sysTag.textContent = `${sysSpec.icon} ${sysSpec.code}`;
        if (grp) {
            grp.className = dns.length === 5 ? 'btn-grid-5' : 'btn-grid-4';
            grp.replaceChildren();
            dns.forEach(dn => {
                const btn = createEl('button', 'ctrl-btn' + (dn === state.activeDiameterMm ? ' active' : ''), dns.length >= 5 ? `Ø${dn}` : `Ø ${dn}`);
                btn.type = 'button';
                btn.setAttribute('data-dn', String(dn));
                btn.addEventListener('click', () => {
                    applyActivePipeDimensions(dn, undefined);
                });
                grp.appendChild(btn);
            });
        }
        if (sysSpec.isWater) syncWaterDimensionsUI();
    }

    function renderDuctPresetButtons() {
        const grid = document.getElementById('duct-preset-grid');
        if (!grid) return;
        grid.replaceChildren();
        const items = DUCT_PRESETS.filter(p => p.group === state.activeDuctGroup);
        document.querySelectorAll('#duct-group-tabs .filter-pill').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-dgrp') === state.activeDuctGroup);
        });
        items.forEach(pr => {
            const isAct = (pr.id === state.activeDuctPresetId) ||
                (pr.profile === state.activeProfile && pr.diameterMm === state.activeDiameterMm &&
                    (pr.profile === 'round' || (pr.widthMm === state.activeWidthMm && pr.heightMm === state.activeHeightMm)));
            const btn = createEl('button', 'ctrl-btn duct-preset-btn' + (isAct ? ' active' : ''), pr.label);
            btn.type = 'button';
            btn.title = pr.usage;
            btn.addEventListener('click', () => {
                state.activeDuctPresetId = pr.id;
                state.activeProfile = pr.profile;
                state.activeDiameterMm = pr.diameterMm;
                state.activeWidthMm = pr.widthMm;
                state.activeHeightMm = pr.heightMm;
                state.activeDuctType = pr.ductType;
                if (!state.customZOverride) syncDefaultRouteZForUnattached();
                renderDuctPresetButtons();
                syncElbowOrientationUI();
                render2DPlan();
                showToast(`Duct: ${pr.label} — ${pr.usage}`);
            });
            grid.appendChild(btn);
        });
    }

    // =================================================================
    // 7B. RECUPERATOR DEVICES CATALOG TAB (KOMFOVENT R 900 V & ZEHNDER Q600 ERV)
    // =================================================================
    const ACTIVE_RECUP_MODEL_KEY = 'agy_active_recup_model_v1';
    try {
        if (typeof localStorage !== 'undefined') {
            const savedModelId = localStorage.getItem(ACTIVE_RECUP_MODEL_KEY);
            if (savedModelId === 'custom' || (savedModelId && PipeStore.getRecuperatorModel && PipeStore.getRecuperatorModel(savedModelId))) {
                state.hrvDeviceModelId = savedModelId;
            }
        }
    } catch (err) { /* ignore storage errors */ }

    function syncHrvModelSelectorUI() {
        const sel = document.getElementById('hrv-model-select');
        const specLine = document.getElementById('hrv-model-spec-line');
        const custDims = document.getElementById('hrv-custom-dims-row');
        const custLay = document.getElementById('hrv-custom-layout-row');
        const devModel = PipeStore.getRecuperatorModel && PipeStore.getRecuperatorModel(state.hrvDeviceModelId);

        if (sel) {
            sel.replaceChildren();
            RECUPERATOR_MODELS.forEach(dm => {
                const opt = document.createElement('option');
                opt.value = dm.id;
                opt.textContent = `${dm.name} (${dm.widthMm}×${dm.depthMm}×${dm.heightMm})`;
                if (dm.id === state.hrvDeviceModelId) opt.selected = true;
                sel.appendChild(opt);
            });
            const cust = document.createElement('option');
            cust.value = 'custom';
            cust.textContent = 'Custom Generic HRV Size';
            if (!devModel) cust.selected = true;
            sel.appendChild(cust);
            sel.value = devModel ? devModel.id : 'custom';
        }
        if (devModel) {
            state.hrvUnitWidthMm = devModel.widthMm;
            state.hrvUnitDepthMm = devModel.depthMm;
            state.hrvUnitHeightMm = devModel.heightMm;
            state.hrvSpigotDn = devModel.primarySpigotDn;
            state.hrvPortLayout = devModel.unitPortLayout || 'top';
            if (specLine) {
                specLine.textContent = `${devModel.exchangerShort} • ${devModel.specs.maxAirflowM3h} m³/h • ${devModel.specs.spigotSummary}`;
            }
            if (custDims) custDims.classList.add('trade-hidden');
            if (custLay) custLay.classList.add('trade-hidden');
        } else {
            if (specLine) {
                specLine.textContent = `Custom HRV (${state.hrvUnitWidthMm}×${state.hrvUnitDepthMm}×${state.hrvUnitHeightMm} mm, 4×Ø${state.hrvSpigotDn})`;
            }
            if (custDims) custDims.classList.remove('trade-hidden');
            if (custLay) custLay.classList.remove('trade-hidden');
        }
        const pill = document.getElementById('recup-active-device-pill');
        if (pill) {
            pill.textContent = devModel
                ? `Active: ${devModel.name} (${devModel.widthMm}×${devModel.depthMm}×${devModel.heightMm} mm)`
                : `Active: Custom HRV (${state.hrvUnitWidthMm}×${state.hrvUnitDepthMm}×${state.hrvUnitHeightMm} mm)`;
        }
    }

    function selectRecuperatorModel(modelId, opts) {
        const devModel = PipeStore.getRecuperatorModel && PipeStore.getRecuperatorModel(modelId);
        state.hrvDeviceModelId = devModel ? devModel.id : 'custom';
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(ACTIVE_RECUP_MODEL_KEY, state.hrvDeviceModelId);
            }
        } catch (err) { /* ignore storage errors */ }
        syncHrvModelSelectorUI();
        if (state.recuperatorsTabOpen) {
            renderRecuperatorsCatalogView();
        }
        refreshEquipPreviewIfActive();
        if (!opts || !opts.silent) {
            showToast(devModel
                ? `Selected recuperator: ${devModel.name} (${devModel.widthMm}×${devModel.depthMm}×${devModel.heightMm} mm)`
                : 'Selected Custom Generic HRV Size');
        }
    }

    function countPlacedHrvUnits() {
        let n = 0;
        compiledPipes.forEach(p => {
            (p.fittings || []).forEach(f => {
                if (f.type === 'recup_unit') n += 1;
            });
        });
        return n;
    }

    function swapAllPlacedHrvToModel(modelId) {
        const devModel = PipeStore.getRecuperatorModel && PipeStore.getRecuperatorModel(modelId);
        if (!devModel) return 0;
        let updated = 0;
        PipeStore.beginBatch();
        try {
            PipeStore.getAll().forEach(pipe => {
                (pipe.fittings || []).forEach(fit => {
                    if (fit.type === 'recup_unit') {
                        PipeStore.updateFitting(pipe.id, fit.id, {
                            deviceModelId: devModel.id,
                            unitWidthMm: devModel.widthMm,
                            unitDepthMm: devModel.depthMm,
                            unitHeightMm: devModel.heightMm,
                            diameterMm: devModel.primarySpigotDn,
                            unitPortLayout: devModel.unitPortLayout || 'top',
                            label: `${devModel.name} (${devModel.widthMm}×${devModel.depthMm}×${devModel.heightMm})`
                        });
                        updated += 1;
                    }
                });
            });
        } finally {
            PipeStore.endBatch();
        }
        if (updated > 0) {
            selectRecuperatorModel(devModel.id, { silent: true });
            showToast(`Updated ${updated} placed recuperator unit(s) to ${devModel.name}!`);
        }
        return updated;
    }

    function renderRecuperatorsCatalogView() {
        syncHrvModelSelectorUI();
        const grid = document.getElementById('recup-devices-grid');
        const cmpWrap = document.getElementById('recup-compare-container');
        if (!grid || !cmpWrap) return;
        grid.replaceChildren();
        cmpWrap.replaceChildren();

        const placedCount = countPlacedHrvUnits();

        RECUPERATOR_MODELS.forEach(model => {
            const isSel = (state.hrvDeviceModelId === model.id);
            const card = createEl('article', 'recup-device-card' + (isSel ? ' selected' : ''));
            card.setAttribute('data-recup-model-id', model.id);

            // Top header row
            const top = createEl('div', 'recup-card-top');
            const titleCol = createEl('div');
            const subTop = createEl('div', '', `${model.brand.toUpperCase()} • ${model.exchangerType}`);
            subTop.style.cssText = `font-size: 11px; font-weight: 700; color: ${model.accentHex}; letter-spacing: 0.05em;`;
            titleCol.appendChild(subTop);
            titleCol.appendChild(createEl('div', 'recup-card-title', model.name));
            titleCol.appendChild(createEl('div', 'meta-tag', model.subtitle));
            top.appendChild(titleCol);

            const badgeCol = createEl('div');
            badgeCol.style.cssText = 'display: flex; flex-direction: column; align-items: flex-end; gap: 5px;';
            if (isSel) {
                badgeCol.appendChild(createEl('span', 'recup-badge active-pill', '✓ ACTIVE MODEL'));
            } else {
                badgeCol.appendChild(createEl('span', 'recup-badge', model.exchangerShort));
            }
            if (typeof model.url === 'string' && model.url.startsWith('https://')) {
                const lnk = createEl('a', 'mini-btn', '🔗 Product Spec ↗');
                lnk.href = model.url;
                lnk.target = '_blank';
                lnk.rel = 'noopener noreferrer';
                lnk.style.textDecoration = 'none';
                badgeCol.appendChild(lnk);
            }
            top.appendChild(badgeCol);
            card.appendChild(top);

            // True-to-scale Blueprint SVGs (Top View + Front Elevation)
            const bpRow = createEl('div', 'recup-blueprints-row');
            const topBox = createEl('div', 'recup-bp-box');
            topBox.appendChild(createEl('span', 'meta-tag', `TOP VIEW (SPIGOTS • ${model.widthMm}×${model.depthMm} mm)`));
            topBox.appendChild(buildRecuperatorTopBlueprintSvg(model));
            bpRow.appendChild(topBox);

            const frontBox = createEl('div', 'recup-bp-box');
            frontBox.appendChild(createEl('span', 'meta-tag', `FRONT ELEVATION (H ${model.heightMm}/${model.totalHeightMm} mm)`));
            frontBox.appendChild(buildRecuperatorFrontBlueprintSvg(model));
            bpRow.appendChild(frontBox);
            card.appendChild(bpRow);

            // Key KPI chips
            const kpis = createEl('div', 'recup-kpi-strip');
            [
                ['Max Airflow', `${model.specs.maxAirflowM3h} m³/h`],
                ['W × D × H', `${model.widthMm}×${model.depthMm}×${model.heightMm}`],
                ['Spigots', `${model.spigots.length}× (Ø${model.primarySpigotDn})`],
                ['Weight', `${model.specs.weightKg} kg`]
            ].forEach(([k, v]) => {
                const cell = createEl('div', 'recup-kpi');
                cell.appendChild(createEl('span', 'recup-kpi-lbl', k));
                cell.appendChild(createEl('span', 'recup-kpi-val', v));
                kpis.appendChild(cell);
            });
            card.appendChild(kpis);

            // Detailed Technical Spec Table
            const tbl = createEl('table', 'recup-spec-table');
            const tb = document.createElement('tbody');
            [
                ['Dimensions (W×D×H)', `${model.widthMm} × ${model.depthMm} × ${model.heightMm} mm (total H: ${model.totalHeightMm} mm)`],
                ['Airflow Capacity', model.specs.nominalAirflow],
                ['Heat Exchanger', model.exchangerType],
                ['Thermal Efficiency', model.specs.thermalEfficiency],
                ['Moisture / Enthalpy', model.specs.moistureRecovery],
                ['Duct Connections', model.specs.spigotSummary],
                ['Sound Level', model.specs.soundDb],
                ['Power Consumption', model.specs.powerW],
                ['Filters', model.specs.filters],
                ['Control & Energy', `${model.specs.control} • Class ${model.specs.energyClass}`],
                ['Condensate Drain', model.specs.condensateDrain],
                ['Mounting', model.specs.mounting]
            ].forEach(([k, v]) => {
                const tr = document.createElement('tr');
                tr.appendChild(createEl('td', '', k));
                tr.appendChild(createEl('td', '', v));
                tb.appendChild(tr);
            });
            tbl.appendChild(tb);
            card.appendChild(tbl);

            // Action buttons
            const acts = createEl('div', 'recup-card-actions');
            const selBtn = createEl('button', 'ctrl-btn' + (isSel ? ' emerald active' : ' blue'), isSel ? '✓ Selected Active Model' : '✅ Select This Model');
            selBtn.type = 'button';
            selBtn.setAttribute('data-action', 'select-model');
            selBtn.addEventListener('click', () => {
                selectRecuperatorModel(model.id);
            });
            acts.appendChild(selBtn);

            const placeBtn = createEl('button', 'ctrl-btn wall-riser-tool', '📍 Place on 2D Plan →');
            placeBtn.type = 'button';
            placeBtn.setAttribute('data-action', 'place-model');
            placeBtn.addEventListener('click', () => {
                selectRecuperatorModel(model.id, { silent: true });
                closeRecuperatorsTab();
                setActiveTrade('recuperation', true);
                state.activeFittingType = 'recup_unit';
                state.lastFittingByTrade.recuperation = 'recup_unit';
                setToolMode('elbow');
                renderElbowCatalogMenu();
                showToast(`Ready to place ${model.name} (${model.widthMm}×${model.depthMm}×${model.heightMm} mm) — click any wall on 2D plan!`);
            });
            acts.appendChild(placeBtn);

            if (placedCount > 0) {
                const swapBtn = createEl('button', 'ctrl-btn', `🔄 Swap Placed Unit${placedCount > 1 ? 's' : ''} (${placedCount})`);
                swapBtn.type = 'button';
                swapBtn.setAttribute('data-action', 'swap-placed');
                swapBtn.addEventListener('click', () => {
                    swapAllPlacedHrvToModel(model.id);
                });
                acts.appendChild(swapBtn);
            }
            card.appendChild(acts);
            grid.appendChild(card);
        });

        // Side-by-Side Technical Comparison Table
        const cmpTbl = createEl('table', 'recup-compare-table');
        const thead = document.createElement('thead');
        const hRow = document.createElement('tr');
        hRow.appendChild(createEl('th', '', 'Parameter'));
        RECUPERATOR_MODELS.forEach(m => {
            const th = createEl('th', m.id === state.hrvDeviceModelId ? 'col-active' : '', m.name + (m.id === state.hrvDeviceModelId ? ' ✓' : ''));
            hRow.appendChild(th);
        });
        thead.appendChild(hRow);
        cmpTbl.appendChild(thead);

        const cBody = document.createElement('tbody');
        const rows = [
            ['Cabinet (W × D × H)', m => `${m.widthMm} × ${m.depthMm} × ${m.heightMm} mm (tot ${m.totalHeightMm})`],
            ['Wall Footprint (W × D)', m => `${((m.widthMm * m.depthMm) / 1e6).toFixed(2)} m²`],
            ['Max Airflow', m => `${m.specs.maxAirflowM3h} m³/h`],
            ['Exchanger Type', m => m.exchangerType],
            ['Thermal Efficiency', m => m.specs.thermalEfficiency],
            ['Moisture Recovery', m => m.specs.moistureRecovery],
            ['Duct Spigots', m => m.specs.spigotSummary],
            ['Weight', m => `${m.specs.weightKg} kg`],
            ['Sound Level', m => m.specs.soundDb],
            ['Condensate Drain', m => m.specs.condensateDrain],
            ['Energy Class', m => m.specs.energyClass]
        ];
        rows.forEach(([label, fn]) => {
            const tr = document.createElement('tr');
            const td0 = createEl('td', '', label);
            td0.style.color = '#94a3b8';
            td0.style.fontWeight = '600';
            tr.appendChild(td0);
            RECUPERATOR_MODELS.forEach(m => {
                const td = createEl('td', m.id === state.hrvDeviceModelId ? 'col-active' : '', fn(m));
                td.style.fontFamily = 'JetBrains Mono, monospace';
                td.style.fontSize = '11.5px';
                tr.appendChild(td);
            });
            cBody.appendChild(tr);
        });
        cmpTbl.appendChild(cBody);
        cmpWrap.appendChild(cmpTbl);
    }

    function openRecuperatorsTab() {
        if (state.heatPumpTabOpen) {
            state.heatPumpTabOpen = false;
            const hpViewEl = document.getElementById('heatpump-devices-view');
            if (hpViewEl) hpViewEl.classList.add('trade-hidden');
        }
        if (state.waterSoftenerTabOpen) {
            state.waterSoftenerTabOpen = false;
            const wsViewEl = document.getElementById('watersoftener-devices-view');
            if (wsViewEl) wsViewEl.classList.add('trade-hidden');
        }
        state.recuperatorsTabOpen = true;
        const viewEl = document.getElementById('recup-devices-view');
        const wsEl = document.getElementById('mep-workspace');
        if (viewEl) viewEl.classList.remove('trade-hidden');
        if (wsEl) wsEl.classList.add('trade-hidden');
        document.querySelectorAll('.trade-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-trade') === 'recuperators');
        });
        renderRecuperatorsCatalogView();
        scheduleSaveLocation(true);
    }

    function closeRecuperatorsTab() {
        if (!state.recuperatorsTabOpen) return;
        state.recuperatorsTabOpen = false;
        const viewEl = document.getElementById('recup-devices-view');
        const wsEl = document.getElementById('mep-workspace');
        if (viewEl) viewEl.classList.add('trade-hidden');
        if (wsEl && !state.heatPumpTabOpen && !state.waterSoftenerTabOpen) wsEl.classList.remove('trade-hidden');
        syncTradeUI();
        scheduleSaveLocation(true);
        setTimeout(() => render3D(), 20);
    }

    function countPlacedHeatPumpEquipment() {
        let hpCount = 0;
        let tankCount = 0;
        let bufferCount = 0;
        compiledPipes.forEach(p => {
            (p.fittings || []).forEach(f => {
                if (f.type === 'hp_nibe_s1157') hpCount += 1;
                else if (f.type === 'hp_tank_bast9030') tankCount += 1;
                else if (f.type === 'hp_buffer_ukv100') bufferCount += 1;
            });
        });
        return { hpCount, tankCount, bufferCount };
    }

    function startPlacingHeatPumpEquipment(model, focusBoilerRoom) {
        if (!model) return;
        closeHeatPumpTab();
        if (focusBoilerRoom) {
            const boilerScope = ROOM_SCOPES.find(r => r.id === '0.03_0.06') || ROOM_SCOPES.find(r => r.floor === 'ground');
            if (boilerScope) {
                state.roomScopeId = boilerScope.id;
                const rSel = document.getElementById('room-scope-select');
                if (rSel) rSel.value = boilerScope.id;
                const belowTag = document.getElementById('room-below-tag');
                if (belowTag) belowTag.textContent = boilerScope.belowRooms || '';
                state.cutWallsLow = false;
                const cutEl = document.getElementById('toggle-cut-walls');
                if (cutEl) cutEl.checked = false;
                syncWallRiserPresetsForFloor();
                syncFloorLayerSidebarUI();
                syncView2DSubbarUI();
                fit2DToScope();
                fit3DToScope('iso');
            }
        }
        setActiveTrade('water', true);
        state.activeFittingType = model.fittingType;
        state.lastFittingByTrade.water = model.fittingType;
        state.fittingCategoryFilter = 'equipment';
        state.customZOverride = false;
        setToolMode('elbow');
        syncDefaultRouteZForUnattached();
        renderCatalogFilterBar();
        renderElbowCatalogMenu();
        render2DPlan();
        render3D();
        showToast(`Ready to place ${model.name} (${model.widthMm}×${model.depthMm}×${model.heightMm} mm) — click any wall/floor in 2D plan!`);
    }

    function renderHeatPumpCatalogView() {
        const grid = document.getElementById('heatpump-devices-grid');
        const pairWrap = document.getElementById('heatpump-pairing-container');
        const pill = document.getElementById('heatpump-placed-pill');
        if (!grid || !pairWrap) return;
        grid.replaceChildren();
        pairWrap.replaceChildren();

        const counts = countPlacedHeatPumpEquipment();
        if (pill) {
            pill.textContent = `Placed: ${counts.hpCount} Heat Pump • ${counts.tankCount} DHW Tank • ${counts.bufferCount} Buffer`;
        }

        HEATPUMP_MODELS.forEach(model => {
            const isTank = model.kind === 'storage_tank';
            const isBuffer = model.kind === 'buffer_tank';
            const placedN = isBuffer ? counts.bufferCount : (isTank ? counts.tankCount : counts.hpCount);
            const accentClass = isBuffer ? 'hp-accent-emerald' : (isTank ? 'hp-accent-sky' : 'hp-accent-orange');
            const card = createEl('article', 'recup-device-card ' + accentClass);
            card.setAttribute('data-hp-model-id', model.id);

            // Header
            const top = createEl('div', 'recup-card-top');
            const titleCol = createEl('div');
            const kindLbl = isBuffer ? 'WALL-MOUNTED BUFFER TANK' : (isTank ? 'DHW STORAGE TANK' : 'GROUND-SOURCE HEAT PUMP');
            const subTop = createEl('div', '', `${model.brand.toUpperCase()} • ${kindLbl}`);
            subTop.style.cssText = `font-size: 11px; font-weight: 700; color: ${model.accentHex}; letter-spacing: 0.05em;`;
            titleCol.appendChild(subTop);
            titleCol.appendChild(createEl('div', 'recup-card-title', model.name));
            titleCol.appendChild(createEl('div', 'meta-tag', model.subtitle));
            top.appendChild(titleCol);

            const badgeCol = createEl('div');
            badgeCol.style.cssText = 'display: flex; flex-direction: column; align-items: flex-end; gap: 5px;';
            badgeCol.appendChild(createEl('span', isBuffer ? 'recup-badge active-pill' : (isTank ? 'recup-badge' : 'recup-badge hp-pill'), model.badge || model.model));
            if (placedN > 0) {
                badgeCol.appendChild(createEl('span', 'recup-badge active-pill', `✓ ${placedN} Placed`));
            }
            if (typeof model.url === 'string' && model.url.startsWith('https://')) {
                const lnk = createEl('a', 'mini-btn', '🔗 Official Docs ↗');
                lnk.href = model.url;
                lnk.target = '_blank';
                lnk.rel = 'noopener noreferrer';
                lnk.style.textDecoration = 'none';
                badgeCol.appendChild(lnk);
            }
            top.appendChild(badgeCol);
            card.appendChild(top);

            // True-to-scale Blueprint SVGs (Top Footprint + Front/Side Elevation)
            const bpRow = createEl('div', 'recup-blueprints-row');
            const topBox = createEl('div', 'recup-bp-box');
            topBox.appendChild(createEl('span', 'meta-tag', isBuffer
                ? `TOP VIEW (Ø${model.diameterMm} + ${model.wallOffsetMm} mm WALL GAP)`
                : (isTank
                    ? `TOP VIEW (Ø${model.diameterMm} / INNER Ø${model.innerDiameterMm} mm)`
                    : `TOP VIEW (5× Ø28 • XL1/XL6/XL9/XL7/XL2 • ${model.widthMm}×${model.depthMm} mm)`)));
            topBox.appendChild(buildHeatPumpTopBlueprintSvg(model));
            bpRow.appendChild(topBox);

            const elevBox = createEl('div', 'recup-bp-box');
            elevBox.appendChild(createEl('span', 'meta-tag', isBuffer
                ? `FRONT ELEVATION (WALL-HUNG • E:${model.heightMm} / D:${model.bodyHeightMm} mm)`
                : (isTank
                    ? `SIDE ELEVATION (I/H/E/D/C + SENSORS G/F • H ${model.heightMm} mm)`
                    : `FRONT ELEVATION (H ${model.heightMm} / CEIL ${model.minCeilingMm} mm)`)));
            elevBox.appendChild(buildHeatPumpFrontBlueprintSvg(model));
            bpRow.appendChild(elevBox);
            card.appendChild(bpRow);

            // Key KPI Chips
            const kpis = createEl('div', 'recup-kpi-strip');
            const kpiList = isBuffer
                ? [
                    ['Outer Ø × H', `Ø${model.diameterMm}×${model.heightMm}`],
                    ['Net Volume', '98 L (100 L)'],
                    ['Mounting', 'Wall-Hung'],
                    ['Weight / Bar', '31 kg • 6 bar']
                ]
                : (isTank
                    ? [
                        ['Outer Ø × H', `Ø${model.diameterMm}×${model.heightMm}`],
                        ['Net Storage', '265 L (300 L)'],
                        ['HP Coil Area', '3.85 m² (1×)'],
                        ['Weight', '165 kg']
                    ]
                    : [
                        ['W × D × H', `${model.widthMm}×${model.depthMm}×${model.heightMm}`],
                        ['Output / R290', '2–13 kW • 0.54 kg'],
                        ['SCOP 35°/55°', '5.45 / 4.21 (A+++)'],
                        ['Weight', '179 kg']
                    ]);
            kpiList.forEach(([k, v]) => {
                const cell = createEl('div', 'recup-kpi');
                cell.appendChild(createEl('span', 'recup-kpi-lbl', k));
                cell.appendChild(createEl('span', 'recup-kpi-val', v));
                kpis.appendChild(cell);
            });
            card.appendChild(kpis);

            // Full Technical Spec Table
            const tbl = createEl('table', 'recup-spec-table');
            const tb = document.createElement('tbody');
            const specRows = isBuffer
                ? [
                    ['Dimensions (A × E)', model.specs.dimensions],
                    ['Mounting Type', model.specs.mounting],
                    ['Volume / Code', model.specs.capacity],
                    ['Vessel & Casing', model.specs.vesselType],
                    ['Operating Limits', model.specs.workingLimits],
                    ['Standing Loss / Class', model.specs.standingLoss],
                    ['Weight (Empty / Full)', model.specs.weightKg],
                    ['Sensor Pocket', model.specs.sensorPocket],
                    ['4× G 1" Connections', model.specs.connections]
                ]
                : (isTank
                    ? [
                        ['Dimensions (Ø × H)', model.specs.dimensions],
                        ['Storage Capacity', model.specs.capacity],
                        ['Heat-Pump Coil', model.specs.coils],
                        ['Operating Limits', model.specs.workingLimits],
                        ['Corrosion Protection', model.specs.protection],
                        ['Thermal Insulation', model.specs.insulation],
                        ['Standing Loss / Class', model.specs.standingLoss],
                        ['Net Empty Weight', model.specs.weightKg],
                        ['Inspection / Heater', model.specs.manhole],
                        ['Thermometer & Sensors', `${model.specs.thermometer} • ${model.specs.sensorPockets}`],
                        ['Rear Hydraulic Ports (5×)', model.specs.connections]
                    ]
                    : [
                        ['Dimensions (W × D × H)', model.specs.dimensions],
                        ['Heat Pump Type', model.specs.type],
                        ['Heating Output', model.specs.heatingOutput],
                        ['Refrigerant', model.specs.refrigerant],
                        ['Max Flow Temp', model.specs.maxFlowTemp],
                        ['External DHW Tank', model.specs.dhwPairing],
                        ['Seasonal SCOP', model.specs.scop],
                        ['Energy Class', model.specs.energyClass],
                        ['Sound Power (LWA)', model.specs.soundPower],
                        ['Weight / Supply', `${model.specs.weightKg} • ${model.specs.powerSupply}`],
                        ['Top Pipe Ports (5× Ø28)', model.specs.connections],
                        ['Smart Control', model.specs.control]
                    ]);
            specRows.forEach(([k, v]) => {
                const tr = document.createElement('tr');
                tr.appendChild(createEl('td', '', k));
                tr.appendChild(createEl('td', '', v));
                tb.appendChild(tr);
            });
            tbl.appendChild(tb);
            card.appendChild(tbl);

            // Placement Action Buttons
            const acts = createEl('div', 'recup-card-actions');
            const placeBtn = createEl('button', 'ctrl-btn active', isBuffer ? `📍 Mount ${model.shortName} on Wall →` : `📍 Place ${model.shortName} on 2D Plan →`);
            placeBtn.type = 'button';
            placeBtn.setAttribute('data-action', 'place-hp-model');
            placeBtn.addEventListener('click', () => startPlacingHeatPumpEquipment(model, false));
            acts.appendChild(placeBtn);

            const boilerBtn = createEl('button', 'ctrl-btn wall-riser-tool', isBuffer ? '🎯 Focus 0.03 Kotłownia & Wall-Mount →' : '🎯 Focus 0.03 Kotłownia & Place →');
            boilerBtn.type = 'button';
            boilerBtn.setAttribute('data-action', 'place-hp-kotlownia');
            boilerBtn.addEventListener('click', () => startPlacingHeatPumpEquipment(model, true));
            acts.appendChild(boilerBtn);

            card.appendChild(acts);
            grid.appendChild(card);
        });

        // Boiler Room Footprint & Hydraulic Pairing Summary Table
        const pTbl = createEl('table', 'recup-compare-table');
        const thead = document.createElement('thead');
        const hRow = document.createElement('tr');
        ['Parameter', 'NIBE S1157-13 (13 kW HP)', 'BA-ST 9030-1FEDC (300 L DHW)', 'NIBE UKV 100 (100 L Buffer)'].forEach(txt => {
            hRow.appendChild(createEl('th', '', txt));
        });
        thead.appendChild(hRow);
        pTbl.appendChild(thead);

        const pBody = document.createElement('tbody');
        [
            ['Mounting & Footprint', 'Floor • 600 × 620 mm (0.37 m²)', 'Floor • Ø 673 mm / A: 780 mm (0.45 m²)', 'Wall-Mounted • Ø 450 × 475 mm (0 m² floor!)'],
            ['Height & Elevation', '1,500 mm (min ceiling 1,670 mm)', '1,655 mm (1,634 + 21 mm feet)', '1,012 mm (default wall center Z = +1.75 m)'],
            ['Snap-Connect Ports', '5× Ø28 top: XL1/XL2, XL9 (DHW), XL6/XL7', '5 rear ports I/H/E/D/C + 2 sensors G/F', '4× G 1": XL8/XL1 (Top) & XL9/XL2 (Bottom)'],
            ['Kotłownia Piping Role', 'Primary brine/water heat generator', 'DHW storage: S1157 XL9 → Port D (1205)', 'Heating buffer: S1157 XL1 → XL8 • XL9 → XL2']
        ].forEach(cols => {
            const tr = document.createElement('tr');
            cols.forEach((txt, idx) => {
                const td = createEl('td', '', txt);
                if (idx === 0) {
                    td.style.color = '#94a3b8';
                    td.style.fontWeight = '600';
                } else {
                    td.style.fontFamily = 'JetBrains Mono, monospace';
                    td.style.fontSize = '11.5px';
                }
                tr.appendChild(td);
            });
            pBody.appendChild(tr);
        });
        pTbl.appendChild(pBody);
        pairWrap.appendChild(pTbl);
    }

    function openHeatPumpTab() {
        if (state.recuperatorsTabOpen) {
            state.recuperatorsTabOpen = false;
            const recViewEl = document.getElementById('recup-devices-view');
            if (recViewEl) recViewEl.classList.add('trade-hidden');
        }
        if (state.waterSoftenerTabOpen) {
            state.waterSoftenerTabOpen = false;
            const wsViewEl = document.getElementById('watersoftener-devices-view');
            if (wsViewEl) wsViewEl.classList.add('trade-hidden');
        }
        state.heatPumpTabOpen = true;
        const viewEl = document.getElementById('heatpump-devices-view');
        const wsEl = document.getElementById('mep-workspace');
        if (viewEl) viewEl.classList.remove('trade-hidden');
        if (wsEl) wsEl.classList.add('trade-hidden');
        document.querySelectorAll('.trade-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-trade') === 'heatpump');
        });
        renderHeatPumpCatalogView();
        scheduleSaveLocation(true);
    }

    function closeHeatPumpTab() {
        if (!state.heatPumpTabOpen) return;
        state.heatPumpTabOpen = false;
        const viewEl = document.getElementById('heatpump-devices-view');
        const wsEl = document.getElementById('mep-workspace');
        if (viewEl) viewEl.classList.add('trade-hidden');
        if (wsEl && !state.recuperatorsTabOpen && !state.waterSoftenerTabOpen) wsEl.classList.remove('trade-hidden');
        syncTradeUI();
        scheduleSaveLocation(true);
        setTimeout(() => render3D(), 20);
    }

    function countPlacedWaterSofteners() {
        let count = 0;
        compiledPipes.forEach(p => {
            (p.fittings || []).forEach(f => {
                if (f.type === 'ws_ecowater_400_boost') count += 1;
            });
        });
        return count;
    }

    function startPlacingWaterSoftener(model, focusBoilerRoom) {
        if (!model) return;
        closeWaterSofteningTab();
        if (focusBoilerRoom) {
            const boilerScope = ROOM_SCOPES.find(r => r.id === '0.03_0.06') || ROOM_SCOPES.find(r => r.floor === 'ground');
            if (boilerScope) {
                state.roomScopeId = boilerScope.id;
                const rSel = document.getElementById('room-scope-select');
                if (rSel) rSel.value = boilerScope.id;
                const belowTag = document.getElementById('room-below-tag');
                if (belowTag) belowTag.textContent = boilerScope.belowRooms || '';
                state.cutWallsLow = false;
                const cutEl = document.getElementById('toggle-cut-walls');
                if (cutEl) cutEl.checked = false;
                syncWallRiserPresetsForFloor();
                syncFloorLayerSidebarUI();
                syncView2DSubbarUI();
                fit2DToScope();
                fit3DToScope('iso');
            }
        }
        setActiveTrade('water', true);
        state.activeFittingType = model.fittingType;
        state.lastFittingByTrade.water = model.fittingType;
        state.fittingCategoryFilter = 'equipment';
        state.customZOverride = false;
        setToolMode('elbow');
        syncDefaultRouteZForUnattached();
        renderCatalogFilterBar();
        renderElbowCatalogMenu();
        render2DPlan();
        render3D();
        showToast(`Ready to place ${model.name} (${model.widthMm}×${model.depthMm}×${model.heightMm} mm) — click any wall/floor in 2D plan!`);
    }

    function renderWaterSofteningCatalogView() {
        const grid = document.getElementById('watersoftener-devices-grid');
        const guideWrap = document.getElementById('watersoftener-guide-container');
        const pill = document.getElementById('watersoftener-placed-pill');
        if (!grid || !guideWrap) return;
        grid.replaceChildren();
        guideWrap.replaceChildren();

        const placedTotal = countPlacedWaterSofteners();
        if (pill) {
            pill.textContent = `Placed: ${placedTotal} Water Softener${placedTotal === 1 ? '' : 's'}`;
        }

        WATERSOFTENER_MODELS.forEach(model => {
            const card = createEl('article', 'recup-device-card ws-accent-cyan');
            card.setAttribute('data-ws-model-id', model.id);

            const top = createEl('div', 'recup-card-top');
            const titleCol = createEl('div');
            const subTop = createEl('div', '', `${model.brand.toUpperCase()} • COMPACT WATER SOFTENER`);
            subTop.style.cssText = `font-size: 11px; font-weight: 700; color: ${model.accentHex}; letter-spacing: 0.05em;`;
            titleCol.appendChild(subTop);
            titleCol.appendChild(createEl('div', 'recup-card-title', model.name));
            titleCol.appendChild(createEl('div', 'meta-tag', model.subtitle));
            top.appendChild(titleCol);

            const badgeCol = createEl('div');
            badgeCol.style.cssText = 'display: flex; flex-direction: column; align-items: flex-end; gap: 5px;';
            badgeCol.appendChild(createEl('span', 'recup-badge', model.badge || model.model));
            if (placedTotal > 0) {
                badgeCol.appendChild(createEl('span', 'recup-badge active-pill', `✓ ${placedTotal} Placed`));
            }
            if (typeof model.url === 'string' && model.url.startsWith('https://')) {
                const lnk = createEl('a', 'mini-btn', '🔗 Official Docs ↗');
                lnk.href = model.url;
                lnk.target = '_blank';
                lnk.rel = 'noopener noreferrer';
                lnk.style.textDecoration = 'none';
                badgeCol.appendChild(lnk);
            }
            top.appendChild(badgeCol);
            card.appendChild(top);

            // True-to-scale Blueprint SVGs (Top Footprint + Side Elevation)
            const bpRow = createEl('div', 'recup-blueprints-row');
            const topBox = createEl('div', 'recup-bp-box');
            topBox.appendChild(createEl('span', 'meta-tag', `TOP VIEW (${model.widthMm}×${model.depthMm} mm + ${model.bypassDepthMm} mm 1" SDV BYPASS)`));
            topBox.appendChild(buildWaterSoftenerTopBlueprintSvg(model));
            bpRow.appendChild(topBox);

            const sideBox = createEl('div', 'recup-bp-box');
            sideBox.appendChild(createEl('span', 'meta-tag', `SIDE ELEVATION (H ${model.heightMm} / SALT ${model.saltTankHeightMm} / PORTS ${model.connectionHeightMm} mm)`));
            sideBox.appendChild(buildWaterSoftenerSideBlueprintSvg(model));
            bpRow.appendChild(sideBox);
            card.appendChild(bpRow);

            // Key KPI Chips
            const kpis = createEl('div', 'recup-kpi-strip');
            [
                ['W × D × H', `${model.widthMm}×${model.depthMm}×${model.heightMm}`],
                ['Resin / Cap.', '17.6 L • 82 m³°dH'],
                ['Flow Rate', '1.8 / 2.6 m³/h'],
                ['Salt Tank', '110 kg • 38 kg dry']
            ].forEach(([k, v]) => {
                const cell = createEl('div', 'recup-kpi');
                cell.appendChild(createEl('span', 'recup-kpi-lbl', k));
                cell.appendChild(createEl('span', 'recup-kpi-val', v));
                kpis.appendChild(cell);
            });
            card.appendChild(kpis);

            // Full Technical Spec Table
            const tbl = createEl('table', 'recup-spec-table');
            const tb = document.createElement('tbody');
            [
                ['Dimensions (W×D×H)', model.specs.dimensions],
                ['Mounting & Floor Z', model.specs.mounting],
                ['Ion-Exchange Resin', model.specs.resinVolume],
                ['Capacity / Household', model.specs.exchangeCapacity],
                ['Flow & Pressure', model.specs.flowRate],
                ['Salt & Regeneration', model.specs.saltTank],
                ['Smart Features', model.specs.smartFeatures],
                ['Weight & Power', model.specs.weightPower],
                ['Hydraulic Ports', model.specs.connections]
            ].forEach(([k, v]) => {
                const tr = document.createElement('tr');
                tr.appendChild(createEl('td', '', k));
                tr.appendChild(createEl('td', '', v));
                tb.appendChild(tr);
            });
            tbl.appendChild(tb);
            card.appendChild(tbl);

            // Action Buttons (Place on current floor OR Jump straight into 0.03 Kotłownia)
            const actRow = createEl('div', 'recup-card-actions');
            const placeBtn = createEl('button', 'ctrl-btn primary', `💧 Place ${model.shortName} in Current View`);
            placeBtn.type = 'button';
            placeBtn.setAttribute('data-action', 'place-ws-model');
            placeBtn.addEventListener('click', () => startPlacingWaterSoftener(model, false));
            actRow.appendChild(placeBtn);

            const boilerBtn = createEl('button', 'ctrl-btn blue', '🏠 Focus 0.03 Kotłownia & Place');
            boilerBtn.type = 'button';
            boilerBtn.setAttribute('data-action', 'place-ws-kotlownia');
            boilerBtn.addEventListener('click', () => startPlacingWaterSoftener(model, true));
            actRow.appendChild(boilerBtn);
            card.appendChild(actRow);
            grid.appendChild(card);
        });

        // Utility Room Hookup Guide Table
        const gTbl = createEl('table', 'recup-compare-table');
        const gHead = document.createElement('thead');
        const gHr = document.createElement('tr');
        ['Connection / Requirement', 'Port / Elevation', 'Recommended Pipe & Installation Notes'].forEach(txt => {
            gHr.appendChild(createEl('th', '', txt));
        });
        gHead.appendChild(gHr);
        gTbl.appendChild(gHead);
        const gBody = document.createElement('tbody');
        [
            ['🔵 Raw Hard Water Main (IN)', 'IN • 1" (DN 25) @ Z = 970 mm', 'Install mechanical sediment pre-filter + shutoff valve upstream of IN; rear 1" SDV bypass allows servicing without shutting off house water'],
            ['🩵 Softened House Water (OUT)', 'OUT • 1" (DN 25) @ Z = 970 mm', '95 mm center-to-center from IN • Feeds house cold-water manifold & DHW tank (BA-ST 9030); tee off garden tap upstream of softener'],
            ['🟠 Regeneration Brine Drain', 'DRAIN • 1/2" @ Z = 935 mm', 'Route flexible drain line to DN 50 utility sewage trap via mandatory air-gap siphon (prevents back-siphonage)'],
            ['🟡 Gravity Safety Overflow', 'OVFL • 1/2" @ Z = 660 mm', 'Gravity-fed emergency brine overflow — MUST slope continuously down to floor drain / low siphon (never elevate above 660 mm!)'],
            ['⚡ Power & Floor Load', 'Z = 0 mm (Flooring)', '230 V AC socket (28 V AC adapter) • Keep ≥355 mm clear width + ≥610 mm depth + top lid swing clearance (~1,500 mm) for pouring 25 kg salt bags']
        ].forEach(rowVals => {
            const tr = document.createElement('tr');
            rowVals.forEach((v, idx) => {
                const td = createEl('td', '', v);
                if (idx === 0) {
                    td.style.color = '#67e8f9';
                    td.style.fontWeight = '700';
                } else if (idx === 1) {
                    td.style.fontFamily = 'JetBrains Mono, monospace';
                    td.style.fontSize = '11.5px';
                }
                tr.appendChild(td);
            });
            gBody.appendChild(tr);
        });
        gTbl.appendChild(gBody);
        guideWrap.appendChild(gTbl);
    }

    function openWaterSofteningTab() {
        if (state.recuperatorsTabOpen) {
            state.recuperatorsTabOpen = false;
            const recViewEl = document.getElementById('recup-devices-view');
            if (recViewEl) recViewEl.classList.add('trade-hidden');
        }
        if (state.heatPumpTabOpen) {
            state.heatPumpTabOpen = false;
            const hpViewEl = document.getElementById('heatpump-devices-view');
            if (hpViewEl) hpViewEl.classList.add('trade-hidden');
        }
        state.waterSoftenerTabOpen = true;
        const viewEl = document.getElementById('watersoftener-devices-view');
        const wsEl = document.getElementById('mep-workspace');
        if (viewEl) viewEl.classList.remove('trade-hidden');
        if (wsEl) wsEl.classList.add('trade-hidden');
        document.querySelectorAll('.trade-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-trade') === 'watersoftening');
        });
        renderWaterSofteningCatalogView();
        scheduleSaveLocation(true);
    }

    function closeWaterSofteningTab() {
        if (!state.waterSoftenerTabOpen) return;
        state.waterSoftenerTabOpen = false;
        const viewEl = document.getElementById('watersoftener-devices-view');
        const wsEl = document.getElementById('mep-workspace');
        if (viewEl) viewEl.classList.add('trade-hidden');
        if (wsEl && !state.recuperatorsTabOpen && !state.heatPumpTabOpen) wsEl.classList.remove('trade-hidden');
        syncTradeUI();
        scheduleSaveLocation(true);
        setTimeout(() => render3D(), 20);
    }

    function syncTradeUI() {
        const tr = state.activeTrade;
        document.querySelectorAll('.trade-tab-btn').forEach(btn => {
            const dTr = btn.getAttribute('data-trade');
            const isActive = state.recuperatorsTabOpen
                ? (dTr === 'recuperators')
                : (state.heatPumpTabOpen
                    ? (dTr === 'heatpump')
                    : (state.waterSoftenerTabOpen ? (dTr === 'watersoftening') : (dTr === tr)));
            btn.classList.toggle('active', isActive);
        });
        const heading = document.getElementById('trade-panel-heading');
        if (heading) {
            heading.textContent = tr === 'recuperation'
                ? '2. Recuperation (MVHR) Tools'
                : (tr === 'water' ? '2. Domestic Water Tools' : '2. Sewage (PVC-U) Tools');
        }
        const catHeading = document.getElementById('catalog-section-heading');
        if (catHeading) {
            catHeading.textContent = tr === 'recuperation'
                ? '3. HRV Unit, Manifolds & Duct Bends'
                : '3. Hydraulic Elbows & Fittings';
        }
        const elbowBtn = document.getElementById('tool-elbow-btn');
        if (elbowBtn) {
            elbowBtn.textContent = tr === 'recuperation' ? '🌀 Equip/Fit' : '↪️ Elbows';
        }

        // Contextually show ONLY relevant trade controls!
        const waterSys = document.getElementById('water-system-block');
        const waterLagBox = document.getElementById('water-lagging-block');
        const triBtn = document.getElementById('tool-triple-drop-btn');
        const valveQuickBtn = document.getElementById('tool-shutoff-valve-btn');
        const triBox = document.getElementById('triple-drop-config-box');
        const recupSys = document.getElementById('recup-system-block');
        const pipeDnBlock = document.getElementById('pipe-diameter-block');
        const slopeField = document.getElementById('route-slope-field');
        const slopeDirBlock = document.getElementById('slope-dir-block');
        const jBtn = document.getElementById('z-preset-jastrych');

        ductBuilder.refresh();
        if (waterSys) waterSys.classList.toggle('trade-hidden', tr !== 'water');
        if (waterLagBox) waterLagBox.classList.toggle('trade-hidden', tr !== 'water');
        if (triBtn) triBtn.classList.toggle('trade-hidden', tr !== 'water');
        if (valveQuickBtn) {
            valveQuickBtn.classList.toggle('trade-hidden', tr !== 'water');
            valveQuickBtn.classList.toggle('active', state.toolMode === 'elbow' && state.activeFittingType === 'water_shutoff_valve');
        }
        if (triBox) triBox.classList.toggle('trade-hidden', tr !== 'water');
        if (recupSys) recupSys.classList.toggle('trade-hidden', tr !== 'recuperation');
        if (pipeDnBlock) pipeDnBlock.classList.toggle('trade-hidden', tr === 'recuperation');
        if (slopeField) slopeField.classList.toggle('trade-hidden', tr !== 'sewage');
        if (slopeDirBlock) slopeDirBlock.classList.toggle('trade-hidden', tr !== 'sewage');
        if (jBtn) jBtn.classList.toggle('trade-hidden', tr === 'recuperation');

        if (tr === 'recuperation') {
            renderDuctPresetButtons();
        } else {
            syncDiameterButtons();
        }
        renderCatalogFilterBar();
        renderElbowCatalogMenu();
        syncVisibilityPills();
    }

    function syncVisibilityPills() {
        ['sewage', 'water', 'recuperation'].forEach(tr => {
            const pill = document.getElementById(`vis-trade-${tr}`);
            if (pill) {
                const on = state.visibleTrades[tr] !== false;
                pill.classList.toggle('on', on);
                pill.style.opacity = on ? '1' : '0.45';
            }
        });
        const gPill = document.getElementById('vis-ghost-inactive');
        if (gPill) {
            gPill.classList.toggle('ghost-on', !!state.ghostInactiveTrades);
        }
    }

    function setActiveTrade(tradeId, silent) {
        if (tradeId === 'recuperators') {
            openRecuperatorsTab();
            return;
        }
        if (tradeId === 'heatpump') {
            openHeatPumpTab();
            return;
        }
        if (tradeId === 'watersoftening') {
            openWaterSofteningTab();
            return;
        }
        if (!['sewage', 'water', 'recuperation'].includes(tradeId)) return;
        closeRecuperatorsTab();
        closeHeatPumpTab();
        closeWaterSofteningTab();
        state.activeTrade = tradeId;
        state.visibleTrades[tradeId] = true; // Auto-ensure active trade is visible
        state.activeChain = null;
        state.lastPlacedFitting = null;
        if (tradeId !== 'water' && state.toolMode === 'triple_drop') {
            state.toolMode = 'route';
        }
        const targetSys = state.lastSystemByTrade[tradeId]
            || (tradeId === 'recuperation' ? 'recup_supply' : (tradeId === 'water' ? 'cold_water' : 'sewage'));
        state.activeFittingType = state.lastFittingByTrade[tradeId]
            || (tradeId === 'recuperation' ? 'recup_unit' : (tradeId === 'water' ? 'elbow_90' : 'elbow_88_floor'));
        state.fittingCategoryFilter = 'all';
        state.customZOverride = false;
        setActiveSystem(targetSys);
        syncWallRiserPresetsForFloor();
        syncFloorLayerSidebarUI();
        syncTradeUI();
        syncView2DSubbarUI();
        renderAll();
        scheduleSaveLocation(true);
        if (!silent) {
            const names = { sewage: '🟠 Sewage (Kanalizacja)', water: '💧 Domestic Water (ZW/CWU)', recuperation: '🌀 Recuperation (MVHR Rekuperacja)' };
            showToast(`Active Trade: ${names[tradeId]}`);
        }
    }

    function setActiveSystem(sysId, preferredDn) {
        const sp = PipeStore.getSystemSpec(sysId);
        state.activeSystem = sp.id;
        const tr = PipeStore.getTradeForSystem(sp.id);
        state.lastSystemByTrade[tr] = sp.id;
        const dns = sp.diameters || [50, 75, 110, 160];
        const isValidCustomWater = (dnVal) => sp.isWater && Number.isFinite(dnVal) && dnVal >= 10 && dnVal <= 110;
        state.activeDiameterMm = (preferredDn && (dns.includes(preferredDn) || isValidCustomWater(preferredDn)))
            ? preferredDn
            : ((dns.includes(state.activeDiameterMm) || isValidCustomWater(state.activeDiameterMm))
                ? state.activeDiameterMm
                : sp.defaultDiameterMm);
        state.routeSlopePct = sp.defaultSlopePct;
        const slopeEl = document.getElementById('route-slope-select');
        if (slopeEl) slopeEl.value = String(state.routeSlopePct);

        if (sp.isRecuperation) {
            // Auto-enable thermal/acoustic insulation for outdoor ODA intake & EHA exhaust (installer can override anytime)
            if (sp.id === 'recup_intake' || sp.id === 'recup_exhaust') {
                state.activeInsulated = true;
                state.activeDuctGroup = 'spiro';
                state.activeProfile = 'round';
                state.activeDuctType = 'spiro';
                if (state.activeDiameterMm < 125) state.activeDiameterMm = 200;
                state.activeDuctPresetId = `spiro_${state.activeDiameterMm}`;
            } else if (state.activeProfile === 'round') {
                state.activeDuctGroup = state.activeDiameterMm <= 90 ? 'peflex' : 'spiro';
                state.activeDuctType = state.activeDuctGroup;
                state.activeDuctPresetId = `${state.activeDuctGroup}_${state.activeDiameterMm}`;
            }
            const isoCb = document.getElementById('toggle-duct-insulated');
            if (isoCb) isoCb.checked = !!state.activeInsulated;
        }

        const sysTag = document.getElementById('active-system-tag');
        if (sysTag) sysTag.textContent = `${sp.icon} ${sp.code}`;

        if (!state.activeChain && !state.customZOverride) {
            syncDefaultRouteZForUnattached();
        }

        document.querySelectorAll('#water-system-btn-group .ctrl-btn, #recup-system-btn-group .ctrl-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-sys') === state.activeSystem);
        });
        state.fittingSecondaryDn = PipeStore.getDefaultSecondaryDn(state.activeDiameterMm, state.activeSystem, state.activeFittingType);
        if (sp.isRecuperation) {
            renderDuctPresetButtons();
        } else {
            syncDiameterButtons();
        }
        renderElbowCatalogMenu();
        render2DPlan();
    }

    function setSlopeDirection(dir) {
        state.routeSlopeDir = (dir === 'up') ? 'up' : 'down';
        const dBtn = document.getElementById('slope-dir-down-btn');
        const uBtn = document.getElementById('slope-dir-up-btn');
        if (dBtn) dBtn.classList.toggle('active', state.routeSlopeDir === 'down');
        if (uBtn) uBtn.classList.toggle('active', state.routeSlopeDir === 'up');
        if (state.activeSystem === 'sewage' && !state.activeChain && !state.customZOverride) {
            syncDefaultRouteZForUnattached();
            syncView2DSubbarUI();
        }
        if (state.hoverWorld2D && state.toolMode === 'route') {
            state.snappedPreview2D = computeSnappedTarget2D(state.hoverWorld2D[0], state.hoverWorld2D[1]);
        }
        render2DPlan();
        if (state.activeChain) render3D();
    }

    function setGridSnapMm(mm) {
        state.gridSnapMm = Math.max(1, Number(mm) || 1);
        document.querySelectorAll('#grid-snap-group .grid-snap-btn').forEach(btn => {
            btn.classList.toggle('active', Number(btn.getAttribute('data-grid')) === state.gridSnapMm);
        });
    }

    function rotateActiveElbow(deltaDeg) {
        state.fittingYawDeg = ((state.fittingYawDeg + deltaDeg) % 360 + 360) % 360;
        syncElbowOrientationUI();
        if (state.hoverWorld2D && state.toolMode === 'elbow') {
            state.elbowPreview = computeElbowPreviewAt(state.hoverWorld2D[0], state.hoverWorld2D[1]);
        }
        render2DPlan();
        render3D();
    }

    function flipActiveElbow() {
        state.fittingFlip = !state.fittingFlip;
        syncElbowOrientationUI();
        if (state.hoverWorld2D && state.toolMode === 'elbow') {
            state.elbowPreview = computeElbowPreviewAt(state.hoverWorld2D[0], state.hoverWorld2D[1]);
        }
        render2DPlan();
        render3D();
    }

    function cycleElbowAttachPort() {
        state.fittingAttachPortOffset = (state.fittingAttachPortOffset + 1) % 4;
        if (state.hoverWorld2D && state.toolMode === 'elbow') {
            state.elbowPreview = computeElbowPreviewAt(state.hoverWorld2D[0], state.hoverWorld2D[1]);
            render2DPlan();
            render3D();
            if (state.elbowPreview && state.elbowPreview.attachedPortId) {
                showToast(`Switched mating port to: ${state.elbowPreview.attachedPortId}`);
                return;
            }
        }
        showToast('Switched elbow attachment port (hover a pipe end or elbow port)');
    }

    function toggleTripleSlotAxis() {
        state.tripleSlotAxis = (state.tripleSlotAxis === 'y') ? 'x' : 'y';
        const btn = document.getElementById('btn-rotate-slot');
        if (btn) btn.textContent = state.tripleSlotAxis === 'y' ? '↻ ↕ N–S (T)' : '↻ ↔ E–W (T)';
        render2DPlan();
    }

    function syncWallRiserPresetsForFloor() {
        const sc = getActiveScope();
        const isGround = (sc && sc.floor === 'ground');
        if (state.activeSystem === 'sewage') {
            const fl = isGround ? 'ground' : (sc && sc.floor === 'basement' ? 'basement' : 'first');
            state.wallRiserZ1 = PipeStore.getDefaultSewageHorizontalZ(fl, state.activeDiameterMm, 'up');
            state.wallRiserZ2 = isGround ? PipeStore.LOWER_SCREED_Z_TOP : PipeStore.SCREED_Z_TOP;
        } else {
            state.wallRiserZ1 = isGround ? -210 : 3200;
            state.wallRiserZ2 = isGround ? 2820 : 6080;
        }
        const z1El = document.getElementById('wall-riser-z1');
        const z2El = document.getElementById('wall-riser-z2');
        if (z1El) z1El.value = String(state.wallRiserZ1);
        if (z2El) z2El.value = String(state.wallRiserZ2);
    }

    function setToolMode(mode) {
        const prevMode = state.toolMode;
        state.toolMode = mode;
        if (mode !== 'route') state.activeChain = null;
        if (mode !== 'elbow') state.elbowPreview = null;
        if (mode !== 'wall_riser') state.wallRiserPreview = null;
        if (state.activeSystem === 'sewage' && !state.activeChain && prevMode !== mode && (mode === 'route' || mode === 'elbow')) {
            state.customZOverride = false;
            syncDefaultRouteZForUnattached();
            syncView2DSubbarUI();
        }
        document.getElementById('tool-route-btn').classList.toggle('active', mode === 'route');
        document.getElementById('tool-elbow-btn').classList.toggle('active', mode === 'elbow');
        document.getElementById('tool-wall-riser-btn').classList.toggle('active', mode === 'wall_riser');
        document.getElementById('tool-penetrate-btn').classList.toggle('active', mode === 'penetrate');
        document.getElementById('tool-triple-drop-btn').classList.toggle('active', mode === 'triple_drop');
        const valveQuickBtn = document.getElementById('tool-shutoff-valve-btn');
        if (valveQuickBtn) {
            valveQuickBtn.classList.toggle('active', mode === 'elbow' && state.activeFittingType === 'water_shutoff_valve');
        }
        document.getElementById('tool-select-btn').classList.toggle('active', mode === 'select');
        document.getElementById('tool-measure-btn').classList.toggle('active', mode === 'measure');
        const wrBox = document.getElementById('wall-riser-config-box');
        if (wrBox) wrBox.classList.toggle('trade-hidden', mode !== 'wall_riser');
        const hint = document.getElementById('tool-hint-text');
        if (mode === 'route') {
            hint.textContent = 'Route on floor, walls, or ceiling! Click to chain runs (🧲 Walls hugs wall faces; hold Alt for free no-snap; V for Wall Riser; Esc for Select).';
        } else if (mode === 'wall_riser') {
            hint.textContent = 'Click along any wall (or pipe/manifold port) to run a vertical riser from Z1 → Z2! Works for Recuperation, Water, and Sewage.';
        } else if (mode === 'elbow') {
            hint.textContent = state.activeFittingType === 'water_shutoff_valve'
                ? '🔒 Shut-Off Valve active — hover & click directly onto ANY existing horizontal or vertical water pipe to place inline (auto-matches Ø & system; F flips lever, T rotates).'
                : (state.activeTrade === 'recuperation'
                    ? 'Pick HRV Wall Unit, 1→N Manifold, Silencer, Diffuser or Bend below & click 2D plan! Wall equipment auto-snaps flush to walls (T: rotate, F: flip L/R).'
                    : 'Pick any hydraulic elbow or shut-off valve below & click 2D plan to place. Hover pipes to auto-align; T rotates (+45°), Shift+T (+15°), F flips, Q switches port.');
        } else if (mode === 'penetrate') {
            hint.textContent = 'Click any spot on the First Floor 2D plan to punch a single vertical drop through the 20 cm concrete slab (live wall distances shown from center).';
        } else if (mode === 'triple_drop') {
            hint.textContent = 'Click on the First Floor 2D plan to place a 3-Pipe Water Drop (Cold Blue + Hot Red + Recirc Violet) inside one rectangular concrete slot. Press T to rotate 90°.';
        } else if (mode === 'measure') {
            hint.textContent = 'Click any two points on the 2D plan to measure distance. Hovering any pipe/duct snaps to exact center; walls snap perpendicularly (90°).';
        } else {
            hint.textContent = 'Click any pipe, duct, HRV unit, manifold or elbow to inspect/edit, or drag freely on the 2D plan.';
        }
        render2DPlan();
        render3D();
    }

    function clearMeasurement() {
        state.measure.pt1 = null;
        state.measure.pt2 = null;
        state.measure.hoverPt = null;
        render2DPlan();
    }

    function setLayoutMode(mode) {
        state.layoutMode = mode;
        const stage = document.getElementById('center-stage');
        stage.className = 'center-stage' + (mode === '2d' ? ' mode-2d' : (mode === '3d' ? ' mode-3d' : ''));
        document.getElementById('mode-split-btn').classList.toggle('active', mode === 'split');
        document.getElementById('mode-2d-btn').classList.toggle('active', mode === '2d');
        document.getElementById('mode-3d-btn').classList.toggle('active', mode === '3d');
        scheduleSaveLocation(true);
        setTimeout(() => render3D(), 30);
    }

    // Layout buttons
    document.getElementById('mode-split-btn').addEventListener('click', () => setLayoutMode('split'));
    document.getElementById('mode-2d-btn').addEventListener('click', () => setLayoutMode('2d'));
    document.getElementById('mode-3d-btn').addEventListener('click', () => setLayoutMode('3d'));

    // Top Multi-Trade Switcher & Layer Visibility Controls
    document.querySelectorAll('.trade-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const tr = btn.getAttribute('data-trade');
            if (tr) setActiveTrade(tr);
        });
    });
    document.querySelectorAll('[data-vis-trade]').forEach(btn => {
        btn.addEventListener('click', () => {
            const tr = btn.getAttribute('data-vis-trade');
            if (!tr) return;
            state.visibleTrades[tr] = (state.visibleTrades[tr] === false);
            syncVisibilityPills();
            render2DPlan();
            render3D();
            scheduleSaveLocation(true);
        });
    });
    document.getElementById('vis-ghost-inactive').addEventListener('click', () => {
        state.ghostInactiveTrades = !state.ghostInactiveTrades;
        syncVisibilityPills();
        render2DPlan();
        render3D();
        scheduleSaveLocation(true);
        showToast(state.ghostInactiveTrades ? 'Inactive trades ghosted for clean focus & clash check' : 'All visible trades at full opacity');
    });
    document.getElementById('btn-list-filter-toggle').addEventListener('click', () => {
        state.listOnlyActiveTrade = !state.listOnlyActiveTrade;
        const btn = document.getElementById('btn-list-filter-toggle');
        if (btn) btn.textContent = state.listOnlyActiveTrade ? `Only ${state.activeTrade}` : 'All Trades';
        renderInspector();
        scheduleSaveLocation(true);
    });

    // Room selector & toggles
    document.getElementById('room-scope-select').addEventListener('change', e => {
        const prevFloor = getActivePlanFloor();
        state.roomScopeId = e.target.value;
        const sc = getActiveScope();
        document.getElementById('room-below-tag').textContent = sc.belowRooms || '';
        const newFloor = getActivePlanFloor();
        if (state.activeChain && state.activeChain.pt && !isPointZOnPlanFloor(state.activeChain.pt[2], newFloor)) {
            state.activeChain = null;
        }
        state.snappedPreview2D = null;
        state.elbowPreview = null;
        state.wallRiserPreview = null;
        if (prevFloor !== newFloor) {
            state.customZOverride = false;
            syncDefaultRouteZForUnattached();
        }
        syncWallRiserPresetsForFloor();
        syncFloorLayerSidebarUI();
        syncView2DSubbarUI();
        if (isElevationView()) {
            const prefD = getPreferredDepthForScope(state.view2DMode);
            if (state.view2DMode === 'front_xz') state.elevCutY = prefD;
            else state.elevCutX = prefD;
        }
        fit2DToScope();
        fit3DToScope('iso');
        render2DPlan();
        scheduleSaveLocation(true);
    });

    // 2D Multi-View Switcher (Plan X-Y | Front Elev W<->E x Z | Side Elev N<->S x Z) & Working Plane / Cut-Plane Controls
    document.querySelectorAll('#view2d-tabs .view2d-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            const v2d = btn.getAttribute('data-v2d') || 'plan';
            set2DViewMode(v2d);
            scheduleSaveLocation(true);
        });
    });
    /** The vertical buttons go on from the end picked in the duct builder, not from the first port of the selected part. */
    function startFromDuctEnd() {
        if (state.activeTrade !== 'recuperation' || state.activeChain || !state.ductEnd) return;
        setActiveSystem(state.ductEnd.system, state.ductEnd.dn);
        state.activeChain = { pipeId: state.ductEnd.pipeId, pt: state.ductEnd.pt.map(Math.round) };
    }

    document.getElementById('btn-jump-vert-ceiling').addEventListener('click', () => {
        startFromDuctEnd();
        const fl = getActivePlanFloor();
        if (state.activeSystem === 'sewage') {
            if (fl === 'ground') {
                const curZ = (state.activeChain && state.activeChain.pt) ? state.activeChain.pt[2] : state.routeZMm;
                if (curZ < PipeStore.LOWER_SCREED_Z_TOP) {
                    jumpVerticalToElevation(PipeStore.LOWER_SCREED_Z_TOP, 'Lower Screed Top (-0.02 m)');
                } else {
                    jumpVerticalToElevation(getCeilingPlaneZ('ground'), 'Ground Ceiling');
                }
            } else {
                jumpVerticalToElevation(PipeStore.SCREED_Z_TOP, 'Screed Top (+3.31 m)');
            }
            return;
        }
        jumpVerticalToElevation(getCeilingPlaneZ(fl), 'Ceiling');
    });
    document.getElementById('btn-jump-vert-floor').addEventListener('click', () => {
        startFromDuctEnd();
        const fl = getActivePlanFloor();
        if (state.activeSystem === 'sewage') {
            const zFlr = PipeStore.getDefaultSewageHorizontalZ(fl, state.activeDiameterMm, 'up');
            jumpVerticalToElevation(zFlr, fl === 'ground' ? 'Lower Insulation' : 'Floor Insulation');
            return;
        }
        const halfH = getActiveEffectiveHalfHeightMm();
        const zFlr = fl === 'ground'
            ? Math.round(PipeStore.LOWER_CONCRETE_Z_TOP + halfH)
            : (fl === 'basement' ? -2320 : Math.max(3200, Math.round(PipeStore.CONCRETE_Z_TOP + halfH)));
        jumpVerticalToElevation(zFlr, fl === 'ground' ? 'Lower Concrete' : 'Floor');
    });
    document.getElementById('btn-jump-vert-other-floor').addEventListener('click', () => {
        const fl = getActivePlanFloor();
        if (state.activeTrade === 'recuperation' && fl === 'ground') {
            // A duct to the upper floor ends on the concrete; go on from there with the duct builder
            startFromDuctEnd();
            jumpVerticalToElevation(PipeStore.CONCRETE_Z_TOP, 'Upper Concrete (+3.16 m)');
            const top = state.activeChain && state.activeChain.pt;
            const end = top && window.DuctBuilder.openEnds(PipeStore.getAll()).find(d => Math.hypot(d.pt[0] - top[0], d.pt[1] - top[1], d.pt[2] - top[2]) < 6);
            if (end) {
                setToolMode('select');
                ductBuilder.setEnd(end);
            }
            return;
        }
        const zOther = state.activeSystem === 'sewage'
            ? (fl === 'ground' ? PipeStore.getDefaultSewageHorizontalZ('first', state.activeDiameterMm, 'up') : getCeilingPlaneZ('ground'))
            : (fl === 'ground' ? 3200 : getCeilingPlaneZ('ground'));
        jumpVerticalToElevation(zOther, fl === 'ground' ? '2nd Floor Insulation' : '1st Floor Ceiling');
    });
    document.getElementById('elev-cut-slider').addEventListener('input', e => {
        setElevDepthCoord(Number(e.target.value));
        scheduleSaveLocation(false);
    });
    document.getElementById('btn-elev-wall-a').addEventListener('click', () => {
        const sc = getActiveScope();
        const isFront = (state.view2DMode === 'front_xz');
        // Front: North Wall (yMin + 240mm); Side: West Wall (xMax - 240mm)
        setElevDepthCoord(isFront ? (sc.yMin + 240) : (sc.xMax - 240));
        scheduleSaveLocation(true);
    });
    document.getElementById('btn-elev-center').addEventListener('click', () => {
        const sc = getActiveScope();
        const isFront = (state.view2DMode === 'front_xz');
        setElevDepthCoord(isFront ? 0.5 * (sc.yMin + sc.yMax) : 0.5 * (sc.xMin + sc.xMax));
        scheduleSaveLocation(true);
    });
    document.getElementById('btn-elev-wall-b').addEventListener('click', () => {
        const sc = getActiveScope();
        const isFront = (state.view2DMode === 'front_xz');
        // Front: South Wall (yMax - 240mm); Side: East Wall (xMin + 240mm)
        setElevDepthCoord(isFront ? (sc.yMax - 240) : (sc.xMin + 240));
        scheduleSaveLocation(true);
    });
    document.getElementById('btn-elev-selected').addEventListener('click', () => {
        setElevDepthCoord(getPreferredDepthForScope(state.view2DMode));
        scheduleSaveLocation(true);
        showToast(`Cut plane jumped to ${state.view2DMode === 'front_xz' ? 'Y' : 'X'} = ${getElevDepthCoord()} mm`);
    });
    document.getElementById('btn-elev-all-depth').addEventListener('click', () => {
        state.elevShowAllDepth = !state.elevShowAllDepth;
        syncView2DSubbarUI();
        render2DPlan();
        scheduleSaveLocation(true);
    });
    document.getElementById('btn-elev-flip').addEventListener('click', () => {
        state.elevFlip = !state.elevFlip;
        fit2DToScope();
        syncView2DSubbarUI();
        render2DPlan();
        scheduleSaveLocation(true);
    });

    document.getElementById('toggle-floor-below').addEventListener('change', e => {
        state.showFloorBelow = e.target.checked;
        render2DPlan();
        render3D();
        scheduleSaveLocation(true);
    });
    document.getElementById('toggle-cut-walls').addEventListener('change', e => {
        state.cutWallsLow = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });
    document.getElementById('toggle-ghost-walls').addEventListener('change', e => {
        state.ghostWalls = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });
    document.getElementById('toggle-ceiling-grid').addEventListener('change', e => {
        state.showCeilingGrid = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });

    function setShowDrawingLabels(enabled) {
        state.showDrawingLabels = !!enabled;
        const chk = document.getElementById('toggle-drawing-labels');
        if (chk) chk.checked = state.showDrawingLabels;
        const btn = document.getElementById('plan-labels-btn');
        if (btn) btn.textContent = state.showDrawingLabels ? '🏷️ Labels: ON' : '🏷️ Labels: OFF';
        render2DPlan();
        render3D();
        scheduleSaveLocation(true);
    }
    document.getElementById('toggle-drawing-labels').addEventListener('change', e => {
        setShowDrawingLabels(e.target.checked);
    });
    document.getElementById('plan-labels-btn').addEventListener('click', () => {
        setShowDrawingLabels(!state.showDrawingLabels);
    });

    // Floor layers checkboxes
    document.getElementById('layer-concrete-solid').addEventListener('change', e => {
        state.showConcreteSolid = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });
    document.getElementById('layer-wall-guides').addEventListener('change', e => {
        state.showWallLayerGuides = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });
    document.getElementById('layer-insulation-solid').addEventListener('change', e => {
        state.showInsulationSolid = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });
    document.getElementById('layer-screed-solid').addEventListener('change', e => {
        state.showScreedSolid = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });
    document.getElementById('layer-flooring-solid').addEventListener('change', e => {
        state.showFlooringSolid = e.target.checked;
        render3D();
        scheduleSaveLocation(true);
    });

    // System, Air Stream, Duct Profile, Wall Riser, 3-Pipe Drop & Measure controls
    document.querySelectorAll('#water-system-btn-group .ctrl-btn, #recup-system-btn-group .ctrl-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const sysId = btn.getAttribute('data-sys') || 'sewage';
            setActiveSystem(sysId);
        });
    });
    document.querySelectorAll('#duct-group-tabs .filter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            state.activeDuctGroup = btn.getAttribute('data-dgrp') || 'peflex';
            const first = DUCT_PRESETS.find(p => p.group === state.activeDuctGroup);
            if (first) {
                state.activeDuctPresetId = first.id;
                state.activeProfile = first.profile;
                state.activeDiameterMm = first.diameterMm;
                state.activeWidthMm = first.widthMm;
                state.activeHeightMm = first.heightMm;
                state.activeDuctType = first.ductType;
                if (!state.customZOverride) syncDefaultRouteZForUnattached();
            }
            renderDuctPresetButtons();
            render2DPlan();
        });
    });
    document.getElementById('toggle-duct-insulated').addEventListener('change', e => {
        state.activeInsulated = e.target.checked;
        render2DPlan();
    });

    // Water Pipe Diameter (custom mm) & Pipe Lagging (otulina) controls
    const waterDnInp = document.getElementById('water-diameter-input');
    if (waterDnInp) {
        waterDnInp.addEventListener('change', e => {
            const raw = Number(e.target.value);
            const dn = Number.isFinite(raw) ? Math.max(10, Math.min(110, Math.round(raw))) : state.activeDiameterMm;
            applyActivePipeDimensions(dn, undefined);
        });
    }
    const waterLagInp = document.getElementById('water-lagging-input');
    if (waterLagInp) {
        waterLagInp.addEventListener('change', e => {
            const raw = Number(e.target.value);
            const lag = Number.isFinite(raw) ? Math.max(0, Math.min(50, Math.round(raw * 10) / 10)) : 0;
            applyActivePipeDimensions(undefined, lag);
        });
    }
    document.querySelectorAll('#water-lagging-btn-group .ctrl-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const lag = Number(btn.getAttribute('data-lag')) || 0;
            applyActivePipeDimensions(undefined, lag);
        });
    });

    document.getElementById('tool-route-btn').addEventListener('click', () => setToolMode('route'));
    document.getElementById('tool-elbow-btn').addEventListener('click', () => setToolMode('elbow'));
    document.getElementById('tool-wall-riser-btn').addEventListener('click', () => setToolMode('wall_riser'));
    document.getElementById('tool-penetrate-btn').addEventListener('click', () => setToolMode('penetrate'));
    document.getElementById('tool-triple-drop-btn').addEventListener('click', () => setToolMode('triple_drop'));
    const shutoffQuickBtn = document.getElementById('tool-shutoff-valve-btn');
    if (shutoffQuickBtn) {
        shutoffQuickBtn.addEventListener('click', () => {
            if (state.activeTrade !== 'water') setActiveTrade('water', true);
            state.activeFittingType = 'water_shutoff_valve';
            state.lastFittingByTrade.water = 'water_shutoff_valve';
            state.fittingAttachPortOffset = 0;
            setToolMode('elbow');
            renderElbowCatalogMenu();
            showToast('🔒 Shut-Off Valve selected — click onto any existing water pipe to place!');
        });
    }
    document.getElementById('tool-select-btn').addEventListener('click', () => setToolMode('select'));
    document.getElementById('tool-measure-btn').addEventListener('click', () => setToolMode('measure'));
    document.getElementById('btn-clear-measure').addEventListener('click', clearMeasurement);
    document.getElementById('btn-rotate-slot').addEventListener('click', toggleTripleSlotAxis);
    document.getElementById('triple-cold-dn').addEventListener('change', e => { state.tripleColdDn = Number(e.target.value) || 20; render2DPlan(); });
    document.getElementById('triple-hot-dn').addEventListener('change', e => { state.tripleHotDn = Number(e.target.value) || 20; render2DPlan(); });
    document.getElementById('triple-recirc-dn').addEventListener('change', e => { state.tripleRecircDn = Number(e.target.value) || 16; render2DPlan(); });
    const triplePitchInp = document.getElementById('triple-slot-pitch');
    if (triplePitchInp) {
        triplePitchInp.addEventListener('change', e => {
            const v = Math.max(60, Math.min(180, Math.round(Number(e.target.value) || 90)));
            state.tripleSlotPitchMm = v;
            triplePitchInp.value = String(v);
            render2DPlan();
        });
    }

    // Wall Riser configuration listeners
    function applyWallRiserZInputs(rawZ1, rawZ2) {
        let z1 = Math.round(Number(rawZ1) || 0);
        let z2 = Math.round(Number(rawZ2) || 0);
        if (state.activeSystem === 'sewage') {
            const [c1, c2] = PipeStore.clampSewageSegmentPoints([0, 0, z1], [0, 0, z2], state.activeDiameterMm);
            if (c1[2] !== z1 || c2[2] !== z2) {
                showToast(`Sewage vertical height clamped to ${c1[2]}..${c2[2]} mm (max screed top: +3.31 m upper / -0.02 m lower)`);
            }
            z1 = c1[2];
            z2 = c2[2];
        }
        state.wallRiserZ1 = z1;
        state.wallRiserZ2 = z2;
        document.getElementById('wall-riser-z1').value = String(z1);
        document.getElementById('wall-riser-z2').value = String(z2);
        render2DPlan();
        render3D();
    }
    document.getElementById('wall-riser-z1').addEventListener('change', e => applyWallRiserZInputs(e.target.value, state.wallRiserZ2));
    document.getElementById('wall-riser-z2').addEventListener('change', e => applyWallRiserZInputs(state.wallRiserZ1, e.target.value));
    document.getElementById('btn-wall-riser-flip').addEventListener('click', () => {
        const tmp = state.wallRiserZ1; state.wallRiserZ1 = state.wallRiserZ2; state.wallRiserZ2 = tmp;
        document.getElementById('wall-riser-z1').value = String(state.wallRiserZ1);
        document.getElementById('wall-riser-z2').value = String(state.wallRiserZ2);
        render2DPlan(); render3D();
    });
    document.getElementById('wr-preset-floor-ceil').addEventListener('click', () => {
        syncWallRiserPresetsForFloor();
        showToast(state.activeSystem === 'sewage'
            ? `Sewage Floor Stub: Insulation (${state.wallRiserZ1}) → Screed Top (${state.wallRiserZ2})`
            : `Wall Riser: Floor (${state.wallRiserZ1}) → Ceiling (${state.wallRiserZ2})`);
    });
    document.getElementById('wr-preset-floor-mid').addEventListener('click', () => {
        const isG = getActiveScope().floor === 'ground';
        if (state.activeSystem === 'sewage') {
            syncWallRiserPresetsForFloor();
            showToast(`Sewage Floor Stub capped at Screed Top (${state.wallRiserZ1} → ${state.wallRiserZ2} mm)`);
            return;
        }
        state.wallRiserZ1 = isG ? 150 : 3200;
        state.wallRiserZ2 = isG ? 1550 : 4500;
        document.getElementById('wall-riser-z1').value = String(state.wallRiserZ1);
        document.getElementById('wall-riser-z2').value = String(state.wallRiserZ2);
        showToast(`Wall Riser: Floor (${state.wallRiserZ1}) → Mid-Wall (${state.wallRiserZ2})`);
    });
    document.getElementById('wr-preset-slab').addEventListener('click', () => {
        if (state.activeSystem === 'sewage') {
            const zLower = PipeStore.getDefaultSewageHorizontalZ('ground', state.activeDiameterMm, 'up');
            const zUpper = PipeStore.getDefaultSewageHorizontalZ('first', state.activeDiameterMm, 'up');
            state.wallRiserZ1 = zLower;
            state.wallRiserZ2 = zUpper;
            document.getElementById('wall-riser-z1').value = String(zLower);
            document.getElementById('wall-riser-z2').value = String(zUpper);
            showToast(`Sewage Main Stack: Lower Insul (${zLower}) → Upper Insul (${zUpper} mm) through slab`);
            return;
        }
        state.wallRiserZ1 = 2820;
        state.wallRiserZ2 = 6080;
        document.getElementById('wall-riser-z1').value = '2820';
        document.getElementById('wall-riser-z2').value = '6080';
        showToast('Wall Riser: Ground Ceiling (+2.82m) → First Ceiling (+6.08m) through slab');
    });

    // Recuperation Manifold, HRV Unit & Silencer Live Config listeners
    function refreshEquipPreviewIfActive() {
        if (state.hoverWorld2D && state.toolMode === 'elbow') {
            state.elbowPreview = computeElbowPreviewAt(state.hoverWorld2D[0], state.hoverWorld2D[1]);
            render2DPlan();
            render3D();
        }
    }
    document.getElementById('manifold-branches-select').addEventListener('change', e => {
        state.manifoldBranchCount = Number(e.target.value) || 8;
        refreshEquipPreviewIfActive();
    });
    document.getElementById('manifold-trunk-select').addEventListener('change', e => {
        state.manifoldTrunkDn = Number(e.target.value) || 200;
        refreshEquipPreviewIfActive();
    });
    document.getElementById('manifold-branch-dn-select').addEventListener('change', e => {
        state.manifoldBranchDn = Number(e.target.value) || 75;
        refreshEquipPreviewIfActive();
    });
    document.getElementById('manifold-inlet-select').addEventListener('change', e => {
        state.manifoldInletStyle = e.target.value || 'end';
        refreshEquipPreviewIfActive();
    });
    document.getElementById('manifold-rows-select').addEventListener('change', e => {
        state.manifoldBoxRows = Number(e.target.value) || 1;
        refreshEquipPreviewIfActive();
    });
    document.getElementById('hrv-model-select').addEventListener('change', e => {
        selectRecuperatorModel(e.target.value);
    });
    document.getElementById('btn-open-recup-tab').addEventListener('click', () => {
        openRecuperatorsTab();
    });
    document.getElementById('btn-recup-back-planner').addEventListener('click', () => {
        closeRecuperatorsTab();
        render2DPlan();
        render3D();
    });
    document.getElementById('btn-hp-back-planner').addEventListener('click', () => {
        closeHeatPumpTab();
        render2DPlan();
        render3D();
    });
    const wsBackBtn = document.getElementById('btn-ws-back-planner');
    if (wsBackBtn) {
        wsBackBtn.addEventListener('click', () => {
            closeWaterSofteningTab();
            render2DPlan();
            render3D();
        });
    }
    document.getElementById('hrv-size-preset').addEventListener('change', e => {
        state.hrvDeviceModelId = 'custom';
        const parts = String(e.target.value || '720x560x840').split('x').map(Number);
        if (parts.length === 3 && parts.every(Number.isFinite)) {
            state.hrvUnitWidthMm = parts[0];
            state.hrvUnitDepthMm = parts[1];
            state.hrvUnitHeightMm = parts[2];
        }
        syncHrvModelSelectorUI();
        refreshEquipPreviewIfActive();
    });
    document.getElementById('hrv-spigot-dn').addEventListener('change', e => {
        state.hrvDeviceModelId = 'custom';
        state.hrvSpigotDn = Number(e.target.value) || 200;
        syncHrvModelSelectorUI();
        refreshEquipPreviewIfActive();
    });
    document.getElementById('hrv-port-layout').addEventListener('change', e => {
        state.hrvDeviceModelId = 'custom';
        state.hrvPortLayout = e.target.value === 'top_bottom' ? 'top_bottom' : 'top';
        syncHrvModelSelectorUI();
        refreshEquipPreviewIfActive();
    });
    document.getElementById('silencer-length-select').addEventListener('change', e => {
        state.silencerLengthMm = Number(e.target.value) || 600;
        refreshEquipPreviewIfActive();
    });

    // Slope direction & grid snap controls
    document.getElementById('slope-dir-down-btn').addEventListener('click', () => {
        setSlopeDirection('down');
        showToast('Slope direction: ↘ 1st point higher → 2nd point lower');
    });
    document.getElementById('slope-dir-up-btn').addEventListener('click', () => {
        setSlopeDirection('up');
        showToast('Slope direction: ↗ 1st point lower → 2nd point higher');
    });
    document.querySelectorAll('#grid-snap-group .grid-snap-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const g = Number(btn.getAttribute('data-grid')) || 1;
            setGridSnapMm(g);
            showToast(g <= 1 ? 'Placement grid: Free (1 mm precision)' : `Placement grid: ${g} mm`);
        });
    });

    // Elbow Catalog filters, orientation, and secondary diameter
    document.querySelectorAll('#elbow-filter-bar .filter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            state.fittingCategoryFilter = btn.getAttribute('data-cat') || 'all';
            document.querySelectorAll('#elbow-filter-bar .filter-pill').forEach(b => {
                b.classList.toggle('active', b === btn);
            });
            renderElbowCatalogMenu();
        });
    });
    document.getElementById('btn-elbow-rot45').addEventListener('click', () => rotateActiveElbow(45));
    document.getElementById('btn-elbow-rot15').addEventListener('click', () => rotateActiveElbow(15));
    document.getElementById('btn-elbow-flip').addEventListener('click', flipActiveElbow);
    document.getElementById('btn-elbow-port').addEventListener('click', cycleElbowAttachPort);
    document.getElementById('elbow-secondary-dn-select').addEventListener('change', e => {
        state.fittingSecondaryDn = Number(e.target.value) || null;
        if (state.hoverWorld2D && state.toolMode === 'elbow') {
            state.elbowPreview = computeElbowPreviewAt(state.hoverWorld2D[0], state.hoverWorld2D[1]);
        }
        render2DPlan();
    });

    document.getElementById('route-z-input').addEventListener('change', e => {
        const parsedZ = Number(e.target.value);
        const fl = getActivePlanFloor();
        let nextZ = Number.isFinite(parsedZ) ? Math.round(parsedZ) : getUnattachedStartZMm();
        if (state.activeSystem === 'sewage') {
            const clampedZ = state.toolMode === 'elbow'
                ? PipeStore.clampSewageFittingZ(
                    nextZ,
                    state.activeFittingType,
                    getEffectiveFittingPrimaryDn(state.activeFittingType),
                    getEffectiveSecondaryDn(),
                    state.fittingFlip,
                    getActiveFittingOpts()
                )
                : PipeStore.clampSewageHorizontalZ(nextZ, state.activeDiameterMm, fl);
            if (clampedZ !== nextZ) {
                nextZ = clampedZ;
                e.target.value = String(nextZ);
                showToast(`Sewage Z clamped to ${nextZ} mm (cannot exceed finished floor; vertical floor stubs stop at screed top)`);
            }
        }
        state.routeZMm = nextZ;
        state.customZOverride = true;
        const jBtn = document.getElementById('z-preset-jastrych');
        if (jBtn) {
            const jTarget = fl === 'ground' ? PipeStore.LOWER_SCREED_Z_TOP : PipeStore.SCREED_Z_TOP;
            jBtn.classList.toggle('active', state.routeZMm === jTarget);
        }
        syncView2DSubbarUI();
        if (state.hoverWorld2D && state.toolMode === 'elbow') {
            state.elbowPreview = computeElbowPreviewAt(state.hoverWorld2D[0], state.hoverWorld2D[1]);
            render2DPlan();
        }
    });
    document.getElementById('route-slope-select').addEventListener('change', e => {
        state.routeSlopePct = Number(e.target.value) || 0;
        if (state.hoverWorld2D && state.toolMode === 'route') {
            state.snappedPreview2D = computeSnappedTarget2D(state.hoverWorld2D[0], state.hoverWorld2D[1]);
            render2DPlan();
        }
    });
    document.getElementById('drop-target-z-select').addEventListener('change', e => {
        state.dropTargetZMm = Number(e.target.value);
    });

    document.getElementById('z-preset-jastrych').addEventListener('click', () => {
        const isG = getActiveScope().floor === 'ground';
        if (state.activeSystem === 'sewage' && !(state.toolMode === 'elbow' && state.activeFittingType === 'elbow_88_floor')) {
            const maxHorizZ = PipeStore.getMaxSewageHorizontalCenterZ(isG ? 'ground' : 'first', state.activeDiameterMm);
            setWorkingPlaneZ(
                maxHorizZ,
                isG ? `Max Lower Screed Centerline (Ø${state.activeDiameterMm})` : `Max Screed Centerline (Ø${state.activeDiameterMm})`
            );
            return;
        }
        setWorkingPlaneZ(
            isG ? PipeStore.LOWER_SCREED_Z_TOP : PipeStore.SCREED_Z_TOP,
            isG ? 'Lower Jastrych (-0.02 m)' : 'Jastrych (+3.31 m)'
        );
    });
    document.getElementById('z-preset-insulation').addEventListener('click', () => {
        const isG = getActiveScope().floor === 'ground';
        if (state.activeSystem === 'sewage') {
            const zVal = PipeStore.getDefaultSewageHorizontalZ(isG ? 'ground' : 'first', state.activeDiameterMm, state.routeSlopeDir);
            setWorkingPlaneZ(zVal, isG ? 'Lower Thermal Insulation (-0.22..-0.09 m)' : 'Thermal Insulation (+3.16..+3.24 m)');
            return;
        }
        const halfH = getActiveEffectiveHalfHeightMm();
        if (isG) {
            const zVal = Math.round(Math.min(-110, Math.max(-210, PipeStore.LOWER_CONCRETE_Z_TOP + halfH + 10)));
            setWorkingPlaneZ(zVal, 'Lower Thermal Insulation (-0.22..-0.09 m)');
        } else {
            const zVal = Math.round(Math.max(3190, PipeStore.CONCRETE_Z_TOP + halfH + 6));
            setWorkingPlaneZ(zVal, 'Thermal Insulation (+3.16..+3.24 m)');
        }
    });
    document.getElementById('z-preset-concrete').addEventListener('click', () => {
        const isG = getActiveScope().floor === 'ground';
        const halfH = getActiveEffectiveHalfHeightMm();
        if (isG) {
            setWorkingPlaneZ(Math.round(PipeStore.LOWER_CONCRETE_Z_TOP + halfH), 'On Lower Concrete (-0.22 m)');
        } else {
            setWorkingPlaneZ(Math.round(PipeStore.CONCRETE_Z_TOP + halfH), 'On Concrete (+3.16 m)');
        }
    });
    document.getElementById('z-preset-under-slab').addEventListener('click', () => {
        const halfH = getActiveEffectiveHalfHeightMm();
        setWorkingPlaneZ(Math.round(PipeStore.CONCRETE_Z_BOT - halfH - 20), 'Under Concrete Slab');
    });
    document.getElementById('z-preset-wall').addEventListener('click', () => {
        const isG = getActiveScope().floor === 'ground';
        setWorkingPlaneZ(isG ? 1550 : 4500, isG ? 'Ground Wall / HRV' : 'Upper Mid-Wall');
    });
    document.getElementById('z-preset-ceiling').addEventListener('click', () => {
        const isG = getActiveScope().floor === 'ground';
        const zVal = getCeilingPlaneZ(isG ? 'ground' : 'first');
        state.showCeilingGrid = true;
        const cg = document.getElementById('toggle-ceiling-grid');
        if (cg) cg.checked = true;
        setWorkingPlaneZ(zVal, `Under Ceiling (${isG ? '+2.96 m' : '+6.30 m'})`);
    });
    document.getElementById('z-preset-ground').addEventListener('click', () => {
        const isG = getActiveScope().floor === 'ground';
        if (isG) {
            if (state.activeSystem === 'sewage') {
                const zVal = (state.toolMode === 'elbow' && state.activeFittingType === 'elbow_88_floor')
                    ? PipeStore.LOWER_SCREED_Z_TOP
                    : PipeStore.getDefaultSewageHorizontalZ('ground', state.activeDiameterMm, state.routeSlopeDir);
                setWorkingPlaneZ(zVal, zVal === PipeStore.LOWER_SCREED_Z_TOP ? 'Lower Screed Top (-0.02 m)' : 'Lower Insulation');
                return;
            }
            setWorkingPlaneZ(PipeStore.LOWER_FLOORING_Z_TOP, 'Ground Finished Flooring (±0.00 m)');
        } else {
            const halfH = getActiveEffectiveHalfHeightMm();
            setWorkingPlaneZ(Math.round(PipeStore.LOWER_CONCRETE_Z_TOP + halfH), 'Lower Concrete (-0.22 m)');
        }
    });

    document.getElementById('btn-drop-through-floor').addEventListener('click', handleDropActiveNodeThroughFloor);
    document.getElementById('toggle-angle-snap').addEventListener('change', e => { state.angleSnap = e.target.checked; });
    document.getElementById('toggle-pipe-snap').addEventListener('change', e => { state.pipeSnap = e.target.checked; });
    document.getElementById('toggle-wall-snap').addEventListener('change', e => { state.wallSnap = e.target.checked; });

    document.getElementById('plan-undo-btn').addEventListener('click', handleUndo);
    document.getElementById('plan-redo-btn').addEventListener('click', handleRedo);
    document.getElementById('plan-fit-btn').addEventListener('click', () => {
        fit2DToScope();
        render2DPlan();
        scheduleSaveLocation(true);
    });
    document.getElementById('plan-finish-chain-btn').addEventListener('click', () => {
        state.activeChain = null;
        state.lastPlacedFitting = null;
        syncDefaultRouteZForUnattached();
        render2DPlan();
        render3D();
        showToast('Finished active chain');
    });

    function syncShowWalls3DUI() {
        const btn = document.getElementById('cam-toggle-walls-btn');
        if (!btn) return;
        const wallsOn = state.showWalls3D !== false;
        btn.textContent = wallsOn ? '🧱 Walls: ON' : '🧱 Walls: OFF';
        btn.classList.toggle('toggle-active', !wallsOn);
        btn.setAttribute('aria-pressed', wallsOn ? 'true' : 'false');
    }

    function setShowWalls3D(enabled) {
        state.showWalls3D = !!enabled;
        syncShowWalls3DUI();
        render3D();
        scheduleSaveLocation(true);
    }

    document.getElementById('cam-toggle-walls-btn').addEventListener('click', () => {
        setShowWalls3D(state.showWalls3D === false);
    });

    document.getElementById('cam-iso-btn').addEventListener('click', () => { fit3DToScope('iso'); scheduleSaveLocation(true); });
    document.getElementById('cam-layers-btn').addEventListener('click', () => { fit3DToScope('layers'); scheduleSaveLocation(true); });
    document.getElementById('cam-ceiling-btn').addEventListener('click', () => { fit3DToScope('ceiling'); scheduleSaveLocation(true); });
    document.getElementById('cam-under-btn').addEventListener('click', () => { fit3DToScope('under'); scheduleSaveLocation(true); });
    document.getElementById('cam-top-btn').addEventListener('click', () => { fit3DToScope('top'); scheduleSaveLocation(true); });

    document.getElementById('btn-new-run').addEventListener('click', () => {
        state.activeChain = null;
        state.lastPlacedFitting = null;
        state.selectedPipeId = null;
        state.selectedSegId = null;
        state.selectedFittingId = null;
        state.customZOverride = false;
        syncDefaultRouteZForUnattached();
        setToolMode('route');
        syncView2DSubbarUI();
        showToast(state.activeSystem === 'sewage'
            ? `Ready for new sewage run — starting in floor insulation at Z = ${state.routeZMm} mm`
            : `Ready for new pipe run at Z = ${state.routeZMm} mm`);
    });
    document.getElementById('btn-reset-sample').addEventListener('click', () => {
        state.activeChain = null;
        PipeStore.resetDefaults();
        showToast('Reset pipes to canonical defaults (sewage cleared, water drop preserved)');
    });
    document.getElementById('btn-clear-all').addEventListener('click', () => {
        state.activeChain = null;
        PipeStore.clearAll();
        showToast('Cleared all pipes');
    });

    // 2D SVG Interactions (Pan, Zoom, Route, Drop Penetration, Drag Node)
    const planSvg = document.getElementById('plan-svg');
    planSvg.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (state.activeChain) {
            state.activeChain = null;
            syncDefaultRouteZForUnattached();
            render2DPlan();
            render3D();
            showToast('Finished active pipe chain');
        }
    });

    planSvg.addEventListener('wheel', e => {
        e.preventDefault();
        const [sx, sy] = screenToSvg2D(e.clientX, e.clientY);
        const factor = e.deltaY > 0 ? 1.14 : 0.87;
        const newW = Math.max(800, Math.min(28000, state.vb.w * factor));
        const newH = Math.max(800, Math.min(28000, state.vb.h * factor));
        const rx = (sx - state.vb.x) / state.vb.w;
        const ry = (sy - state.vb.y) / state.vb.h;
        state.vb.x = sx - rx * newW;
        state.vb.y = sy - ry * newH;
        state.vb.w = newW;
        state.vb.h = newH;
        render2DPlan();
        scheduleSaveLocation(false);
    }, { passive: false });

    function adoptSnapPipeSettings(snapped) {
        if (!snapped) return;
        const hitSys = snapped.system;
        if (hitSys && hitSys !== state.activeSystem && PipeStore.getTradeForSystem(hitSys) === state.activeTrade) {
            setActiveSystem(hitSys, snapped.diameterMm);
        } else if (snapped.diameterMm) {
            const sysSpec = PipeStore.getSystemSpec(state.activeSystem);
            if ((sysSpec.diameters || []).includes(snapped.diameterMm)) {
                state.activeDiameterMm = snapped.diameterMm;
                if (state.activeTrade === 'recuperation') {
                    if (snapped.profile && snapped.profile !== 'round') {
                        state.activeProfile = snapped.profile;
                        state.activeWidthMm = snapped.widthMm || 117;
                        state.activeHeightMm = snapped.heightMm || 52;
                        state.activeDuctGroup = snapped.profile;
                    } else {
                        state.activeProfile = 'round';
                        state.activeDuctType = snapped.diameterMm <= 90 ? 'peflex' : 'spiro';
                        state.activeDuctGroup = state.activeDuctType;
                        state.activeDuctPresetId = `${state.activeDuctGroup}_${snapped.diameterMm}`;
                    }
                    renderDuctPresetButtons();
                } else {
                    syncDiameterButtons();
                }
            }
        }
    }

    // Capture phase: parts redraw the drawing in their own handlers, so the end has to be picked first
    planSvg.addEventListener('mousedown', e => {
        if (e.button === 0 && !e.shiftKey && state.toolMode === 'select' && state.activeTrade === 'recuperation') {
            pickDuctEndAt(e.clientX, e.clientY);
        }
    }, true);

    planSvg.addEventListener('mousedown', e => {
        if (e.button === 1 || e.button === 2 || e.shiftKey) {
            state.pan2D = { startX: e.clientX, startY: e.clientY, vbX: state.vb.x, vbY: state.vb.y };
            return;
        }
        if (e.button !== 0) return;

        state.altFreeKey = !!e.altKey;

        // ---- ELEVATION VIEW (Front W<->E x Z & Side N<->S x Z) INTERACTIONS ----
        if (isElevationView()) {
            const [su, sv] = screenToSvg2D(e.clientX, e.clientY);
            if (state.toolMode === 'measure') {
                if (!state.measure.pt1 || state.measure.pt2) {
                    state.measure.pt1 = resolveMeasureSnapElev2D(su, sv);
                    state.measure.pt2 = null;
                } else {
                    state.measure.pt2 = resolveMeasureSnapElev2D(su, sv);
                }
                render2DPlan();
                return;
            }
            if (state.toolMode === 'elbow') {
                const ep = computeElbowPreviewElevAt(su, sv, e.altKey);
                if (ep && ep.fitting) {
                    const sc = getActiveScope();
                    const targetPipeId = (ep.snappedToPipe && ep.snappedToPipe.pipeId)
                        ? ep.snappedToPipe.pipeId
                        : getOrCreateTargetPipeId();
                    const spec = PipeStore.getFittingSpec(ep.fitting.type);
                    const elevDevModel = ep.fitting.type === 'recup_unit' && ep.fitting.deviceModelId && PipeStore.getRecuperatorModel
                        ? PipeStore.getRecuperatorModel(ep.fitting.deviceModelId)
                        : null;
                    const elevHpModel = (ep.fitting.type === 'hp_nibe_s1157' || ep.fitting.type === 'hp_tank_bast9030' || ep.fitting.type === 'hp_buffer_ukv100') && PipeStore.getHeatPumpModel
                        ? PipeStore.getHeatPumpModel(ep.fitting.deviceModelId || (ep.fitting.type === 'hp_nibe_s1157' ? 'nibe_s1157_13' : (ep.fitting.type === 'hp_buffer_ukv100' ? 'nibe_ukv_100' : 'biawar_bast_9030_1fedc')))
                        : null;
                    const elevWsModel = ep.fitting.type === 'ws_ecowater_400_boost' && PipeStore.getWaterSoftenerModel
                        ? PipeStore.getWaterSoftenerModel(ep.fitting.deviceModelId || 'ecowater_evolution_400_boost')
                        : null;
                    const payload = Object.assign({}, ep.fitting, {
                        id: nextUid('FIT'),
                        label: ep.fitting.type === 'recup_manifold'
                            ? `Manifold Ø${ep.fitting.diameterMm}→${ep.fitting.branchCount || 8}×Ø${ep.fitting.branchDn || 75}`
                            : (ep.fitting.type === 'recup_unit'
                                ? (elevDevModel
                                    ? `${elevDevModel.name} (${elevDevModel.widthMm}×${elevDevModel.depthMm}×${elevDevModel.heightMm})`
                                    : `HRV Unit (${ep.fitting.unitWidthMm || 720}×${ep.fitting.unitDepthMm || 560}, 4×Ø${ep.fitting.diameterMm})`)
                                : (elevHpModel
                                    ? ((elevHpModel.kind === 'storage_tank' || elevHpModel.kind === 'buffer_tank')
                                        ? `${elevHpModel.name} (Ø${elevHpModel.diameterMm}×${elevHpModel.heightMm})`
                                        : `${elevHpModel.name} (${elevHpModel.widthMm}×${elevHpModel.depthMm}×${elevHpModel.heightMm})`)
                                    : (elevWsModel
                                        ? `${elevWsModel.name} (${elevWsModel.widthMm}×${elevWsModel.depthMm}×${elevWsModel.heightMm})`
                                        : `${spec.name} Ø${ep.fitting.diameterMm}`)))
                    });
                    const res = PipeStore.addFitting(targetPipeId, payload, {
                        roomId: sc.id,
                        roomName: sc.code,
                        floor: sc.floor === 'all' ? 'first' : sc.floor
                    });
                    if (res && res.fitting) {
                        ensureWallsVisibleForZ(res.fitting.pos[2] + (elevHpModel ? (elevHpModel.wallMounted ? Math.round(elevHpModel.heightMm * 0.5 + 80) : elevHpModel.heightMm + 80) : (elevWsModel ? elevWsModel.heightMm + 80 : 300)));
                        state.lastPlacedFitting = { pipeId: res.pipeId, fittingId: res.fitting.id };
                        selectFitting(res.pipeId, res.fitting.id);
                        const elevSnapNote = (ep.snappedToPipe && ep.snappedToPipe.kind === 'inline_pipe')
                            ? ` inline on ${PipeStore.getSystemSpec(ep.fitting.system).code} Ø${ep.fitting.diameterMm} pipe`
                            : ` @ Z=${res.fitting.pos[2]} mm`;
                        showToast(`Placed ${payload.label}${elevSnapNote}!`);
                    }
                }
                return;
            }
            if (state.toolMode === 'route' || state.toolMode === 'wall_riser') {
                const snap = computeSnappedTargetElev2D(su, sv, e.altKey);
                if (!state.activeChain) {
                    state.lastPlacedFitting = null;
                    if (snap.snappedToPipe) {
                        adoptSnapPipeSettings(snap.snappedToPipe);
                        // Auto-lock cut plane to snapped port/endpoint depth for exact 3D alignment!
                        setElevDepthCoord(worldToElevDepth(snap.x, snap.y), true);
                    }
                    const startPipeId = snap.snappedToPipe ? snap.snappedToPipe.pipeId : getOrCreateTargetPipeId();
                    state.activeChain = { pipeId: startPipeId, pt: [snap.x, snap.y, snap.z] };
                    state.routeZMm = snap.z;
                    state.customZOverride = true;
                    document.getElementById('route-z-input').value = String(snap.z);
                    render2DPlan();
                    render3D();
                    return;
                }
                const a = state.activeChain.pt;
                const segLen = Math.hypot(snap.x - a[0], snap.y - a[1], snap.z - a[2]);
                if (segLen < 10) return;
                if (state.toolMode === 'route' && Math.hypot(snap.x - a[0], snap.y - a[1]) > Math.abs(snap.z - a[2]) && routeOffUprightDuctEnd(snap.x, snap.y)) return;
                const isVert = Math.hypot(snap.x - a[0], snap.y - a[1]) < 15 && Math.abs(snap.z - a[2]) >= 15;
                const passesConcrete = isVert && Math.min(a[2], snap.z) < PipeStore.CONCRETE_Z_TOP && Math.max(a[2], snap.z) > PipeStore.CONCRETE_Z_BOT;
                const segKind = isVert
                    ? (passesConcrete ? 'floor_penetration' : 'wall_riser')
                    : ((Math.min(a[2], snap.z) >= 5650 || (getActiveScope().floor === 'ground' && Math.min(a[2], snap.z) >= 2450)) ? 'ceiling_run' : 'branch');
                const sp = PipeStore.getSystemSpec(state.activeSystem);
                const ductProps = buildActiveDuctProps();
                const createdSeg = appendSegmentToPipe(state.activeChain.pipeId, Object.assign({
                    id: nextUid('SEG'),
                    system: state.activeSystem,
                    p1: a.slice(),
                    p2: [snap.x, snap.y, snap.z],
                    diameterMm: state.activeDiameterMm,
                    kind: segKind,
                    label: `${sp.shortName} Ø${state.activeDiameterMm} (${Math.round(segLen / 10)} cm)`
                }, ductProps));
                if (createdSeg) {
                    const nextPt = createdSeg.p2.slice();
                    ensureWallsVisibleForZ(Math.max(createdSeg.p1[2], nextPt[2]));
                    state.activeChain = { pipeId: state.activeChain.pipeId, pt: nextPt };
                    state.routeZMm = nextPt[2];
                    state.customZOverride = true;
                    document.getElementById('route-z-input').value = String(nextPt[2]);
                }
                render2DPlan();
                render3D();
                return;
            }
            if (state.toolMode === 'select') {
                state.pan2D = { startX: e.clientX, startY: e.clientY, vbX: state.vb.x, vbY: state.vb.y };
            }
            return;
        }

        // ---- TOP-DOWN PLAN VIEW (X-Y) INTERACTIONS ----
        const [wx, wy] = screenToWorld2D(e.clientX, e.clientY);
        if (state.toolMode === 'measure') {
            const sc = getActiveScope();
            const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
            const slice = getActivePlanSlice(planFloor);
            if (!state.measure.pt1 || state.measure.pt2) {
                state.measure.pt1 = resolveMeasureSnap2D(wx, wy, slice, null);
                state.measure.pt2 = null;
            } else {
                state.measure.pt2 = resolveMeasureSnap2D(wx, wy, slice, state.measure.pt1);
            }
            render2DPlan();
            return;
        }

        if (state.toolMode === 'wall_riser') {
            placeWallRiserAt(wx, wy, e.altKey);
            return;
        }

        if (state.toolMode === 'elbow') {
            placeElbowAt(wx, wy, e.altKey);
            return;
        }

        if (state.toolMode === 'triple_drop') {
            const snap = computeSnappedTarget2D(wx, wy, e.altKey);
            dropTripleWaterSlotAt(snap.x, snap.y);
            return;
        }

        if (state.toolMode === 'penetrate') {
            const snap = computeSnappedTarget2D(wx, wy, e.altKey);
            const startZ = snap.snappedToPipe ? snap.z : state.routeZMm;
            const pipeId = snap.snappedToPipe ? snap.snappedToPipe.pipeId : getOrCreateTargetPipeId();
            dropVerticalThroughFloorAt(snap.x, snap.y, startZ, pipeId, state.activeSystem, state.activeDiameterMm);
            return;
        }

        if (state.toolMode === 'route') {
            const snap = computeSnappedTarget2D(wx, wy, e.altKey);
            if (!state.activeChain) {
                state.lastPlacedFitting = null;
                if (snap.snappedToPipe) {
                    adoptSnapPipeSettings(snap.snappedToPipe);
                }
                const startPipeId = snap.snappedToPipe ? snap.snappedToPipe.pipeId : getOrCreateTargetPipeId();
                const startZ = snap.snappedToPipe ? snap.z : getUnattachedStartZMm();
                state.activeChain = { pipeId: startPipeId, pt: [snap.x, snap.y, startZ] };
                state.routeZMm = startZ;
                document.getElementById('route-z-input').value = String(startZ);
                render2DPlan();
                render3D();
                return;
            }

            const a = state.activeChain.pt;
            const segLen = Math.hypot(snap.x - a[0], snap.y - a[1], snap.z - a[2]);
            if (segLen < 10) return;
            if (routeOffUprightDuctEnd(snap.x, snap.y)) return;

            const endZ = snap.z;
            const segId = nextUid('SEG');
            const sp = PipeStore.getSystemSpec(state.activeSystem);
            const ductProps = buildActiveDuctProps();
            const segKind = (Math.min(a[2], endZ) >= 5650 || (getActiveScope().floor === 'ground' && Math.min(a[2], endZ) >= 2450))
                ? 'ceiling_run'
                : (snap.snappedToWall ? 'wall_run' : 'branch');
            const createdSeg = appendSegmentToPipe(state.activeChain.pipeId, Object.assign({
                id: segId,
                system: state.activeSystem,
                p1: a.slice(),
                p2: [snap.x, snap.y, endZ],
                diameterMm: state.activeDiameterMm,
                kind: segKind,
                label: `${sp.shortName} ${ductProps.profile && ductProps.profile !== 'round' ? `${ductProps.heightMm}×${ductProps.widthMm}` : `Ø${state.activeDiameterMm}`} (${Math.round(segLen / 10)} cm)`
            }, ductProps));
            if (createdSeg) {
                const nextPt = createdSeg.p2.slice();
                ensureWallsVisibleForZ(Math.max(createdSeg.p1[2], nextPt[2]));
                state.activeChain = { pipeId: state.activeChain.pipeId, pt: nextPt };
                state.routeZMm = nextPt[2];
                document.getElementById('route-z-input').value = String(nextPt[2]);
            }
        } else if (state.toolMode === 'select') {
            // Pan on empty canvas drag in select mode
            state.pan2D = { startX: e.clientX, startY: e.clientY, vbX: state.vb.x, vbY: state.vb.y };
        }
    });

    window.addEventListener('mousemove', e => {
        state.altFreeKey = !!e.altKey;
        if (state.pan2D) {
            const rect = planSvg.getBoundingClientRect();
            const scale = Math.max(state.vb.w / rect.width, state.vb.h / rect.height);
            state.vb.x = state.pan2D.vbX - (e.clientX - state.pan2D.startX) * scale;
            state.vb.y = state.pan2D.vbY - (e.clientY - state.pan2D.startY) * scale;
            render2DPlan();
            scheduleSaveLocation(false);
            return;
        }

        if (state.draggingFitting) {
            const pipe = PipeStore.getById(state.draggingFitting.pipeId);
            const fit = pipe && (pipe.fittings || []).find(f => f.id === state.draggingFitting.fittingId);
            if (!fit) return;
            if (state.draggingFitting.inElev && isElevationView()) {
                const [su, sv] = screenToSvg2D(e.clientX, e.clientY);
                if (fit.type === 'water_shutoff_valve' && state.pipeSnap && !e.altKey) {
                    const slideHit = findInlinePipeSnapElev2D(su + state.draggingFitting.offsetU, -(sv + state.draggingFitting.offsetV), 110, 'water');
                    if (slideHit) {
                        PipeStore.updateFitting(pipe.id, fit.id, {
                            pos: slideHit.pt.slice(),
                            yawDeg: slideHit.yawDeg,
                            valveVertical: slideHit.valveVertical,
                            system: slideHit.system,
                            diameterMm: slideHit.diameterMm,
                            hostSegmentId: slideHit.segmentId
                        });
                        return;
                    }
                }
                const origDepth = worldToElevDepth(fit.pos[0], fit.pos[1]);
                const w = elevUVToWorld(su + state.draggingFitting.offsetU, sv + state.draggingFitting.offsetV, origDepth);
                const nx = e.altKey ? Math.round(w[0]) : snapCoordToGrid(w[0]);
                const ny = e.altKey ? Math.round(w[1]) : snapCoordToGrid(w[1]);
                const nz = e.altKey ? Math.round(w[2]) : snapCoordToGrid(w[2]);
                if (fit.pos[0] !== nx || fit.pos[1] !== ny || fit.pos[2] !== nz) {
                    moveFitting(pipe.id, fit, { pos: [nx, ny, nz] });
                }
                return;
            }
            const [wx, wy] = screenToWorld2D(e.clientX, e.clientY);
            const rawX = wx + state.draggingFitting.offsetX;
            const rawY = wy + state.draggingFitting.offsetY;
            if (fit.type === 'water_shutoff_valve' && state.pipeSnap && !e.altKey) {
                const slideHit = findInlinePipeSnap2D(rawX, rawY, 110, 'water');
                if (slideHit) {
                    PipeStore.updateFitting(pipe.id, fit.id, {
                        pos: slideHit.pt.slice(),
                        yawDeg: slideHit.yawDeg,
                        valveVertical: slideHit.valveVertical,
                        system: slideHit.system,
                        diameterMm: slideHit.diameterMm,
                        hostSegmentId: slideHit.segmentId
                    });
                    return;
                }
            }
            const nx = e.altKey ? Math.round(rawX) : snapCoordToGrid(rawX);
            const ny = e.altKey ? Math.round(rawY) : snapCoordToGrid(rawY);
            if (fit.pos[0] !== nx || fit.pos[1] !== ny) {
                moveFitting(pipe.id, fit, { pos: [nx, ny, fit.pos[2]] });
            }
            return;
        }

        if (state.draggingNode) {
            const pipe = PipeStore.getById(state.draggingNode.pipeId);
            if (!pipe) return;
            const o = state.draggingNode.origPt;
            let nx = o[0], ny = o[1], nz = o[2];
            if (state.draggingNode.inElev && isElevationView()) {
                const [su, sv] = screenToSvg2D(e.clientX, e.clientY);
                const origDepth = worldToElevDepth(o[0], o[1]);
                const w = elevUVToWorld(su, sv, origDepth);
                nx = e.altKey ? Math.round(w[0]) : snapCoordToGrid(w[0]);
                ny = e.altKey ? Math.round(w[1]) : snapCoordToGrid(w[1]);
                nz = e.altKey ? Math.round(w[2]) : snapCoordToGrid(w[2]);
            } else {
                const [wx, wy] = screenToWorld2D(e.clientX, e.clientY);
                nx = e.altKey ? Math.round(wx) : snapCoordToGrid(wx);
                ny = e.altKey ? Math.round(wy) : snapCoordToGrid(wy);
            }
            let changed = false;
            const nextSegs = pipe.segments.map(s => {
                const copy = { ...s, p1: s.p1.slice(), p2: s.p2.slice() };
                if (Math.hypot(s.p1[0] - o[0], s.p1[1] - o[1], s.p1[2] - o[2]) < 5) {
                    copy.p1[0] = nx; copy.p1[1] = ny; copy.p1[2] = nz; changed = true;
                }
                if (Math.hypot(s.p2[0] - o[0], s.p2[1] - o[1], s.p2[2] - o[2]) < 5) {
                    copy.p2[0] = nx; copy.p2[1] = ny; copy.p2[2] = nz; changed = true;
                }
                return copy;
            });
            if (changed) {
                state.draggingNode.origPt = [nx, ny, nz];
                PipeStore.updatePipe(pipe.id, { segments: nextSegs });
            }
            return;
        }

        // Hover preview on 2D SVG
        const rect = planSvg.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
            // ---- ELEVATION VIEW HOVER ----
            if (isElevationView()) {
                const [su, sv] = screenToSvg2D(e.clientX, e.clientY);
                if (state.toolMode === 'measure') {
                    state.measure.hoverPt = resolveMeasureSnapElev2D(su, sv);
                    document.getElementById('plan-cursor-hud').textContent =
                        `📏 ${state.measure.hoverPt.label} • X:${state.measure.hoverPt.x} Y:${state.measure.hoverPt.y} Z:${state.measure.hoverPt.z} mm`;
                    render2DPlan();
                    return;
                }
                if (state.toolMode === 'elbow') {
                    state.elbowPreview = computeElbowPreviewElevAt(su, sv, e.altKey);
                    const fp = state.elbowPreview.fitting.pos;
                    let hudTxt = `${state.elbowPreview.fitting.type === 'water_shutoff_valve' ? '🔒' : '↪️'} ${state.elbowPreview.geom.spec.name} Ø${state.elbowPreview.fitting.diameterMm} • X:${fp[0]} Y:${fp[1]} Z:${fp[2]} mm`;
                    if (state.elbowPreview.snappedToPipe) {
                        hudTxt += state.elbowPreview.snappedToPipe.kind === 'inline_pipe'
                            ? ` [ON ${PipeStore.getSystemSpec(state.elbowPreview.fitting.system).code} PIPE${state.elbowPreview.fitting.valveVertical ? ' ↕' : ''}]`
                            : ' [SNAP PORT]';
                    }
                    document.getElementById('plan-cursor-hud').textContent = hudTxt;
                    render2DPlan();
                    render3D();
                    return;
                }
                state.snappedPreview2D = computeSnappedTargetElev2D(su, sv, e.altKey);
                const pv = state.snappedPreview2D;
                let hudTxt = `X: ${pv.x} mm | Y: ${pv.y} mm | Z: ${pv.z} mm`;
                if (pv.snappedToPipe) {
                    hudTxt += pv.snappedToPipe.kind === 'fitting_port' ? ` [SNAP ${pv.snappedToPipe.portId}]` : ' [SNAP PIPE]';
                } else if (pv.datumLabel) {
                    hudTxt += ` [${pv.datumLabel}]`;
                }
                document.getElementById('plan-cursor-hud').textContent = hudTxt;
                if (state.toolMode === 'route' || state.toolMode === 'wall_riser') {
                    render2DPlan();
                    if (state.activeChain) render3D();
                }
                return;
            }

            // ---- TOP-DOWN PLAN VIEW HOVER ----
            const [wx, wy] = screenToWorld2D(e.clientX, e.clientY);
            state.hoverWorld2D = [wx, wy];
            const sc = getActiveScope();
            const planFloor = sc.floor === 'ground' ? 'ground' : (sc.floor === 'basement' ? 'basement' : 'first');
            const slice = getActivePlanSlice(planFloor);

            if (state.toolMode === 'measure') {
                const ref1 = (state.measure.pt1 && !state.measure.pt2) ? state.measure.pt1 : null;
                state.measure.hoverPt = resolveMeasureSnap2D(wx, wy, slice, ref1);
                document.getElementById('plan-cursor-hud').textContent =
                    `📏 ${state.measure.hoverPt.label} • X: ${state.measure.hoverPt.x} mm | Y: ${state.measure.hoverPt.y} mm`;
                render2DPlan();
                return;
            }

            if (state.toolMode === 'wall_riser') {
                state.wallRiserPreview = computeWallRiserPreviewAt(wx, wy, e.altKey);
                const wr = state.wallRiserPreview;
                let hudTxt = `⬆️ Wall Riser X:${wr.x} Y:${wr.y} Z:${wr.z1}→${wr.z2} mm`;
                if (wr.pipeHit) hudTxt += ' [SNAP PORT]';
                else if (wr.wallHit) hudTxt += ` [WALL ${wr.wallHit.wallId}]`;
                else if (e.altKey) hudTxt += ' [FREE ALT]';
                document.getElementById('plan-cursor-hud').textContent = hudTxt;
                render2DPlan();
                render3D();
                return;
            }

            if (state.toolMode === 'elbow') {
                state.elbowPreview = computeElbowPreviewAt(wx, wy, e.altKey);
                const fp = state.elbowPreview.fitting.pos;
                let hudTxt = `${state.elbowPreview.fitting.type === 'water_shutoff_valve' ? '🔒' : '↪️'} ${state.elbowPreview.geom.spec.name} Ø${state.elbowPreview.fitting.diameterMm} • X:${fp[0]} Y:${fp[1]} Z:${fp[2]} • ${Math.round(state.elbowPreview.fitting.yawDeg)}°`;
                if (state.elbowPreview.snappedToWall) hudTxt += ` [WALL ${state.elbowPreview.snappedToWall.wallId}]`;
                else if (state.elbowPreview.snappedToPipe) {
                    hudTxt += state.elbowPreview.snappedToPipe.kind === 'inline_pipe'
                        ? ` [ON ${PipeStore.getSystemSpec(state.elbowPreview.fitting.system).code} PIPE${state.elbowPreview.fitting.valveVertical ? ' ↕' : ''}]`
                        : ' [SNAP ALIGNED]';
                }
                else if (e.altKey) hudTxt += ' [FREE ALT]';
                document.getElementById('plan-cursor-hud').textContent = hudTxt;
                render2DPlan();
                render3D();
                return;
            }

            state.snappedPreview2D = computeSnappedTarget2D(wx, wy, e.altKey);
            let hudTxt = `X: ${state.snappedPreview2D.x} mm | Y: ${state.snappedPreview2D.y} mm | Z: ${state.snappedPreview2D.z} mm`;
            if (state.toolMode === 'penetrate' || state.toolMode === 'triple_drop') {
                const wd = computeNearbyWallDistances(state.snappedPreview2D.x, state.snappedPreview2D.y, slice, 5500);
                const parts = [];
                if (wd.west) parts.push(`W:${formatCmMm(wd.west.dist)}`);
                if (wd.east) parts.push(`E:${formatCmMm(wd.east.dist)}`);
                if (wd.north) parts.push(`N:${formatCmMm(wd.north.dist)}`);
                if (wd.south) parts.push(`S:${formatCmMm(wd.south.dist)}`);
                if (parts.length > 0) hudTxt += ` | Center→Wall ${parts.join(' ')}`;
            } else if (state.snappedPreview2D.snappedToPipe) {
                const sp = state.snappedPreview2D.snappedToPipe;
                hudTxt += sp.kind === 'fitting_port'
                    ? ` [SNAP ${sp.portId}]`
                    : (sp.vertEndTag ? ` [SNAP ${sp.vertEndTag} Z=${Math.round(sp.pt[2])}]` : ' [SNAP PIPE]');
            } else if (state.snappedPreview2D.snappedToWall) {
                hudTxt += ` [WALL ${state.snappedPreview2D.snappedToWall.wallId}]`;
            } else if (e.altKey) {
                hudTxt += ' [FREE ALT]';
            }
            document.getElementById('plan-cursor-hud').textContent = hudTxt;
            if (state.toolMode === 'route' || state.toolMode === 'penetrate' || state.toolMode === 'triple_drop') {
                render2DPlan();
                if (state.activeChain) render3D();
            }
        }
    });

    window.addEventListener('mouseup', () => {
        if (state.draggingNode || state.draggingFitting) {
            PipeStore.endBatch();
            syncUndoButtons();
        }
        if (state.pan2D) {
            state.pan2D = null;
            scheduleSaveLocation(true);
        }
        state.draggingNode = null;
        state.draggingFitting = null;
    });

    // 3D WebGL Orbit / Pan / Zoom
    let glDrag = null;
    glCanvas.addEventListener('contextmenu', e => e.preventDefault());
    glCanvas.addEventListener('mousedown', e => {
        glDrag = {
            mode: (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit',
            x: e.clientX, y: e.clientY,
            yaw: state.yaw, pitch: state.pitch,
            tx: state.target.x, ty: state.target.y, tz: state.target.z
        };
    });
    window.addEventListener('mousemove', e => {
        if (!glDrag) return;
        const dx = e.clientX - glDrag.x;
        const dy = e.clientY - glDrag.y;
        if (glDrag.mode === 'orbit') {
            state.yaw = glDrag.yaw - dx * 0.007;
            state.pitch = Math.max(-1.45, Math.min(1.48, glDrag.pitch + dy * 0.007));
        } else {
            const panScale = state.distance * 0.0014;
            const rx = -Math.sin(state.yaw), ry = Math.cos(state.yaw);
            state.target.x = glDrag.tx - dx * panScale * rx;
            state.target.y = glDrag.ty - dx * panScale * ry;
            state.target.z = glDrag.tz + dy * panScale;
        }
        render3D();
        scheduleSaveLocation(false);
    });
    window.addEventListener('mouseup', () => {
        if (glDrag) {
            glDrag = null;
            scheduleSaveLocation(true);
        }
    });
    glCanvas.addEventListener('wheel', e => {
        e.preventDefault();
        state.distance = Math.max(1.2, Math.min(34, state.distance * (e.deltaY > 0 ? 1.1 : 0.9)));
        render3D();
        scheduleSaveLocation(false);
    }, { passive: false });

    // Keyboard shortcuts (Delete/Backspace delete selected, Cmd/Ctrl+Z undo, Cmd+Shift+Z/Ctrl+Y redo, Esc, D, M, I, R, F)
    window.addEventListener('keydown', e => {
        const tgt = e.target;
        const isEditable = !!(tgt && (
            tgt.tagName === 'INPUT' ||
            tgt.tagName === 'TEXTAREA' ||
            tgt.tagName === 'SELECT' ||
            tgt.isContentEditable
        ));
        const keyLow = (e.key || '').toLowerCase();

        // Undo / Redo (Cmd+Z / Ctrl+Z, Cmd+Shift+Z / Ctrl+Y)
        if ((e.metaKey || e.ctrlKey) && !e.altKey) {
            if (keyLow === 'z') {
                if (isEditable) return;
                e.preventDefault();
                if (e.shiftKey) handleRedo();
                else handleUndo();
                return;
            }
            if (keyLow === 'y') {
                if (isEditable) return;
                e.preventDefault();
                handleRedo();
                return;
            }
            // Allow native browser shortcuts like Cmd+R, Cmd+F, Cmd+C, etc.
            return;
        }

        if (e.key === 'Escape') {
            if (versionModalMode) {
                closeVersionModal();
                return;
            }
            if (isEditable && tgt && typeof tgt.blur === 'function') {
                tgt.blur();
            }
            if (state.recuperatorsTabOpen) {
                closeRecuperatorsTab();
                render2DPlan();
                render3D();
                return;
            }
            if (state.heatPumpTabOpen) {
                closeHeatPumpTab();
                render2DPlan();
                render3D();
                return;
            }
            if (state.waterSoftenerTabOpen) {
                closeWaterSofteningTab();
                render2DPlan();
                render3D();
                return;
            }
            if (state.ductEnd) ductBuilder.setEnd(null);
            const hadChain = !!state.activeChain;
            const hadMeasure = !!(state.measure.pt1 || state.measure.pt2 || state.toolMode === 'measure');
            const hadLastFit = !!state.lastPlacedFitting;
            const wasSelect = (state.toolMode === 'select');

            if (hadChain) {
                state.activeChain = null;
                syncDefaultRouteZForUnattached();
            }
            if (hadLastFit) {
                state.lastPlacedFitting = null;
            }
            if (hadMeasure) {
                state.measure.pt1 = null;
                state.measure.pt2 = null;
                state.measure.hoverPt = null;
            }
            if (!wasSelect) {
                setToolMode('select');
                showToast('Mode: Select (Esc)');
            } else if (hadChain || hadMeasure || hadLastFit) {
                render2DPlan();
                render3D();
            }
            return;
        }

        if (isEditable) return;

        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (handleDeleteSelected()) {
                e.preventDefault();
            }
            return;
        }

        if (e.shiftKey && (e.code === 'Digit1' || e.key === '!')) {
            e.preventDefault();
            set2DViewMode('plan');
            scheduleSaveLocation(true);
            return;
        }
        if (e.shiftKey && (e.code === 'Digit2' || e.key === '@')) {
            e.preventDefault();
            set2DViewMode('front_xz');
            scheduleSaveLocation(true);
            return;
        }
        if (e.shiftKey && (e.code === 'Digit3' || e.key === '#')) {
            e.preventDefault();
            set2DViewMode('side_yz');
            scheduleSaveLocation(true);
            return;
        }

        if (keyLow === '1' && !e.shiftKey) {
            setActiveTrade('sewage');
        } else if (keyLow === '2' && !e.shiftKey) {
            setActiveTrade('water');
        } else if (keyLow === '3' && !e.shiftKey) {
            setActiveTrade('recuperation');
        } else if (keyLow === '4' && !e.shiftKey) {
            openRecuperatorsTab();
        } else if (keyLow === '5' && !e.shiftKey) {
            openHeatPumpTab();
        } else if (keyLow === '6' && !e.shiftKey) {
            openWaterSofteningTab();
        } else if (keyLow === 'v') {
            setToolMode('wall_riser');
            showToast('Mode: Vertical Wall Riser (V)');
        } else if (keyLow === 'r') {
            setToolMode('route');
            showToast('Mode: Route (R)');
        } else if (keyLow === 's') {
            setToolMode('select');
            showToast('Mode: Select (S)');
        } else if (keyLow === 'd') {
            handleDropActiveNodeThroughFloor();
        } else if (keyLow === 'm') {
            setToolMode('measure');
        } else if (keyLow === 'q') {
            if (state.toolMode === 'elbow') {
                cycleElbowAttachPort();
            }
        } else if (keyLow === 'i') {
            const nextDir = state.routeSlopeDir === 'down' ? 'up' : 'down';
            setSlopeDirection(nextDir);
            showToast(nextDir === 'up' ? 'Slope inverted: ↗ 1st Low → 2nd High' : 'Slope inverted: ↘ 1st High → 2nd Low');
        } else if (keyLow === 't') {
            if (state.toolMode === 'triple_drop') {
                toggleTripleSlotAxis();
            } else if (state.toolMode === 'elbow') {
                rotateActiveElbow(e.shiftKey ? 15 : 45);
            } else if (state.selectedPipeId && state.selectedFittingId) {
                const pipe = PipeStore.getById(state.selectedPipeId);
                const fit = pipe && (pipe.fittings || []).find(f => f.id === state.selectedFittingId);
                if (fit) {
                    PipeStore.updateFitting(pipe.id, fit.id, { yawDeg: (fit.yawDeg + (e.shiftKey ? 15 : 45)) % 360 });
                }
            } else {
                toggleTripleSlotAxis();
            }
        } else if (keyLow === 'f') {
            if (state.toolMode === 'elbow') {
                flipActiveElbow();
            } else if (state.selectedPipeId && state.selectedFittingId) {
                const pipe = PipeStore.getById(state.selectedPipeId);
                const fit = pipe && (pipe.fittings || []).find(f => f.id === state.selectedFittingId);
                if (fit) {
                    PipeStore.updateFitting(pipe.id, fit.id, { flip: !fit.flip });
                }
            }
        }
    });

    window.addEventListener('resize', () => {
        render3D();
    });

    // =================================================================
    // PERSISTENT LOCATION & VIEW STATE (REMEMBERS POSITION ON REFRESH)
    // =================================================================
    const LOCATION_STORAGE_KEY = 'jetski_plumbing_location_v1';
    let isRestoringLocation = false;
    let locationSaveTimer = null;

    function buildLocationSnapshot() {
        return {
            v: 1,
            roomScopeId: state.roomScopeId,
            layoutMode: state.layoutMode,
            activeTrade: state.activeTrade,
            activeSystem: state.activeSystem,
            lastSystemByTrade: { ...state.lastSystemByTrade },
            openCatalogTab: state.waterSoftenerTabOpen
                ? 'watersoftening'
                : (state.heatPumpTabOpen ? 'heatpump' : (state.recuperatorsTabOpen ? 'recuperators' : null)),
            view2DMode: state.view2DMode,
            elevCutY: Math.round(state.elevCutY),
            elevCutX: Math.round(state.elevCutX),
            elevFlip: Boolean(state.elevFlip),
            elevShowAllDepth: Boolean(state.elevShowAllDepth),
            vb: {
                x: Math.round(state.vb.x * 10) / 10,
                y: Math.round(state.vb.y * 10) / 10,
                w: Math.round(state.vb.w * 10) / 10,
                h: Math.round(state.vb.h * 10) / 10
            },
            cam3D: {
                yaw: Math.round(state.yaw * 10000) / 10000,
                pitch: Math.round(state.pitch * 10000) / 10000,
                distance: Math.round(state.distance * 1000) / 1000,
                target: {
                    x: Math.round(state.target.x * 1000) / 1000,
                    y: Math.round(state.target.y * 1000) / 1000,
                    z: Math.round(state.target.z * 1000) / 1000
                }
            },
            showFloorBelow: Boolean(state.showFloorBelow),
            showWalls3D: state.showWalls3D !== false,
            cutWallsLow: Boolean(state.cutWallsLow),
            ghostWalls: Boolean(state.ghostWalls),
            showDrawingLabels: Boolean(state.showDrawingLabels),
            showCeilingGrid: Boolean(state.showCeilingGrid),
            showConcreteSolid: Boolean(state.showConcreteSolid),
            showWallLayerGuides: Boolean(state.showWallLayerGuides),
            showInsulationSolid: Boolean(state.showInsulationSolid),
            showScreedSolid: Boolean(state.showScreedSolid),
            showFlooringSolid: Boolean(state.showFlooringSolid),
            visibleTrades: {
                sewage: state.visibleTrades.sewage !== false,
                water: state.visibleTrades.water !== false,
                recuperation: state.visibleTrades.recuperation !== false
            },
            ghostInactiveTrades: Boolean(state.ghostInactiveTrades),
            listOnlyActiveTrade: Boolean(state.listOnlyActiveTrade),
            activeDiameterMm: state.activeDiameterMm,
            activeLaggingMm: state.activeLaggingMm
        };
    }

    function saveLocationNow() {
        if (isRestoringLocation) return;
        if (locationSaveTimer) {
            clearTimeout(locationSaveTimer);
            locationSaveTimer = null;
        }
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(buildLocationSnapshot()));
            }
        } catch (err) {
            // Ignore storage quota/disabled errors
        }
    }

    function scheduleSaveLocation(immediate) {
        if (isRestoringLocation) return;
        if (immediate) {
            saveLocationNow();
            return;
        }
        if (locationSaveTimer) clearTimeout(locationSaveTimer);
        locationSaveTimer = setTimeout(saveLocationNow, 120);
    }

    function restoreSavedLocationState() {
        const res = { hasVb: false, hasCam3D: false, openCatalogTab: null };
        let raw = null;
        try {
            if (typeof localStorage !== 'undefined') {
                raw = localStorage.getItem(LOCATION_STORAGE_KEY);
            }
        } catch (err) {
            return res;
        }
        if (!raw) return res;
        let saved = null;
        try {
            saved = JSON.parse(raw);
        } catch (err) {
            return res;
        }
        if (!saved || typeof saved !== 'object') return res;

        isRestoringLocation = true;
        try {
            if (typeof saved.roomScopeId === 'string' && ROOM_SCOPES.some(r => r.id === saved.roomScopeId)) {
                state.roomScopeId = saved.roomScopeId;
                const rSel = document.getElementById('room-scope-select');
                if (rSel) rSel.value = state.roomScopeId;
                const sc = getActiveScope();
                const belowTag = document.getElementById('room-below-tag');
                if (belowTag) belowTag.textContent = sc.belowRooms || '';
            }
            if (['split', '2d', '3d'].includes(saved.layoutMode)) {
                state.layoutMode = saved.layoutMode;
                const stage = document.getElementById('center-stage');
                if (stage) stage.className = 'center-stage' + (state.layoutMode === '2d' ? ' mode-2d' : (state.layoutMode === '3d' ? ' mode-3d' : ''));
                const spBtn = document.getElementById('mode-split-btn');
                const m2Btn = document.getElementById('mode-2d-btn');
                const m3Btn = document.getElementById('mode-3d-btn');
                if (spBtn) spBtn.classList.toggle('active', state.layoutMode === 'split');
                if (m2Btn) m2Btn.classList.toggle('active', state.layoutMode === '2d');
                if (m3Btn) m3Btn.classList.toggle('active', state.layoutMode === '3d');
            }
            if (saved.lastSystemByTrade && typeof saved.lastSystemByTrade === 'object') {
                ['sewage', 'water', 'recuperation'].forEach(tr => {
                    const sId = saved.lastSystemByTrade[tr];
                    if (typeof sId === 'string' && PipeStore.ALLOWED_SEGMENT_SYSTEMS.includes(sId)) {
                        state.lastSystemByTrade[tr] = sId;
                    }
                });
            }
            if (['sewage', 'water', 'recuperation'].includes(saved.activeTrade)) {
                state.activeTrade = saved.activeTrade;
            }
            if (typeof saved.activeSystem === 'string' && PipeStore.ALLOWED_SEGMENT_SYSTEMS.includes(saved.activeSystem)) {
                state.activeSystem = saved.activeSystem;
            }
            if (Number.isFinite(Number(saved.activeDiameterMm)) && Number(saved.activeDiameterMm) >= 10 && Number(saved.activeDiameterMm) <= 300) {
                state.activeDiameterMm = Number(saved.activeDiameterMm);
            }
            if (Number.isFinite(Number(saved.activeLaggingMm)) && Number(saved.activeLaggingMm) >= 0 && Number(saved.activeLaggingMm) <= 50) {
                state.activeLaggingMm = Number(saved.activeLaggingMm);
            }
            if (['plan', 'front_xz', 'side_yz'].includes(saved.view2DMode)) {
                state.view2DMode = saved.view2DMode;
                document.querySelectorAll('#view2d-tabs .view2d-tab').forEach(btn => {
                    btn.classList.toggle('active', btn.getAttribute('data-v2d') === state.view2DMode);
                });
            }
            if (Number.isFinite(Number(saved.elevCutY))) state.elevCutY = Math.round(Number(saved.elevCutY));
            if (Number.isFinite(Number(saved.elevCutX))) state.elevCutX = Math.round(Number(saved.elevCutX));
            if (typeof saved.elevFlip === 'boolean') state.elevFlip = saved.elevFlip;
            if (typeof saved.elevShowAllDepth === 'boolean') state.elevShowAllDepth = saved.elevShowAllDepth;

            if (saved.vb && typeof saved.vb === 'object') {
                const vx = Number(saved.vb.x), vy = Number(saved.vb.y), vw = Number(saved.vb.w), vh = Number(saved.vb.h);
                if (Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vw) && Number.isFinite(vh) &&
                    vw >= 200 && vw <= 60000 && vh >= 200 && vh <= 60000) {
                    state.vb = { x: vx, y: vy, w: vw, h: vh };
                    res.hasVb = true;
                }
            }
            if (saved.cam3D && typeof saved.cam3D === 'object' && saved.cam3D.target && typeof saved.cam3D.target === 'object') {
                const cyaw = Number(saved.cam3D.yaw);
                const cpitch = Number(saved.cam3D.pitch);
                const cdist = Number(saved.cam3D.distance);
                const tx = Number(saved.cam3D.target.x);
                const ty = Number(saved.cam3D.target.y);
                const tz = Number(saved.cam3D.target.z);
                if ([cyaw, cpitch, cdist, tx, ty, tz].every(Number.isFinite)) {
                    state.yaw = cyaw;
                    state.pitch = Math.max(-1.45, Math.min(1.48, cpitch));
                    state.distance = Math.max(1.2, Math.min(34, cdist));
                    state.target = { x: tx, y: ty, z: tz };
                    res.hasCam3D = true;
                }
            }

            const boolMap = [
                ['showFloorBelow', 'toggle-floor-below'],
                ['cutWallsLow', 'toggle-cut-walls'],
                ['ghostWalls', 'toggle-ghost-walls'],
                ['showCeilingGrid', 'toggle-ceiling-grid'],
                ['showConcreteSolid', 'layer-concrete-solid'],
                ['showWallLayerGuides', 'layer-wall-guides'],
                ['showInsulationSolid', 'layer-insulation-solid'],
                ['showScreedSolid', 'layer-screed-solid'],
                ['showFlooringSolid', 'layer-flooring-solid']
            ];
            boolMap.forEach(([prop, elId]) => {
                if (typeof saved[prop] === 'boolean') {
                    state[prop] = saved[prop];
                    const el = document.getElementById(elId);
                    if (el) el.checked = saved[prop];
                }
            });
            if (typeof saved.showWalls3D === 'boolean') {
                state.showWalls3D = saved.showWalls3D;
                syncShowWalls3DUI();
            }
            if (typeof saved.showDrawingLabels === 'boolean') {
                state.showDrawingLabels = saved.showDrawingLabels;
                const chk = document.getElementById('toggle-drawing-labels');
                if (chk) chk.checked = state.showDrawingLabels;
                const btn = document.getElementById('plan-labels-btn');
                if (btn) btn.textContent = state.showDrawingLabels ? '🏷️ Labels: ON' : '🏷️ Labels: OFF';
            }
            if (saved.visibleTrades && typeof saved.visibleTrades === 'object') {
                ['sewage', 'water', 'recuperation'].forEach(tr => {
                    if (typeof saved.visibleTrades[tr] === 'boolean') {
                        state.visibleTrades[tr] = saved.visibleTrades[tr];
                    }
                });
            }
            if (typeof saved.ghostInactiveTrades === 'boolean') {
                state.ghostInactiveTrades = saved.ghostInactiveTrades;
            }
            if (typeof saved.listOnlyActiveTrade === 'boolean') {
                state.listOnlyActiveTrade = saved.listOnlyActiveTrade;
                const fBtn = document.getElementById('btn-list-filter-toggle');
                if (fBtn) fBtn.textContent = state.listOnlyActiveTrade ? `Only ${state.activeTrade}` : 'All Trades';
            }
            if (['recuperators', 'heatpump', 'watersoftening'].includes(saved.openCatalogTab)) {
                res.openCatalogTab = saved.openCatalogTab;
            }
        } finally {
            isRestoringLocation = false;
        }
        return res;
    }

    window.addEventListener('beforeunload', saveLocationNow);
    window.addEventListener('pagehide', saveLocationNow);

    // =================================================================
    // MULTI-VERSION MEP SETUP SWITCHER & NAMING MODAL
    // =================================================================
    let versionModalMode = null; // 'duplicate' | 'new_empty' | 'rename' | 'delete' | null

    function syncVersionSwitcherUI() {
        const sel = document.getElementById('version-select');
        const delBtn = document.getElementById('btn-version-delete');
        if (!sel || typeof PipeStore.getVersions !== 'function') return;
        const versions = PipeStore.getVersions();
        const active = PipeStore.getActiveVersion();
        sel.replaceChildren();
        versions.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v.id;
            const totalItems = (v.segmentCount || 0) + (v.fittingCount || 0);
            opt.textContent = totalItems > 0 ? `${v.name} (${v.pipeCount} runs)` : `${v.name} (empty)`;
            sel.appendChild(opt);
        });
        if (active) sel.value = active.id;
        if (delBtn) delBtn.disabled = versions.length <= 1;
    }

    function openVersionModal(mode) {
        const backdrop = document.getElementById('version-modal-backdrop');
        const titleEl = document.getElementById('version-modal-title');
        const descEl = document.getElementById('version-modal-desc');
        const inputWrap = document.getElementById('version-modal-input-wrap');
        const nameInput = document.getElementById('version-modal-name-input');
        const errEl = document.getElementById('version-modal-error');
        const confirmBtn = document.getElementById('btn-version-modal-confirm');
        if (!backdrop || !titleEl || !descEl || !confirmBtn) return;

        const versions = PipeStore.getVersions();
        const active = PipeStore.getActiveVersion();
        if (mode === 'delete' && versions.length <= 1) {
            showToast('At least one setup version must remain');
            return;
        }

        versionModalMode = mode;
        if (errEl) {
            errEl.textContent = '';
            errEl.classList.add('trade-hidden');
        }
        confirmBtn.classList.remove('danger', 'active', 'emerald');

        if (mode === 'duplicate') {
            titleEl.textContent = '⧉ Duplicate Current Setup';
            descEl.textContent = `Creates an independent copy of "${active.name}" including all sewage, water, recuperation pipes, elbows, and placed equipment.`;
            if (inputWrap) inputWrap.classList.remove('trade-hidden');
            if (nameInput) nameInput.value = `${active.name} Copy`.slice(0, 60);
            confirmBtn.textContent = 'Duplicate Setup';
            confirmBtn.classList.add('active');
        } else if (mode === 'new_empty') {
            titleEl.textContent = '+ Create New Empty Setup';
            descEl.textContent = 'Starts a completely blank plumbing & MEP layout (0 pipes, 0 devices). Your other setups stay saved and untouched.';
            if (inputWrap) inputWrap.classList.remove('trade-hidden');
            if (nameInput) nameInput.value = `Setup ${versions.length + 1}`;
            confirmBtn.textContent = 'Create Empty Setup';
            confirmBtn.classList.add('emerald', 'active');
        } else if (mode === 'rename') {
            titleEl.textContent = '✎ Rename Active Setup';
            descEl.textContent = `Enter a new display name for "${active.name}".`;
            if (inputWrap) inputWrap.classList.remove('trade-hidden');
            if (nameInput) nameInput.value = active.name;
            confirmBtn.textContent = 'Save Name';
            confirmBtn.classList.add('active');
        } else if (mode === 'delete') {
            titleEl.textContent = '🗑 Delete Setup Version';
            descEl.textContent = `Delete "${active.name}" (${active.pipeCount} runs, ${active.segmentCount} segments, ${active.fittingCount} fittings/devices)? Other setups remain untouched.`;
            if (inputWrap) inputWrap.classList.add('trade-hidden');
            confirmBtn.textContent = 'Delete Setup';
            confirmBtn.classList.add('danger');
        }

        backdrop.classList.remove('trade-hidden');
        if (mode !== 'delete' && nameInput) {
            if (typeof nameInput.focus === 'function') nameInput.focus();
            if (typeof nameInput.select === 'function') nameInput.select();
        }
    }

    function closeVersionModal() {
        const backdrop = document.getElementById('version-modal-backdrop');
        if (backdrop) backdrop.classList.add('trade-hidden');
        versionModalMode = null;
    }

    function resetSelectionForVersionChange() {
        state.activeChain = null;
        state.lastPlacedFitting = null;
        state.selectedPipeId = null;
        state.selectedSegId = null;
        state.selectedFittingId = null;
        hasInitializedSelection = false;
    }

    function submitVersionModal() {
        const mode = versionModalMode;
        if (!mode) return;
        const nameInput = document.getElementById('version-modal-name-input');
        const errEl = document.getElementById('version-modal-error');
        const active = PipeStore.getActiveVersion();

        if (mode !== 'delete') {
            const rawName = nameInput ? String(nameInput.value || '').trim() : '';
            if (!rawName) {
                if (errEl) {
                    errEl.textContent = 'Please enter a setup name.';
                    errEl.classList.remove('trade-hidden');
                }
                if (nameInput && typeof nameInput.focus === 'function') nameInput.focus();
                return;
            }
            if (mode === 'duplicate') {
                resetSelectionForVersionChange();
                const created = PipeStore.duplicateActiveVersion(rawName);
                closeVersionModal();
                syncVersionSwitcherUI();
                if (created) showToast(`Duplicated into "${created.name}"`);
                return;
            }
            if (mode === 'new_empty') {
                resetSelectionForVersionChange();
                const created = PipeStore.createEmptyVersion(rawName);
                closeVersionModal();
                syncVersionSwitcherUI();
                if (created) showToast(`Created empty setup "${created.name}"`);
                return;
            }
            if (mode === 'rename' && active) {
                const updated = PipeStore.renameVersion(active.id, rawName);
                closeVersionModal();
                syncVersionSwitcherUI();
                if (updated) showToast(`Renamed setup to "${updated.name}"`);
                return;
            }
        } else if (active) {
            resetSelectionForVersionChange();
            const res = PipeStore.deleteVersion(active.id);
            closeVersionModal();
            syncVersionSwitcherUI();
            if (res && res.activeVersion) {
                showToast(`Deleted "${active.name}" — switched to "${res.activeVersion.name}"`);
            }
        }
    }

    const verSelEl = document.getElementById('version-select');
    if (verSelEl) {
        verSelEl.addEventListener('change', e => {
            const nextId = e.target.value;
            resetSelectionForVersionChange();
            const switched = PipeStore.switchVersion(nextId);
            syncVersionSwitcherUI();
            if (switched) showToast(`Switched to setup "${switched.name}"`);
        });
    }
    const verDupBtn = document.getElementById('btn-version-duplicate');
    if (verDupBtn) verDupBtn.addEventListener('click', () => openVersionModal('duplicate'));
    const verNewBtn = document.getElementById('btn-version-new');
    if (verNewBtn) verNewBtn.addEventListener('click', () => openVersionModal('new_empty'));
    const verRenBtn = document.getElementById('btn-version-rename');
    if (verRenBtn) verRenBtn.addEventListener('click', () => openVersionModal('rename'));
    const verDelBtn = document.getElementById('btn-version-delete');
    if (verDelBtn) verDelBtn.addEventListener('click', () => openVersionModal('delete'));
    const verModalClose = document.getElementById('btn-version-modal-close');
    if (verModalClose) verModalClose.addEventListener('click', closeVersionModal);
    const verModalCancel = document.getElementById('btn-version-modal-cancel');
    if (verModalCancel) verModalCancel.addEventListener('click', closeVersionModal);
    const verModalConfirm = document.getElementById('btn-version-modal-confirm');
    if (verModalConfirm) verModalConfirm.addEventListener('click', submitVersionModal);
    const verModalBackdrop = document.getElementById('version-modal-backdrop');
    if (verModalBackdrop) {
        verModalBackdrop.addEventListener('click', e => {
            if (e.target === verModalBackdrop) closeVersionModal();
        });
    }
    const verModalInput = document.getElementById('version-modal-name-input');
    if (verModalInput) {
        verModalInput.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submitVersionModal();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeVersionModal();
            }
        });
    }

    // Initialize
    populateRoomDropdown();
    const restoredLoc = restoreSavedLocationState();
    syncHrvModelSelectorUI();
    syncWallRiserPresetsForFloor();
    syncFloorLayerSidebarUI();
    syncTradeUI();
    if (restoredLoc.hasVb || restoredLoc.hasCam3D || restoredLoc.openCatalogTab) {
        const spRestored = PipeStore.getSystemSpec(state.activeSystem);
        const sysTag = document.getElementById('active-system-tag');
        if (sysTag && spRestored) sysTag.textContent = `${spRestored.icon} ${spRestored.code}`;
        document.querySelectorAll('#water-system-btn-group .ctrl-btn, #recup-system-btn-group .ctrl-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-sys') === state.activeSystem);
        });
    }
    syncDefaultRouteZForUnattached();
    syncView2DSubbarUI();
    syncVersionSwitcherUI();
    initWebGL();
    if (!restoredLoc.hasVb) fit2DToScope();
    if (!restoredLoc.hasCam3D) fit3DToScope('iso');
    if (restoredLoc.openCatalogTab === 'recuperators') openRecuperatorsTab();
    else if (restoredLoc.openCatalogTab === 'heatpump') openHeatPumpTab();
    else if (restoredLoc.openCatalogTab === 'watersoftening') openWaterSofteningTab();
    PipeStore.subscribe(() => {
        refreshPipesFromStore();
        syncVersionSwitcherUI();
        if (state.recuperatorsTabOpen) renderRecuperatorsCatalogView();
        if (state.heatPumpTabOpen) renderHeatPumpCatalogView();
        if (state.waterSoftenerTabOpen) renderWaterSofteningCatalogView();
    });
    if (typeof PipeStore.subscribeVersions === 'function') {
        PipeStore.subscribeVersions(() => {
            syncVersionSwitcherUI();
        });
    }
    refreshPipesFromStore();
})();
