# Independent verification: interior design layer vs architecture

> **Round 2 (20:27): overall PASS.** The blocking culling issue is fixed, and verify_interior now reports 0 errors. See §7 at the end. §1-§6 describe round 1.

Verifier run 2026-12-26. No project files were edited. Everything here is in `grzybowa/scratch/verifier/` (and `/tmp/portcheck`).

## Verdict

| Area | Result |
|---|---|
| Model data and geometry services (walls/windows/doors/stairs/slabs) | **PASS**: byte-identical to HEAD |
| `walkthrough_3d.html` geometry code vs legacy | **PASS**: the port script reproduces the file exactly; every diff hunk is renderer/UI/visibility/collision |
| Design layer changes architecture? (A/B design off vs on) | **PASS**: walls, openings, mullions, glass, doors, stairs and slab edges are in the same pixels in all 9 pairs |
| Renderer fidelity, Three.js port vs legacy | Round 1 **FAIL**; **round 2 PASS** (fixed with DoubleSide, see §7): back-face culling exposes gaps at the void edges, so upper rooms show through where legacy showed solid wall |
| Furniture clashes | 2 errors from the tool (same item) + minor visual issues, listed below |

## 1. verify_interior.mjs

`2 errors, 8 warnings, 418 placements`. All 14 protected files are unchanged. Legacy == HEAD. All 18 geometry functions are identical.

- ERROR `[pines]` and `[smoked]` **ves_plant** (plant, grass, x16650 y10850): the foliage AABB x0=16183 enters wall **GW_5** (face x=16255) by 72 mm over about 490 mm (20 868 mm²). The pot (r220) is clear. Only the leaves clip into the wall. In the screenshot the blades also overhang the doorway jamb of D_GW5_1 (`pines_vestibule_id1.png`).
- WARN hal_pendant: centre (13348,10145) is over VOID_STAIRWELL_HALL, not inside a room. Expected for a void pendant, so OK.
- WARN ves_bench overlaps ves_plant (foliage over the bench end; the pot is clear).
- WARN mag_sofa overlaps mag_bench / mag_coffee: false positive from the L-shaped AABB. In `mag_salon_id1.png` the ottoman and the marble table sit clear of the sofa return.
- WARN bal_lounge overlaps bal_grass2 (balcony, all versions).

## 2. Git state

Modified tracked files: **only `walkthrough_3d.html`**. Untracked: `data/interior_designs.js`, `docs/interior_design.md`, `grzybowa/`, `js/interior-design-models.js`, `js/interior-design.js`, `js/three-engine.js`, `tools/`, `vendor/`, `walkthrough_3d_legacy.html`.
No change to `data/*.js`, `js/wall-service.js`, `js/window-*.js`, `js/stair-component.js` or any facade/plan page (`git diff --stat HEAD -- data js` is empty). `cmp` shows `git show HEAD:walkthrough_3d.html` == `walkthrough_3d_legacy.html`.
The design layer only writes localStorage key `jetski_interior_design_v1`.

## 3. Port diff (walkthrough.diff, 810 lines)

- Running `tools/port_walkthrough_to_three.py` on a copy of legacy in /tmp gives a file **byte-identical** to the current `walkthrough_3d.html`. So the diff is exactly what the script does.
- Hunks: script includes; WebGL shaders → `ThreeEngine.create`; textures → CanvasTexture; `uploadMesh` → `engine.objectFromBuilder` + materials; a `name:` tag on each `uploadMesh(bX, {` call; `disposeEngineMeshes()`; draw loop → `.visible` flags with the same rules; room-furniture bucket key `R_` plus a hide flag (only SOFA_LIVING_1, BED_MASTER_1, BOOKCASE_MASTER_1 are `isRoomFurniture`); collision additions; the `window.__walk` hook; `__haltRender`. No vertex coordinate, wall/window/door data or builder call changed.
- `objectFromBuilder` (three-engine.js L669-711) copies `pos` and `nor` verbatim from `builder.verts`. Only UVs are re-projected for finish slots. `recenter` (glass only) does `g.translate(-c)` + `obj.position = c`, so world positions are unchanged apart from float32 rounding. `root.scale = 0.001` is uniform.
- Finishes: `setArchFinishes` only swaps `.material` on bInteriorWall/bUpperWallCapWhite/bInteriorReveal/bInteriorCeiling/bFloorLower/bFloorUpper/bStairOak. Geometry is not touched.

