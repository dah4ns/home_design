/**
 * Project versions — whole-house design variants selectable on index.html.
 *
 * A project version is the base model plus a declared list of changes:
 *   - `architecture`: declarative patches applied to the seed data (DEFAULT_WALLS_DATA, …) BEFORE any
 *     service reads it, so every page (floor plans, facades, 3D objects, MEP, walkthrough) shows the
 *     same variant. The base data files are never edited.
 *   - `design`: interior-design overrides applied on top of whichever interior design style is chosen
 *     in the walkthrough (rooms replaced / items added / items removed). Items use palette keys so they
 *     follow the active style (A / B / C).
 *   - `changes`: human-readable list shown on index.html; tools/verify/verify_versions.mjs checks that
 *     the architecture diff vs base touches ONLY the walls / doors declared in `allowedArchChanges`.
 *
 * Coordinates: model millimetres, Z-up, X grows WEST, Y grows SOUTH, upper floor z = 3330.
 */
(function (root) {
  'use strict';

  var UF = 3330;

  var versions = [
    {
      id: 'base',
      name: 'Base design',
      tagline: 'The model as drawn in data/*.js plus the changes approved for all versions (listed above).',
      changes: [],
      architecture: [],
      allowedArchChanges: [],
      design: null
    },
    {
      // Base design with the master-bedroom furniture re-planned (bed on the west wall).
      id: 'alt_master_bedW',
      name: 'Master bedroom — bed on west wall',
      tagline: 'Base design with the bed on the west wall of 1.01, facing the corner glazing and terrace; dresser on the south wall. No architecture changes beyond those applied to all versions.',
      changes: [
        '1.01 Sypialnia: bed (160 × 200 mattress, 1700 × 2000 frame) moved to the west wall FW_5 (y 3755–5455) against a 2.55 m full-height upholstered headboard wall; it now faces east to the corner glazing and terrace door (morning light, garden view) instead of looking at the north windows.',
        '1.01 Sypialnia: floating 400 mm nightstands with wall lights both sides — north one 160 mm clear of the O15 glazing, south one stops 60 mm short of the bathroom door frame (door approach and 1.08 opening stay clear).',
        '1.01 Sypialnia: 1.6 m dresser with a round mirror moved to the solid south wall (x 7200–8800), 1.0 m clear from the bed; upholstered bench at the bed foot; reading chair + floor lamp kept by the east glazing.',
        '1.01 Sypialnia: blackout curtain stack moved to the east end of O15 (it would collide with the north nightstand); MAG-style TV slab removed (it would sit 90° to the bed).',
        'Acoustics: the headboard is on the bathroom wall behind the vanity — specify acoustic wrap on the vanity waste and supply pipes and mineral wool in FW_5.'
      ],
      architecture: [],
      allowedArchChanges: [],
      design: {
        removeItems: [
          // base dresser on FW_5
          'am_dresser', 'am_dresser_mirror', 'am_dresser_vase', 'am_dresser_lamp',
          // style A / C bed set on the south wall + blackout stack at the west end of O15
          'mb_headwall', 'mb_rug', 'mb_bed', 'mb_ns1', 'mb_ns2', 'mb_wl1', 'mb_wl2', 'mb_bench', 'mb_cur2',
          // style B bed set + TV slab
          'magm_rug', 'magm_bed', 'magm_slats1', 'magm_slats2', 'magm_ns1', 'magm_ns2', 'magm_pend1', 'magm_pend2', 'magm_tvslab', 'magm_tv'
        ],
        addItems: {
          master: [
            { id: 'mbw_headwall', type: 'headboardWall', x: 10540, y: 4605, z: UF, facing: 'E', w: 2550, h: 2900, panels: 4 },
            { id: 'mbw_rug', type: 'rug', x: 8950, y: 4605, z: UF, w: 2600, d: 2300 },
            { id: 'mbw_bed', type: 'bed', headboard: 'none', x: 9505, y: 4605, z: UF, facing: 'E', w: 1700, d: 2000,
              product: 'Bed for a 160 × 200 cm mattress, upholstered base 1700 × 2000 mm' },
            { id: 'mbw_ns1', type: 'nightstand', floating: true, x: 10315, y: 3530, z: UF, facing: 'E', w: 400, d: 380, zMount: 470 },
            { id: 'mbw_ns2', type: 'nightstand', floating: true, x: 10315, y: 5680, z: UF, facing: 'E', w: 400, d: 380, zMount: 470 },
            { id: 'mbw_wl1', type: 'wallLight', x: 10505, y: 3530, z: UF, facing: 'E', zMount: 1150 },
            { id: 'mbw_wl2', type: 'wallLight', x: 10505, y: 5680, z: UF, facing: 'E', zMount: 1150 },
            { id: 'mbw_bench', type: 'bench', x: 8235, y: 4605, z: UF, facing: 'E', w: 1200, d: 420 },
            { id: 'mbw_cur2', type: 'curtain', x: 8700, y: 3320, z: UF, facing: 'S', w: 400, h: 2850 },
            { id: 'mbw_dresser', type: 'tvConsole', x: 8000, y: 6715, z: UF, facing: 'N', w: 1600, d: 450, h: 780 },
            { id: 'mbw_dresser_mirror', type: 'mirror', round: true, x: 8000, y: 6925, z: UF, facing: 'N', w: 800, h: 800, z0: 1150 },
            { id: 'mbw_dresser_vase', type: 'decor', style: 'vaseBranch', x: 7450, y: 6715, z: UF, z0: 780 },
            { id: 'mbw_dresser_lamp', type: 'tableLamp', x: 8600, y: 6715, z: UF, z0: 780 }
          ]
        }
      }
    },
    {
      // 1.03 variant of the base layout: WC and tall cabinet swap places (tall cabinet next to the shower wall)
      id: 'bath103_wc_mid',
      name: '1.03 bath — WC between vanity and tall cabinet',
      tagline: 'Base design with the 1.03 WC (with its pre-wall and wall cabinet) and the tall Dyson cabinet swapped. No architecture changes beyond those applied to all versions.',
      changes: [
        '1.03 Łazienka: tall Dyson cabinet (450 × 500, floor to ceiling) moved next to the shower wall (y 5235–5685), so the cabinet, the 5 cm shower wall and the shower read as one built-in block.',
        '1.03 Łazienka: WC moved between the vanity and the tall cabinet (axis y 4812, 845 mm WC zone) on the same 840 × 1200 tiled pre-wall with the oak wall cabinet above it; roll holder on the pre-wall face beside the bowl.'
      ],
      architecture: [],
      allowedArchChanges: [],
      design: {
        removeItems: ['ba_toilet', 'ba_wallcab', 'ba_paper', 'ba_tall'],
        addItems: {
          bath: [
            { id: 'bwm_tall', type: 'tallCabinet', x: 15155, y: 5460, z: UF, facing: 'E', w: 450, d: 500, h: 2965, splitZ: 1200,
              mat: { carcass: 'wood', front: 'wood' },
              product: 'Tall cabinet 450 × 500 × 2965 mm next to the shower wall: 1200 mm Dyson compartment (socket inside) + shelves' },
            { id: 'bwm_toilet', type: 'toilet', x: 15130, y: 4812, z: UF, facing: 'E', panelW: 840, panelH: 1200, mat: { panel: 'tiles' },
              product: 'Wall-hung WC on a tiled 840 × 160 × 1200 mm pre-wall between the vanity and the tall cabinet' },
            { id: 'bwm_wallcab', type: 'wallCabinet', x: 15280, y: 4812, z: UF, facing: 'E', w: 840, d: 250, h: 1515, z0: 1450, doors: 2,
              mat: { carcass: 'wood', front: 'wood' },
              product: 'Wall cabinet above the WC, 840 × 250 mm, 1450 mm to the ceiling, between the mirror cabinet and the tall cabinet' },
            { id: 'bwm_paper', type: 'paperHolder', x: 15245, y: 5120, z: UF, facing: 'E', zMount: 650,
              product: 'Toilet-roll holder with cover on the pre-wall face beside the WC, 650 mm' }
          ]
        }
      }
    }
  ];

  // Changes approved for EVERY version (base included). Applied before each version's own patches; the
  // seed data in data/*.js stays exactly as drawn, and verify_versions.mjs limits the diff to `allowedArchChanges`.
  var common = {
    changes: [
      'Door D_FW5_1 (1.01 Sypialnia ↔ 1.02 Łazienka) moved from y 4560–5460 to y 5940–6840 on wall FW_5 (south end, 100 mm from the corner); opens into the bathroom, hinged on the corner side, 85° floor stop.',
      '1.02 Łazienka (merged from the former “Alternative master bedroom” version): V&B Loop & Friends freestanding oval bath under the window with a V&B Mettlach floor-standing mixer, travertine feature pre-wall with a lit niche, V&B Subway 3.0 WC, 80 × 140 cm shower with sliding glass and 80 mm partition, 1.7 m vanity with one large centred basin + mirror on the east wall, towel ladder and Elements Tender accessories — all fittings Brushed Gold.',
      '1.01 Sypialnia: dresser with a round mirror on the wall freed by the old bathroom door.',
      '1.06 gallery console shortened to 2.4 m so it no longer blocks the 1.03 bathroom door.',
      '1.03 Łazienka layout (from the former “WC next to the shower” version): WC on a tiled pre-wall beside the shower with an oak wall cabinet above, tall Dyson cabinet, 1200 vanity + mirror cabinet to the north wall, towel ladder on the east wall by the door (85° door stop), hooks, laundry basket.',
      'Door D_FW4_1 (1.03 Łazienka ↔ 1.06 Korytarz) moved east on wall FW_2a from x 13855–14755 to x 13275–14175: 10 cm from the east wall of 1.03 (piers 126 / 90 / 10 cm); still opens into 1.03, now hinged on the east (wall) side so the open leaf parks against the wall.'
    ],
    architecture: [
      { op: 'moveDoor', wallId: 'FW_5', doorId: 'D_FW5_1', start: 5940, end: 6840, swingDir: 1, hingeStart: false,
        note: 'Moved to the south end of FW_5; swings into 1.02, hinge at y = 6840',
        specs: '120 × 3,770 mm (377 cm) • 277 cm North pier (Z=3170..5940) + 90×210 cm door (Z=5940..6840, opens into 1.02, hinge at Z=6840) + 10 cm South pier (Z=6840..6940) • ALL VERSIONS' },
      { op: 'moveDoor', wallId: 'FW_2a', doorId: 'D_FW4_1', start: 13275, end: 14175, swingDir: -1, hingeStart: true,
        specs: '9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 126+90+10 cm in 1.03 Łazienka (door 10 cm from its East wall), 70+90+317 cm in 1.05 Pokój • ALL VERSIONS' }
    ],
    allowedArchChanges: ['walls:FW_5', 'walls:FW_2a'],
    // 85° floor stop on the 1.03 door: the open leaf stays clear of the towel ladder behind it (east wall)
    doorStops: { D_FW4_1: 85, D_FW5_1: 85 }
  };

  root.PROJECT_VERSIONS = { versions: versions, common: common, storageKey: 'jetski_project_version' };
})(typeof self !== 'undefined' ? self : this);
