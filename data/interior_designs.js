/**
 * Interior design versions for the Izabelin – Grzybowa/Słoneczna house.
 *
 * Coordinates: canonical model millimetres (Z-up). X grows toward the WEST, Y toward the SOUTH.
 * Ground floor z = 0, upper floor z = 3330. `facing` = compass direction the item's FRONT looks at
 * (S / E / N / W); back-to-wall items therefore face away from the wall they stand on.
 *
 * Every position was taken from the surveyed model geometry (tools/geometry, grzybowa/scratch/
 * geometry_notes.md): walls, windows, door swings and the fixed kitchen / pantry / laundry joinery
 * are never moved — the design layer only adds loose furniture, lighting, textiles, built-in joinery
 * modules and surface finishes. tools/verify/verify_interior.mjs checks every item against walls,
 * windows and door-swing zones.
 */
(function () {
  'use strict';

  var UF = 3330; // upper floor level
  // Brushed Gold fittings in the master bath (matches the V&B Mettlach bath mixer finish)
  var GOLD = { kind: 'metal', tone: '#c9a66b', rough: 0.36 };

  // ---------------------------------------------------------------------------
  // Palettes (MaterialLib specs)
  // ---------------------------------------------------------------------------
  var palettes = {
    pines: {
      upholstery: { kind: 'boucle', tone: '#e4dbcc' },
      upholstery2: { kind: 'linen', tone: '#d6cbb8' },
      accent: { kind: 'velvet', tone: '#5b6a44' },
      leather: { kind: 'leather', tone: '#9a6440' },
      wood: { kind: 'oak', tone: '#c6a985' },
      woodDark: { kind: 'oak', tone: '#5d4636' },
      plinth: { kind: 'oak', tone: '#5d4636' },
      stone: { kind: 'travertine', tone: '#d8c7aa' },
      stone2: { kind: 'travertine', tone: '#d1bea0' },
      metal: { kind: 'metal', tone: '#3e3129', rough: 0.42 },
      ceramic: { kind: 'ceramic', tone: '#e7dfd2', rough: 0.45 },
      linen: { kind: 'linen', tone: '#ddd3c3' },
      bedding: { kind: 'linen', tone: '#eeeae2' },
      pillows: { kind: 'linen', tone: '#e6dfd2' },
      pillows2: { kind: 'velvet', tone: '#5b6a44' },
      rug: { kind: 'rug', tone: '#d7cbb6', tone2: '#c8baa2' },
      curtain: { kind: 'curtain', tone: '#e2d9c9' },
      sheer: { kind: 'curtain', tone: '#f1ece3', sheer: true },
      plaster: { kind: 'plaster', tone: '#ece5d9' },
      pot: { kind: 'travertine', tone: '#cdbb9e' },
      frame: { kind: 'oak', tone: '#5d4636' },
      basin: { kind: 'ceramic', tone: '#f4f1ea', rough: 0.2 },
      tub: { kind: 'ceramic', tone: '#f2eee6', rough: 0.25 },
      tiles: { kind: 'tiles', tone: '#d9cdb9', grout: '#c4b8a3', tilePx: 512 },
      paper: { kind: 'paper', tone: '#f4ede1' },
      mat: { kind: 'linen', tone: '#b9ad97' },
      shade: { kind: 'ceramic', tone: '#e9e1d4', rough: 0.6 }
    },
    mag: {
      upholstery: { kind: 'boucle', tone: '#ebe8e2' },
      upholstery2: { kind: 'linen', tone: '#dcd7cf' },
      accent: { kind: 'velvet', tone: '#1f2a44' },
      leather: { kind: 'leather', tone: '#1d1b1a' },
      wood: { kind: 'oak', tone: '#bf946a' },
      woodDark: { kind: 'oak', tone: '#5a3d2a' },
      plinth: { kind: 'paint', tone: '#e6e2dc' },
      stone: { kind: 'travertine', tone: '#cfc7bc' },
      stone2: { kind: 'marble', tone: '#efece7', vein: '#8a847c' },
      metal: { kind: 'metal', tone: '#b38b4d', rough: 0.28 },
      ceramic: { kind: 'ceramic', tone: '#f3f1ed', rough: 0.2 },
      linen: { kind: 'linen', tone: '#e6e1d8' },
      bedding: { kind: 'linen', tone: '#f2f0ec' },
      pillows: { kind: 'linen', tone: '#e7e3dc' },
      pillows2: { kind: 'linen', tone: '#8d7a66' },
      rug: { kind: 'rug', tone: '#cdc8c0', tone2: '#b3ada4' },
      curtain: { kind: 'curtain', tone: '#b8a894' },
      sheer: { kind: 'curtain', tone: '#ece7de', sheer: true },
      plaster: { kind: 'plaster', tone: '#efece6' },
      pot: { kind: 'ceramic', tone: '#efece7', rough: 0.3 },
      frame: { kind: 'metal', tone: '#b38b4d', rough: 0.3 },
      basin: { kind: 'ceramic', tone: '#ffffff', rough: 0.12 },
      tub: { kind: 'ceramic', tone: '#ffffff', rough: 0.15 },
      tiles: { kind: 'terrazzo', tone: '#ebe6de' },
      paper: { kind: 'paper', tone: '#f6f4ef' },
      mat: { kind: 'linen', tone: '#6f6f6f' },
      shade: { kind: 'ceramic', tone: '#f4f3f0', rough: 0.15 }
    },
    smoked: {
      upholstery: { kind: 'boucle', tone: '#b98a6d' },
      upholstery2: { kind: 'linen', tone: '#cbb9a2' },
      accent: { kind: 'velvet', tone: '#8a4a2d' },
      leather: { kind: 'leather', tone: '#4b3427' },
      wood: { kind: 'oak', tone: '#6e5341' },
      woodDark: { kind: 'oak', tone: '#3a2b21' },
      plinth: { kind: 'oak', tone: '#3a2b21' },
      stone: { kind: 'travertine', tone: '#6a625b' },
      stone2: { kind: 'travertine', tone: '#5e5751' },
      metal: { kind: 'metal', tone: '#1f1d1b', rough: 0.5 },
      ceramic: { kind: 'ceramic', tone: '#c9b294', rough: 0.55 },
      linen: { kind: 'linen', tone: '#cfc2ae' },
      bedding: { kind: 'linen', tone: '#e3dacb' },
      pillows: { kind: 'linen', tone: '#d5c6b1' },
      pillows2: { kind: 'velvet', tone: '#8a4a2d' },
      rug: { kind: 'rug', tone: '#8d7b67', tone2: '#6f5f50' },
      curtain: { kind: 'curtain', tone: '#b3a28c' },
      sheer: { kind: 'curtain', tone: '#ddd2c1', sheer: true },
      plaster: { kind: 'brick', tone: '#2c2826' },
      pot: { kind: 'ceramic', tone: '#5a4d44', rough: 0.7 },
      frame: { kind: 'oak', tone: '#3a2b21' },
      basin: { kind: 'ceramic', tone: '#e9e3da', rough: 0.3 },
      tub: { kind: 'ceramic', tone: '#e8e1d6', rough: 0.3 },
      tiles: { kind: 'tiles', tone: '#7c736b', grout: '#5f5852', tilePx: 512 },
      paper: { kind: 'paper', tone: '#efe3cf' },
      mat: { kind: 'linen', tone: '#8a7b68' },
      shade: { kind: 'ceramic', tone: '#a58a6c', rough: 0.6 }
    }
  };

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  // Chairs around a table centred at (cx, cy), long axis along X. perSide chairs on N and S sides, optional end chairs.
  function chairsAround(prefix, cx, cy, tableW, tableD, perSide, ends, base) {
    var out = [];
    var span = tableW - 700;
    for (var i = 0; i < perSide; i++) {
      var x = perSide === 1 ? cx : cx - span / 2 + span * i / (perSide - 1);
      out.push(Object.assign({ id: prefix + '_n' + i, type: 'diningChair', x: x, y: cy - tableD / 2 - 160, facing: 'S' }, base));
      out.push(Object.assign({ id: prefix + '_s' + i, type: 'diningChair', x: x, y: cy + tableD / 2 + 160, facing: 'N' }, base));
    }
    if (ends) {
      out.push(Object.assign({ id: prefix + '_e', type: 'diningChair', x: cx - tableW / 2 - 200, y: cy, facing: 'W' }, base));
      out.push(Object.assign({ id: prefix + '_w', type: 'diningChair', x: cx + tableW / 2 + 200, y: cy, facing: 'E' }, base));
    }
    return out;
  }

  function serviceFloors(vestibuleStone) {
    var concrete = { kind: 'plaster', tone: '#a19e98' };
    return [
      { id: 'fl_garage', type: 'floorFinish', x: 17300, y: 3190, w: 6050, d: 6200, mat: { floor: concrete }, tile: 2000 },
      { id: 'fl_garage_pass', type: 'floorFinish', x: 18975, y: 7235, w: 2700, d: 1890, mat: { floor: concrete }, tile: 2000 },
      { id: 'fl_storage', type: 'floorFinish', x: 13095, y: 1540, w: 2000, d: 2900, mat: { floor: concrete }, tile: 2000 },
      { id: 'fl_boiler', type: 'floorFinish', x: 13095, y: 4700, w: 2000, d: 3180, mat: { floor: concrete }, tile: 2000 },
      { id: 'fl_laundry', type: 'floorFinish', x: 18340, y: 12350, w: 3970, d: 1900, mat: { floor: 'tiles' } },
      { id: 'fl_vestibule', type: 'floorFinish', x: 17550, y: 9790, w: 2590, d: 2860, mat: { floor: vestibuleStone } }
    ];
  }

  // ---------------------------------------------------------------------------
  // VERSION A — "Dom w sosnach" (warm Nordic, recommended)
  // ---------------------------------------------------------------------------
  var pinesRooms = {
    salon: [
      { id: 'sal_hearth', type: 'hearthWall', x: 3700, y: 6552, facing: 'S', w: 4400, d: 480, h: 6250, fireW: 1600, nicheW: 2200, nicheH: 1240 },
      { id: 'sal_rug', type: 'rug', x: 3500, y: 8450, w: 4000, d: 3000 },
      { id: 'sal_sofa', type: 'sofa', x: 3700, y: 9700, facing: 'N', w: 3000, d: 1000, pillows: 3 },
      { id: 'sal_chair1', type: 'armchair', style: 'swivel', x: 1450, y: 7750, facing: 'W', mat: { upholstery: 'leather' } },
      { id: 'sal_chair2', type: 'armchair', style: 'swivel', x: 1450, y: 8750, facing: 'W', mat: { upholstery: 'leather' } },
      { id: 'sal_coffee', type: 'coffeeTable', style: 'ovalOak', x: 3500, y: 8250, w: 1400, d: 800 },
      { id: 'sal_bowl', type: 'decor', style: 'bowl', x: 3300, y: 8250, z0: 340 },
      { id: 'sal_books', type: 'decor', style: 'books', x: 3850, y: 8200, z0: 340 },
      { id: 'sal_side', type: 'sideTable', x: 5450, y: 9650, w: 450 },
      { id: 'sal_lamp', type: 'floorLamp', x: 5550, y: 10450 },
      { id: 'sal_vase', type: 'decor', style: 'vaseBranch', x: 5300, y: 6800, z0: 420 },
      { id: 'sal_ceramics', type: 'decor', style: 'ceramics', x: 2200, y: 6800, z0: 420 },
      { id: 'sal_olive', type: 'plant', style: 'olive', x: 1050, y: 10300, h: 2400, potR: 300 },
      { id: 'sal_pendant', type: 'pendant', style: 'lanternCluster', x: 3500, y: 8400, ceilingZ: 6280, drop: 2700, count: 7, spread: 450, stagger: 900 },
      { id: 'sal_cur_s1', type: 'curtain', sheer: true, x: 1000, y: 11120, facing: 'N', w: 1600, h: 6100 },
      { id: 'sal_cur_s2', type: 'curtain', sheer: true, x: 5400, y: 11120, facing: 'N', w: 1600, h: 6100 },
      { id: 'sal_cur_e1', type: 'curtain', sheer: true, x: 175, y: 7100, facing: 'W', w: 1500, h: 6100 }
    ],
    dining: [
      { id: 'din_table', type: 'diningTable', shape: 'racetrack', base: 'pedestal', x: 8915, y: 8900, w: 3000, d: 1050 },
      { id: 'din_pendant', type: 'pendant', style: 'linear', x: 8915, y: 8900, ceilingZ: 2800, drop: 1100, w: 2400 },
      { id: 'din_vase', type: 'decor', style: 'vaseBranch', x: 8700, y: 8900, z0: 750 },
      { id: 'din_bowl', type: 'decor', style: 'bowl', x: 9500, y: 8880, z0: 750 },
      { id: 'din_olive', type: 'plant', style: 'olive', x: 6765, y: 10350, h: 1900, potR: 260 }
    ].concat(chairsAround('din_ch', 8915, 8900, 3000, 1050, 4, true, { style: 'oakFrame' })),
    kitchen: [
      { id: 'kit_stool1', type: 'barStool', x: 8315, y: 6650, facing: 'N' },
      { id: 'kit_stool2', type: 'barStool', x: 8915, y: 6650, facing: 'N' },
      { id: 'kit_stool3', type: 'barStool', x: 9515, y: 6650, facing: 'N' },
      { id: 'kit_pend1', type: 'pendant', style: 'dome', x: 8315, y: 5920, ceilingZ: 2800, drop: 750 },
      { id: 'kit_pend2', type: 'pendant', style: 'dome', x: 9515, y: 5920, ceilingZ: 2800, drop: 750 }
    ],
    study: [
      { id: 'stu_library', type: 'bookcase', x: 4145, y: 4130, facing: 'E', w: 1900, d: 380, h: 2800, lowH: 700 },
      { id: 'stu_rug', type: 'rug', x: 2300, y: 4650, w: 2400, d: 1600 },
      { id: 'stu_desk', type: 'desk', x: 2350, y: 3800, facing: 'S', w: 1700, d: 780 },
      { id: 'stu_chair', type: 'officeChair', x: 2350, y: 4550, facing: 'N', mat: { upholstery: 'leather' } },
      { id: 'stu_lampdesk', type: 'tableLamp', x: 3000, y: 3650, z0: 740 },
      { id: 'stu_sofabed', type: 'sofa', x: 570, y: 4280, facing: 'W', w: 1800, d: 900, seatH: 430, backH: 760, pillows: 2, mat: { upholstery: 'accent', accent: 'upholstery2', upholstery2: 'linen' } },
      { id: 'stu_lamp', type: 'floorLamp', x: 3850, y: 5800 },
      { id: 'stu_art', type: 'artwork', x: 2500, y: 6070, facing: 'N', w: 1200, h: 800, zCenter: 1450, seed: 11 },
      { id: 'stu_pendant', type: 'pendant', style: 'dome', x: 2350, y: 4400, ceilingZ: 2850, drop: 650 },
      { id: 'stu_curtain', type: 'curtain', x: 1780, y: 3245, facing: 'S', w: 2000, h: 2700 }
    ],
    vestibule: [
      { id: 'ves_rug', type: 'rug', x: 17400, y: 9900, w: 1600, d: 1100, mat: { rug: { kind: 'rug', tone: '#b9ab94', tone2: '#a8997f' } } },
      { id: 'ves_bench', type: 'bench', x: 17850, y: 11000, facing: 'N', w: 1200, d: 400 },
      { id: 'ves_mirror', type: 'mirror', round: true, x: 17850, y: 11190, facing: 'N', w: 800, h: 800, z0: 1000 },
      { id: 'ves_plant', type: 'plant', style: 'grass', x: 16820, y: 10850, h: 1200, potR: 220 },
      { id: 'ves_pendant', type: 'pendant', style: 'dome', x: 17550, y: 9800, ceilingZ: 2960, drop: 700 }
    ],
    hall: [
      { id: 'hal_seat', type: 'windowSeat', x: 12800, y: 10870, facing: 'N', w: 1700, d: 550 },
      { id: 'hal_art', type: 'artwork', x: 14450, y: 11160, facing: 'N', w: 1100, h: 1500, zCenter: 1650, seed: 23, palette: ['#efe7da', '#b68e62', '#5b6a44', '#2f2b27', '#d9c7aa'] },
      { id: 'hal_pendant', type: 'pendant', style: 'globes', x: 13300, y: 10250, ceilingZ: 6280, drop: 2400, count: 9, stagger: 1200, spread: 450, tint: '#c6955c' }
    ],
    closet: [
      { id: 'clo_wardrobe', type: 'wardrobe', x: 15860, y: 6790, facing: 'S', w: 3100, d: 600, h: 2700 }
    ],
    wc: [
      { id: 'wc_floor', type: 'floorFinish', x: 13095, y: 7325, w: 2000, d: 1710, mat: { floor: 'stone' } },
      { id: 'wc_panel', type: 'wallPanel', x: 13095, y: 6505, facing: 'S', w: 1960, h: 2940, t: 30 },
      { id: 'wc_toilet', type: 'toilet', x: 13600, y: 6795, facing: 'S' },
      { id: 'wc_vanity', type: 'vanity', basins: 1, x: 12650, y: 6745, facing: 'S', w: 800, d: 450 },
      { id: 'wc_mirror', type: 'mirror', x: 12650, y: 6530, facing: 'S', w: 700, h: 900, z0: 1100 }
    ],
    gymWing: [
      { id: 'gym_floor', type: 'floorFinish', x: 17700, y: 18000, w: 5250, d: 5500, mat: { floor: { kind: 'rubber', tone: '#34352f' } }, tile: 1000 },
      { id: 'sau_cabin', type: 'saunaCabin', x: 17030, y: 14275, facing: 'S', w: 1350, d: 1710, h: 2200, glassSide: 'left' },
      { id: 'sb_floor', type: 'floorFinish', x: 19075, y: 14275, w: 2500, d: 1710, mat: { floor: 'tiles' } },
      { id: 'sb_shower', type: 'shower', x: 18445, y: 13990, facing: 'S', w: 1200, d: 1100, glassW: 700 },
      { id: 'sb_vanity', type: 'vanity', basins: 1, x: 19600, y: 13665, facing: 'S', w: 900, d: 450 },
      { id: 'sb_mirror', type: 'mirror', x: 19600, y: 13450, facing: 'S', w: 800, h: 900, z0: 1100 },
      { id: 'sb_toilet', type: 'toilet', x: 20030, y: 14700, facing: 'E' },
      { id: 'gym_tread', type: 'treadmill', x: 16250, y: 17000, facing: 'E' },
      { id: 'gym_bike', type: 'bike', x: 16100, y: 18700, facing: 'E' },
      { id: 'gym_mirror', type: 'mirror', x: 20295, y: 18000, facing: 'E', w: 4200, h: 1800, z0: 150, radius: 10 },
      { id: 'gym_rack', type: 'weightRack', x: 18800, y: 20530, facing: 'N', w: 1600 },
      { id: 'gym_mat1', type: 'yogaMat', x: 18400, y: 18300 },
      { id: 'gym_mat2', type: 'yogaMat', x: 19200, y: 18300 },
      { id: 'gym_pole', type: 'pole', x: 17700, y: 17400, ceilingZ: 2960 },
      { id: 'gym_plant', type: 'plant', style: 'grass', x: 15750, y: 20100, h: 1200, potR: 220 }
    ],
    master: [
      { id: 'mb_headwall', type: 'headboardWall', x: 8100, y: 6905, z: UF, facing: 'N', w: 2600, h: 2900, panels: 4 },
      { id: 'mb_rug', type: 'rug', x: 8100, y: 5500, z: UF, w: 3000, d: 2400 },
      { id: 'mb_bed', type: 'bed', headboard: 'none', x: 8100, y: 5870, z: UF, facing: 'N', w: 1800, d: 2000 },
      { id: 'mb_ns1', type: 'nightstand', floating: true, x: 6880, y: 6670, z: UF, facing: 'N', w: 500, d: 380, zMount: 470 },
      { id: 'mb_ns2', type: 'nightstand', floating: true, x: 9330, y: 6670, z: UF, facing: 'N', w: 500, d: 380, zMount: 470 },
      { id: 'mb_wl1', type: 'wallLight', x: 6880, y: 6870, z: UF, facing: 'N', zMount: 1150 },
      { id: 'mb_wl2', type: 'wallLight', x: 9330, y: 6870, z: UF, facing: 'N', zMount: 1150 },
      { id: 'mb_bench', type: 'bench', x: 8250, y: 4620, z: UF, w: 1200, d: 420 },
      { id: 'mb_chair', type: 'armchair', style: 'boucleRound', x: 7250, y: 3900, z: UF, rot: -30 },
      { id: 'mb_lamp', type: 'floorLamp', x: 6950, y: 4750, z: UF },
      { id: 'mb_cur1', type: 'curtain', sheer: true, x: 9520, y: 3260, z: UF, facing: 'S', w: 1900, h: 2850 },
      { id: 'mb_cur2', type: 'curtain', x: 10250, y: 3320, z: UF, facing: 'S', w: 400, h: 2850 },
      { id: 'mb_cur3', type: 'curtain', sheer: true, x: 7000, y: 3260, z: UF, facing: 'S', w: 880, h: 2850 },
      // dresser on the west wall where the old bathroom door was
      { id: 'am_dresser', type: 'tvConsole', x: 10330, y: 4900, z: UF, facing: 'E', w: 1400, d: 450, h: 780 },
      { id: 'am_dresser_mirror', type: 'mirror', round: true, x: 10560, y: 4900, z: UF, facing: 'E', w: 800, h: 800, z0: 1150 },
      { id: 'am_dresser_vase', type: 'decor', style: 'vaseBranch', x: 10330, y: 4600, z: UF, z0: 780 },
      { id: 'am_dresser_lamp', type: 'tableLamp', x: 10330, y: 5350, z: UF, z0: 780 }
    ],
    masterBath: [
      // 1.02 master bath (merged from the former “Alternative master bedroom” version; door D_FW5_1 at the south end of FW_5)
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
      { id: 'amb_vanity', type: 'vanity', basins: 1, basinW: 700, basinD: 420, basinH: 150, x: 10995, y: 5000, z: UF, facing: 'W', w: 1700, d: 500, mat: { metal: GOLD },
        product: '1.7 m oak vanity with one large 700 × 420 mm oval vessel basin centred on it (single wall-side mixer, Brushed Gold), worktop space both sides' },
      { id: 'amb_mirror', type: 'mirror', x: 10740, y: 5000, z: UF, facing: 'W', w: 1500, h: 900, z0: 1150, radius: 30, mat: { frame: GOLD } },
      // Towel radiator on the east wall behind the tub's filler end, centred on the tub axis (y 3720), above the mixer
      { id: 'amb_radiator', type: 'towelRail', x: 10725, y: 3720, z: UF, facing: 'W', w: 450, h: 900, z0: 950, bars: 7, mat: { metal: GOLD },
        product: 'Ladder towel radiator 450 × 900 mm, Brushed Gold, on the east wall centred on the bathtub axis (y 3495–3945), 950–1850 mm above the floor — clear above the 838 mm Mettlach mixer' },
      // South wall beside the shower: two stacked V&B Elements Tender towel bars
      { id: 'amb_towelbar_lo', type: 'towelBar', x: 11883, y: 6910, z: UF, facing: 'N', w: 654, zMount: 1000, mat: { metal: GOLD },
        product: 'Villeroy & Boch Elements Tender towel bar TVA15100200076, Brushed Gold, 654 × 85 × 54 mm; ends 15 mm short of the shower track' },
      { id: 'amb_towelbar_hi', type: 'towelBar', x: 11883, y: 6910, z: UF, facing: 'N', w: 654, zMount: 1500, towelTone: '#e4dccf', mat: { metal: GOLD },
        product: 'Villeroy & Boch Elements Tender towel bar TVA15100200076, Brushed Gold, 654 × 85 × 54 mm' }
    ],
    bath: [
      { id: 'ba_floor', type: 'floorFinish', x: 14305, y: 5055, z: UF, w: 2260, d: 3770, mat: { floor: 'tiles' } },
      { id: 'ba_wallW', type: 'wallPanel', x: 15420, y: 5055, z: UF, facing: 'E', w: 3770, h: 2960, t: 30, mat: { panel: 'tiles' } },
      // Wet-zone tiling: whole east wall (bath + WC), north wall behind the bath end, south wall inside the shower
      { id: 'ba_wallE', type: 'wallPanel', x: 13185, y: 5055, z: UF, facing: 'W', w: 3770, h: 2960, t: 20, mat: { panel: 'tiles' } },
      { id: 'ba_wallN', type: 'wallPanel', x: 13590, y: 3180, z: UF, facing: 'S', w: 830, h: 2960, t: 20, mat: { panel: 'tiles' } },
      { id: 'ba_wallS_shower', type: 'wallPanel', x: 15005, y: 6930, z: UF, facing: 'N', w: 800, h: 2960, t: 20, mat: { panel: 'tiles' } },
      // V&B Loop & Friends corner bath (left) in the north-east corner, long side along the east wall
      { id: 'ba_tub', type: 'bathtubLoopCorner', x: 13572, y: 4042, z: UF, facing: 'W', w: 1700, d: 750, h: 600, wallEnd: 1,
        product: 'Villeroy & Boch Loop & Friends back-to-wall bath for corner installation, left (UBA170LOF9CL00V), 1700 × 750 × 600 mm, Stone White' },
      // Shower 80 × 120 cm in the south-west corner (sliding glass facing east into the room)
      { id: 'ba_shower', type: 'shower', x: 15005, y: 6335, z: UF, facing: 'E', w: 1200, d: 800, glassMode: 'sliding',
        product: 'Shower 800 × 1200 mm in the south-west corner, 2-leaf sliding glass door along the 1200 mm side' },
      // North end of the shower: 50 cm long, 5 cm thin tiled wall from the west wall + fixed glass up to the sliding door
      { id: 'ba_shower_wall', type: 'wallPanel', x: 15155, y: 5710, z: UF, facing: 'N', w: 500, h: 2960, t: 50, mat: { panel: 'tiles' },
        product: '50 mm thin tiled wall, 500 mm long, full height, closing the north end of the shower from the west wall' },
      { id: 'ba_shower_glass', type: 'glassPanel', x: 14772, y: 5731, z: UF, facing: 'N', w: 265, h: 2070, t: 8, profileEdge: -1,
        product: 'Fixed 8 mm clear glass panel, 265 mm, between the thin wall and the sliding door' },
      // Wall-mounted bath mixer with spout centred on the long side of the bath (east wall)
      { id: 'ba_spout', type: 'wallSpout', x: 13195, y: 4042, z: UF, facing: 'W', zMount: 760, len: 200,
        product: 'Wall-mounted single-lever bath mixer + 200 mm spout, centred on the bath, outlet 160 mm above the rim' },
      { id: 'ba_candles', type: 'decor', style: 'candles', x: 13232, y: 3290, z: UF, z0: 600, rot: 90 },
      // West wall, north → south: vanity + mirror cabinet (to the north wall), tall Dyson cabinet, WC beside the shower
      { id: 'ba_vanity', type: 'vanity', basins: 1, x: 15155, y: 3790, z: UF, facing: 'E', w: 1200, d: 500, h: 840, counterZNearWindow: 840,
        product: 'Wall-hung oak vanity 1200 × 500 mm running to the north wall; counter at 840 mm, just below the 850 mm window sill, so it slides under the window corner; one vessel basin centred 620 mm from the window wall' },
      { id: 'ba_mirrorcab', type: 'mirrorCabinet', x: 15330, y: 3790, z: UF, facing: 'E', w: 1200, h: 750, d: 150, z0: 1150, doors: 3,
        product: 'Mirror cabinet 1200 × 750 × 150 mm running to the north wall (clear of the window reveal), warm LED down-light, shaver socket inside' },
      { id: 'ba_vanity_decor', type: 'decor', x: 15290, y: 4240, z: UF, z0: 840 },
      { id: 'ba_mat', type: 'rug', x: 14600, y: 3790, z: UF, w: 500, d: 800, radius: 40 },
      { id: 'ba_tall', type: 'tallCabinet', x: 15155, y: 4615, z: UF, facing: 'E', w: 450, d: 500, h: 2965, splitZ: 1200,
        mat: { carcass: 'wood', front: 'wood' },
        product: 'Tall cabinet 450 × 500 × 2965 mm, floor to ceiling: 1200 mm Dyson compartment (socket inside) + shelves' },
      { id: 'ba_toilet', type: 'toilet', x: 15130, y: 5262, z: UF, facing: 'E', panelW: 840, panelH: 1200, mat: { panel: 'tiles' },
        product: 'Wall-hung WC on a tiled 840 × 160 × 1200 mm pre-wall (concealed cistern) spanning from the tall cabinet to the shower wall, axis 420 mm from the shower wall' },
      { id: 'ba_wallcab', type: 'wallCabinet', x: 15280, y: 5262, z: UF, facing: 'E', w: 840, d: 250, h: 1515, z0: 1450, doors: 2,
        mat: { carcass: 'wood', front: 'wood' },
        product: 'Wall cabinet above the WC, 840 × 250 mm, from 1450 mm to the ceiling, between the shower wall and the tall cabinet; 2 flush oak doors' },
      { id: 'ba_paper', type: 'paperHolder', x: 14990, y: 5685, z: UF, facing: 'N', zMount: 650,
        product: 'Toilet-roll holder with cover on the shower wall beside the WC, 650 mm' },
      // East wall: laundry basket + robe hook (former WC spot), heated towel ladder by the door (85° door stop)
      { id: 'ba_basket', type: 'laundryBasket', x: 13400, y: 5350, z: UF, r: 200, h: 560 },
      { id: 'ba_hook', type: 'towelHook', x: 13195, y: 5350, z: UF, facing: 'W', zMount: 1650,
        product: 'Double robe hook above the laundry basket (east wall)' },
      { id: 'ba_radiator', type: 'towelRail', x: 13195, y: 6450, z: UF, facing: 'W', w: 500, h: 1200, z0: 350,
        product: 'Heated towel ladder 500 × 1200 mm on the east wall by the door (y 6200–6700, 350–1550 mm); slim (≤ 80 mm incl. towel) so it fits behind the open door leaf' },
      // South wall between the shower and the door: hook (no towel shown)
      { id: 'ba_hook_s', type: 'towelHook', x: 14400, y: 6940, z: UF, facing: 'N', zMount: 1700, towel: false,
        product: 'Double towel hook on the south wall between the shower glass and the door frame, 1700 mm — right at the shower exit' }
    ],
    bedNW: [
      { id: 'nw_rug', type: 'rug', x: 17700, y: 4800, z: UF, w: 2200, d: 1600 },
      { id: 'nw_bed', type: 'bed', x: 16630, y: 4700, z: UF, facing: 'W', w: 1400, d: 2110 },
      { id: 'nw_ns', type: 'nightstand', x: 15800, y: 3700, z: UF, facing: 'W', w: 450, d: 400 },
      { id: 'nw_tl', type: 'tableLamp', x: 15800, y: 3700, z: UF, z0: 480 },
      { id: 'nw_art', type: 'artwork', x: 15590, y: 4700, z: UF, facing: 'W', w: 900, h: 600, zCenter: 1700, seed: 41 },
      { id: 'nw_desk', type: 'desk', x: 19200, y: 3750, z: UF, facing: 'S', w: 1500, d: 700 },
      { id: 'nw_chair', type: 'officeChair', x: 19200, y: 4480, z: UF, facing: 'N' },
      { id: 'nw_wardrobe', type: 'wardrobe', x: 18700, y: 6620, z: UF, facing: 'N', w: 3000, d: 600, h: 2600 },
      { id: 'nw_armchair', type: 'armchair', style: 'slingOak', x: 19450, y: 5550, z: UF, rot: 150 },
      { id: 'nw_pendant', type: 'pendant', style: 'dome', x: 17900, y: 5000, z: UF, ceilingZ: 2970, drop: 650 },
      { id: 'nw_cur_n', type: 'curtain', x: 19200, y: 3260, z: UF, facing: 'S', w: 2100, h: 2850 },
      { id: 'nw_cur_w', type: 'curtain', x: 20240, y: 4250, z: UF, facing: 'E', w: 2000, h: 2850 }
    ],
    bedSW: [
      { id: 'sw_rug', type: 'rug', x: 17900, y: 10150, z: UF, w: 2000, d: 1500 },
      { id: 'sw_bed', type: 'bed', x: 16730, y: 10150, z: UF, facing: 'W', w: 1400, d: 2110 },
      { id: 'sw_wl', type: 'wallLight', x: 15720, y: 9550, z: UF, facing: 'W', zMount: 1100 },
      { id: 'sw_desk', type: 'desk', x: 19200, y: 10650, z: UF, facing: 'N', w: 1500, d: 700 },
      { id: 'sw_chair', type: 'officeChair', x: 19200, y: 9920, z: UF, facing: 'S' },
      { id: 'sw_wardrobe', type: 'wardrobe', x: 18850, y: 7420, z: UF, facing: 'S', w: 2800, d: 600, h: 2600 },
      { id: 'sw_armchair', type: 'armchair', style: 'boucleRound', x: 19800, y: 8700, z: UF, rot: 200 },
      { id: 'sw_pendant', type: 'pendant', style: 'dome', x: 18200, y: 9600, z: UF, ceilingZ: 2970, drop: 650 },
      { id: 'sw_cur_s', type: 'curtain', x: 19200, y: 11110, z: UF, facing: 'N', w: 2100, h: 2850 },
      { id: 'sw_cur_w', type: 'curtain', x: 20240, y: 10100, z: UF, facing: 'E', w: 2000, h: 2850 }
    ],
    wardrobe: [
      { id: 'wd_runE', type: 'wardrobe', x: 6815, y: 9160, z: UF, facing: 'W', w: 4060, d: 600, h: 2750 },
      { id: 'wd_runN', type: 'wardrobe', x: 8320, y: 7440, z: UF, facing: 'S', w: 2400, d: 600, h: 2750 },
      { id: 'wd_runW', type: 'wardrobe', x: 10255, y: 9690, z: UF, facing: 'E', w: 3000, d: 600, h: 2750 },
      { id: 'wd_rug', type: 'rug', x: 8450, y: 9300, z: UF, w: 2200, d: 1600 },
      { id: 'wd_ottoman', type: 'ottoman', x: 8450, y: 9300, z: UF, w: 1200, d: 700 },
      { id: 'wd_dresser', type: 'desk', x: 7715, y: 10680, z: UF, facing: 'N', w: 1000, d: 500 },
      { id: 'wd_stool', type: 'ottoman', round: true, x: 7715, y: 10150, z: UF, w: 450, h: 440 },
      { id: 'wd_pendant', type: 'pendant', style: 'dome', x: 8450, y: 9300, z: UF, ceilingZ: 2970, drop: 650 }
    ],
    gallery: [
      { id: 'gal_console', type: 'bookcase', x: 11975, y: 7290, z: UF, facing: 'S', w: 2400, d: 300, h: 850, lowH: 0, leds: false },
      { id: 'gal_art', type: 'artwork', x: 11975, y: 7160, z: UF, facing: 'S', w: 1400, h: 700, zCenter: 1650, seed: 57 }
    ],
    balcony: [
      { id: 'bal_lounge', type: 'outdoorLounge', x: 3800, y: 4300, z: UF, facing: 'E', w: 2200 },
      { id: 'bal_grass1', type: 'plant', style: 'grass', x: 1000, y: 3450, z: UF, h: 1100, potR: 250 },
      { id: 'bal_grass2', type: 'plant', style: 'grass', x: 2000, y: 3450, z: UF, h: 1100, potR: 250 },
      { id: 'bal_grass3', type: 'plant', style: 'grass', x: 5200, y: 3450, z: UF, h: 1100, potR: 250 }
    ],
    service: serviceFloors({ kind: 'travertine', tone: '#cdbb9d' })
  };

  // ---------------------------------------------------------------------------
  // VERSION B — "MAG — as presented" (the inspiration deck, adapted to this model)
  // ---------------------------------------------------------------------------
  var magRooms = {
    salon: [
      { id: 'mag_media', type: 'mediaWall', x: 3700, y: 6572, facing: 'S', w: 4600, d: 520, h: 6200 },
      { id: 'mag_rug', type: 'rug', x: 2600, y: 8800, w: 3800, d: 2800 },
      { id: 'mag_sofa', type: 'sofa', style: 'channel', x: 2400, y: 10175, facing: 'N', w: 3600, d: 1050, returnW: 2600, returnSide: 'right', pillows: 4, seed: 3 },
      { id: 'mag_bench', type: 'ottoman', x: 3000, y: 7900, w: 1500, d: 520, h: 420 },
      { id: 'mag_coffee', type: 'coffeeTable', style: 'marbleRect', x: 2900, y: 8900, w: 1300, d: 800 },
      { id: 'mag_bowl', type: 'decor', style: 'bowl', x: 2900, y: 8900, z0: 340, mat: { ceramic: 'metal' } },
      { id: 'mag_lamp', type: 'floorLamp', x: 4700, y: 10600 },
      { id: 'mag_pend1', type: 'pendant', style: 'cylinders', x: 2600, y: 8700, ceilingZ: 6280, drop: 2200 },
      { id: 'mag_pend2', type: 'pendant', style: 'dome', x: 4900, y: 8300, ceilingZ: 6280, drop: 3000 },
      { id: 'mag_plant', type: 'plant', style: 'fiddle', x: 5800, y: 10300, h: 1800, potR: 240 },
      { id: 'mag_cur_s1', type: 'curtain', x: 1200, y: 11120, facing: 'N', w: 2000, h: 6100 },
      { id: 'mag_cur_s2', type: 'curtain', x: 5300, y: 11120, facing: 'N', w: 1600, h: 6100 },
      { id: 'mag_cur_e', type: 'curtain', x: 175, y: 7400, facing: 'W', w: 1800, h: 6100 }
    ],
    dining: [
      { id: 'magd_table', type: 'diningTable', shape: 'rect', base: 'slab', x: 8915, y: 8900, w: 3000, d: 1000, radius: 20 },
      { id: 'magd_pendant', type: 'pendant', style: 'ph', x: 8915, y: 8900, ceilingZ: 2800, drop: 1000 },
      { id: 'magd_vase', type: 'decor', style: 'vaseBranch', x: 8915, y: 8900, z0: 750 }
    ].concat(chairsAround('magd_ch', 8915, 8900, 3000, 1000, 5, false, { style: 'shell' })),
    kitchen: [
      { id: 'magk_stool1', type: 'barStool', x: 8315, y: 6650, facing: 'N', mat: { frame: { kind: 'paint', tone: '#1b1b1b', rough: 0.4 }, upholstery: 'leather' } },
      { id: 'magk_stool2', type: 'barStool', x: 8915, y: 6650, facing: 'N', mat: { frame: { kind: 'paint', tone: '#1b1b1b', rough: 0.4 }, upholstery: 'leather' } },
      { id: 'magk_stool3', type: 'barStool', x: 9515, y: 6650, facing: 'N', mat: { frame: { kind: 'paint', tone: '#1b1b1b', rough: 0.4 }, upholstery: 'leather' } }
    ],
    study: [
      { id: 'mags_library', type: 'bookcase', x: 4145, y: 4130, facing: 'E', w: 1900, d: 380, h: 2800, lowH: 900, mat: { wood: 'woodDark' } },
      { id: 'mags_desk', type: 'desk', x: 2950, y: 4130, facing: 'W', w: 1600, d: 750, mat: { top: 'woodDark' } },
      { id: 'mags_chair', type: 'officeChair', x: 3600, y: 4130, facing: 'E', mat: { upholstery: 'leather' } },
      { id: 'mags_daybed', type: 'sofa', x: 570, y: 4280, facing: 'W', w: 1800, d: 850, arms: false, pillows: 2, mat: { upholstery: 'upholstery2' } },
      { id: 'mags_pendant', type: 'pendant', style: 'cylinders', x: 2950, y: 4130, ceilingZ: 2850, drop: 900 },
      { id: 'mags_art', type: 'artwork', x: 2500, y: 6070, facing: 'N', w: 1100, h: 900, zCenter: 1450, seed: 77, palette: ['#e9dfcf', '#b07a3c', '#1f3442', '#e2c9a2', '#3a2a20'] }
    ],
    vestibule: [
      { id: 'magv_wardrobe', type: 'wardrobe', x: 17450, y: 10910, facing: 'N', w: 2300, d: 600, h: 2700, mat: { front: { kind: 'paint', tone: '#3b3d40', rough: 0.35 }, carcass: { kind: 'paint', tone: '#3b3d40', rough: 0.35 } } },
      { id: 'magv_pendant', type: 'pendant', style: 'ringChandelier', x: 17500, y: 9700, ceilingZ: 2960, drop: 900, mat: { metal: { kind: 'metal', tone: '#1a1a1a', rough: 0.4 } } }
    ],
    hall: [
      { id: 'magh_art', type: 'artwork', x: 14450, y: 11160, facing: 'N', w: 1000, h: 1300, zCenter: 1650, seed: 91, palette: ['#ece6dc', '#7d7468', '#2b2926', '#bfb4a4'] },
      { id: 'magh_pendant', type: 'pendant', style: 'lanternCluster', x: 13300, y: 10250, ceilingZ: 6280, drop: 2200, count: 5, spread: 120, stagger: 1800, seed: 5 }
    ],
    closet: [
      { id: 'magc_wardrobe', type: 'wardrobe', x: 15860, y: 6790, facing: 'S', w: 3100, d: 600, h: 2700, mat: { front: 'woodDark', carcass: 'woodDark' } }
    ],
    master: [
      { id: 'magm_rug', type: 'rug', x: 8100, y: 5500, z: UF, w: 2600, d: 2000 },
      { id: 'magm_bed', type: 'bed', headboard: 'channel', x: 8100, y: 5890, z: UF, facing: 'N', w: 1800, d: 2100, mat: { base: { kind: 'linen', tone: '#8f8578' }, accent: { kind: 'linen', tone: '#7a6a58' } } },
      { id: 'magm_slats1', type: 'wallPanel', style: 'fluted', x: 6950, y: 6925, z: UF, facing: 'N', w: 520, h: 2900, t: 40, mat: { panel: 'woodDark' } },
      { id: 'magm_slats2', type: 'wallPanel', style: 'fluted', x: 9250, y: 6925, z: UF, facing: 'N', w: 520, h: 2900, t: 40, mat: { panel: 'woodDark' } },
      { id: 'magm_ns1', type: 'nightstand', x: 6880, y: 6700, z: UF, facing: 'N', w: 480, d: 380 },
      { id: 'magm_ns2', type: 'nightstand', x: 9320, y: 6700, z: UF, facing: 'N', w: 480, d: 380 },
      { id: 'magm_pend1', type: 'pendant', style: 'globes', x: 6880, y: 6650, z: UF, ceilingZ: 2970, drop: 2050, count: 1, spread: 0, stagger: 0, tint: '#f3efe6' },
      { id: 'magm_pend2', type: 'pendant', style: 'globes', x: 9320, y: 6650, z: UF, ceilingZ: 2970, drop: 2050, count: 1, spread: 0, stagger: 0, tint: '#f3efe6' },
      { id: 'magm_tvslab', type: 'wallPanel', x: 7990, y: 3200, z: UF, facing: 'S', w: 950, h: 2900, t: 30, mat: { panel: 'stone2' } },
      { id: 'magm_tv', type: 'tv', x: 7990, y: 3240, z: UF, facing: 'S', w: 900, z0: 1150 },
      { id: 'magm_cur1', type: 'curtain', x: 9520, y: 3270, z: UF, facing: 'S', w: 1900, h: 2850, sheer: true },
      { id: 'magm_cur2', type: 'curtain', x: 7000, y: 3270, z: UF, facing: 'S', w: 880, h: 2850 },
      // dresser on the west wall where the old bathroom door was
      { id: 'am_dresser', type: 'tvConsole', x: 10330, y: 4900, z: UF, facing: 'E', w: 1400, d: 450, h: 780 },
      { id: 'am_dresser_mirror', type: 'mirror', round: true, x: 10560, y: 4900, z: UF, facing: 'E', w: 800, h: 800, z0: 1150 },
      { id: 'am_dresser_vase', type: 'decor', style: 'vaseBranch', x: 10330, y: 4600, z: UF, z0: 780 },
      { id: 'am_dresser_lamp', type: 'tableLamp', x: 10330, y: 5350, z: UF, z0: 780 }
    ],
    wardrobe: [
      { id: 'magw_runE', type: 'wardrobe', style: 'glass', x: 6815, y: 9160, z: UF, facing: 'W', w: 4060, d: 600, h: 2750, mat: { carcass: 'woodDark' } },
      { id: 'magw_runN', type: 'wardrobe', x: 8320, y: 7440, z: UF, facing: 'S', w: 2400, d: 600, h: 2750, mat: { front: 'woodDark', carcass: 'woodDark' } },
      { id: 'magw_runW', type: 'wardrobe', style: 'glass', x: 10255, y: 9690, z: UF, facing: 'E', w: 3000, d: 600, h: 2750, mat: { carcass: 'woodDark' } },
      { id: 'magw_ottoman', type: 'ottoman', x: 8450, y: 9300, z: UF, w: 900, d: 900 },
      { id: 'magw_dresser', type: 'desk', x: 7715, y: 10680, z: UF, facing: 'N', w: 1000, d: 500 },
      { id: 'magw_pendant', type: 'pendant', style: 'ringChandelier', x: 8450, y: 9300, z: UF, ceilingZ: 2970, drop: 700 }
    ]
  };

  // ---------------------------------------------------------------------------
  // Versions
  // ---------------------------------------------------------------------------
  var versions = [
    {
      id: 'pines',
      name: 'A · Dom w sosnach — warm Nordic (recommended)',
      tagline: 'Oiled oak, lime plaster, travertine, linen & bouclé, dark bronze. Hearth instead of a TV altar.',
      swatches: ['#c9a27a', '#ece5d9', '#d8c7aa', '#e4dbcc', '#5b6a44', '#8e5331', '#3e3129'],
      palette: 'pines',
      replacesRoomFurniture: true,
      finishes: {
        wall: { kind: 'plaster', tone: '#efe9df' },
        reveal: { kind: 'plaster', tone: '#e7e0d4' },
        ceiling: { kind: 'plaster', tone: '#f6f3ed' },
        floorLower: { kind: 'oakFloor', tone: '#c4aa8a' },
        floorUpper: { kind: 'oakFloor', tone: '#c2a887' },
        stairOak: { kind: 'oak', tone: '#c49a6c' }
      },
      notes: [
        'Salon: the only solid wall (north, x 1.1–6.3 m) becomes a full-height lime-plaster hearth wall — linear fireplace in a travertine bench + TV hidden behind fluted oak doors. The 6.3 m void gets one sculptural paper-lantern cluster instead of a TV altar.',
        'Salon: sofa faces the fire and sits 1.0 m off the south glazing (MAG L-sofa hugged the glass with its back to the garden). Two swivel leather chairs by the east glass turn to the fire or the pines.',
        'Fireplace: no flue exists inside; specify a balanced-flue gas or bio/electric vapour insert — or route a flue to the existing roof chimney (x 9.65–10.45 m) if a wood-burner is wanted.',
        'Dining: 3.0 m oak racetrack table for 10, centred on the island; 1.1 m behind the counter stools and 1.3 m to the glazing. Linear pendant sized to the table (MAG: a single small pendant over a 3 m table).',
        'Study: desk faces the north window (glare-free light), library on the pantry wall, moss-green sofa bed makes it the guest room the house lacks. Door swing kept clear.',
        'Hall: oak window seat on the O5 glazing turns the double-height circulation into a reading spot; amber glass multi-drop in the stair void.',
        'Gym wing: the model has no walls/door at 0.17 Sauna — a glass-fronted aspen cabin closes it (heat & humidity stay out of the gym). Shower bath fitted, rubber floor, cardio faces the east glazing, mirror wall below the west clerestory.',
        'Master: upholstered linen headboard wall, no TV slab between the north windows (street side) — layered sheer + linen curtains instead; reading corner by the terrace door.',
        'Master bath: one stone (travertine) on floor and two walls, tub under the window, 1.6 m double vanity, walk-in shower. (MAG mixed Calacatta, terrazzo, checkerboard mosaic and brass.)',
        '1.08 Garderoba: oak wardrobe runs on three walls, dressing table at the south window, ottoman island; 2.9 m clear between runs.',
        'Bedrooms 1.04/1.05: beds on the solid east walls (away from windows), desks under the corner windows, wardrobes on the free walls.',
        'Finishes: wide-plank oiled oak throughout; service rooms get concrete/tiles via thin overlays — no walls, windows or slabs were changed.'
      ],
      rooms: pinesRooms
    },
    {
      id: 'mag',
      name: 'B · MAG Architekci — as presented',
      tagline: 'The inspiration deck rebuilt on this model: marble/walnut TV wall, channel-tufted L-sofa, brass, glass vitrines.',
      swatches: ['#efece7', '#5a3d2a', '#bf946a', '#ebe8e2', '#b38b4d', '#1f2a44'],
      palette: 'mag',
      extends: 'pines',
      replacesRoomFurniture: true,
      finishes: {
        wall: { kind: 'plaster', tone: '#f2f0eb' },
        ceiling: { kind: 'plaster', tone: '#f7f6f3' },
        floorLower: { kind: 'oakFloor', tone: '#c4a585' },
        floorUpper: { kind: 'oakFloor', tone: '#c4a585' },
        stairOak: { kind: 'oak', tone: '#bf986c' }
      },
      notes: [
        'Faithful to the MAG deck (Nov 2025) so it can be compared 1:1 in the walkthrough — flaws included on purpose.',
        'TV media wall: walnut + book-matched marble + slats + LED cove + tower speakers — four materials on one wall; the TV becomes the focal point of the double-height room.',
        'L-sofa backs onto the south and east glazing (≈0.45 m), blocking the garden view and the curtains.',
        'Dining: one PH-style pendant over a 3 m table (undersized); 10 shell chairs.',
        'Study: walnut library + brass; desk in front of the shelving, back to the door.',
        'Master: channel-tufted bed, walnut slats, marble slab with TV squeezed between the north windows (975 mm pier).',
        'Bathrooms: Calacatta-look marble, terrazzo floors, brass. Wardrobe: smoked glass doors.',
        'Rooms not covered by the deck (gym wing, kids rooms, bathrooms layout) reuse version A layouts in the MAG palette.'
      ],
      rooms: magRooms
    },
    {
      id: 'smoked',
      name: 'C · Smoked oak & clay — darker, moodier',
      tagline: 'Same plan as A; smoked oak, clay bouclé, black clinker hearth (the façade brick brought inside), basalt.',
      swatches: ['#6e5341', '#2c2826', '#b98a6d', '#8a4a2d', '#6a625b', '#cbb9a2'],
      palette: 'smoked',
      extends: 'pines',
      replacesRoomFurniture: true,
      finishes: {
        wall: { kind: 'plaster', tone: '#e4dccf' },
        reveal: { kind: 'plaster', tone: '#d9d0c2' },
        ceiling: { kind: 'plaster', tone: '#efe9e0' },
        floorLower: { kind: 'oakFloor', tone: '#8b6a4e' },
        floorUpper: { kind: 'oakFloor', tone: '#8b6a4e' },
        stairOak: { kind: 'oak', tone: '#6e5341' }
      },
      itemOverrides: {
        sal_chair1: { style: 'boucleRound', mat: { upholstery: 'upholstery' } },
        sal_chair2: { style: 'boucleRound', mat: { upholstery: 'upholstery' } },
        sal_pendant: { style: 'globes', tint: '#6f6862', count: 11, stagger: 1400, spread: 500 },
        sal_coffee: { style: 'travertineDuo' },
        hal_pendant: { style: 'lanternCluster', count: 6, spread: 300, stagger: 1300 },
        din_pendant: { style: 'globes', tint: '#6f6862', count: 5, spread: 900, stagger: 300, drop: 1000 },
        mb_chair: { style: 'swivel', mat: { upholstery: 'leather' } }
      },
      notes: [
        'Same functional plan as A (all the layout fixes stay); only the mood changes.',
        'Hearth wall in black clinker brick — the façade material (Gloom Long / Feldhaus) continues inside.',
        'Smoked-oak floors and joinery, clay bouclé, rust velvet, basalt-tone stone, blackened steel.',
        'Smoked-glass globe clusters instead of paper lanterns; bouclé tub chairs by the east glass.',
        'Best in Evening mode (L): warmer, lower light, glowing hearth.'
      ],
      rooms: {}
    }
  ];

  var rooms = {
    salon: { label: '0.11 Salon', floor: 0 },
    dining: { label: '0.12 Jadalnia', floor: 0 },
    kitchen: { label: '0.13 Kuchnia (stools)', floor: 0 },
    study: { label: '0.15 Gabinet', floor: 0 },
    vestibule: { label: '0.04 Wiatrołap', floor: 0 },
    hall: { label: '0.07 Hall', floor: 0 },
    closet: { label: '0.05 Garderoba', floor: 0 },
    wc: { label: '0.06 WC', floor: 0 },
    gymWing: { label: 'Gym, sauna, bath', floor: 0 },
    service: { label: 'Service floors', floor: 0 },
    master: { label: '1.01 Master', floor: 1 },
    masterBath: { label: '1.02 Master bath', floor: 1 },
    bath: { label: '1.03 Bath', floor: 1 },
    bedNW: { label: '1.05 Bedroom NW', floor: 1 },
    bedSW: { label: '1.04 Bedroom SW', floor: 1 },
    wardrobe: { label: '1.08 Garderoba', floor: 1 },
    gallery: { label: '1.06 Gallery', floor: 1 },
    balcony: { label: 'NE balcony', floor: 1 }
  };

  window.INTERIOR_DESIGNS = { palettes: palettes, versions: versions, rooms: rooms };
})();