## 4. Visual A/B (design off `id=0` vs on `id=1`, 1600×900, mood=day)

Diff images: grey = unchanged, red = changed (threshold 36/765).

| View | cam | off | on | diff |
|---|---|---|---|---|
| Salon | 6200,9600,1650,198,2 | pines_salon_id0.png | pines_salon_id1.png | diff_pines_salon.png |
| Dining/kitchen | 3000,10600,1650,340,-2 | pines_dining_id0.png | pines_dining_id1.png | diff_pines_dining.png |
| Hall + stairs | 15000,9950,1650,180,8 | pines_hall_id0.png | pines_hall_id1.png | diff_pines_hall.png |
| Master bedroom | 9800,3800,4980,121,-6 | pines_master_id0.png | pines_master_id1.png | diff_pines_master.png |
| Master bath | 10900,6600,4950,-60,-8 | pines_mbath_id0.png | pines_mbath_id1.png | diff_pines_mbath.png |
| Gym | 19600,16300,1650,150,-4 | pines_gym_id0.png | pines_gym_id1.png | diff_pines_gym.png |
| Vestibule (extra) | 18300,10000,1650,153,-18 | pines_vestibule_id0.png | pines_vestibule_id1.png | - |
| Salon MAG | salon | mag_salon_id0.png | mag_salon_id1.png | diff_mag_salon.png |
| Salon SMOKED | salon | smoked_salon_id0.png | smoked_salon_id1.png | diff_smoked_salon.png |

- In every pair, the window frames/mullions, wall edges, door openings, stair treads and glass balustrades, the gallery beam and slab edges are grey in the diff. Red appears only on furniture, textiles, lamps, curtains and finish swaps (floor, wall panels, ceiling). The one red window frame in mbath comes from the translucent shower glass drawn in front of it; the frame outline is in the same place.
- Design-off renders are identical across versions: pines vs mag id0 differ by 0.1 % of pixels, pines vs smoked by 0.0 % (`diff_id0_*`).
- The salon door D_GW15_1 (x195-1095) is clear of the hearth (x≥1500) and of mag_media (x≥1400). Close-ups: `crop_door_*.png`.

## 5. BLOCKING: walls show through at void edges (Three.js port, both id=0 and id=1)

- Legacy never enabled `CULL_FACE` and flipped normals in the shader, so every face was effectively double-sided. The Three port uses the default `FrontSide` for all architecture materials (`materialForProps`, `MaterialLib.make`), so faces wound away from the viewer are culled.
- At the edge of the salon void along **FW_9** (x 6315-6495, upper floor) and the stairwell void along **FW_8** (x 10575-10695, y 9370-11200), a strip of about 300 mm between the ground-floor soffit and the bottom of the upper wall now shows **into the room behind**. Looking up from the salon/dining or from the hall, you can see into 1.08 Garderoba.
  - With design off it barely shows, because the empty room's far walls look like a wall (`cull_salon_FW9_id0.png`, pines_dining_id0 top).
  - With design on it is obvious: wardrobes wd_runE/wd_runW, wd_ottoman, wd_pendant and wd_rug float in the "wall" (`pines_dining_id1.png` top, `pines_hall_id1.png` upper centre, `crop_gallery_pines_hall_id1.png`, `pines_vestibule_id1.png` upper left).
  - Legacy renders of the same cameras show a closed surface (`legacy_salon_FW9.png`, `legacy_dining.png`, `legacy_hall.png`, rendered with `legacy_cam.html`).
- Proof of fix: forcing `side = THREE.DoubleSide` on the opaque architecture materials closes the strip again (`ds_salon_FW9_id0.png`, `ds_dining_id1.png`, harness `new_doubleside.html`). Suggested fix: `side: THREE.DoubleSide` in `materialForProps` (non-glass) and for the arch-finish materials in `uploadMesh`. That matches the legacy look without any geometry change. The model geometry has no closing edge face there; legacy also only "closed" it via back faces.
- Data/geometry are unchanged, but a user would see walls that appear to have holes. This must be fixed before sign-off.

