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
  // Brushed Gold fittings in the master bath (matches the V&B Mettlach bath mixer finish)
  var GOLD = { kind: 'metal', tone: '#c9a66b', rough: 0.36 };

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
      id: 'alt_master',
      name: 'Alternative master bedroom',
      tagline: 'Master-bath door moved to the south end of FW_5; new bathroom layout with a Villeroy & Boch Loop & Friends tub and an 80 × 140 cm corner shower.',
      changes: [
        'Door D_FW5_1 (1.01 Sypialnia ↔ 1.02 Łazienka) moved from y 4560–5460 to y 5940–6840 on wall FW_5 (south end, 100 mm from the corner); now opens into the bathroom, hinged on the corner side.',
        '1.02 Łazienka: Villeroy & Boch Loop & Friends freestanding oval bath 1800 × 800 × 590 mm (UBA180LOF9PD00V01, White Alpin) centred under the north window, 150 mm from the north wall.',
        '1.02 Łazienka: west wall redesigned as a full-height travertine pre-wall with a continuous 2700K-lit niche (smooth below, fluted above), a Villeroy & Boch Subway 3.0 back-to-wall WC (4671T001); 80 × 140 cm shower in the south-west corner (WC next to its partition, bowl side 250 mm from it, Elements Tender roll holder with cover on the partition) with a full-length 1400 mm two-leaf sliding glass door (handle on the sliding leaf) and an 80 mm full-height tiled partition closing its north end.',
        '1.02 Łazienka: Villeroy & Boch Mettlach floor-standing bath mixer (TVT12600300076, Brushed Gold) in the north-east corner at the east end of the tub (spout outlet 110 mm inside the tub end, hand shower on the column); tub centred 25 mm off the window axis (x 10950–12750) so there is 105 mm behind it at the feature wall and 255 mm for the mixer at the east wall. All master-bath fittings (shower profiles, vanity taps, flush plate, towel rail) in matching Brushed Gold.',
        '1.02 Łazienka: 1.7 m double vanity with a 1.5 m mirror on the east wall where the old door was.',
        '1.02 Łazienka: towel radiator moved off the south wall to the east wall, centred on the bathtub axis above the Mettlach mixer; two stacked Elements Tender towel bars (1000 / 1500 mm) on the south wall beside the shower; bathroom door gets an 85° floor stop.',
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
            { id: 'amb_tub', type: 'bathtubLoop', x: 11850, y: 3720, z: UF, w: 1800, d: 800, h: 590, product: 'Villeroy & Boch Loop & Friends freestanding oval bath UBA180LOF9PD00V01, 1800 × 800 × 590 mm, White Alpin' },
            { id: 'amb_filler', type: 'tubFiller', style: 'mettlach', x: 10822, y: 3720, z: UF, facing: 'W', mat: { metal: GOLD },
              product: 'Villeroy & Boch Mettlach floor-standing single-lever bath mixer TVT12600300076, Brushed Gold — 140 × 140 rose, H 838 mm, spout reach 237 mm, with hand shower; needs a floor-mounted installation box set in the screed before tiling' },
            { id: 'amb_toilet', type: 'toiletSubway3', x: 12555, y: 5000, z: UF, facing: 'E', w: 370, d: 600, h: 400, plateZ: 930, mat: { plate: GOLD },
              product: 'Villeroy & Boch Subway 3.0 back-to-wall WC, rimless TwistFlush (4671T001), 370 × 600 × 400 mm, concealed cistern + Brushed Gold flush plate; bowl side 250 mm from the shower partition (axis 435 mm)' },
            { id: 'amb_paper', type: 'paperHolder', x: 12420, y: 5435, z: UF, facing: 'N', zMount: 650, mat: { metal: GOLD },
              product: 'Villeroy & Boch Elements Tender toilet-roll holder with cover TVA15101300076, Brushed Gold, 134 × 132 mm; on the partition beside the WC, roll axis 650 mm above the floor, 165 mm behind the bowl front' },
            { id: 'amb_shower', type: 'shower', x: 12625, y: 6215, z: UF, facing: 'E', w: 1400, d: 800, glassMode: 'sliding', mat: { metal: GOLD },
              product: 'Walk-in shower 800 × 1400 mm, full-length 2-leaf sliding glass door (fixed + sliding leaf), Brushed Gold profiles & pull handle' },
            { id: 'amb_partition', type: 'wallPanel', x: 12625, y: 5475, z: UF, facing: 'S', w: 800, h: 2960, t: 80,
              product: '80 mm tiled partition (stud wall) closing the north end of the shower; full height, travertine both sides' },
            { id: 'amb_vanity', type: 'vanity', basins: 2, x: 10995, y: 5000, z: UF, facing: 'W', w: 1700, d: 500, mat: { metal: GOLD } },
            { id: 'amb_mirror', type: 'mirror', x: 10740, y: 5000, z: UF, facing: 'W', w: 1500, h: 900, z0: 1150, radius: 30, mat: { frame: GOLD } },
            // Towel radiator on the east wall behind the tub's filler end, centred on the tub axis (y 3720), above the mixer
            { id: 'amb_radiator', type: 'towelRail', x: 10725, y: 3720, z: UF, facing: 'W', w: 450, h: 900, z0: 950, bars: 7, mat: { metal: GOLD },
              product: 'Ladder towel radiator 450 × 900 mm, Brushed Gold, on the east wall centred on the bathtub axis (y 3495–3945), 950–1850 mm above the floor — clear above the 838 mm Mettlach mixer' },
            // South wall beside the shower: two stacked V&B Elements Tender towel bars
            { id: 'amb_towelbar_lo', type: 'towelBar', x: 11883, y: 6910, z: UF, facing: 'N', w: 654, zMount: 1000, mat: { metal: GOLD },
              product: 'Villeroy & Boch Elements Tender towel bar TVA15100200076, Brushed Gold, 654 × 85 × 54 mm; ends 15 mm short of the shower track' },
            { id: 'amb_towelbar_hi', type: 'towelBar', x: 11883, y: 6910, z: UF, facing: 'N', w: 654, zMount: 1500, towelTone: '#e4dccf', mat: { metal: GOLD },
              product: 'Villeroy & Boch Elements Tender towel bar TVA15100200076, Brushed Gold, 654 × 85 × 54 mm' }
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
        removeItems: [],
        // The bathroom door gets a floor stop at 85°, so the fully opened leaf clears the towel bar ends on the south wall
        doorStops: { D_FW5_1: 85 }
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
    },
    {
      // 1.03 Łazienka variant: WC next to the shower on the west wall; vanity + tall cabinet move north
      id: 'bath103_wc_shower',
      name: '1.03 bath — WC next to the shower',
      tagline: 'Base design with the 1.03 bathroom re-planned: WC on the west wall beside the shower, tall cabinet and vanity moved north. No architecture changes beyond those applied to all versions.',
      changes: [
        '1.03 Łazienka: WC moved from the east wall to the west wall right next to the shower (axis 420 mm from the 5 cm shower wall, 845 mm WC zone between the tall cabinet and the shower) on an 840 mm wide, 1200 mm high tiled pre-wall that runs from the tall cabinet to the shower wall (shelf on top); oak wall cabinet above the WC from 1450 mm to the ceiling; roll holder on the shower wall.',
        '1.03 Łazienka: tall Dyson cabinet (450 × 500, floor to ceiling) moved north to y 4390–4840; 1200 single-basin vanity + mirror cabinet moved north, running to the north wall (counter at 840 mm, below the 850 mm window sill).',
        '1.03 Łazienka: heated towel ladder moved to the east wall next to the door (85° door stop); towel hook on the south wall at the shower exit; laundry basket + robe hook moved to the east wall where the WC was; the floor-length sheer is replaced by a roller blind in the window reveal (the vanity now sits in the window corner).'
      ],
      architecture: [],
      allowedArchChanges: [],
      design: {
        removeItems: ['ba_toilet', 'ba_paper', 'ba_vanity', 'ba_mirrorcab', 'ba_vanity_decor', 'ba_mat', 'ba_tall', 'ba_basket', 'ba_hook', 'ba_sheer', 'ba_radiator'],
        // 85° floor stop on the 1.03 door: the open leaf stays clear of the towel radiator behind it on the east wall
        doorStops: { D_FW4_1: 85 },
        addItems: {
          bath: [
            { id: 'bwc_vanity', type: 'vanity', basins: 1, x: 15155, y: 3790, z: UF, facing: 'E', w: 1200, d: 500, h: 840, counterZNearWindow: 840,
              product: 'Wall-hung oak vanity 1200 × 500 mm running to the north wall; counter at 840 mm, just below the 850 mm window sill, so it slides under the window corner; one vessel basin centred 620 mm from the window wall' },
            { id: 'bwc_mirrorcab', type: 'mirrorCabinet', x: 15330, y: 3790, z: UF, facing: 'E', w: 1200, h: 750, d: 150, z0: 1150, doors: 3,
              product: 'Mirror cabinet 1200 × 750 × 150 mm running to the north wall (clear of the window reveal), warm LED down-light, shaver socket inside' },
            { id: 'bwc_vanity_decor', type: 'decor', x: 15290, y: 4240, z: UF, z0: 840 },
            { id: 'bwc_mat', type: 'rug', x: 14600, y: 3790, z: UF, w: 500, d: 800, radius: 40 },
            { id: 'bwc_tall', type: 'tallCabinet', x: 15155, y: 4615, z: UF, facing: 'E', w: 450, d: 500, h: 2965, splitZ: 1200,
              mat: { carcass: 'wood', front: 'wood' },
              product: 'Tall cabinet 450 × 500 × 2965 mm, floor to ceiling: 1200 mm Dyson compartment (socket inside) + shelves' },
            { id: 'bwc_toilet', type: 'toilet', x: 15130, y: 5262, z: UF, facing: 'E', panelW: 840, panelH: 1200, mat: { panel: 'tiles' },
              product: 'Wall-hung WC on a tiled 840 × 160 × 1200 mm pre-wall (concealed cistern) spanning from the tall cabinet to the shower wall, axis 420 mm from the shower wall' },
            { id: 'bwc_wallcab', type: 'wallCabinet', x: 15280, y: 5262, z: UF, facing: 'E', w: 840, d: 250, h: 1515, z0: 1450, doors: 2,
              mat: { carcass: 'wood', front: 'wood' },
              product: 'Wall cabinet above the WC, 840 × 250 mm, from 1450 mm to the ceiling, between the shower wall and the tall cabinet; 2 flush oak doors' },
            { id: 'bwc_paper', type: 'paperHolder', x: 14990, y: 5685, z: UF, facing: 'N', zMount: 650,
              product: 'Toilet-roll holder with cover on the shower wall beside the WC, 650 mm' },
            { id: 'bwc_basket', type: 'laundryBasket', x: 13400, y: 5350, z: UF, r: 200, h: 560 },
            { id: 'bwc_hook', type: 'towelHook', x: 13195, y: 5350, z: UF, facing: 'W', zMount: 1650,
              product: 'Double robe hook above the laundry basket (east wall)' },
            // Heated towel ladder moved to the east wall by the door (behind the open door leaf, 85° door stop)
            { id: 'bwc_radiator', type: 'towelRail', x: 13195, y: 6450, z: UF, facing: 'W', w: 500, h: 1200, z0: 350,
              product: 'Heated towel ladder 500 × 1200 mm on the east wall by the door (y 6200–6700, 350–1550 mm); slim (≤ 80 mm incl. towel) so it fits behind the open door leaf' },
            // Hook on the south wall between the shower and the door (no towel shown)
            { id: 'bwc_hook_s', type: 'towelHook', x: 14400, y: 6940, z: UF, facing: 'N', zMount: 1700, towel: false,
              product: 'Double towel hook on the south wall between the shower glass and the door frame, 1700 mm — right at the shower exit' }
          ]
        }
      }
    }
  ];

  // Changes approved for EVERY version (base included). Applied before each version's own patches; the
  // seed data in data/*.js stays exactly as drawn, and verify_versions.mjs limits the diff to `allowedArchChanges`.
  var common = {
    changes: [
      'Door D_FW4_1 (1.03 Łazienka ↔ 1.06 Korytarz) moved east on wall FW_2a from x 13855–14755 to x 13275–14175: 10 cm from the east wall of 1.03 (piers 126 / 90 / 10 cm); still opens into 1.03, now hinged on the east (wall) side so the open leaf parks against the wall.'
    ],
    architecture: [
      { op: 'moveDoor', wallId: 'FW_2a', doorId: 'D_FW4_1', start: 13275, end: 14175, swingDir: -1, hingeStart: true,
        specs: '9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 126+90+10 cm in 1.03 Łazienka (door 10 cm from its East wall), 70+90+317 cm in 1.05 Pokój • ALL VERSIONS' }
    ],
    allowedArchChanges: ['walls:FW_2a']
  };

  root.PROJECT_VERSIONS = { versions: versions, common: common, storageKey: 'jetski_project_version' };
})(typeof self !== 'undefined' ? self : this);
