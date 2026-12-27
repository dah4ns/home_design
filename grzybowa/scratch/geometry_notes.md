# Grzybowa house — interior geometry digest (for furniture placement)

Generated from the 3D model by `tools/geometry/dump_geometry.mjs`. Full data: `geometry_summary.json`; plans: `plan_{basement,ground,upper}.svg/.png` (1 px = 20 mm).

**Conventions.** All values are mm. X runs East → West (bigger X = further west), Y runs North → South, Z points up.
- "N wall" = room boundary at its smallest Y, "S" = largest Y, "E" = smallest X, "W" = largest X.
- Extents are to the raw structural wall faces used by the model. The model declares ~20 mm plaster per finished face, so take ~20 mm off each side for a tight fit.
- AFF = above finished floor.
- "Free" = wall length with no door, door swing, active window, stair or existing furniture in front of it (strip 120 mm deep for furniture/stairs, 600 mm for door swings). "Below sill" = usable only for furniture lower than that sill.

**Levels as rendered** (WallService/walkthrough; `walls.md` still quotes the old 3430/6130):

| Level | Floor z | Ceiling z | Clear height |
|---|---|---|---|
| Basement | -2470 | -220 | 2250 |
| Ground (typical) | 0 | 2960 (underside of upper slab or roof) | 2960 |
| Ground, 0.13 Kuchnia + 0.12 Jadalnia | 0 | 2800 (suspended ceiling) | 2800 |
| Ground, 0.15 Gabinet + 0.14 Spiżarnia | 0 | 2850 (under terrace slab) | 2850 |
| Upper | 3330 | 6300 | 2970 |

- Double-height (ground floor open to z=6300, 6.30 m clear): the whole **0.11 Salon**; **0.07 Hall** for x 11915..15535; the **0.12 Jadalnia** strip x 10695..11915, y 9370..11200.
- Glazing: ground-floor heads at 2800. Upper windows start at z 3430 or 4180, so sills are +100 AFF (floor-to-ceiling) or +850 AFF (standard); heads at +2800 AFF.
- Doors are 900 × 2100 unless stated (GW_1 doors are 2050 high). Swing data is walls.js `swingDir/hingeStart`, read the way `plumbing-2d.js` reads it.

---------------------------------------------------------------------------------------------------
## BASEMENT (z = -2470)

### -1 Piwnica — x 95..6980 × y 3170..6070 (6885 × 2900, 20.0 m²), clear 2250
- No windows, no doors, no furniture. Enclosed by BW_* walls (380 mm, z -2600..-220).
- **STAIRS_BASEMENT** (13 risers × 190 mm, 860 mm wide) along the S wall:
  - upper flight x 5495..6315, y 4770..5210; lower flight x 4205..5495, y 5210..6070, arriving at x≈4205 heading east;
  - cheeks at y 5150..5210 and x 6315..6395; open above the footprint up to the 0.14 pantry.
  - Keep x ≈3200..4205, y 5210..6070 clear as the landing at the foot of the stair.
- Free walls: N y=3170 x 95..6980 (6885); E x=95 y 3170..6070 (2900); W x=6980 y 3170..6070 (2900); S y=6070 x 95..4205 (4110) and x 6395..6980 (585).

---------------------------------------------------------------------------------------------------
## GROUND FLOOR (z = 0)

### 0.11 Salon — x 95..6315 × y 6290..11200 (6220 × 4910, 30.5 m²), DOUBLE HEIGHT (ceiling 6300, no upper floor above)
- E wall x=95: fully glazed **O3** y 6310..11400 (sill 0 / head 2800). Above it at the upper level: **O9** y 6310..11400, z 3430..6130.
- S wall y=11200: fully glazed **O4** x -85..6215 (sill 0 / head 2800); above it **O10** x -85..6215, z 3430..6130. Only x 6215..6315 is solid.
- N wall y=6290 (GW_15, solid 0..3430, continuing up as UW_TERRACE_BACK to 6300):
  - **D_GW15_1** x 195..1095 to 0.15 Gabinet, swings into the study.
  - **FREE x 1095..6315 (5220), full height up to 6.3 m.** The only real furniture wall (media/bookshelf wall).
- W side x=6315 is **open** to 0.12 Jadalnia (no wall).
- Existing **SOFA_LIVING_1** (movable L corner sofa 2260 × 2260, h 810), bbox x 2020..4280, y 7420..9680:
  - back wing y 7420..8130 (x 2020..4280); second wing x 3570..4280 (y 7420..9680);
  - seats face south-east, toward the O3/O4 glazing corner.