## 6. Furniture issues seen in screenshots

1. **ves_plant** (vestibule, 16650/10850): grass blades clip into GW_5 and overhang the D_GW5_1 doorway jamb. Move about 120 mm west (+x) / north, or reduce the spread.
2. **ves_bench / ves_plant**: foliage sits over the bench end (cosmetic).
3. **hal_seat** (windowSeat, x11950-13650): max y = 11209, which is 9 mm past window **O5**'s interior face (y 11200; a sill-0 floor-to-ceiling glazing). Window checks skip windowSeat. It does not reach the glass (it is in the reveal), but the seat stands against full-height glazing. Confirm O5 is fixed there and not a sliding leaf.
4. Gym (sauna design note): the floor-to-ceiling glass edge of the sauna cabin cuts through the frame at about x=800 in `pines_gym_id1.png`. It is a free-standing "glass-fronted aspen cabin" that effectively adds a partition at 0.17. It is furniture, but it changes room division, so flag it to the user for approval.
5. Master: wardrobe (1.08 run) stands flush against the jamb of the bedroom→garderoba opening (`pines_master_id1.png` right). Not blocking, but tight.
6. No item was seen floating or sinking. No item visibly passes through window glass. No door blocked (beyond item 1).

## 7. Round 2 re-verification (after fixes)

**Static checks**
- `verify_interior.mjs`: **0 errors, 8 warnings**, 418 placements. All protected files are unchanged. Legacy == HEAD. All geometry functions are identical.
- git: the only modified tracked file is still `walkthrough_3d.html`. `data/`, `js/` and the facade/plan pages are unchanged.
- The port script run on a /tmp copy of legacy gives exactly the current `walkthrough_3d.html`.
- Compared with round 1, the only new diff lines are material `side: THREE.DoubleSide`: on `MeshStandardMaterial` / reflective glass in `materialForProps`, and `doubleSide: true` passed to `MaterialLib.make` for arch finishes (`three-engine.js` L515 sets `m.side`). There are no geometry changes.

**Item moves**
- **ves_plant** now spans x 16353-17332. That is 98 mm clear of the GW_5 face (16255), and the leaves no longer overhang the D_GW5_1 jamb (`r2/pines_vestibule_id1.png`).
- **hal_seat** now spans y 10595-11174, 26 mm clear of the O5 interior face.

**Void-edge shots (pines, id0/id1)**
- Files: `r2/pines_{dining,hall,salonFW9,vestibule}_id{0,1}.png` and `r2/diff_*.png`.
- Crops: `r2/crop_gallery_pines_hall_id*.png`, `r2/crop_strip_pines_salonFW9_id*.png`.
- The strips along FW_9 (salon void) and FW_8 (stairwell void) are closed in both id0 and id1, matching `legacy_dining.png`, `legacy_hall.png` and `legacy_salon_FW9.png`. No garderoba furniture shows through any more.
- Round-1 vs round-2 id0: about 4 % of pixels differ (`r2/diff_r1r2_*`). The changes are only shading on surfaces now lit from both sides (stair stringer, a tree, the strip). All edges and positions are the same.

**Remaining minor (cosmetic, non-blocking)**
1. The closed strip is really the underside of the upper floor surface; the model has no slab-edge face there, as in legacy. In id1 it shows faint **shadow imprints** of the garderoba furniture standing above (wd_runE / wd_ottoman / wd_dresser legs): `r2/crop_strip_pines_salonFW9_id1.png`, `r2/crop_gallery_pines_hall_id1.png`. It is only visible if you look for it.
   - Optional fix, still rendering-only: skip shadow reception on back faces, e.g. via `onBeforeCompile` with `gl_FrontFacing`, or set `receiveShadow` off on a back-face-only duplicate.
   - Adding a filler slab-edge mesh would be new geometry, so get user approval first.
2. ves_plant pot (x 16600-17040) now almost touches the ves_bench end (x 17046, 6 mm gap) and the grass covers the bench end (WARN ves_bench overlaps ves_plant). Moving the plant about 100 mm toward −y, or shortening the bench, would tidy it.
3. Unchanged: mag_sofa AABB false positives, bal_lounge/bal_grass2, hal_pendant over the void, and the sauna cabin approval (flagged to the user by the coordinator).

