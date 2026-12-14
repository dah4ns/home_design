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
        50: {
            dn: 50,
            outerMm: 50,
            wallThicknessMm: 1.8,
            socketOuterMm: 58,
            socketLengthMm: 48,
            recommendedSlopePct: 2.0,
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
            label: 'Ø 75 mm (DN 75)',
            usage: 'Multi-fixture bathroom collector / tub branch'
        },
        110: {
            dn: 110,
            outerMm: 110,
            wallThicknessMm: 3.2,
            socketOuterMm: 124,
            socketLengthMm: 64,
            recommendedSlopePct: 2.0,
            label: 'Ø 110 mm (DN 110)',
            usage: 'WC drain, main vertical stack (pion), slab penetration'
        },
        160: {
            dn: 160,
            outerMm: 160,
            wallThicknessMm: 4.0,
            socketOuterMm: 178,
            socketLengthMm: 78,
            recommendedSlopePct: 1.5,
            label: 'Ø 160 mm (DN 160)',
            usage: 'Main house collector / sub-slab outfall'
        }
    };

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
            id: '0.03_0.06',
            code: '0.03 + 0.06',
            name: '0.03 Kotłownia + 0.06 WC (Core Shaft)',
            floor: 'ground',
            wetRoom: true,
            xMin: 11915, xMax: 14275, yMin: 2990, yMax: 8360,
            zMin: -220, zMax: 3160,
            belowZMin: -220, belowRooms: 'Ground Slab'
        },
        {
            id: '0.13',
            code: '0.13',
            name: '0.13 Kuchnia (Kitchen)',
            floor: 'ground',
            wetRoom: true,
            xMin: 6315, xMax: 12095, yMin: 2790, yMax: 6290,
            zMin: -220, zMax: 3160,
            belowZMin: -220, belowRooms: 'Ground Slab'
        },
        {
            id: '0.08_0.09',
            code: '0.08 + 0.09',
            name: '0.08 Pralnia + 0.09 Łazienka (SW Wet Zone)',
            floor: 'ground',
            wetRoom: true,
            xMin: 16235, xMax: 20705, yMin: 11200, yMax: 15250,
            zMin: -220, zMax: 3160,
            belowZMin: -220, belowRooms: 'Ground Slab'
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

    // Realistic starter example in 1.02 Łazienka showing:
    // 1) Ø 50 mm horizontal sloped branch resting on top of the 20 cm concrete slab (inside 8 cm insulation)
    // 2) Ø 110 mm WC branch meeting the main stack
    // 3) Ø 110 mm vertical floor penetration punching straight through the 20 cm concrete slab (3,160 -> 2,960 mm) down into 0.03 Kotłownia below
    const defaultPipes = [
        {
            id: 'PIPE_BATH_102',
            name: '1.02 Łazienka — Starter Drain & Floor Penetration Stack',
            roomId: '1.02',
            floor: 'first',
            material: 'pvc_u_kg_orange',
            colorHex: '#ea580c',
            segments: [
                {
                    id: 'SEG_1',
                    p1: [11050, 3550, 3215],
                    p2: [12250, 3550, 3191],
                    diameterMm: 50,
                    kind: 'branch',
                    label: 'Shower / Basin Ø50 branch (2% slope inside 8 cm insulation)'
                },
                {
                    id: 'SEG_2',
                    p1: [12250, 3550, 3191],
                    p2: [12850, 4150, 3185],
                    diameterMm: 50,
                    kind: 'branch',
                    label: '45° Ø50 connector to main Ø110 stack'
                },
                {
                    id: 'SEG_3',
                    p1: [12850, 4650, 3225],
                    p2: [12850, 4150, 3215],
                    diameterMm: 110,
                    kind: 'branch',
                    label: 'WC Ø110 horizontal drain on concrete slab'
                },
                {
                    id: 'SEG_4',
                    p1: [12850, 4150, 3215],
                    p2: [12850, 4150, 2860],
                    diameterMm: 110,
                    kind: 'floor_penetration',
                    label: 'Ø110 vertical penetration through 20 cm concrete slab into 0.03 Kotłownia'
                },
                {
                    id: 'SEG_5',
                    p1: [12850, 4150, 2860],
                    p2: [12850, 4150, 0],
                    diameterMm: 110,
                    kind: 'riser',
                    label: 'Ø110 vertical stack in 0.03 Kotłownia down to ground slab'
                }
            ]
        }
    ];

    return {
        _role: 'DEFAULT_SEED_VALUES',
        entityType: 'pipes',
        version: '1.0.0',
        metadata: {
            isDefaultSeed: true,
            persistenceNote: 'Canonical default catalog and starter placement for orange PVC-U sewage pipes. Runtime edits are persisted via PersistenceService (js/persistence.js).'
        },
        material: materialSpec,
        diameters: diameters,
        upperFloorLayers: upperFloorLayers,
        roomScopes: roomScopes,
        defaultPipes: defaultPipes,
        pipes: defaultPipes
    };
}));