- No terrace doors modelled: O3/O4 are full-height fixed glazing in the data.

### 0.12 Jadalnia — x 6315..11915 × y 6290..11200 (5600 × 4910, 27.5 m²)
- Ceiling 2800 (suspended), except x 10695..11915 × y 9370..11200, open to 6300 (High Hall void).
- Open on three sides: E x=6315 to the Salon; N y=6290 (x 6495..11915) to the Kitchen; W x=11915 (y 8360..11200) to the 0.07 Hall (STAIRS_1 starts at x=11910).
- S wall y=11200: **O5** glazing x 7215..11915 (continues to 13695 in the hall), sill 0 / head 2800. **FREE x 6315..7215 (900).**
- W wall x=11915 (GW_3), y 6290..8360, has built-ins 300 deep (x 11603..11915):
  - W6 tall storage y 6710..7160, h 2700; W7+W8 glass vitrines y 7160..8060, h 2700; W9 quarter-circle shelves y 8060..8360, z 390..2070.
  - **FREE y 6290..6710 (420).**
- The kitchen island protrudes to y 6420. Free floor is roughly x 6315..11300 × y 6420..11200 (tables are free-standing).
- A rooftop chimney (x 9650..10450, y 9300..9950) sits above. No fireplace or flue is modelled inside.

### 0.13 Kuchnia — x 6495..11915 × y 3170..6290 (5420 × 3120, 16.9 m²), ceiling 2800
- N wall y=3170, fully fitted:
  - tall units h 2700, depth to y 3782: N8 pantry x 6535..7135, N7 oven/microwave 7135..7735, N6 fridge 7735..8335;
  - base units h 870, depth to y 3770: N5 8335..8925, N4 8925..9515, N3 dishwasher 9515..10115, N2 sink 10115..11015, N1 11015..11375;
  - **O1** x 8480..10580, sill 1100 / head 2500, above the worktop.
- W wall x=11915 (GW_3), fully fitted: corner base W1 y 3170..4370, W3/W4/W5 to y 6170 (x 11315..11915, h 870); uppers x 11605..11915, z 1500..2700; 5 mm glass splashback z 900..1500.
- L-worktop x 8335..11915 / y 3170..6170, z 870..900. **KITCHEN_ISLAND** x 7715..10115 × y 5420..6420 (2400 × 1000, h 927).
- Aisles: island to N base units 1650 (y 3770..5420); island to W run 1200 (x 10115..11315).
- E wall x=6495 (GW_13): **D_GW13_1** y 3870..4770 to the pantry (swings into the pantry); **FREE y 4770..6110 (1340)**, full height. N8 occupies y 3170..3782.
- S side y=6290 is open to the dining room.

### 0.14 Spiżarnia — L-shape x 4455..6315 × y 3170..5210 + x 4205..6315 × y 5210..6110 (5.7 m²), ceiling 2850
- Basement stair opening x 5495..6315 × y 4770..5210 and x 4205..6315 × y 5210..6070: the whole south part is stairwell.
- Fully fitted:
  - E run x 4455..4905 (450 deep), y 3170..5170: corner bucket unit, crate towers E1..E3 (h 900), quartz top z 900, open shelving z 1380..2800, oak stair post y 5170..5210.
  - N wall: housekeeping closet x 4475..5695 × y 3170..3620 (h 1950, overheads above); freezer bridge cabinet x 5695..6315 × y 3170..3770 (h 2800, upright freezer inside).
- Door **D_GW13_1** from the kitchen on the W wall, y 3870..4770.
- **No free wall.** Free floor only about x 4905..6315 × y 3770..4770.

### 0.15 Gabinet — x 95..4335 × y 3170..5090 + x 95..4085 × y 5090..6110 (4240 × 2940, 12.2 m²), ceiling 2850
- GW_14 is stepped: the room is 250 mm narrower in its south 1 m (W face x=4335 for y<5090, x=4085 for y>5090).
- N wall y=3170: **O2** x 880..2680, sill 800 / head 2500. Free full height x 95..880 (785) and x 2680..4335 (1655); below 800 the whole 4240.
- E wall x=95 (exterior, solid): **FREE y 3170..5210 (2040)**. y 5210..6110 is the swing of D_GW15_1 (hinged at x=195, leaf opens against this wall).
- S wall y=6110: **D_GW15_1** x 195..1095 to the Salon. **FREE x 1095..4085 (2990).**
- W wall: **FREE x=4335 y 3170..5090 (1920)** and **x=4085 y 5090..6110 (1020)**; the pantry is behind it.
- Empty: no existing furniture.