## 8. Round 3: project versions (base / alt_master)

**Verdict: PASS.** The base model is unchanged, and alt_master changes only FW_5. There are follow-ups for the user (stale MEP stubs and floor-plan dimensions); see 8.5.

### 8.1 Base = old model
- `git diff --quiet HEAD -- data js` shows no changes: all `data/*.js` and `js/wall-service.js` are untouched. The new files (`data/project_versions.js`, `js/project-version*.js`) are untracked additions.
- `verify_interior.mjs` (base): 0 errors, 8 warnings (the same benign set as before). 14/14 protected files are unchanged and 18/18 geometry functions identical. Legacy == HEAD.
- Independent vm check (`/tmp/pvcheck/check.mjs`) loads the scripts in page order and compares the live globals with the seed data:
  - no `pv`: 0 diffs
  - `?pv=base`: 0 diffs
  - `?pv=bogus`: falls back to base, 0 diffs
  - `?pv=alt_master`: 14 diffs, all on FW_5 (listed in 8.2)
- Walls are not persisted through PersistenceService (only pipes, sockets, stairs, windows, views and room furniture are). So the patched FW_5 can never be written back over the base data.
- Floor plan renders (1800×1700, both floors):

  | Comparison | Pixels changed |
  |---|---|
  | `r3/fp_head2.png` (HEAD copy) vs `r3/fp_nopv2.png` | 0.0 % |
  | HEAD vs `r3/fp_base.png` | 0.0 % |

  The first no-pv render differed by 0.6 % because of font-load timing; a re-render matched.
- Walkthrough: `wt_master_nopv_id0` vs `wt_master_base_id0` differ by 0.1 % (noise). Against my round-1 render the difference is 1.6 %. That comes only from the renderer changes made since round 2: edge lines hidden and polygonOffset. Port script output still matches the file byte-for-byte.

### 8.2 alt_master changes only FW_5
`verify_versions.mjs` reports 0 errors. My own deep-diff gives exactly these changes:
- `doors[0]`: start 4560→5940, end 5460→6840, swingDir −1→1, hingeStart true→false
- 8 notch vertices: 4 on FW_5_EAST and 4 on FW_5_WEST (y 4560→5940, 5460→6840, at z 3330 and z 5430)
- `specs`: text appended
- `walls.projectVersion`: tag added

Nothing else in walls, windows or stairs changes. The derived geometry (`geometry_summary_alt_master.json`) shows D_FW5_1 at 5940–6840, opening into 1.02, hinge at y=6840, swing clear zone x 10695–11595 / y 5940–6840.

### 8.3 HTML pages
`east_facade`, `facade_summary`, `floor_plan`, `furniture_layout`, `north/south/west_facade`, `objects_3d` and `plumbing` each differ from HEAD only by `+data/project_versions.js` and `+js/project-version.js`. `index.html` differs only by `+data/project_versions.js` and `+js/project-version-picker.js`.

In every page the loader comes after `data/walls.js` and before `js/wall-service.js`. In `walkthrough_3d.html` the only new lines vs round 2 are those two loader lines, plus rendering-only changes: polygonOffset and edge lines set to `visible:false`.

### 8.4 Visual (all in `r3/`)
- **Floor plan:** `crop_fp_base.png` vs `crop_fp_alt.png`. The FW_5 gap moves from mid-wall to the south end next to FW_2a. Diff `d_fp_head_alt.png`: only the FW_5 segment and the version badge change.
- **Walkthrough, bedroom looking at FW_5:**
  - `wt_bedFW5_base_id0` → `wt_bedFW5_alt_id0`: the old opening is solid wall and the new opening is at the south end. Diff `d_bedFW5_base_alt.png` shows only the two openings.
  - `wt_bedFW5_alt_id1`: the dresser, round mirror, lamp and vase sit on the closed wall, and the opening is clear.
- **Bathroom:**
  - `wt_bathN_alt_id1`: tub centred under O11_2 (x 10975–12775, window centre 11875), WC on the west wall, double vanity and mirror on the east wall.
  - `wt_bathS_alt_id1`: walk-in shower in the SW corner (x 12222–13025, y 5515–6915) with fixed glass from the south end and the entry at the north end. The towel rail is on the south wall.
  - `wt_bathS_alt_id0`: the new door opening is in the SE corner with an empty room.
