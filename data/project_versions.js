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
      tagline: 'The current model exactly as drawn in data/*.js.',
      changes: [],
      architecture: [],
      allowedArchChanges: [],
      design: null
    },
    {
      id: 'alt_master',
      name: 'Alternative master bedroom',
      tagline: 'Master-bath door moved to the south end of FW_5; new bathroom layout with a Villeroy & Boch Loop & Friends tub and an 80 × 140 cm corner shower.',
      changes: [
        'Door D_FW5_1 (1.01 Sypialnia ↔ 1.02 Łazienka) moved from y 4560–5460 to y 5940–6840 on wall FW_5 (south end, 100 mm from the corner); now opens into the bathroom, hinged on the corner side.',
        '1.02 Łazienka: Villeroy & Boch Loop & Friends freestanding oval bath 1800 × 800 × 590 mm (UBA180LOF9PD00V01, White Alpin) centred under the north window, 150 mm from the north wall.',
        '1.02 Łazienka: west wall redesigned as a full-height travertine pre-wall with a continuous 2700K-lit niche (smooth below, fluted above), wall-mounted bath spout and a Villeroy & Boch Subway 3.0 back-to-wall WC (4671T001); 80 × 140 cm shower in the south-west corner (WC next to its partition, axis 400 mm from it) with a full-length 1400 mm two-leaf sliding glass door (handle on the sliding leaf) and an 80 mm full-height tiled partition closing its north end.',
        '1.02 Łazienka: 1.7 m double vanity with a 1.5 m mirror on the east wall where the old door was.',
        '1.01 Sypialnia: the freed wall becomes a dresser with a mirror above.'
      ],
      architecture: [
        { op: 'moveDoor', wallId: 'FW_5', doorId: 'D_FW5_1', start: 5940, end: 6840, swingDir: 1, hingeStart: false,
          note: 'Moved to the south end of FW_5; swings into 1.02, hinge at y = 6840',
          specs: '120 × 3,770 mm (377 cm) • 277 cm North pier (Z=3170..5940) + 90×210 cm door (Z=5940..6840, opens into 1.02, hinge at Z=6840) + 10 cm South pier (Z=6840..6940) • VARIANT alt_master' }
      ],
      allowedArchChanges: ['walls:FW_5'],
      design: {
        rooms: {
          masterBath: [
            { id: 'amb_floor', type: 'floorFinish', x: 11875, y: 5055, z: UF, w: 2360, d: 3770, mat: { floor: 'stone' } },
            // West wall: full-height 200 mm pre-wall with a continuous lit niche (lower smooth / niche / upper fluted)
            { id: 'amb_feature', type: 'featureWall', x: 12955, y: 4302, z: UF, facing: 'E', w: 2265, d: 200, h: 2960, ledgeH: 1100, nicheH: 300, nicheD: 150,
              product: 'Feature pre-wall: honed travertine below 1100, 300 mm recessed lit niche (2700K LED grazing light), vertical fluted travertine above; houses the concealed WC cistern and the bath spout supply' },
            { id: 'amb_wallW_shower', type: 'wallPanel', x: 13040, y: 6227, z: UF, facing: 'E', w: 1425, h: 2960, t: 30 },
            { id: 'amb_niche_candles', type: 'decor', style: 'candles', x: 12930, y: 3560, z: UF, z0: 1100 },
            { id: 'amb_niche_bowl', type: 'decor', style: 'ceramics', x: 12930, y: 4180, z: UF, z0: 1100 },
            { id: 'amb_niche_towels', type: 'decor', style: 'books', x: 12930, y: 5030, z: UF, z0: 1100, rot: 90 },
            { id: 'amb_wallS', type: 'wallPanel', x: 11875, y: 6925, z: UF, facing: 'N', w: 2300, h: 2960, t: 30 },
            { id: 'amb_wallE', type: 'wallPanel', x: 10710, y: 4540, z: UF, facing: 'W', w: 2700, h: 2960, t: 30 },
            { id: 'amb_tub', type: 'bathtubLoop', x: 11825, y: 3720, z: UF, w: 1800, d: 800, h: 590, product: 'Villeroy & Boch Loop & Friends freestanding oval bath UBA180LOF9PD00V01, 1800 × 800 × 590 mm, White Alpin' },
            { id: 'amb_spout', type: 'wallSpout', x: 12855, y: 3720, z: UF, facing: 'E', zMount: 720, len: 200 },
            { id: 'amb_toilet', type: 'toiletSubway3', x: 12555, y: 5035, z: UF, facing: 'E', w: 370, d: 600, h: 400, plateZ: 930,
              product: 'Villeroy & Boch Subway 3.0 back-to-wall WC, rimless TwistFlush (4671T001), 370 × 600 × 400 mm, concealed cistern + bronze flush plate; axis 400 mm from the shower partition' },
            { id: 'amb_shower', type: 'shower', x: 12625, y: 6215, z: UF, facing: 'E', w: 1400, d: 800, glassMode: 'sliding',
              product: 'Walk-in shower 800 × 1400 mm, full-length 2-leaf sliding glass door (fixed + sliding leaf), dark-bronze profiles & pull handle' },
            { id: 'amb_partition', type: 'wallPanel', x: 12625, y: 5475, z: UF, facing: 'S', w: 800, h: 2960, t: 80,
              product: '80 mm tiled partition (stud wall) closing the north end of the shower; full height, travertine both sides' },
            { id: 'amb_vanity', type: 'vanity', basins: 2, x: 10995, y: 5000, z: UF, facing: 'W', w: 1700, d: 500 },
            { id: 'amb_mirror', type: 'mirror', x: 10740, y: 5000, z: UF, facing: 'W', w: 1500, h: 900, z0: 1150, radius: 30 },
            { id: 'amb_towel', type: 'towelRail', x: 11900, y: 6880, z: UF, facing: 'N' }
          ]
        },
        addItems: {
          master: [
            { id: 'am_dresser', type: 'tvConsole', x: 10330, y: 4900, z: UF, facing: 'E', w: 1400, d: 450, h: 780 },
            { id: 'am_dresser_mirror', type: 'mirror', round: true, x: 10560, y: 4900, z: UF, facing: 'E', w: 800, h: 800, z0: 1150 },
            { id: 'am_dresser_vase', type: 'decor', style: 'vaseBranch', x: 10330, y: 4600, z: UF, z0: 780 },
            { id: 'am_dresser_lamp', type: 'tableLamp', x: 10330, y: 5350, z: UF, z0: 780 }
          ]
        },
        removeItems: []
      }
    },
    {
      // Fork: inherits ALL of alt_master (door move, bathroom) and only re-plans the bedroom furniture.
      id: 'alt_master_bedW',
      extends: 'alt_master',
      name: 'Alt. master bedroom — bed on west wall',
      tagline: 'Fork of “Alternative master bedroom”: the bed moves to the west wall and faces the corner glazing and terrace; dresser on the south wall. No further architecture changes.',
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
          // parent (alt_master) dresser on FW_5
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
    }
  ];

  root.PROJECT_VERSIONS = { versions: versions, storageKey: 'jetski_project_version' };
})(typeof self !== 'undefined' ? self : this);