### 0.07 Komunikacja & Schody — x 11915..16175 × y 8360..11200 (4260 × 2840)
- Ceiling 6300 (void) for x 11915..15535; 2960 for x 15535..16175.
- **STAIRS_1** (18 risers × 185 mm, 1010 wide) fills the N strip y 8360..9370 for x 11910..16175:
  - bottom step x 15175..16175, y 9370..9640; balustrade y 9310..9380 along x 11910..15175;
  - rises toward the east to the upper landing at x 10695..11910; headroom under it ≥2 m only for x < ~13300.
- Usable floor: x 11915..15175 × y 9380..11200 plus x 15175..16175 × y 9640..11200.
- S wall y=11200: **O5** glazing x 11915..13695 (sill 0); **FREE x 13695..15075 (1380)**, solid, double height; x 15225..16175 open to the 0.16 corridor.
- W wall x=16175 (GW_5): **D_GW5_1** y 9720..10620 to 0.04, swings INTO the hall (clear zone x 15275..16175). FREE y 10620..11200 (580).
- N wall GW_7: **D_GW7_2** x 12195..13055 (860 × 2070) is the under-stair door to the 0.06 WC.
- Upper-level window **O12** (x 10695..14695, z 3430..6130, south facade) lights this void.

### 0.04 Wiatrołap — x 16255..18845 × y 8360..11220 (2590 × 2860), ceiling 2960
- W wall x=18845: entrance **Z1** y 8920..10620 (1700 × 2250, opens outward).
- N wall: **D_GW7_1** x 16405..17305 to 0.05 (swings into 0.05); **D_GW5b_1** x 17775..18675 from the garage (swings into the vestibule, zone x 17775..18675, y 8360..9260).
- E wall: **D_GW5_1** y 9720..10620 to the hall (swings into the hall).
- Free walls: **S y=11220 (GW_8) x 16255..18845 (2590)**; E y 8360..9720 (1360) and y 10620..11220 (600); W y 10620..11200 (580).

### 0.05 Garderoba (coat closet) — x 14275..17445 × y 6470..8180 (3170 × 1710), ceiling 2960
- No window, no built-ins modelled. Door **D_GW7_1** in the S wall, x 16405..17305, swings in (zone y 7280..8180).
- Free walls: **N (GW_4) x 14275..17445 (3170)**; **E y 6470..8180 (1710)**; S x 14275..16405 (2130); W y 6470..7280 (810).

### 0.06 WC — x 12095..14095 × y 6470..8180 (2000 × 1710), ceiling 2960
- No window and no sanitary fixtures modelled. Door **D_GW7_2** in the S wall, x 12195..13055 (860 × 2070), swings in (zone y 7320..8180).
- Free walls: N 2000; W 1710; S x 13055..14095 (1040); E y 6470..7320 (850).

### 0.01 Garaż — L-shape x 14275..20325 × y 90..6290 + passage x 17625..20325 × y 6290..8180 (42.6 m²), ceiling 2960
- ROOM_DEFINITIONS omits the passage.
- Doors: garage door **Z2** in the W wall, y 690..5890 (5200 × 2200); **D_GW1_1** y 1590..2490 (to 0.02) and **D_GW1_2** y 4500..5400 (to 0.03) in the E wall (GW_1), both swinging away from the garage; **D_GW5b_1** x 17775..18675 to 0.04 at the S end of the passage.
- Free walls: **N x 14275..20325 (6050)**; E y 90..1590, 2490..4500, 5400..6290; S (GW_4) x 14275..17625 (3350); passage E y 6470..8180 (1710), W y 5890..8180 (2290).

### 0.02 Magazyn — x 12095..14095 × y 90..2990 (2000 × 2900); 0.03 Kotłownia — x 12095..14095 × y 3110..6290 (2000 × 3180); both ceiling 2960, no windows
- 0.02: door D_GW1_1 (W wall, y 1590..2490) swings in (zone x 13195..14095). Free: N 2000, E 2900, S x 12095..13195, W y 90..1590 / 2490..2990.
- 0.03: door D_GW1_2 (W wall, y 4500..5400) swings in. Free: E (GW_3) y 3170..6290 (3120), N 2000, S 2000, W y 3110..4500 / 5400..6290. No boiler/plant modelled.