- **Clearances (from boxes):** nothing in the swing zone.
  - vanity: y ≤ 5863, so 77 mm from the jamb
  - towel rail: x ≥ 11638, so 43 mm beyond the open leaf
  - shower: x ≥ 12222
  - bedroom side: am_dresser y ≤ 5600, 340 mm from the opening; nightstand mb_ns2 x ≤ 9580
- **`verify_interior.mjs --pv alt_master`:** 0 errors, the same 8 benign warnings, 439 placements.
- **Index picker:** `index_alt.png`.

### 8.5 Still referencing the old door or the old bath layout (tell the user)
1. **`data/pipes.js` PIPE_BATH_102 / PIPE_WATER_102** are base-layout stubs and are not version-aware:
   - The Ø50 shower/basin branch starts at (11050, 3550), now under the new tub.
   - The hot basin stub is at (11850, 3240), under the tub at the north wall.
   - The cold/hot/recirc branches run along y 3410–3590 to x 11350, also under the tub.
   - The WC Ø110 drain ends at (12850, 4650); the new WC is centred at (12750, 4870), so about 220 mm off.
   - There is no drain or supply for the new vanity (east wall, x≈10995, y 4250–5850) or for the shower drain (SW, y 5515–6915).
   - The stack penetration at (12850, 4150) is still usable.
   - Pipe versions and user pipe edits are stored in localStorage independently of the project version.
2. **`floor_plan.html` hard-coded copy of FW_5** in `INTERNAL_WALLS` (L1243–1248, door 4560–5460). It is used for socket snapping (L1812), the WallService-unavailable fallback (L2099, L5265) and the inspector fallback (L5536).
3. **`floor_plan.html` L4847–4849 hard-coded dimension chain** (`drawWallSpanDim` 3170–4560 / 4560–5460 / 5460–6940, i.e. 139/90/148 cm). These dimension labels will be **wrong in alt_master** (they should be 277/90/10 cm).
4. **FW_5 `specs` text** still starts with the base description "door (Z=4560..5460)"; the variant note is only appended. It reads confusingly in the inspector.
5. **The walkthrough has no hard-coded FW_5 data.** ROOM_DEFINITIONS, the `uf_bath_master` teleport (11850, 5100) and collision (from the patched WallService) are all valid.
6. **Behaviour notes:**
   - `?pv=` on any page is saved to localStorage, so later pages without `pv` show the variant. A badge on each page indicates this.
   - `index.html` ignores `?pv` (the picker reads localStorage only).
   - Door leaves are not modelled in 3D (same as base).
   - The 100 mm pier at the corner is about 70 mm after the 30 mm stone panel and plaster, which is tight for a frame and architrave.
7. **Renderer issue (not caused by the variant; base shows it too):** the bathroom stone `floorFinish` overlay (z +1..+5 mm) loses to the oak floor at grazing view angles. Oak planks show with a stone wedge near the camera (`crop_bathN_floor.png`, `wt_bathN_base_id1.png`); top-down views are fine (`wt_bathFloor_alt_*.png`).
   - It is not caused by the arch polygonOffset: `wt_bathN_base_id1_nooffset.png` looks identical.
   - Suggested fix: lift the overlay to about 10 mm, or give overlay materials a negative polygonOffset.

## 9. Round 4: forked versions (`alt_master_bedW` extends `alt_master`)

**Verdict: PASS.** No wall or window changes beyond the FW_5 door move. All renders and checks are in `r4/`.

### 9.1 Base unchanged (a)
- `git diff --quiet HEAD -- data js`: unchanged (all `data/*.js`, `js/wall-service.js`, `js/window-*.js`, `js/stair-component.js`). Legacy == HEAD. The port script reproduces `walkthrough_3d.html` byte-for-byte, with no walkthrough change since round 3.
- Independent vm check (`/tmp/pvcheck/check4.mjs`, live globals in page order):

  | Selection | Resolved to | Diffs vs seed |
  |---|---|---|
  | no pv | base: architecture `[]`, allowed `[]`, lineage `[base]` | 0 |
  | `?pv=base` | base | 0 |
  | `?pv=bogus` | falls back to base | 0 |

