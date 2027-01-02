/**
 * pipes.js - Canonical Default Values and Catalog for Plastic Sewage Pipes (PVC-U / KG)
 * Separated per entity type. Runtime additions, segment edits, and floor penetrations
 * are persisted via PersistenceService (js/persistence.js) under entity type 'pipes'.
 *
 * Coordinate System (Canonical mm, Z-up):
 * - X axis: East (0) -> West (20,705 mm)
 * - Y axis: North (0) -> South (21,130 mm)
 * - Z axis: Vertical elevation above finished Ground Floor (+0.00 m = 0 mm)
 *   - Basement floor: -2,470 mm
 *   - Ground floor: 0 mm
 *   - Suspended kitchen/dining ceiling: 2,800..2,815 mm
 *   - FLOOR_UPPER_CONCRETE (20 cm): 2,960..3,160 mm
 *   - FLOOR_UPPER_INSULATION (8 cm): 3,160..3,240 mm
 *   - FLOOR_UPPER_SCREED (7 cm): 3,240..3,310 mm
 *   - FLOOR_UPPER_FLOORING (2 cm): 3,310..3,330 mm
 */
(function (root, factory) {
    const data = factory();
    if (typeof module === 'object' && typeof module.exports === 'object') {
        module.exports = data;
    } else {
        root.DEFAULT_PIPES_DATA = data;
        root.BUILDING_PIPES_DATA = data;
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const trades = [
        {
            id: 'sewage',
            name: 'Sewage (Kanalizacja)',
            shortName: 'Sewage',
            icon: '🟠',
            colorHex: '#ea580c',
            systems: ['sewage'],
            defaultSystem: 'sewage'
        },
        {
            id: 'water',
            name: 'Water (Woda ZW/CWU)',
            shortName: 'Water',
            icon: '💧',
            colorHex: '#2563eb',
            systems: ['cold_water', 'hot_water', 'recirculation'],
            defaultSystem: 'cold_water'
        },
        {
            id: 'recuperation',
            name: 'Recuperation (Rekuperacja MVHR)',
            shortName: 'Recuperation',
            icon: '🌀',
            colorHex: '#06b6d4',
            systems: ['recup_supply', 'recup_extract', 'recup_intake', 'recup_exhaust'],
            defaultSystem: 'recup_supply'
        }
    ];

    const systems = {
        sewage: {
            id: 'sewage',
            trade: 'sewage',
            name: 'Sewage (PVC-U / KG Orange)',
            shortName: 'Sewage (PVC-U)',
            code: 'KAN',
            icon: '🟠',
            isWater: false,
            isRecuperation: false,
            materialId: 'pvc_u_kg_orange',
            standard: 'PN-EN 1401 / PN-EN 1451',
            colorHex: '#ea580c',
            colorRgb: [0.92, 0.35, 0.05],
            highlightHex: '#fed7aa',
            borderHex: '#7c2d12',
            socketColorHex: '#c2410c',
            socketColorRgb: [0.78, 0.27, 0.04],
            gasketColorHex: '#1e293b',
            gasketColorRgb: [0.12, 0.16, 0.22],
            sleeveColorHex: '#e11d48',
            sleeveColorRgb: [0.88, 0.15, 0.28],
            diameters: [50, 75, 110, 160],
            defaultDiameterMm: 110,
            defaultSlopePct: 2
        },
        cold_water: {
            id: 'cold_water',
            trade: 'water',
            name: 'Cold Water (ZW — PEX/PP-R Blue)',
            shortName: 'Cold Water',
            code: 'ZW',
            icon: '🔵',
            isWater: true,
            isRecuperation: false,
            materialId: 'pex_ppr_cold_blue',
            standard: 'PN-EN ISO 15874 / 21003',
            colorHex: '#2563eb',
            colorRgb: [0.15, 0.44, 0.95],
            highlightHex: '#bfdbfe',
            borderHex: '#1e3a8a',
            socketColorHex: '#1d4ed8',
            socketColorRgb: [0.11, 0.32, 0.84],
            gasketColorHex: '#cbd5e1',
            gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#0284c7',
            sleeveColorRgb: [0.06, 0.56, 0.86],
            diameters: [16, 20, 25, 32, 40],
            defaultDiameterMm: 20,
            defaultSlopePct: 0
        },
        hot_water: {
            id: 'hot_water',
            trade: 'water',
            name: 'Hot Water (CWU — PEX/PP-R Red)',
            shortName: 'Hot Water',
            code: 'CWU',
            icon: '🔴',
            isWater: true,
            isRecuperation: false,
            materialId: 'pex_ppr_hot_red',
            standard: 'PN-EN ISO 15874 / 21003',
            colorHex: '#dc2626',
            colorRgb: [0.89, 0.17, 0.19],
            highlightHex: '#fecaca',
            borderHex: '#7f1d1d',
            socketColorHex: '#b91c1c',
            socketColorRgb: [0.73, 0.11, 0.13],
            gasketColorHex: '#cbd5e1',
            gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#e11d48',
            sleeveColorRgb: [0.88, 0.15, 0.28],
            diameters: [16, 20, 25, 32, 40],
            defaultDiameterMm: 20,
            defaultSlopePct: 0
        },
        recirculation: {
            id: 'recirculation',
            trade: 'water',
            name: 'Recirculation / Warm Return (CWU-C Violet)',
            shortName: 'Recirculation',
            code: 'CYRK',
            icon: '🟣',
            isWater: true,
            isRecuperation: false,
            materialId: 'pex_ppr_recirc_violet',
            standard: 'PN-EN ISO 15874 / 21003',
            colorHex: '#9333ea',
            colorRgb: [0.60, 0.23, 0.94],
            highlightHex: '#e9d5ff',
            borderHex: '#4c1d95',
            socketColorHex: '#7e22ce',
            socketColorRgb: [0.49, 0.14, 0.82],
            gasketColorHex: '#cbd5e1',
            gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#a855f7',
            sleeveColorRgb: [0.66, 0.33, 0.96],
            diameters: [16, 20, 25, 32, 40],
            defaultDiameterMm: 16,
            defaultSlopePct: 0
        },
        recup_supply: {
            id: 'recup_supply',
            trade: 'recuperation',
            name: 'Supply Air (Nawiew — SUP Cyan)',
            shortName: 'Supply (SUP)',
            code: 'SUP',
            icon: '🩵',
            isWater: false,
            isRecuperation: true,
            materialId: 'hvac_duct_supply',
            standard: 'PN-EN 13779 / PE-FLEX / Spiro',
            colorHex: '#06b6d4',
            colorRgb: [0.06, 0.72, 0.85],
            highlightHex: '#a5f3fc',
            borderHex: '#155e75',
            socketColorHex: '#0891b2',
            socketColorRgb: [0.08, 0.56, 0.70],
            gasketColorHex: '#94a3b8',
            gasketColorRgb: [0.62, 0.67, 0.74],
            sleeveColorHex: '#06b6d4',
            sleeveColorRgb: [0.06, 0.72, 0.85],
            diameters: [75, 90, 100, 125, 160, 200, 250],
            defaultDiameterMm: 75,
            defaultSlopePct: 0
        },
        recup_extract: {
            id: 'recup_extract',
            trade: 'recuperation',
            name: 'Extract Air (Wywiew — ETA Gold)',
            shortName: 'Extract (ETA)',
            code: 'ETA',
            icon: '🟡',
            isWater: false,
            isRecuperation: true,
            materialId: 'hvac_duct_extract',
            standard: 'PN-EN 13779 / PE-FLEX / Spiro',
            colorHex: '#eab308',
            colorRgb: [0.92, 0.72, 0.08],
            highlightHex: '#fef08a',
            borderHex: '#854d0e',
            socketColorHex: '#ca8a04',
            socketColorRgb: [0.78, 0.56, 0.06],
            gasketColorHex: '#94a3b8',
            gasketColorRgb: [0.62, 0.67, 0.74],
            sleeveColorHex: '#eab308',
            sleeveColorRgb: [0.92, 0.72, 0.08],
            diameters: [75, 90, 100, 125, 160, 200, 250],
            defaultDiameterMm: 75,
            defaultSlopePct: 0
        },
        recup_intake: {
            id: 'recup_intake',
            trade: 'recuperation',
            name: 'Outdoor Fresh Intake (Czerpnia — ODA Emerald)',
            shortName: 'Intake (ODA)',
            code: 'ODA',
            icon: '🟢',
            isWater: false,
            isRecuperation: true,
            materialId: 'hvac_duct_intake',
            standard: 'PN-EN 13779 / Insulated Spiro / EPP',
            colorHex: '#10b981',
            colorRgb: [0.08, 0.73, 0.51],
            highlightHex: '#a7f3d0',
            borderHex: '#065f46',
            socketColorHex: '#059669',
            socketColorRgb: [0.05, 0.58, 0.40],
            gasketColorHex: '#cbd5e1',
            gasketColorRgb: [0.74, 0.78, 0.84],
            sleeveColorHex: '#10b981',
            sleeveColorRgb: [0.08, 0.73, 0.51],
            diameters: [125, 160, 200, 250],
            defaultDiameterMm: 200,
            defaultSlopePct: 0
        },
        recup_exhaust: {
            id: 'recup_exhaust',
            trade: 'recuperation',
            name: 'Exhaust Air (Wyrzut — EHA Bronze)',
            shortName: 'Exhaust (EHA)',
            code: 'EHA',
            icon: '🟤',
            isWater: false,
            isRecuperation: true,
            materialId: 'hvac_duct_exhaust',
            standard: 'PN-EN 13779 / Insulated Spiro / EPP',
            colorHex: '#b45309',
            colorRgb: [0.72, 0.36, 0.09],
            highlightHex: '#fde68a',
            borderHex: '#78350f',
            socketColorHex: '#92400e',
            socketColorRgb: [0.58, 0.27, 0.06],
            gasketColorHex: '#cbd5e1',
            gasketColorRgb: [0.74, 0.78, 0.84],
            sleeveColorHex: '#b45309',
            sleeveColorRgb: [0.72, 0.36, 0.09],
            diameters: [125, 160, 200, 250],
            defaultDiameterMm: 200,
            defaultSlopePct: 0
        }
    };

    const ductPresets = [
        // PE-FLEX Semi-Rigid Round (radial distribution from manifold to rooms)
        { id: 'peflex_75', group: 'peflex', label: 'PE-FLEX Ø75', profile: 'round', diameterMm: 75, widthMm: 75, heightMm: 75, ductType: 'peflex', usage: 'Standard semi-rigid radial duct (fits inside 8 cm insulation, ~30 m³/h)' },
        { id: 'peflex_90', group: 'peflex', label: 'PE-FLEX Ø90', profile: 'round', diameterMm: 90, widthMm: 90, heightMm: 90, ductType: 'peflex', usage: 'High-flow semi-rigid radial duct (~45–50 m³/h)' },
        // Spiro Rigid Round Galvanized / EPP (main trunks & HRV connections)
        { id: 'spiro_100', group: 'spiro', label: 'Spiro Ø100', profile: 'round', diameterMm: 100, widthMm: 100, heightMm: 100, ductType: 'spiro', usage: 'Small galvanized branch / single diffuser drop' },
        { id: 'spiro_125', group: 'spiro', label: 'Spiro Ø125', profile: 'round', diameterMm: 125, widthMm: 125, heightMm: 125, ductType: 'spiro', usage: 'Standard galvanized diffuser / zone trunk' },
        { id: 'spiro_160', group: 'spiro', label: 'Spiro Ø160', profile: 'round', diameterMm: 160, widthMm: 160, heightMm: 160, ductType: 'spiro', usage: 'Main floor manifold trunk / compact HRV spigot' },
        { id: 'spiro_200', group: 'spiro', label: 'Spiro Ø200', profile: 'round', diameterMm: 200, widthMm: 200, heightMm: 200, ductType: 'spiro', usage: 'Primary HRV trunk (ODA/EHA/SUP/ETA — 400–600 m³/h)' },
        { id: 'spiro_250', group: 'spiro', label: 'Spiro Ø250', profile: 'round', diameterMm: 250, widthMm: 250, heightMm: 250, ductType: 'spiro', usage: 'High-capacity central HRV header (600–900 m³/h)' },
        // Flat / Oval Low-Profile (floor insulation, wall chase, ultra-slim ceiling void)
        { id: 'oval_52x117', group: 'oval', label: 'Oval 52×117', profile: 'oval', diameterMm: 75, widthMm: 117, heightMm: 52, ductType: 'oval', usage: 'Vasco / PE-FLEX flat oval (only 5.2 cm tall — fits easily in 8 cm floor insulation!)' },
        { id: 'oval_60x120', group: 'oval', label: 'Flat 60×120', profile: 'oval', diameterMm: 90, widthMm: 120, heightMm: 60, ductType: 'oval', usage: 'Low-profile 6 cm flat oval duct for screed/insulation or slim ceiling' },
        { id: 'oval_75x150', group: 'oval', label: 'Oval 75×150', profile: 'oval', diameterMm: 100, widthMm: 150, heightMm: 75, ductType: 'oval', usage: 'High-flow flat oval duct (7.5 cm tall)' },
        { id: 'oval_60x204', group: 'oval', label: 'Flat 60×204', profile: 'oval', diameterMm: 125, widthMm: 204, heightMm: 60, ductType: 'oval', usage: 'Wide 6 cm slim ceiling/wall duct (Ø125 equivalent)' },
        // Rectangular Galvanized Metal Trunks (suspended ceilings & shafts)
        { id: 'rect_200x90', group: 'rect', label: 'Rect 200×90', profile: 'rect', diameterMm: 160, widthMm: 200, heightMm: 90, ductType: 'rect', usage: 'Flat galvanized duct, fits the 8×75 flat box (9 cm tall)' },
        { id: 'rect_200x100', group: 'rect', label: 'Rect 200×100', profile: 'rect', diameterMm: 160, widthMm: 200, heightMm: 100, ductType: 'rect', usage: 'Low-profile galvanized ceiling trunk (10 cm tall)' },
        { id: 'rect_250x150', group: 'rect', label: 'Rect 250×150', profile: 'rect', diameterMm: 200, widthMm: 250, heightMm: 150, ductType: 'rect', usage: 'Main rectangular corridor/ceiling trunk' },
        { id: 'rect_300x150', group: 'rect', label: 'Rect 300×150', profile: 'rect', diameterMm: 250, widthMm: 300, heightMm: 150, ductType: 'rect', usage: 'High-capacity central rectangular trunk' }
    ];

    const tripleSlotSpec = {
        pitchMm: 90,
        minGapMm: 40,
        marginMm: 42,
        minLengthMm: 260,
        minWidthMm: 100,
        frameThicknessMm: 10,
        sleeveColorHex: '#db2777',
        sleeveColorRgb: [0.86, 0.20, 0.49],
        defaultColdDn: 20,
        defaultHotDn: 20,
        defaultRecircDn: 16
    };

    const materialSpec = {
        id: 'pvc_u_kg_orange',
        name: 'PVC-U / PP Sewage Plastic (KG Orange)',
        shortName: 'Orange PVC-U',
        standard: 'PN-EN 1401 / PN-EN 1451',
        colorHex: '#ea580c',
        colorRgb: [0.92, 0.35, 0.05],
        socketColorHex: '#c2410c',
        socketColorRgb: [0.78, 0.27, 0.04],
        gasketColorHex: '#1e293b',
        gasketColorRgb: [0.12, 0.16, 0.22],
        sleeveColorHex: '#e11d48',
        sleeveColorRgb: [0.88, 0.15, 0.28]
    };

    const diameters = {
        16: {
            dn: 16,
            outerMm: 16,
            wallThicknessMm: 2.0,
            socketOuterMm: 22,
            socketLengthMm: 26,
            recommendedSlopePct: 0,
            systemGroup: 'water',
            label: 'Ø 16 mm (PEX/PP-R)',
            usage: 'Single fixture water branch or hot recirculation return'
        },
        20: {
            dn: 20,
            outerMm: 20,
            wallThicknessMm: 2.3,
            socketOuterMm: 27,
            socketLengthMm: 30,
            recommendedSlopePct: 0,
            systemGroup: 'water',
            label: 'Ø 20 mm (PEX/PP-R)',
            usage: 'Standard Cold / Hot bathroom water supply or riser'
        },
        25: {
            dn: 25,
            outerMm: 25,
            wallThicknessMm: 2.8,
            socketOuterMm: 33,
            socketLengthMm: 34,
            recommendedSlopePct: 0,
            systemGroup: 'water',
            label: 'Ø 25 mm (PEX/PP-R)',
            usage: 'Floor distribution manifold / multi-bath water riser'
        },
        32: {
            dn: 32,
            outerMm: 32,
            wallThicknessMm: 3.6,
            socketOuterMm: 42,
            socketLengthMm: 40,
            recommendedSlopePct: 0,
            systemGroup: 'water',
            label: 'Ø 32 mm (PEX/PP-R)',
            usage: 'Main domestic water supply trunk'
        },
        40: {
            dn: 40,
            outerMm: 40,
            wallThicknessMm: 4.5,
            socketOuterMm: 52,
            socketLengthMm: 46,
            recommendedSlopePct: 0,
            systemGroup: 'water',
            label: 'Ø 40 mm (PEX/PP-R / Main)',
            usage: 'High-flow main water header / heat-pump primary supply & return'
        },
        50: {
            dn: 50,
            outerMm: 50,
            wallThicknessMm: 1.8,
            socketOuterMm: 58,
            socketLengthMm: 48,
            recommendedSlopePct: 2.0,
            systemGroup: 'sewage',
            label: 'Ø 50 mm (DN 50)',
            usage: 'Basin, shower, sink, washing machine branch'
        },
        75: {
            dn: 75,
            outerMm: 75,
            wallThicknessMm: 2.2,
            socketOuterMm: 86,
            socketLengthMm: 54,
            recommendedSlopePct: 2.0,
            systemGroup: 'sewage',
            label: 'Ø 75 mm (DN 75)',
            usage: 'Multi-fixture bathroom collector / tub branch'
        },
        90: {
            dn: 90,
            outerMm: 90,
            wallThicknessMm: 2.0,
            socketOuterMm: 98,
            socketLengthMm: 46,
            recommendedSlopePct: 0,
            systemGroup: 'recuperation',
            label: 'Ø 90 mm (PE-FLEX)',
            usage: 'High-flow semi-rigid recuperation radial duct'
        },
        100: {
            dn: 100,
            outerMm: 100,
            wallThicknessMm: 0.6,
            socketOuterMm: 106,
            socketLengthMm: 44,
            recommendedSlopePct: 0,
            systemGroup: 'recuperation',
            label: 'Ø 100 mm (Spiro)',
            usage: 'Galvanized round ventilation branch'
        },
        110: {
            dn: 110,
            outerMm: 110,
            wallThicknessMm: 3.2,
            socketOuterMm: 124,
            socketLengthMm: 64,
            recommendedSlopePct: 2.0,
            systemGroup: 'sewage',
            label: 'Ø 110 mm (DN 110)',
            usage: 'WC drain, main vertical stack (pion), slab penetration'
        },
        125: {
            dn: 125,
            outerMm: 125,
            wallThicknessMm: 0.6,
            socketOuterMm: 133,
            socketLengthMm: 48,
            recommendedSlopePct: 0,
            systemGroup: 'recuperation',
            label: 'Ø 125 mm (Spiro)',
            usage: 'Standard ventilation anemostat / zone trunk'
        },
        160: {
            dn: 160,
            outerMm: 160,
            wallThicknessMm: 4.0,
            socketOuterMm: 178,
            socketLengthMm: 78,
            recommendedSlopePct: 1.5,
            systemGroup: 'sewage',
            label: 'Ø 160 mm (DN 160)',
            usage: 'Main house sewage collector or recuperation manifold trunk'
        },
        200: {
            dn: 200,
            outerMm: 200,
            wallThicknessMm: 0.7,
            socketOuterMm: 212,
            socketLengthMm: 60,
            recommendedSlopePct: 0,
            systemGroup: 'recuperation',
            label: 'Ø 200 mm (Spiro / EPP)',
            usage: 'Primary HRV trunk (ODA / EHA / SUP / ETA)'
        },
        250: {
            dn: 250,
            outerMm: 250,
            wallThicknessMm: 0.8,
            socketOuterMm: 264,
            socketLengthMm: 68,
            recommendedSlopePct: 0,
            systemGroup: 'recuperation',
            label: 'Ø 250 mm (Spiro / EPP)',
            usage: 'High-flow central HRV unit header / manifold main'
        }
    };

    const lowerFloorLayers = [
        {
            id: 'FLOOR_LOWER_CONCRETE',
            label: 'Lower Concrete Slab (20 cm, excl. basement)',
            shortLabel: 'Concrete 20 cm',
            zBottom: -420,
            zTop: -220,
            thicknessMm: 200,
            colorHex: '#64748b',
            colorRgb: [0.50, 0.56, 0.64]
        },
        {
            id: 'FLOOR_LOWER_INSULATION',
            label: 'Lower Thermal Insulation (13 cm)',
            shortLabel: 'Insulation 13 cm',
            zBottom: -220,
            zTop: -90,
            thicknessMm: 130,
            colorHex: '#facc15',
            colorRgb: [0.96, 0.80, 0.24]
        },
        {
            id: 'FLOOR_LOWER_SCREED',
            label: 'Lower Cement Screed (7 cm)',
            shortLabel: 'Screed 7 cm',
            zBottom: -90,
            zTop: -20,
            thicknessMm: 70,
            colorHex: '#cbd5e1',
            colorRgb: [0.76, 0.77, 0.74]
        },
        {
            id: 'FLOOR_LOWER_FLOORING',
            label: 'Lower Finished Flooring (2 cm)',
            shortLabel: 'Flooring 2 cm',
            zBottom: -20,
            zTop: 0,
            thicknessMm: 20,
            colorHex: '#f59e0b',
            colorRgb: [0.78, 0.60, 0.40]
        }
    ];

    const upperFloorLayers = [
        {
            id: 'FLOOR_UPPER_CONCRETE',
            label: 'Concrete Block (20 cm)',
            shortLabel: 'Concrete 20 cm',
            zBottom: 2960,
            zTop: 3160,
            thicknessMm: 200,
            colorHex: '#94a3b8',
            colorRgb: [0.55, 0.59, 0.65]
        },
        {
            id: 'FLOOR_UPPER_INSULATION',
            label: 'Thermal Insulation (8 cm)',
            shortLabel: 'Insulation 8 cm',
            zBottom: 3160,
            zTop: 3240,
            thicknessMm: 80,
            colorHex: '#facc15',
            colorRgb: [0.96, 0.80, 0.24]
        },
        {
            id: 'FLOOR_UPPER_SCREED',
            label: 'Cement Screed (7 cm)',
            shortLabel: 'Screed 7 cm',
            zBottom: 3240,
            zTop: 3310,
            thicknessMm: 70,
            colorHex: '#cbd5e1',
            colorRgb: [0.76, 0.77, 0.74]
        },
        {
            id: 'FLOOR_UPPER_FLOORING',
            label: 'Finished Flooring (2 cm)',
            shortLabel: 'Flooring 2 cm',
            zBottom: 3310,
            zTop: 3330,
            thicknessMm: 20,
            colorHex: '#f59e0b',
            colorRgb: [0.78, 0.60, 0.40]
        }
    ];

    // Exact canonical room bounds (mm) derived from data/walls.js interior faces
    const roomScopes = [
        {
            id: '1.02_1.03',
            code: '1.02 + 1.03',
            name: 'Upper Bathrooms (1.02 & 1.03 Łazienki)',
            floor: 'first',
            wetRoom: true,
            xMin: 10575, xMax: 15555, yMin: 2790, yMax: 7120,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.13 Kuchnia / 0.03 Kotłownia / 0.06 WC'
        },
        {
            id: '1.02',
            code: '1.02',
            name: '1.02 Łazienka (Master Bath)',
            floor: 'first',
            wetRoom: true,
            xMin: 10575, xMax: 13175, yMin: 2790, yMax: 7120,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.13 Kuchnia & 0.03 Kotłownia'
        },
        {
            id: '1.03',
            code: '1.03',
            name: '1.03 Łazienka (Kids Bath)',
            floor: 'first',
            wetRoom: true,
            xMin: 13055, xMax: 15555, yMin: 2790, yMax: 7120,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.03 Kotłownia, 0.06 WC & 0.01 Garaż'
        },
        {
            id: '1.01',
            code: '1.01',
            name: '1.01 Sypialnia (Master Bedroom)',
            floor: 'first',
            wetRoom: false,
            xMin: 6115, xMax: 10695, yMin: 2790, yMax: 7120,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.13 Kuchnia'
        },
        {
            id: '1.05',
            code: '1.05',
            name: '1.05 Pokój NW',
            floor: 'first',
            wetRoom: false,
            xMin: 15435, xMax: 20705, yMin: 2790, yMax: 7120,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.01 Garaż'
        },
        {
            id: '1.04',
            code: '1.04',
            name: '1.04 Pokój SW',
            floor: 'first',
            wetRoom: false,
            xMin: 15535, xMax: 20705, yMin: 6940, yMax: 11580,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.04 Wiatrołap & 0.05 Garderoba'
        },
        {
            id: '1.06',
            code: '1.06',
            name: '1.06 Korytarz (Upper Gallery)',
            floor: 'first',
            wetRoom: false,
            xMin: 10575, xMax: 15655, yMin: 6940, yMax: 11580,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.06 WC & 0.07 Komunikacja'
        },
        {
            id: '1.08',
            code: '1.08',
            name: '1.08 Garderoba (Master Wardrobe)',
            floor: 'first',
            wetRoom: false,
            xMin: 6315, xMax: 10695, yMin: 6940, yMax: 11580,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: '0.12 Jadalnia'
        },
        {
            id: 'ALL_FIRST',
            code: 'Piętro',
            name: 'All First Floor (Piętro)',
            floor: 'first',
            wetRoom: false,
            xMin: 6115, xMax: 20705, yMin: 2790, yMax: 11580,
            zMin: 2960, zMax: 6300,
            belowZMin: 0, belowRooms: 'Full Ground Floor below'
        },
        {
            id: '0.01_0.02_0.03',
            code: '0.01–0.03',
            name: '0.01 Garaż + 0.02 Magazyn + 0.03 Kotłownia (HRV / Technical Wing)',
            floor: 'ground',
            wetRoom: true,
            xMin: 11715, xMax: 20705, yMin: -290, yMax: 6470,
            zMin: -420, zMax: 3160,
            belowZMin: -420, belowRooms: 'Lower Concrete Slab (below 1.02, 1.03, 1.05)'
        },
        {
            id: '0.02',
            code: '0.02',
            name: '0.02 Magazyn (Utility / HRV Wall Room)',
            floor: 'ground',
            wetRoom: false,
            xMin: 11715, xMax: 14275, yMin: -290, yMax: 3170,
            zMin: -420, zMax: 3160,
            belowZMin: -420, belowRooms: 'Lower Concrete Slab'
        },
        {
            id: '0.03_0.06',
            code: '0.03 + 0.06',
            name: '0.03 Kotłownia + 0.06 WC (Core Shaft)',
            floor: 'ground',
            wetRoom: true,
            xMin: 11915, xMax: 14275, yMin: 2990, yMax: 8360,
            zMin: -420, zMax: 3160,
            belowZMin: -420, belowRooms: 'Lower Concrete Slab'
        },
        {
            id: '0.13',
            code: '0.13',
            name: '0.13 Kuchnia (Kitchen)',
            floor: 'ground',
            wetRoom: true,
            xMin: 6315, xMax: 12095, yMin: 2790, yMax: 6290,
            zMin: -420, zMax: 3160,
            belowZMin: -420, belowRooms: 'Lower Concrete Slab'
        },
        {
            id: '0.11_0.12_0.15',
            code: '0.11–0.15',
            name: '0.11 Salon + 0.12 Jadalnia + 0.15 Gabinet (Living Zone)',
            floor: 'ground',
            wetRoom: false,
            xMin: -285, xMax: 12095, yMin: 2790, yMax: 11580,
            zMin: -420, zMax: 3160,
            belowZMin: -420, belowRooms: 'Lower Concrete Slab & Basement'
        },
        {
            id: '0.08_0.09',
            code: '0.08 + 0.09',
            name: '0.08 Pralnia + 0.09 Łazienka (SW Wet Zone)',
            floor: 'ground',
            wetRoom: true,
            xMin: 16235, xMax: 20705, yMin: 11200, yMax: 15250,
            zMin: -420, zMax: 3160,
            belowZMin: -420, belowRooms: 'Lower Concrete Slab'
        },
        {
            id: '0.14',
            code: '0.14',
            name: '0.14 Spiżarnia (Pantry)',
            floor: 'ground',
            wetRoom: false,
            xMin: 4085, xMax: 6495, yMin: 2790, yMax: 6290,
            zMin: -2470, zMax: 2850,
            belowZMin: -2470, belowRooms: '-1 Piwnica (Basement)'
        },
        {
            id: 'ALL_GROUND',
            code: 'Parter',
            name: 'All Ground Floor (Parter — Full Recuperation & MEP)',
            floor: 'ground',
            wetRoom: false,
            xMin: -285, xMax: 20705, yMin: -290, yMax: 21130,
            zMin: -420, zMax: 3160,
            belowZMin: -420, belowRooms: 'Lower Concrete Slab'
        },
        {
            id: 'BASEMENT',
            code: '-1',
            name: '-1 Piwnica (Basement)',
            floor: 'basement',
            wetRoom: false,
            xMin: -285, xMax: 7360, yMin: 2790, yMax: 6450,
            zMin: -2600, zMax: 0,
            belowZMin: -2600, belowRooms: 'Foundation'
        },
        {
            id: 'ALL_HOUSE',
            code: 'All',
            name: 'Full Building (All Floors)',
            floor: 'all',
            wetRoom: false,
            xMin: -285, xMax: 20705, yMin: -290, yMax: 21130,
            zMin: -2600, zMax: 6300,
            belowZMin: -2600, belowRooms: 'All levels'
        }
    ];

    // =========================================================================
    // UPPER BATHROOMS (1.02 + 1.03) — COLD / HOT / CIRCULATION / SEWAGE DESIGN
    // Valid for project versions `base` and `alt_master_bedW` (identical bathrooms). See docs/water_upper_floor.md.
    //
    // Fixed by the owner, never move:
    //   water riser   x 12,154, y 4,283 / 4,373 / 4,463 (hot / circulation / cold), in the open floor of 1.02
    //   sewage drop A x 12,958, y 3,267 (Ø110, in the 1.02 pre-wall)
    //   sewage drop B x 13,996, y 4,344 (Ø110, in the floor of 1.03)
    // Sewage first: gravity runs at 2 %, Ø110 for WCs and Ø50 for the rest, joined with 45° branches. Ø110 rests on the
    // concrete at the drops (centre 3,215). Floor connections end at the screed top (3,310).
    // Water second: in the floor insulation, up a wall only at the tap. It never crosses a Ø110 pipe and passes UNDER the
    // Ø50 drains; between water pipes, hot passes over cold and circulation over both, inside the 8 cm layer.
    // =========================================================================

    // Polyline → consecutive segments sharing system / Ø / lagging. Points are [x, y, z] in mm.
    function waterRun(idBase, system, diameterMm, laggingMm, label, points) {
        const segs = [];
        for (let i = 0; i + 1 < points.length; i++) {
            const a = points[i], b = points[i + 1];
            const isVertical = a[0] === b[0] && a[1] === b[1];
            const seg = {
                id: `${idBase}_${i + 1}`,
                system,
                p1: a.slice(),
                p2: b.slice(),
                diameterMm,
                kind: isVertical ? 'wall_riser' : (Math.max(a[2], b[2]) > 3330 ? 'wall_run' : 'branch'),
                label
            };
            if (laggingMm > 0) seg.laggingMm = laggingMm;
            segs.push(seg);
        }
        return segs;
    }

    function riserPipe(id, system, y, diameterMm, laggingMm, label) {
        return {
            id, system, p1: [12154, y, 3190], p2: [12154, y, 2840], diameterMm, laggingMm, kind: 'floor_penetration',
            slotGroupId: 'SLOT_WATER_UP', slotAxis: 'y', slotPitchMm: 90,
            customSlotPitch: true, // keep the owner's spacing; never auto-respaced
            label
        };
    }

    function sewageDrop(id, x, y, label) {
        return { id, system: 'sewage', p1: [x, y, 3215], p2: [x, y, 2840], diameterMm: 110, kind: 'floor_penetration', label };
    }

    // Gravity run at 2 %: `points` go downstream [x, y]; heights are computed back from the outlet height.
    // `stubTop` adds the vertical floor connection at the upstream end.
    function drainRun(idBase, diameterMm, outletZ, label, points, stubTop) {
        const z = [outletZ];
        for (let i = points.length - 2; i >= 0; i--) {
            z.unshift(z[0] + 0.02 * Math.hypot(points[i][0] - points[i + 1][0], points[i][1] - points[i + 1][1]));
        }
        const at = (i) => [points[i][0], points[i][1], Math.round(z[i] * 10) / 10];
        const segs = points.slice(1).map((_, i) => ({
            id: `${idBase}_${i + 1}`, system: 'sewage', p1: at(i), p2: at(i + 1), diameterMm, kind: 'branch', label
        }));
        if (stubTop) {
            segs.unshift({
                id: `${idBase}_UP`, system: 'sewage', p1: [points[0][0], points[0][1], stubTop], p2: at(0), diameterMm,
                kind: 'riser', label: `${label}: floor connection`
            });
        }
        return segs;
    }

    function sewageFitting(id, type, diameterMm, secondaryDiameterMm, pos, yawDeg, flip, label) {
        return { id, type, system: 'sewage', diameterMm, secondaryDiameterMm, pos, yawDeg, flip, label };
    }

    // Water pipe centres in the floor: lagging rests on the concrete (3,160). A hot or circulation pipe crossing a cold
    // one is lifted over it with a 10 mm gap and still ends at or below the top of the insulation (3,240).
    const Z_COLD = 3176;   // up to Ø20 + 6 mm lagging
    const Z_COLD25 = 3179; // Ø25 + 6 mm lagging
    const Z_HOT25 = 3182;  // Ø25 + 9 mm lagging
    const Z_HOT = 3179;   // up to Ø20 + 9 mm lagging
    const Z_CIRC = 3177;  // Ø16 + 9 mm lagging

    const defaultPipes = [
        {
            id: 'PIPE_WATER_UP_RISER',
            name: 'Upper bathrooms — Water riser & mains in the floor',
            system: 'water_bundle',
            roomId: '1.02',
            floor: 'first',
            material: 'pex_ppr_water',
            colorHex: '#2563eb',
            segments: [].concat(
                riserPipe('W_RISER_HOT', 'hot_water', 4283, 20, 20, 'Hot riser from 0.03 Kotłownia (fixed position)'),
                riserPipe('W_RISER_CIRC', 'recirculation', 4373, 20, 4, 'Circulation riser to 0.03 Kotłownia (fixed position)'),
                riserPipe('W_RISER_COLD', 'cold_water', 4463, 20, 9, 'Cold riser from 0.03 Kotłownia (fixed position)'),
                // East → 1.02 bath mixer & basin
                waterRun('ME_H', 'hot_water', 16, 9, 'Hot east main in the floor', [
                    [12154, 4283, 3190], [12040, 4283, Z_HOT], [10765, 4283, Z_HOT]]),
                waterRun('ME_C', 'cold_water', 20, 6, 'Cold east main in the floor', [
                    [12154, 4463, 3190], [12060, 4463, Z_COLD], [10880, 4463, Z_COLD]]),
                // South, then west between the 1.02 WC and shower → 1.02 shower & WC, all of 1.03
                waterRun('MS_H', 'hot_water', 25, 9, 'Hot south main in the floor', [
                    [12154, 4283, 3190], [12274, 4283, Z_HOT25], [12274, 5240, Z_HOT25], [13030, 5240, Z_HOT25]]),
                waterRun('MS_H2', 'hot_water', 20, 9, 'Hot main to 1.03 in the floor', [[13030, 5240, Z_HOT25], [13180, 5240, Z_HOT], [13400, 5240, Z_HOT]]),
                waterRun('MS_H3', 'hot_water', 16, 9, 'Hot to the 1.03 shower, in the floor', [
                    [13400, 5240, Z_HOT], [13640, 5240, Z_HOT], [13935, 5535, Z_HOT], [15415, 5535, Z_HOT]]),
                waterRun('MS_R', 'recirculation', 16, 9, 'Circulation main in the floor', [
                    [12154, 4373, 3190], [12214, 4373, Z_CIRC], [12214, 5340, Z_CIRC], [13460, 5340, Z_CIRC]]),
                waterRun('MS_C', 'cold_water', 25, 6, 'Cold south main in the floor', [
                    [12154, 4463, 3190], [12154, 4560, Z_COLD25], [12154, 5420, Z_COLD25], [12960, 5420, Z_COLD25], [13340, 5420, Z_COLD25]]),
                waterRun('MS_C2', 'cold_water', 20, 6, 'Cold to the 1.03 WC & shower, in the floor', [
                    [13340, 5420, Z_COLD25], [13520, 5420, Z_COLD], [13745, 5645, Z_COLD], [15335, 5645, Z_COLD]])
            )
        },
        {
            id: 'PIPE_WATER_UP_102',
            name: '1.02 Łazienka — Water tap connections',
            system: 'water_bundle',
            roomId: '1.02',
            floor: 'first',
            material: 'pex_ppr_water',
            colorHex: '#2563eb',
            segments: [].concat(
                // Bath mixer: floor box, no wall pipe at all
                waterRun('A_H_BATH', 'hot_water', 16, 9, 'Bath mixer: hot, in the floor', [[10765, 4283, Z_HOT], [10765, 3690, Z_HOT], [10822, 3690, Z_HOT]]),
                waterRun('A_C_BATH', 'cold_water', 16, 6, 'Bath mixer: cold, in the floor', [[10880, 4463, Z_COLD], [10880, 3760, Z_COLD], [10822, 3760, Z_COLD]]),
                waterRun('A_H_TUB', 'hot_water', 16, 0, 'Bath mixer floor box: hot', [[10822, 3690, Z_HOT], [10822, 3690, 3330]]),
                waterRun('A_C_TUB', 'cold_water', 16, 0, 'Bath mixer floor box: cold', [[10822, 3760, Z_COLD], [10822, 3760, 3330]]),
                // Single basin in the middle of the vanity (y 5,000): straight up on both sides of its drain
                waterRun('A_H_B', 'hot_water', 16, 6, 'Basin: hot (left)', [[10765, 4283, Z_HOT], [10765, 4950, Z_HOT], [10708, 4950, Z_HOT], [10708, 4950, 3950], [10760, 4950, 3950]]),
                waterRun('A_C_B', 'cold_water', 16, 6, 'Basin: cold (right)', [[10880, 4463, Z_COLD], [10880, 5050, Z_COLD], [10708, 5050, Z_COLD], [10708, 5050, 3870], [10760, 5050, 3870]]),
                // Shower & WC cistern: up in the pre-wall between the cistern frame and the shower
                waterRun('A_H_SH', 'hot_water', 16, 6, 'Shower mixer: hot (left)', [
                    [13030, 5240, Z_HOT25], [13030, 5290, Z_HOT25], [13030, 5290, 4290], [13040, 5450, 4290], [13040, 6290, 4290], [13040, 6290, 4380], [13015, 6290, 4380]]),
                waterRun('A_C_UP', 'cold_water', 20, 6, 'WC & shower: cold riser', [[12960, 5420, Z_COLD25], [12960, 5420, 4230]]),
                waterRun('A_C_WC', 'cold_water', 16, 0, 'WC cistern: cold', [[12960, 5420, 4230], [12960, 5210, 4230]]),
                waterRun('A_C_SH', 'cold_water', 16, 6, 'Shower mixer: cold (right)', [
                    [12960, 5420, 4230], [12960, 5420, 4380], [13040, 5420, 4380], [13040, 6140, 4380], [13015, 6140, 4380]])
            )
        },
        {
            id: 'PIPE_WATER_UP_103',
            name: '1.03 Łazienka — Water tap connections',
            system: 'water_bundle',
            roomId: '1.03',
            floor: 'first',
            material: 'pex_ppr_water',
            colorHex: '#2563eb',
            segments: [].concat(
                // Bath mixer & basin: north between FW_3 and drop B, in the floor
                waterRun('B_C_N', 'cold_water', 16, 6, 'Cold to the 1.03 bath mixer & basin, in the floor', [
                    [13340, 5420, Z_COLD25], [13340, 5390, Z_COLD], [13340, 4117, Z_COLD], [15250, 4117, Z_COLD], [15250, 3900, Z_COLD], [15419, 3900, Z_COLD]]),
                waterRun('B_H_N', 'hot_water', 16, 9, 'Hot to the 1.03 bath mixer & basin, in the floor', [
                    [13400, 5240, Z_HOT], [13400, 4400, Z_HOT], [13400, 4172, Z_HOT], [15340, 4172, Z_HOT], [15340, 3960, Z_HOT], [15419, 3960, Z_HOT]]),
                waterRun('B_R_N', 'recirculation', 16, 6, 'Circulation from the 1.03 basin, in the floor', [
                    [15419, 4030, Z_CIRC], [15400, 4030, Z_CIRC], [15400, 4227, Z_CIRC], [13460, 4227, Z_CIRC], [13460, 5340, Z_CIRC]]),
                // Bath mixer: up on the 1.03 side of FW_3, right behind the bath (shallow chase under the tiles)
                waterRun('B_H_TUB', 'hot_water', 16, 6, '1.03 bath mixer: hot', [
                    [13400, 4400, Z_HOT], [13215, 4400, Z_HOT], [13215, 3967, Z_HOT], [13178, 3967, Z_HOT], [13178, 3967, 4090], [13200, 3967, 4090]]),
                waterRun('B_C_TUB', 'cold_water', 16, 6, '1.03 bath mixer: cold', [
                    [13340, 4117, Z_COLD], [13178, 4117, Z_COLD], [13178, 4117, 4090], [13200, 4117, 4090]]),
                // Basin: up behind the vanity; circulation starts at the hot valve
                waterRun('B_H_VAN', 'hot_water', 16, 6, '1.03 basin: hot', [[15419, 3960, Z_HOT], [15419, 3960, 3950], [15419, 3840, 3950], [15375, 3840, 3950]]),
                waterRun('B_C_VAN', 'cold_water', 16, 6, '1.03 basin: cold', [[15419, 3900, Z_COLD], [15419, 3900, 3870], [15419, 3740, 3870], [15375, 3740, 3870]]),
                waterRun('B_R_VAN', 'recirculation', 16, 6, 'Circulation: starts at the 1.03 basin valve (single loop)', [[15419, 3960, 3950], [15419, 4030, 3950], [15419, 4030, Z_CIRC]]),
                // WC & shower: up in the WC pre-wall, right beside the tray
                waterRun('B_H_SH', 'hot_water', 16, 6, '1.03 shower mixer: hot (left)', [
                    [15415, 5535, Z_HOT], [15415, 5535, 4370], [15419, 5650, 4370], [15419, 6410, 4370], [15419, 6410, 4450], [15395, 6410, 4450]]),
                waterRun('B_C_UP', 'cold_water', 20, 6, '1.03 WC & shower: cold riser', [[15335, 5645, Z_COLD], [15335, 5645, 4230]]),
                waterRun('B_C_WC', 'cold_water', 16, 0, '1.03 WC cistern: cold', [[15335, 5645, 4230], [15335, 5480, 4230]]),
                waterRun('B_C_SH', 'cold_water', 16, 6, '1.03 shower mixer: cold (right)', [
                    [15335, 5645, 4230], [15335, 5645, 4450], [15419, 5645, 4450], [15419, 6260, 4450], [15395, 6260, 4450]])
            )
        },
        {
            id: 'PIPE_SEWAGE_UP_A',
            name: 'Sewage drop A — 1.02 WC, shower, basin, bath + 1.03 bath',
            system: 'sewage',
            roomId: '1.02',
            floor: 'first',
            material: 'pvc_u_kg_orange',
            colorHex: '#ea580c',
            segments: [].concat(
                sewageDrop('S_DROP_A', 12958, 3267, 'Ø110 drop into 0.03 Kotłownia (fixed position)'),
                drainRun('SA_WC', 110, 3215, '1.02 WC Ø110, 2 %', [[12958, 5000], [12958, 4600], [12958, 3900], [12958, 3590], [12958, 3267]], 3310),
                drainRun('SA_SH', 50, 3241.7, '1.02 shower Ø50, 2 %', [[12965, 6215], [12965, 5640], [12840, 5515], [12840, 4718], [12958, 4600]], 3310),
                drainRun('SA_BASIN', 50, 3227.7, '1.02 basin Ø50, 2 %', [[10705, 5000], [11858, 5000], [12958, 3900]], 3310),
                drainRun('SA_BATH', 50, 3221.5, '1.02 bath Ø50, 2 %', [[11850, 3720], [12828, 3720], [12958, 3590]], 3310),
                drainRun('SA_BATH103', 50, 3221.5, '1.03 bath Ø50, 2 %', [[13572, 4042], [13410, 4042], [12958, 3590]], 3310)
            ),
            fittings: [
                sewageFitting('SF_A_SH', 'wye_45', 110, 50, [12958, 4600, 3242], 90, false, '45° branch 110/50: 1.02 shower'),
                sewageFitting('SF_A_BASIN', 'wye_45', 110, 50, [12958, 3900, 3228], 90, false, '45° branch 110/50: 1.02 basin'),
                sewageFitting('SF_A_BATHS', 'cross_45', 110, 50, [12958, 3590, 3222], 90, false, 'Double 45° branch 110/50/50: both baths')
            ]
        },
        {
            id: 'PIPE_SEWAGE_UP_B',
            name: 'Sewage drop B — 1.03 WC, shower, basin',
            system: 'sewage',
            roomId: '1.03',
            floor: 'first',
            material: 'pvc_u_kg_orange',
            colorHex: '#ea580c',
            segments: [].concat(
                sewageDrop('S_DROP_B', 13996, 4344, 'Ø110 drop into 0.03 Kotłownia (fixed position)'),
                drainRun('SB_WC', 110, 3215, '1.03 WC Ø110, 2 %', [[15355, 5262], [14914, 5262], [14700, 5048], [14216, 4564], [13996, 4344]], 3310),
                drainRun('SB_SH', 50, 3234.9, '1.03 shower Ø50, 2 %', [[15345, 6335], [14700, 5690], [14700, 5048]], 3310),
                drainRun('SB_BASIN', 50, 3221.2, '1.03 basin Ø50, 2 %', [[15425, 3790], [15290, 3790], [14516, 4564], [14216, 4564]], 3310)
            ),
            fittings: [
                sewageFitting('SF_B_SH', 'wye_45', 110, 50, [14700, 5048, 3235], 45, false, '45° branch 110/50: 1.03 shower'),
                sewageFitting('SF_B_BASIN', 'wye_45', 110, 50, [14216, 4564, 3221], 45, true, '45° branch 110/50: 1.03 basin')
            ]
        },
        {
            // Same x / y as drop B: straight down through 0.03 and out through the ground-floor slab (-220..-420)
            id: 'PIPE_SEWAGE_STACK_B',
            name: 'Sewage stack B — 0.03 Kotłownia, straight below drop B',
            system: 'sewage',
            roomId: '0.03',
            floor: 'ground',
            material: 'pvc_u_kg_orange',
            colorHex: '#ea580c',
            segments: [
                { id: 'STACK_B', system: 'sewage', p1: [13996, 4344, 2840], p2: [13996, 4344, -165], diameterMm: 110, kind: 'riser', label: 'Ø110 vertical stack, upper drop to ground-floor drop' },
                { id: 'GROUND_DROP_B', system: 'sewage', p1: [13996, 4344, -165], p2: [13996, 4344, -520], diameterMm: 110, kind: 'floor_penetration', label: 'Ø110 drop through the ground-floor slab, directly below drop B' }
            ]
        }
    ];

    const fittingsCatalog = [
        // === RECUPERATION EQUIPMENT, MANIFOLDS, DIFFUSERS & DUCT FITTINGS ===
        { id: 'recup_unit', name: 'HRV Wall Unit', shortName: 'HRV Unit', category: 'equipment', trades: ['recuperation'], angleDeg: 0, isVertical: true, wallMountable: true, hasSecondaryDn: false, description: 'Wall-mounted Recuperator / MVHR Central Unit (Rekuperator ścienny) with 4 color-coded ODA/EHA/SUP/ETA spigots, wall bracket, and L/R layout flip' },
        { id: 'recup_manifold', name: 'Manifold 1→N', shortName: 'Manifold', category: 'equipment', trades: ['recuperation'], angleDeg: 0, isVertical: false, wallMountable: true, hasSecondaryDn: false, description: 'Distribution Manifold Box (Skrzynka rozdzielcza): 1 main trunk Ø160–250 IN → 4 to 16 radial branch spigots Ø75/Ø90 OUT, every spigot snap-connectable' },
        { id: 'recup_manifold_flat', name: 'Flat Box 8×75 (200×90)', shortName: 'Flat Box 8×75', category: 'equipment', trades: ['recuperation'], angleDeg: 0, isVertical: false, hasSecondaryDn: false, description: 'Flat galvanised distribution box 349×181×93 mm: rectangular 200×90 inlet, 8× Ø75 outlets, 4 in front and 2 on each side (Rozdzielacz płaski 8x75/200x90)' },
        { id: 'recup_silencer_h', name: 'Silencer (H)', shortName: 'Silencer H', category: 'equipment', trades: ['recuperation'], angleDeg: 0, isVertical: false, hasSecondaryDn: false, description: 'Horizontal rigid acoustic silencer drum (Tłumik akustyczny poziomy Ø160/200/250, L=600–1000 mm)' },
        { id: 'recup_silencer_v', name: 'Silencer (V)', shortName: 'Silencer V', category: 'equipment', trades: ['recuperation'], angleDeg: 0, isVertical: true, hasSecondaryDn: false, description: 'Vertical acoustic silencer drum (Tłumik akustyczny pionowy na ścianę)' },
        { id: 'recup_anemostat_1', name: 'Anemostat 1×', shortName: 'Anemostat 1×', category: 'diffuser', trades: ['recuperation'], angleDeg: 0, isVertical: true, hasSecondaryDn: false, description: 'Ceiling diffuser anemostat Ø125 + low-profile plenum box with 1× Ø75/90 side spigot (Skrzynka rozprężna 1×)' },
        { id: 'recup_anemostat_2', name: 'Anemostat 2×75', shortName: 'Anemostat 2×75', category: 'diffuser', trades: ['recuperation'], angleDeg: 0, isVertical: true, hasSecondaryDn: false, description: 'Ceiling anemostat Ø125 on a flat PE-FLEX box with 2× Ø75, 60 mm body; hangs under the ceiling (100 mm in total) or lies on the slab for the room below (Skrzynka rozprężna 2x75/125)' },
        { id: 'recup_anemostat_3', name: 'Anemostat 3×75', shortName: 'Anemostat 3×75', category: 'diffuser', trades: ['recuperation'], angleDeg: 0, isVertical: true, hasSecondaryDn: false, description: 'Ceiling anemostat Ø125 on a flat PE-FLEX box with 3× Ø75, 60 mm body; hangs under the ceiling (100 mm in total) or lies on the slab for the room below (Skrzynka rozprężna 3x75/125)' },
        { id: 'recup_wall_diffuser', name: 'Wall Diffuser', shortName: 'Wall Diff', category: 'diffuser', trades: ['recuperation'], angleDeg: 0, isVertical: true, wallMountable: true, hasSecondaryDn: false, description: 'Wall-mounted linear slot diffuser / grille + rear plenum box (Nawiewnik / wywiewnik ścienny)' },
        { id: 'recup_slot_diffuser', name: 'Slot Diffuser 4×75', shortName: 'Slot 4×75', category: 'diffuser', trades: ['recuperation'], angleDeg: 0, isVertical: false, wallMountable: true, hasSecondaryDn: false, description: 'Straight-through PE-FLEX box 500×145×90 mm with 4× Ø75 at the back, closed by a 530 mm two-slot diffuser (Skrzynka rozprężna 4-75 przelotowa + nawiewnik szczelinowy)' },
        { id: 'recup_wall_grille', name: 'Ext. Grille', shortName: 'Ext Grille', category: 'diffuser', trades: ['recuperation'], angleDeg: 0, isVertical: true, wallMountable: true, hasSecondaryDn: false, description: 'Exterior facade weather-louvered intake / exhaust wall grille (Czerpnia / Wyrzutnia ścienna Ø160–250)' },
        { id: 'recup_wye_y', name: 'Y-Splitter (Y)', shortName: 'Y-Split', category: 'branch', trades: ['recuperation'], angleDeg: 45, isVertical: false, hasSecondaryDn: true, description: 'Symmetrical aerodynamic duct Y-splitter / pants (Trójnik Y / portki 1→2×45°)' },
        { id: 'recup_split_90', name: 'Straight + 90° Split', shortName: 'Split 90°', category: 'branch', trades: ['recuperation'], angleDeg: 90, isVertical: false, hasSecondaryDn: true, description: 'One duct goes straight on, one leaves at 90° (trójnik wentylacyjny 90°)' },
        { id: 'recup_oval_round', name: 'Flat/Rect↔Round', shortName: 'Flat↔Ø', category: 'special', trades: ['recuperation'], angleDeg: 0, isVertical: false, hasSecondaryDn: false, description: 'Flat/Oval-to-Round duct transition adapter (Przejście kanał płaski/owalny → okrągły)' },
        { id: 'recup_flat_elbow_90', name: 'Flat 90° (H)', shortName: 'Flat 90°H', category: 'horizontal', trades: ['recuperation'], angleDeg: 90, isVertical: false, hasSecondaryDn: false, description: 'Low-profile flat/oval 90° horizontal duct elbow (Kolano płaskie poziome 90°)' },
        { id: 'recup_flat_elbow_v', name: 'Flat 90° (V)', shortName: 'Flat 90°V', category: 'vertical', trades: ['recuperation'], angleDeg: 90, isVertical: true, hasSecondaryDn: false, description: 'Flat/oval 90° vertical bend — floor-to-wall or wall-to-ceiling transition (Kolano płaskie pionowe 90°)' },
        { id: 'recup_damper', name: 'Damper', shortName: 'Damper', category: 'special', trades: ['recuperation'], angleDeg: 0, isVertical: false, hasSecondaryDn: false, description: 'Inline balancing / shutoff iris or blade damper with quadrant handle (Przepustnica regulacyjna)' },

        // === HEAT PUMP & THERMAL STORAGE EQUIPMENT (BOILER ROOM / KOTŁOWNIA) ===
        { id: 'hp_nibe_s1157', name: 'NIBE S1157-13', shortName: 'NIBE S1157', category: 'equipment', trades: ['water'], angleDeg: 0, isVertical: true, wallMountable: true, isFloorStanding: true, hasSecondaryDn: false, description: 'NIBE S1157-13 (13 kW) Ground-Source R290 Inverter Heat Pump for external DHW tank (600×620×1500 mm, 5× Ø28 top ports XL1/XL2/XL6/XL7/XL9)' },
        { id: 'hp_tank_bast9030', name: 'BA-ST 9030-1FEDC', shortName: 'BA-ST 9030', category: 'equipment', trades: ['water'], angleDeg: 0, isVertical: true, wallMountable: true, isFloorStanding: true, hasSecondaryDn: false, description: 'NIBE-BIAWAR BA-ST 9030-1FEDC 300 L Heat-Pump DHW Tank with 3.85 m² coil (Ø673×1655 mm, 780 mm overall depth, ports I/H/E/D/C + sensor pockets G/F)' },
        { id: 'hp_buffer_ukv100', name: 'NIBE UKV 100', shortName: 'UKV 100', category: 'equipment', trades: ['water'], angleDeg: 0, isVertical: true, wallMountable: true, isFloorStanding: false, hasSecondaryDn: false, description: 'NIBE UKV 100 (088207) 100 L Wall-Mounted Buffer Tank for heating/cooling heat-pump circuits (Ø450×1012 mm, 31 kg, 4× G 1" ports XL1/XL2/XL8/XL9)' },

        // === WATER SOFTENING EQUIPMENT (ZMIĘKCZACZE WODY — KOTŁOWNIA) ===
        { id: 'ws_ecowater_400_boost', name: 'EcoWater 400 Boost', shortName: 'EcoWater 400', category: 'equipment', trades: ['water'], angleDeg: 0, isVertical: true, wallMountable: true, isFloorStanding: true, hasSecondaryDn: false, description: 'EcoWater eVOLUTION 400 Boost Compact Wi-Fi Water Softener (355×510×1140 mm, 17.6 L resin, 110 kg salt, 1" SDV bypass @ 970 mm, ports IN/OUT/DRAIN/OVFL)' },

        // === DOMESTIC WATER VALVES & INLINE ARMATURE ===
        { id: 'water_shutoff_valve', name: 'Shut-Off Valve', shortName: 'Shut-Off', category: 'valve', trades: ['water'], angleDeg: 0, isVertical: false, inlinePipeMountable: true, hasSecondaryDn: false, description: 'Inline brass ball shut-off valve (Zawór kulowy odcinający) — click directly onto any existing horizontal or vertical water pipe to place' },

        // === SANITARY & UNIVERSAL VERTICAL ELBOWS ===
        { id: 'elbow_88_floor', name: '88° Floor ↓→↘', shortName: '88° Floor', category: 'vertical', trades: ['sewage'], angleDeg: 88, isVertical: true, hasSecondaryDn: false, description: 'Starts vertical from floor (jastrych) and bends 88° into a 2% declining pipe (kolano 88° wyjście z podłogi)' },
        { id: 'elbow_88_drop', name: '88° Drop ↘→↓', shortName: '88° ↓', category: 'vertical', trades: ['sewage'], angleDeg: 88, isVertical: true, hasSecondaryDn: false, description: 'Incoming 2% declining branch bending 88° straight vertical down into floor/stack (kolano 88° w dół)' },
        { id: 'elbow_90_down', name: '90° Down ↓', shortName: '90° ↓', category: 'vertical', trades: ['sewage', 'water', 'recuperation'], angleDeg: 90, isVertical: true, hasSecondaryDn: false, description: 'Horizontal-to-vertical 90° downward elbow (kolano 90° w dół)' },
        { id: 'elbow_90_up', name: '90° Up ↑', shortName: '90° ↑', category: 'vertical', trades: ['sewage', 'water', 'recuperation'], angleDeg: 90, isVertical: true, hasSecondaryDn: false, description: 'Horizontal-to-vertical 90° upward elbow (kolano 90° w górę — przejście na ścianę / sufit)' },
        { id: 'elbow_45_down', name: '45° Down ↓', shortName: '45° ↓', category: 'vertical', trades: ['sewage', 'water', 'recuperation'], angleDeg: 45, isVertical: true, hasSecondaryDn: false, description: '45° vertical pitch-down elbow (kolano 45° w dół)' },
        { id: 'elbow_45_up', name: '45° Up ↑', shortName: '45° ↑', category: 'vertical', trades: ['sewage', 'water', 'recuperation'], angleDeg: 45, isVertical: true, hasSecondaryDn: false, description: '45° vertical pitch-up elbow (kolano 45° w górę)' },

        // === HORIZONTAL ELBOWS ===
        { id: 'elbow_15', name: '15° Elbow', shortName: '15°', category: 'horizontal', trades: ['sewage', 'water', 'recuperation'], angleDeg: 15, isVertical: false, hasSecondaryDn: false, description: 'Gentle 15° horizontal bend (kolano 15°)' },
        { id: 'elbow_30', name: '30° Elbow', shortName: '30°', category: 'horizontal', trades: ['sewage', 'water', 'recuperation'], angleDeg: 30, isVertical: false, hasSecondaryDn: false, description: '30° horizontal bend (kolano 30°)' },
        { id: 'elbow_45', name: '45° Elbow', shortName: '45°', category: 'horizontal', trades: ['sewage', 'water', 'recuperation'], angleDeg: 45, isVertical: false, hasSecondaryDn: false, description: 'Standard 45° bend (kolano 45°)' },
        { id: 'elbow_67', name: '67.5° Elbow', shortName: '67.5°', category: 'horizontal', trades: ['sewage', 'water'], angleDeg: 67.5, isVertical: false, hasSecondaryDn: false, description: '67.5° sanitary bend (kolano 67.5°)' },
        { id: 'elbow_88_horiz', name: '88° Elbow', shortName: '88°', category: 'horizontal', trades: ['sewage'], angleDeg: 88, isVertical: false, hasSecondaryDn: false, description: 'Standard 87.5° / 88° sanitary horizontal elbow (kolano 88°)' },
        { id: 'elbow_90', name: '90° Elbow', shortName: '90°', category: 'horizontal', trades: ['sewage', 'water', 'recuperation'], angleDeg: 90, isVertical: false, hasSecondaryDn: false, description: '90° tight horizontal elbow (kolano 90°)' },
        { id: 'sweep_90', name: '90° Sweep', shortName: '90° Sweep', category: 'horizontal', trades: ['sewage', 'water', 'recuperation'], angleDeg: 90, isVertical: false, hasSecondaryDn: false, description: 'Long-radius 90° sweep bend (łuk 90° długi — niskie opory przepływu)' },
        { id: 'offset_2x45', name: '2×45° S-Offset', shortName: '2×45°', category: 'horizontal', trades: ['sewage', 'water', 'recuperation'], angleDeg: 45, isVertical: false, hasSecondaryDn: false, description: 'Double 45° parallel S-offset bend (odsadzka 2×45°)' },
        { id: 'u_bend_180', name: '180° U-Bend', shortName: '180° U', category: 'horizontal', trades: ['sewage', 'water'], angleDeg: 180, isVertical: false, hasSecondaryDn: false, description: '180° U-return bend (kolano zwrotne 180°)' },

        // === BRANCHES, TEES & CROSSES ===
        { id: 'wye_45', name: '45° Wye (Y)', shortName: '45° Wye', category: 'branch', trades: ['sewage', 'water', 'recuperation'], angleDeg: 45, isVertical: false, hasSecondaryDn: true, description: '45° lateral Y-branch tee (trójnik 45°)' },
        { id: 'tee_90', name: '90° Tee', shortName: '90° Tee', category: 'branch', trades: ['sewage', 'water', 'recuperation'], angleDeg: 90, isVertical: false, hasSecondaryDn: true, description: '90° perpendicular tee (trójnik 90°)' },
        { id: 'cross_45', name: 'Double 45° Y', shortName: '2×45° Y', category: 'branch', trades: ['sewage', 'water'], angleDeg: 45, isVertical: false, hasSecondaryDn: true, description: 'Symmetrical double 45° Y-cross (czwórnik 45°)' },
        { id: 'cross_90', name: '90° Cross', shortName: '90° Cross', category: 'branch', trades: ['sewage', 'water'], angleDeg: 90, isVertical: false, hasSecondaryDn: true, description: '4-way 90° cross fitting (czwórnik 90°)' },

        // === SPECIAL HYDRAULIC / UNIVERSAL FITTINGS ===
        { id: 'p_trap', name: 'P-Trap Siphon', shortName: 'P-Trap', category: 'special', trades: ['sewage'], angleDeg: 180, isVertical: true, hasSecondaryDn: false, description: 'U-trap + 90° horizontal outlet siphon (syfon kolanowy)' },
        { id: 'cleanout', name: 'Cleanout Tee', shortName: 'Cleanout', category: 'special', trades: ['sewage'], angleDeg: 45, isVertical: false, hasSecondaryDn: false, description: 'Inspection access tee with screw cap (rewizja / czyszczak)' },
        { id: 'reducer', name: 'Reducer', shortName: 'Reducer', category: 'special', trades: ['sewage', 'water', 'recuperation'], angleDeg: 0, isVertical: false, hasSecondaryDn: true, description: 'Diameter reducer / concentric or eccentric transition (redukcja)' }
    ];

    // Real-World Manufacturer Recuperator / MVHR Unit Catalog (Exact Millimeter Dimensions & Spigot Coordinates)
    const recuperatorModels = [
        {
            id: 'komfovent_domekt_r900v',
            brand: 'Komfovent',
            model: 'DOMEKT R 900 V',
            name: 'Komfovent DOMEKT R 900 V',
            shortName: 'Komfovent R 900 V',
            subtitle: 'Rotary Heat Exchanger (Wymiennik obrotowy) • C6M • 5th ETB Port',
            url: 'https://www.ventia.pl/pl/produkty/centrale-wentylacyjne-komfovent-ventia/centrale-wentylacyjne-rekuperatury-Komfovent-DOMEKT-VENTIA/centrale-wentylacyjne-Komfovent-domekt-wymiennik-obrotowy-VENTIA/centrala-wentylacyjna-komfovent-domekt-r-900-v-wymiennik-obrotowy-VENTIA/',
            exchangerType: 'Rotary Wheel (Wymiennik obrotowy)',
            exchangerShort: 'Rotary',
            accentHex: '#0ea5e9',
            widthMm: 1070,
            depthMm: 637,
            heightMm: 950,
            totalHeightMm: 972,
            spigotHeightMm: 22,
            primarySpigotDn: 250,
            hasHingedFrontDoor: true,
            unitPortLayout: 'top',
            cabinetFillHex: '#334155',
            cabinetRgb: [0.36, 0.42, 0.50],
            specs: {
                maxAirflowM3h: 942,
                nominalAirflow: '659 m³/h @ 50 Pa (max 942 m³/h)',
                thermalEfficiency: '81–83% (non-freezing rotary wheel)',
                moistureRecovery: 'Yes (with sorption-enthalpy rotor option; no drain required)',
                spigotSummary: '4× Ø250 mm (ODA, EHA, ETA, SUP) + 1× Ø125 mm (ETB)',
                weightKg: 110,
                powerW: '118 W nom / 261 W max (1~230 V)',
                soundDb: '46 dB(A) LWA • 36 dB(A) @ 3 m',
                filters: 'Supply ePM1 60% (F7) / Extract ePM10 50% (M5)',
                energyClass: 'A / A+',
                control: 'Komfovent C6M (Web server, App, CAV)',
                condensateDrain: 'Not required (rotary exchanger)',
                mounting: 'Floor / Heavy Wall Bracket • Hinged front service door'
            },
            // Exact top-plate spigot centers measured from Left cabinet edge (xFromLeftMm) & Back wall face (yFromBackMm)
            spigots: [
                { id: 'ODA', label: 'ODA Intake', system: 'recup_intake', dn: 250, xFromLeftMm: 177, yFromBackMm: 184, colorHex: '#10b981', colorRgb: [0.06, 0.72, 0.50] },
                { id: 'ETB', label: 'ETB Bypass/Hood', system: 'recup_extract', dn: 125, xFromLeftMm: 418, yFromBackMm: 121, colorHex: '#475569', colorRgb: [0.30, 0.36, 0.45] },
                { id: 'EHA', label: 'EHA Exhaust', system: 'recup_exhaust', dn: 250, xFromLeftMm: 418, yFromBackMm: 410, colorHex: '#b45309', colorRgb: [0.71, 0.33, 0.04] },
                { id: 'ETA', label: 'ETA Extract', system: 'recup_extract', dn: 250, xFromLeftMm: 652, yFromBackMm: 184, colorHex: '#eab308', colorRgb: [0.92, 0.70, 0.03] },
                { id: 'SUP', label: 'SUP Supply', system: 'recup_supply', dn: 250, xFromLeftMm: 893, yFromBackMm: 410, colorHex: '#06b6d4', colorRgb: [0.02, 0.71, 0.83] }
            ]
        },
        {
            id: 'zehnder_comfoair_q600_erv',
            brand: 'Zehnder',
            model: 'ComfoAir Q600 ERV',
            name: 'Zehnder ComfoAir Q600 ERV',
            shortName: 'Zehnder Q600 ERV',
            subtitle: 'Enthalpy Counter-Flow Diamond Exchanger (ERV) • Universal L/R',
            url: 'https://www.zehnder.pl/pl/wentylacja/produkty/zehnder-comfoair-q600-st',
            exchangerType: 'Enthalpy Counter-Flow (ERV)',
            exchangerShort: 'Enthalpy ERV',
            accentHex: '#10b981',
            widthMm: 725,
            depthMm: 570,
            heightMm: 809,
            totalHeightMm: 850,
            spigotHeightMm: 41,
            primarySpigotDn: 200,
            hasHingedFrontDoor: false,
            unitPortLayout: 'top',
            cabinetFillHex: '#3b4754',
            cabinetRgb: [0.40, 0.46, 0.54],
            specs: {
                maxAirflowM3h: 600,
                nominalAirflow: 'Up to 600 m³/h @ 200 Pa (PHI 70–460 m³/h)',
                thermalEfficiency: 'Up to 86–96% (diamond counter-flow)',
                moistureRecovery: '68–73% polymer-membrane ERV enthalpy recovery',
                spigotSummary: '4× Ø200 mm outer / DN180 inner (ODA, EHA, ETA, SUP)',
                weightKg: 50,
                powerW: '~350 W max / 1.3 W standby (1~230 V)',
                soundDb: '51 dB(A) max LWA • 13–34.5 dB(A) casing',
                filters: 'ISO Coarse >65% (G4) • opt. ePM1 >55% (F7)',
                energyClass: 'A+',
                control: 'Integrated Display • 100% Modulating Bypass • Software L/R',
                condensateDrain: 'DN 32 external thread',
                mounting: 'Wall Mount or Floor Pedestal • Universal L/R in software'
            },
            // Official Zehnder ComfoAir Q600 2-row top-plate spigot centers (490 mm L-R span, 123 mm rear offset, 280.5 mm row pitch)
            spigots: [
                { id: 'ODA', label: 'ODA Outdoor', system: 'recup_intake', dn: 200, xFromLeftMm: 118, yFromBackMm: 123, colorHex: '#10b981', colorRgb: [0.06, 0.72, 0.50] },
                { id: 'EHA', label: 'EHA Exhaust', system: 'recup_exhaust', dn: 200, xFromLeftMm: 118, yFromBackMm: 404, colorHex: '#b45309', colorRgb: [0.71, 0.33, 0.04] },
                { id: 'ETA', label: 'ETA Extract', system: 'recup_extract', dn: 200, xFromLeftMm: 607, yFromBackMm: 123, colorHex: '#eab308', colorRgb: [0.92, 0.70, 0.03] },
                { id: 'SUP', label: 'SUP Supply', system: 'recup_supply', dn: 200, xFromLeftMm: 607, yFromBackMm: 404, colorHex: '#06b6d4', colorRgb: [0.02, 0.71, 0.83] }
            ]
        }
    ];

    // Real-World Heat Pump & Thermal Storage Equipment Catalog (Exact Official Documentation Dimensions)
    const heatPumpModels = [
        {
            id: 'nibe_s1157_13',
            fittingType: 'hp_nibe_s1157',
            kind: 'heat_pump',
            brand: 'NIBE',
            model: 'S1157-13',
            name: 'NIBE S1157-13 (13 kW Ground-Source Heat Pump)',
            shortName: 'NIBE S1157-13',
            subtitle: '2–13 kW R290 Inverter Brine/Water Heat Pump • External DHW Cylinder Connection (XL9)',
            url: 'https://www.nibe.com/products/heat-pump/ground-source-heat-pump/s1157',
            badge: '13 kW • R290 • A+++',
            accentHex: '#f97316',
            widthMm: 600,
            depthMm: 620,
            heightMm: 1500,
            totalHeightMm: 1583,
            minCeilingMm: 1670,
            specs: {
                dimensions: '600 × 620 × 1,500 mm (min ceiling 1,670 mm; w/ pipes 1,583 mm)',
                type: 'Ground-Source (Brine/Water) Inverter Heat Pump • External DHW Tank',
                heatingOutput: '2–13 kW modulated (B0/W35 COP 4.6) + up to 9 kW aux heater',
                refrigerant: 'Natural R290 (Propane) • 0.54 kg charge • GWP 0.02',
                maxFlowTemp: 'Up to 70 °C',
                dhwPairing: 'External DHW cylinder via XL9 Ø28 (paired w/ BA-ST 9030-1FEDC)',
                scop: '5.45 / 5.66 (35 °C avg/cold) • 4.21 / 4.37 (55 °C avg/cold)',
                energyClass: 'A+++ (35 °C & 55 °C)',
                soundPower: '42–46 dB(A) LWA (43 dB(A) indoor rated)',
                weightKg: '179 kg (net empty)',
                powerSupply: '3×400 V (3N ~50 Hz)',
                connections: 'XL1/XL2 Heating Ø28 • XL9 Ext. DHW Tank Ø28 • XL6/XL7 Brine Ø28',
                control: 'S-Series Color Touchscreen • Wi-Fi myUplink • Energy Meter (EM) • Modbus TCP'
            },
            // Official NIBE S1157-13 Installer Manual Top Pipe Connections (X from left edge of 600 mm width, Y from back wall)
            ports: [
                { id: 'XL1', label: 'Heating Flow (Ø28)', system: 'hot_water', dn: 28, xFromLeftMm: 60, yFromBackMm: 85, colorHex: '#ef4444', colorRgb: [0.92, 0.24, 0.20] },
                { id: 'XL6', label: 'Brine In (Ø28)', system: 'cold_water', dn: 28, xFromLeftMm: 150, yFromBackMm: 140, colorHex: '#0d9488', colorRgb: [0.05, 0.58, 0.53] },
                { id: 'XL9', label: 'Ext. DHW Tank (Ø28)', system: 'hot_water', dn: 28, xFromLeftMm: 300, yFromBackMm: 85, colorHex: '#f97316', colorRgb: [0.96, 0.45, 0.09] },
                { id: 'XL7', label: 'Brine Out (Ø28)', system: 'cold_water', dn: 28, xFromLeftMm: 450, yFromBackMm: 140, colorHex: '#0f766e', colorRgb: [0.06, 0.46, 0.43] },
                { id: 'XL2', label: 'Heating Return (Ø28)', system: 'cold_water', dn: 28, xFromLeftMm: 540, yFromBackMm: 85, colorHex: '#3b82f6', colorRgb: [0.23, 0.51, 0.96] }
            ]
        },
        {
            id: 'biawar_bast_9030_1fedc',
            fittingType: 'hp_tank_bast9030',
            kind: 'storage_tank',
            brand: 'NIBE-BIAWAR',
            model: 'BA-ST 9030-1FEDC',
            productCode: '088003',
            name: 'NIBE BA-ST 9030-1FEDC (300 L Heat-Pump Tank)',
            shortName: 'BA-ST 9030-1FEDC',
            subtitle: '300 L Class Enamelled Heat-Pump DHW Cylinder • Large 3.85 m² Single Spiral Coil',
            url: 'https://www.biawar.com.pl/',
            badge: '300 L • 3.85 m² Coil',
            accentHex: '#38bdf8',
            diameterMm: 673,
            innerDiameterMm: 530,
            widthMm: 673,
            depthMm: 780,
            heightMm: 1655,
            bodyHeightMm: 1634,
            feetHeightMm: 21,
            totalHeightMm: 1685,
            specs: {
                dimensions: 'Ø 673 mm cylinder × H 1,655 mm (overall depth A = 780 mm w/ stubs, feet +15/-0 mm)',
                capacity: '265 L net storage (300 L nominal class) • Code 088003',
                coils: '1× Large Heat-Pump Spiral Coil — 3.85 m² surface area (55–60 °C flow)',
                workingLimits: 'Tank: 10 bar / 85 °C • Coil: 10 bar / 110 °C',
                protection: 'Ceramic enamel steel vessel + insulated Mg anode (1" port, measurable)',
                insulation: 'Removable polystyrene thermal jacket (easy doorway transport)',
                standingLoss: '94 W • Energy Class C',
                weightKg: '165 kg (net empty)',
                manhole: 'Ø 120 mm front inspection flange w/ G 1½" heater sleeve @ Z = 315 mm',
                thermometer: 'Front thermometer pocket (Ø 10) @ Z = 1,325 mm',
                sensorPockets: '2× rear Ø 16 temp. sensor pockets (G @ 507 mm, F @ 905 mm)',
                connections: 'I Cold 1" (167) • H Coil Ret 1" (255) • E Circ ¾" (1025) • D Coil Sup 1" (1205) • C Hot 1" (1398 mm)'
            },
            // Official NIBE BA-ST 9030-1FEDC DTR Table 5 & 6 Rear Hydraulic Connections (mm from floor base)
            ports: [
                { id: 'I', label: 'Cold Water In (1" GZ)', system: 'cold_water', dn: 25, zMm: 167, colorHex: '#2563eb', colorRgb: [0.15, 0.44, 0.95] },
                { id: 'H', label: 'Coil Return (1" GZ)', system: 'cold_water', dn: 25, zMm: 255, colorHex: '#0284c7', colorRgb: [0.04, 0.52, 0.80] },
                { id: 'E', label: 'DHW Circ (¾" GZ)', system: 'recirculation', dn: 20, zMm: 1025, colorHex: '#9333ea', colorRgb: [0.58, 0.20, 0.92] },
                { id: 'D', label: 'Coil Supply (1" GZ)', system: 'hot_water', dn: 25, zMm: 1205, colorHex: '#f97316', colorRgb: [0.96, 0.45, 0.09] },
                { id: 'C', label: 'Hot Water Out (1" GZ)', system: 'hot_water', dn: 25, zMm: 1398, colorHex: '#dc2626', colorRgb: [0.86, 0.15, 0.15] }
            ],
            sensorPockets: [
                { id: 'G', label: 'Lower Sensor Ø16', zMm: 507 },
                { id: 'F', label: 'Upper Sensor Ø16', zMm: 905 }
            ],
            frontFeatures: {
                manholeZMm: 315,
                thermometerZMm: 1325
            }
        },
        {
            id: 'nibe_ukv_100',
            fittingType: 'hp_buffer_ukv100',
            kind: 'buffer_tank',
            brand: 'NIBE',
            model: 'UKV 100',
            productCode: '088207',
            name: 'NIBE UKV 100 (100 L Wall-Mounted Buffer Tank)',
            shortName: 'NIBE UKV 100',
            subtitle: 'Wall-Mounted Heating/Cooling Buffer Vessel • Code 088207 • 4× G 1" Ports',
            url: 'https://www.nibe.eu/',
            badge: '100 L • Wall-Mount',
            accentHex: '#10b981',
            wallMounted: true,
            diameterMm: 450,
            wallOffsetMm: 25,
            bracketSpanMm: 260,
            widthMm: 450,
            depthMm: 475,
            bodyHeightMm: 962,
            heightMm: 1012,
            totalHeightMm: 1012,
            specs: {
                dimensions: 'Ø 450 mm (A) × H 1,012 mm (E) • Body D = 962 mm • Wall gap C = 25 mm',
                mounting: 'Wall-Mounted (hanging steel brackets, B = 260 mm) • Zero floor footprint',
                capacity: '98 L actual storage (100 L nominal class) • Code 088207',
                vesselType: 'Unenameled steel buffer vessel in satin white metal casing',
                workingLimits: 'Max 6 bar (0.6 MPa) • Max +85 °C (+95 °C peak)',
                standingLoss: '60 W • Energy Class C (polyurethane insulation)',
                weightKg: '31 kg empty (~129 kg water-filled)',
                sensorPocket: 'Submersible Ø 9.5 mm sensor pocket (NIBE BT25 supply probe)',
                connections: '4× G 1" internal: XL1 Heating Flow & XL8 From HP (Top) • XL2 Heating Return & XL9 To HP (Bottom)'
            },
            // Official NIBE UKV 100 (088207) 4× G 1" Hydraulic Connections (2 Top + 2 Bottom)
            ports: [
                { id: 'XL8', label: 'From Heat Pump (G 1")', system: 'hot_water', dn: 25, position: 'top', xOffsetMm: -95, colorHex: '#f97316', colorRgb: [0.96, 0.45, 0.09] },
                { id: 'XL1', label: 'Heating Flow / Vent (G 1")', system: 'hot_water', dn: 25, position: 'top', xOffsetMm: 95, colorHex: '#ef4444', colorRgb: [0.92, 0.24, 0.20] },
                { id: 'XL9', label: 'To Heat Pump (G 1")', system: 'cold_water', dn: 25, position: 'bottom', xOffsetMm: -95, colorHex: '#0284c7', colorRgb: [0.04, 0.52, 0.80] },
                { id: 'XL2', label: 'Heating Return (G 1")', system: 'cold_water', dn: 25, position: 'bottom', xOffsetMm: 95, colorHex: '#2563eb', colorRgb: [0.15, 0.44, 0.95] }
            ]
        }
    ];

    // Official Water Softening Catalog (Tab 6: Water Softening)
    const waterSoftenerModels = [
        {
            id: 'ecowater_evolution_400_boost',
            fittingType: 'ws_ecowater_400_boost',
            kind: 'water_softener',
            brand: 'EcoWater Systems',
            model: 'eVOLUTION 400 Boost',
            name: 'EcoWater eVOLUTION 400 Boost',
            shortName: 'EcoWater 400 Boost',
            subtitle: 'Smart Wi-Fi Compact Ion-Exchange Water Softener • 17.6 L Resin • 110 kg Salt Tank',
            url: 'https://www.ecowater.pl/',
            badge: '1.8 m³/h • 110 kg Salt',
            accentHex: '#06b6d4',
            wallMounted: false,
            widthMm: 355,
            depthMm: 510,
            bypassDepthMm: 100,
            totalDepthMm: 610,
            saltTankHeightMm: 870,
            heightMm: 1140,
            connectionHeightMm: 970,
            portSpacingMm: 95,
            specs: {
                dimensions: 'W 355 × D 510 × H 1,140 mm (610 mm depth incl. 1" SDV bypass • salt rim 870 mm)',
                mounting: 'Floor-standing on finished floor (Z = 0 mm) • Rear connections hug utility wall',
                resinVolume: '17.6 L monospheric ion-exchange resin + quartz gravel underbed',
                exchangeCapacity: 'Max 82 m³ × °dH • Recommended for 5–8 person households',
                flowRate: 'Nominal 1.8 m³/h (30.3 L/min) • Max 2.6 m³/h • 1.4–8.6 bar',
                saltTank: '110 kg salt capacity • 0.8–4.5 kg salt & ~2% water per regeneration',
                smartFeatures: 'Built-in Wi-Fi (Hydrolink Home app), IR salt sensor, LED tank light, soft-close ABS lid',
                weightPower: '38 kg dry (~148 kg loaded) • 230 V AC → 28 V AC / 50 Hz transformer',
                connections: 'IN/OUT: 1" (DN 25) via SDV bypass @ H = 970 mm (95 mm spacing) • Drain 1/2" & Gravity Overflow'
            },
            // Official EcoWater eVOLUTION 400 Boost Rear Hydraulic Ports
            ports: [
                { id: 'IN', label: 'Raw Hard Water Inlet (1" SDV Bypass)', system: 'cold_water', dn: 25, xOffsetMm: -47.5, zHeightMm: 970, reachMm: 100, colorHex: '#2563eb', colorRgb: [0.15, 0.44, 0.95] },
                { id: 'OUT', label: 'Softened Water Outlet (1" SDV Bypass)', system: 'cold_water', dn: 25, xOffsetMm: 47.5, zHeightMm: 970, reachMm: 100, colorHex: '#06b6d4', colorRgb: [0.04, 0.72, 0.85] },
                { id: 'DRAIN', label: 'Regeneration Brine Drain (1/2" → Air-Gap)', system: 'sewage', dn: 50, xOffsetMm: 120, zHeightMm: 935, reachMm: 65, colorHex: '#ea580c', colorRgb: [0.92, 0.35, 0.05] },
                { id: 'OVFL', label: 'Gravity Safety Overflow (1/2" Barbed)', system: 'sewage', dn: 50, xOffsetMm: -125, zHeightMm: 660, reachMm: 55, colorHex: '#f59e0b', colorRgb: [0.95, 0.62, 0.08] }
            ]
        }
    ];

    return {
        _role: 'DEFAULT_SEED_VALUES',
        entityType: 'pipes',
        version: '3.3.0',
        metadata: {
            isDefaultSeed: true,
            persistenceNote: 'Canonical default catalog and starter placement for Sewage (PVC-U), Domestic Water (Cold/Hot/Recirculation), Recuperation (MVHR ducts & real-world HRV/ERV models), Heat Pump Equipment (NIBE S1157-13, BA-ST 9030-1FEDC & UKV 100), and Water Softening (EcoWater eVOLUTION 400 Boost). Runtime edits are persisted via PersistenceService (js/persistence.js).'
        },
        trades: trades,
        systems: systems,
        ductPresets: ductPresets,
        recuperatorModels: recuperatorModels,
        heatPumpModels: heatPumpModels,
        waterSoftenerModels: waterSoftenerModels,
        tripleSlotSpec: tripleSlotSpec,
        material: materialSpec,
        diameters: diameters,
        fittingsCatalog: fittingsCatalog,
        lowerFloorLayers: lowerFloorLayers,
        upperFloorLayers: upperFloorLayers,
        roomScopes: roomScopes,
        defaultPipes: defaultPipes,
        pipes: defaultPipes
    };
}));