### 0.16 Komunikacja (SW corridor) — x 15075..16235 × y 11400..13420 (1160 wide), widening to x 15075..16355 for y 13420..15250
- Ceiling 2960. Open to the north (hall), the south (gym) and the west (sauna: no wall).
- W wall x=16235: **D_GW9_1** y 12300..13200 to the laundry, swings into the laundry.
- E wall x=15075: clerestory **O6a** y 13275..15035, sill 2060. FREE full height y 11380..13275 (1895); the rest usable below 2060.

### 0.08 Pralnia — x 16355..20325 × y 11400..13300 (3970 × 1900), ceiling 2960
- N wall fully fitted along its whole length (fronts at y ≈12030..12068):
  - utility tall x 16355..17155 (h 1800); sink 17155..17755; hamper base 17755..18555; hanging niche 17168..18542 (z 1040..1800);
  - washer + dryer stack 18555..19205 (h 1800); tall cabinet 19205..19655 (h 2400); drying shelves 19655..20325 (h 2400); top units z 1800..2400.
- Door **D_GW9_1** in the E wall, y 12300..13200, swings in (zone x 16355..17255).
- Free walls: **S (GW_10) x 17255..20325 (3070)**; W y 12030..13300 (1270; inactive window O8c in the data). Aisle in front of the units ≈1236.

### 0.17 Sauna — x 16355..17705 × y 13420..15130 (1350 × 1710), ceiling 2960
- **No door and no E/S walls modelled** (open to the 0.16 corridor and the 0.10 gym). Walls only on the N (GW_10) and W (GW_11). No benches or heater modelled.

### 0.09 Łazienka (sauna bath) — x 17825..20325 × y 13420..15130 (2500 × 1710), ceiling 2960
- Door **D_GW12_1** in the S wall, x 18825..19725, swings out into the gym. W wall: inactive window O8b. No fixtures modelled.
- Free walls: N 2500; E 1710; W 1710; S x 17825..18825 (1000) / 19725..20325 (600).

### 0.10 Siłownia — x 15075..20325 × y 15250..20750 (5250 × 5500) + niche x 16355..17705 × y 15130..15250, ceiling 2960
- E wall: fully glazed **O6b** y 15285..20750 (sill 0).
- S wall: **O7** x 15075..16895 (sill 0, corner glazing). **FREE x 16895..20325 (3430).**
- W wall: clerestory **O8a** y 15250..20750, sill 2060. **The whole 5500 is usable below 2.06 m** (gym racks, mirrors).
- N wall (GW_12): **D_GW12_1** x 18825..19725 swings INTO the gym (zone y 15250..16150); free x 17705..18825 (1120) and x 19725..20325 (600); x 15075..17705 open to the corridor and sauna.

---------------------------------------------------------------------------------------------------
## UPPER FLOOR (z = 3330, ceiling 6300, clear 2970)

### 1.01 Sypialnia (master) — x 6495..10575 × y 3170..6940 (4080 × 3770, 15.4 m²)
- N wall y=3170, mostly floor-to-ceiling glass (sill +100): **14a** x 6315..7505 (inside the room 6495..7505) and **O15** x 8480..10580. FREE only x 7505..8480 (975). O11_1 (x 8675..9675) is inactive.
- E wall x=6495:
  - corner glazing **O14b**, fixed pane y 3015..4835 (sill +100); terrace door **D1** y 4835..5825 (floor level, 990 wide) to the NE balcony;
  - solid only y 5825..6940, where **BOOKCASE_MASTER_1** (movable) sits: x 6496..6808, y 5820..6920, h 2800.
- S wall y=6940 (FW_7, x 6495..9525):
  - **BED_MASTER_1** (movable) x 7085..8935 × y 4845..6940 (1850 × 2095, h 1100), headboard on this wall;
  - free x 8935..9525 (590) and x 6808..7085 (277);
  - **x 9525..10575 is a 1050 doorless opening into 1.08 Garderoba.**
- W wall x=10575 (FW_5): **D_FW5_1** y 4560..5460 to 1.02, swings INTO the bedroom (hinge y 4560, zone x 9675..10575). **FREE y 3170..4560 (1390) and y 5460..6940 (1480).**

### 1.02 Łazienka (master bath) — x 10695..13055 × y 3170..6940 (2360 × 3770)
- N wall: **O11_2** x 11375..12375, sill +850. Only access is **D_FW5_1** (E wall, y 4560..5460) from the bedroom; no door to the corridor.
- Plumbing stubs exist: PIPE_BATH_102 drain around x 11050..12917 / y 3520..4651; water riser x 11350..12985 / y 3240..3655.
- Free walls: **S (FW_2a) 2360**; **W (FW_3) 3770**; E y 3170..4560 / 5460..6940; N below 850 along the whole wall.