- `verify_interior.mjs` (base): 0 errors, 8 benign warnings, 418 placements.
- Floor plan: HEAD copy vs current no-pv render = **0.0 %** pixel diff (`r4/d_fp_head_nopv.png`).

### 9.2 Architecture diffs (b)
- `verify_versions.mjs`: 0 errors.
- My resolve check for **alt_master** and **alt_master_bedW** gives the same result for both:
  - architecture: `moveDoor:FW_5:5940-6840`
  - allowed: `[walls:FW_5]`
  - 14 field diffs, all on FW_5: door start/end/swing/hinge, 8 notch vertices, specs (now a full replacement text: 277 / 90 / 10 cm), plus the `projectVersion` tag
  - bedW lineage: `[alt_master, alt_master_bedW]`
- **alt_master vs alt_master_bedW model diff: only `walls.projectVersion`.** The fork adds no architecture.

### 9.3 Pages (c)
- 8 pages differ from HEAD only by the 2 loader lines; `index.html` by data + picker.
- `floor_plan.html` and `furniture_layout.html` additionally carry the documented patches (`tools/page_patches/*.json`); `verify_versions` reverts these and finds no other change.
  - **floor_plan:** the `INTERNAL_WALLS` copy is synced to patched walls (non-base only). The FW_5 dimension chain now reads the patched door. These fix the stale items I reported in §8.5 (2, 3, 4). Base render is unchanged (0.0 %). In bedW the dimension labels follow the moved door (`r4/crop_fp_bedW.png`).
  - **furniture_layout:** adds the read-only Design 2D viewer (Three + design scripts). `design-2d-mount.js` makes it the **default workspace**, with a "Legacy configurator" button back to the old page. UI change only: `fl_head.png` vs `fl_now.png`. The viewer only reads `DEFAULT_WALLS_DATA` (no writes found); its project-version dropdown calls `ProjectVersion.set` and reloads with `?pv`.

### 9.4 Visual A/B, same cameras (d)
**Bedroom** `cam=7400,5600,4950,-20,-12`:
- `bed_base_id0` vs `bed_bedW_id0`: the diff `d_bed_id0.png` shows only the old and new FW_5 door openings. The north glazing O15 and all other walls are identical.
- `bed_bedW_id1`: headboard wall on FW_5, bed facing east, floating nightstands and wall lights, sheer and blackout curtains on O15.

**Corner** `cam=7200,3700,4950,45,-20`:
- `corner_base_id0` vs `corner_bedW_id0`: diff `d_corner_id0.png` shows only the FW_5 door.
- `corner_bedW_id1`: dresser and round mirror on the south wall, bench at the bed foot. The 1.08 opening and the bath door are both clear.

**Bath west wall** `cam=10780,4300,4850,8,-18`:
- `bathW_base_id0` vs `bathW_alt_id0`: 0.4 %, which is only the version badge. West wall, north window and reveals are identical.
- `bathW_alt_id1`: travertine pre-wall (lower smooth, lit niche at 1100, fluted above), Subway 3.0 WC with bronze plate, wall spout over the tub rim, 80 mm partition plus sliding glass shower.
- `bathW_bedW_id1` vs `alt`: 0.4 % (badge). The fork inherits the bathroom unchanged.

### 9.5 Bedroom furniture clearances (e)
From `interior_item_boxes_alt_master_bedW.json`, all 3 styles. `verify_interior --pv alt_master_bedW`: 0 errors, 8 benign warnings, 454 placements. Clearance zones checked: bath-door approach (x 9675–10575 / y 5940–6840) and 1.08 approach (x 9525–10575 / y 6040–6940).