### 1.03 Łazienka — x 13175..15435 × y 3170..6940 (2260 × 3770)
- N wall: **O11_3** x 14015..15015, sill +850. Door **D_FW4_1** in the S wall, x 13855..14755, from the corridor, swings in (zone y 6040..6940).
- Free walls: **E 3770**; **W 3770**; S x 13175..13855 (680) / 14755..15435 (680); N below 850.

### 1.05 Pokój NW — x 15555..20325 × y 3170..6940 (4770 × 3770, 18.0 m²)
- NW corner windows (sill +850): **O13a** N x 18125..20325; **O13b_1** W y 3170..5360.
- Door **D_FW2a_1** in the S wall, x 16255..17155, from alcove 1.06a, swings in (zone y 6040..6940).
- Free walls: **E (FW_1) y 3170..6940 (3770)**; **N x 15555..18125 (2570)**; **S x 17155..20325 (3170)** and x 15555..16255 (700); W y 5360..6940 (1580); below 850 the whole N and W walls.

### 1.06a Przedsionek (door alcove) — x 15535..17255 × y 7120..8320 (1720 × 1200)
- Not in ROOM_DEFINITIONS. Open 1200 to the corridor on its E side. Doors to 1.05 (N) and 1.04 (S, **D_FW2c_1** x 16285..17185).
- Free walls: W (FW_2b) 1200; N x 15535..16255 (720); S x 15535..16285 (750).

### 1.04 Pokój SW — L-shape x 15655..20325 × y 8440..11200 + x 17375..20325 × y 7120..8440 (16.8 m²)
- Door **D_FW2c_1** in the N wall y=8440, x 16285..17185, swings in (zone y 8440..9340).
- SW corner windows (sill +850): **O13a_2** S x 18125..20325; **O13b_2** W y 9010..11200.
- Free walls:
  - **E x=15655 (FW_1b) y 8440..11200 (2760)**, with the stairwell void behind it; E jog x=17375 y 7120..8320 (1200);
  - **N y=7120 x 17375..20325 (2950)**; **S x 15655..18125 (2470)**; **W y 7120..9010 (1890)**;
  - below 850 the whole S and W walls.

### 1.06 Korytarz & Antresola — corridor x 10695..15535 × y 7120..8360 + landing x 10695..11910 × y 8360..9370 (7.2 m² of floor)
- Void: stairwell x 11910..15535 × y 8360..9370 and High Hall x 10695..15535 × y 9370..11200 (open to the ground floor).
- Guardrails (top +900): y 8300..8355 for x 11912..15530, so the corridor is only **1180** deep (y 7120..8300); y 9310..9370 for x 10697..11908 along the landing.
- Doors: **D_FW8_1** (E wall x=10695, y 7270..8170) into 1.08, swings into the wardrobe; **D_FW4_1** (N wall, x 13855..14755) into 1.03.
- Free walls: **N (FW_2a) x 10695..13855 (3160)** and x 14755..15535 (780), shallow units only (≤350 deep); E y 8170..9310 (1140).
- STAIRS_1 arrives on the landing (x 10695..11910). O12 (S facade) is in the void, not in the corridor.

### 1.08 Garderoba (master wardrobe) — x 6495..10575 × y 7120..11200 (4080 × 4080) + passage strip x 9525..10575 × y 6940..7120
- The passage strip is the doorless link to 1.01. Door **D_FW8_1** in the W wall, y 7270..8170, swings in (zone x 9675..10575). S wall: **SO3** x 7215..8215, sill +850.
- Free walls (wardrobe runs):
  - **E x=6495 (FW_9) y 7120..11200 (4080)**, with the salon void behind it;
  - **N y=7120 (FW_7) x 6495..9525 (3030)**; **W x=10575 y 8170..11200 (3030)**;
  - **S x 8215..10575 (2360)** and x 6495..7215 (720); below 850 the whole S wall.
- No furniture yet. The rooftop chimney (x 9650..10450, y 9300..9950) sits directly above; no flue modelled.

### VOID over 0.11 Salon — x 95..6315 × y 6270..11200
- No floor. O9 (E) and O10 (S) floor-to-ceiling glazing at z 3430..6130. FW_9 (x 6315..6495) separates it from 1.08.

### NE Covered Upper Balcony (exterior) — x 95..6115 × y 3170..5890, z 3330 (terrace tiles), under the roof overhang
- Glass balustrades on the N and E edges. Reached via D1 from 1.01 (y 4835..5825). Its slab is the 2850 ceiling of 0.14/0.15 below.