| Item | Position | Clearance |
|---|---|---|
| mbw_ns2 | y ≤ 5880 | 60 mm from door frame; nothing in the bath-door approach zone |
| mbw_headwall | y ≤ 5879 | — |
| mbw_rug | y ≤ 5758 | — |
| mbw_bed | y 3724–5486 | — |
| mbw_dresser | x 7200–8800 | 725 mm short of the 1.08 opening (x ≥ 9525); nothing in the 1.08 approach |
| mbw_ns1 | y ≥ 3330 | **160 mm** from the north glazing (y 3170, O15) |
| mbw_headwall | y ≥ 3331 | 161 mm from glazing |
| mbw_rug | y ≥ 3452 | — |
| mb_chair (inherited, pines) | y ≥ 3347 | 177 mm from window 14a |
| mb_chair (inherited, smoked) | y ≥ 3322 | 152 mm from window 14a (just inside the limit) |
| mb_chair / mb_lamp | x ≥ 6681 | ≥ 186 mm from the east glazing O14b |

Only curtains (mb_cur1/3, mbw_cur2) are closer to the glass, as intended. mb_cur1 (y ≤ 3300) and the headwall/ns1 (y ≥ 3330) have a 30 mm gap, so no clash.

### 9.6 Notes for the user
1. `amb_feature` (200 mm full-height pre-wall with niche) and `amb_partition` (80 mm full-height shower stud wall) are **built elements modelled as design items**. They do not touch the wall model, but in reality they are construction work and reduce the bathroom width by 200 mm. They need explicit approval, like the sauna cabin.
2. `data/pipes.js` is still the base-layout MEP for 1.02, the same as in §8.5(1). The new WC position (12555, 5035), wall spout, vanity and shower drain have no stubs.
3. The furniture_layout page now opens in the new viewer by default. The legacy configurator is behind its button.
4. The bathroom floor-overlay depth artefact from §8.5(7) was not re-tested this round (no renderer change since).

## 10. Round 5: common change in all versions (D_FW4_1 on FW_2a moved)

**Verdict: PASS.** The only new architecture change is D_FW4_1 on FW_2a, in every version. Two minor follow-ups are at the end.

### 10.1 Baseline (a)
- HEAD is now 20ad610, and `tools/verify/BASELINE` = eae3fad.
- `git diff eae3fad` is empty for the original data files: walls, windows, stairs, furniture, room_furniture, pipes, sockets, views, textures.
- Also unchanged vs eae3fad: `js/wall-service.js`, `window-component.js`, `window-store.js`, `stair-component.js`, `coordinate-service.js`, `room-furniture-store.js`, `persistence.js`.
- Under `data/` only new files exist (`interior_designs.js`, `project_versions.js`, `rooms.js`).
- `walkthrough_3d_legacy.html` == `eae3fad:walkthrough_3d.html`.
- The port script reproduces `walkthrough_3d.html` byte-for-byte. The new F2 patch only re-buckets the colour of cabinet carcass faces (geometry calls unchanged). The three-engine GTAO `flatShading` change is render-only.

### 10.2 Version diffs vs the raw seed (b)
Independent vm check (`/tmp/pvcheck/check5.mjs`): raw seed without the loader vs live globals with the loader.

| Selection | Diffs | Entities touched |
|---|---|---|
| no pv | 13 | walls:FW_2a (12) + projectVersion tag |
| `pv=base` | 13 | walls:FW_2a (12) + projectVersion tag |
| `pv=bogus` | 13 | walls:FW_2a (12) + projectVersion tag |
| `alt_master` | 26 | walls:FW_2a (12) + walls:FW_5 (13, unchanged from earlier rounds) + tag |
| `alt_master_bedW` | 26 | walls:FW_2a (12) + walls:FW_5 (13) + tag |

- No pv and `pv=base` are identical.
- There are no window, stair or other wall changes.
- `verify_versions.mjs` architecture section agrees.

### 10.3 FW_2a consistency (c)
- D_FW4_1: start 13855→13275, end 14755→14175, hingeStart false→true, swingDir −1 (unchanged), so it still opens into 1.03.
- **FW_2a_NORTH** outerLoop indices 1–4 and **FW_2a_SOUTH** indices 5–8 move 13855→13275 and 14755→14175 at z 3330 and z 5430. That is 4 vertices per side, and both sides match the door record.
- **D_FW2a_1** stays at 16255–17155 with swing −1 / hinge false, and its notch vertices (16255/17155) are untouched on both sides.
- Piers in 1.03: 1.03 runs x 13175–15435, giving 100 mm (east, next to FW_3) / 900 door / 1260 mm (west), which matches the new specs (126+90+10).
- Derived geometry: the swing clear zone is x 13275–14175 / y 6040–6940, hinge x=13275, opening into 1.03.

### 10.4 Visual (d)
All renders are in `r5/`. "Before" is `r5/wt_nocommon.html`: a scratch copy that loads `r5/project_versions_nocommon.js` with `common.architecture` emptied. In vm this resolves to D_FW4_1 13855–14755. The project files were not touched.
- **Inside 1.03, looking south** (`cam=14300,4200,4950,90,-8`, design off): `in_before_id0` vs `in_after_id0`. The opening moves east next to the east wall. The diff `d_in.png` is confined to the union of the old and new openings; the walls, the corridor glazing beyond and the floor are unchanged.
- **From 1.06** (`cam=14700,8200,4950,-90,-5`): `cor_before_id0` vs `cor_after_id0`. Only the opening position changes.
- **Floor plan (pv=base):** `crop_fp_base.png` vs `crop_fp_r4.png`. The 1.03 door gap moves east, and the dimension chain now reads 126/90/10. The D_FW2a_1 gap under 1.05 is unchanged.
- **`verify_interior.mjs`:** 0 errors in base (418 placements), alt_master (463) and alt_master_bedW (463), with the same 8 benign warnings.
- **Design note (not architecture):** the 1.03 layout (`ba_*`, identical in all 3 styles) was drawn for the old door position.
  - Nothing is in the new swing zone except the floor overlay.
  - `ba_shower` (x 13200–14203, y 4600–5600) now stands straight ahead of the door, 1340 mm in front of it.
  - The way into the room is the 704 mm gap between the shower and the vanity (x 14907).
  - See `in_after_id1.png` / `in_bedW_id1.png`. Usable, but worth re-planning the 1.03 furniture.

### 10.5 Pages and external edits (e)
`verify_versions` reports 2 errors, both caused by external edits:
- `index.html`: Front Fence card, plus the new untracked `fence_front.html`.
- `floor_plan.html`: beyond the documented patches.

**Floor-plan patch revert:**
- Reverting `tools/page_patches/floor_plan.json` literally: pairs 0 (FW_5 chain) and 1 (FW_2a/1.03 chain) revert cleanly. **Pair 2 (the INTERNAL_WALLS sync IIFE) does not**, because its anchor text `// Room labels & dimensions ` was rewritten by the external edit (it now reads `// Room labels & finished/plastered clear dimensions …`).
- With the anchor trimmed, all 3 pairs and the 2 loader lines revert. The remaining diff vs eae3fad is only the external edits:
  - FLOOR_ROOMS labels/areas
  - new `getWallFaceCoord` / `getWallSideCoord` / `getResolvedFloorRooms` helpers
  - ground-floor dimension lines (Spiżarnia/Gabinet, GW_14, GW_15) read from WallService
  - room labels drawn from `getResolvedFloorRooms`

  These are read-only uses of WallService; none of them writes wall data.
- **Fix:** re-anchor pair 2 in `floor_plan.json` (e.g. end it at `})();\n`) so `verify_versions` can revert it again.

**Pages loading `data/walls.js`:**
- Every page now also loads `js/project-version.js`, so the moved door shows everywhere.
- The exception is `walkthrough_3d_legacy.html`, the frozen original, which correctly still shows the old door.
- The only remaining hard-coded old coordinates are in `floor_plan.html`: the `INTERNAL_WALLS` copy (L1214), which is now synced at runtime, and the fallback `{13855, 14755}` inside the new chain patch.

### 10.6 Minor / latent
1. The floor_plan sync sets `swingDir = -d.swingDir` for **every** door of a touched wall, on the assumption that the page uses an inverted swing convention. That holds for FW_5 (page +1 vs model −1) but **not for FW_2a**: the page copy and the model both use −1 for D_FW4_1 and D_FW2a_1, so the sync flips both, including the untouched D_FW2a_1, to +1.
   - Effect today: none. The page never reads `INTERNAL_WALLS` `swingDir`; arcs come from WallService.
   - Recommendation: only sync doors whose start/end changed, and keep the page's own swingDir unless it is known to be inverted.
2. MEP: `data/pipes.js` has no 1.03 dependency on the door. The 1.02 alt_master MEP caveat from §8.5 still applies.
