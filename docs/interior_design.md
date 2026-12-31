# Interior design layer — 3D walkthrough

`walkthrough_3d.html` now renders with **Three.js r171** (vendored, MIT, `vendor/three/`) through
`js/three-engine.js`: PBR materials with procedural albedo/normal/roughness maps, image-based
lighting, a shadow-casting sun, ground-truth ambient occlusion (GTAO), 4× MSAA and AgX tone mapping.
The original WebGL1 page is preserved unchanged as `walkthrough_3d_legacy.html`.

## Architecture is untouched

`tools/port_walkthrough_to_three.py` regenerates `walkthrough_3d.html` from the legacy file. It only
replaces the GPU upload / texture / draw code. `buildSceneMeshes()` and all geometry helpers stay
identical, and `engine.objectFromBuilder()` copies vertex positions and normals verbatim.
Walls, windows, doors, slabs and stairs therefore come from exactly the same data and code as before.

## Using it

| Control | Where |
|---|---|
| Show / hide the whole design | **🛋️ Interior Design → Show design**, top-bar **Design: ON/OFF**, or key **I** |
| Switch version | Version cards in the panel, or key **V** |
| Day / Evening lighting | Panel buttons or key **L** (evening uses the lamp, pendant and fireplace lights) |
| Render quality | High / Medium / Low (AO, shadow resolution, pixel ratio) |
| Per-room visibility | Room checkboxes in the panel |

When a design is on, the old movable sofa, bed and bookcase are hidden and replaced, along with
their collision boxes. The fixed kitchen, pantry, laundry and dining joinery always stays.

Deep links (also used for automated screenshots):
`walkthrough_3d.html?design=pines|mag|smoked&id=0|1&mood=day|evening&quality=high|medium|low&view=<presetId>&cam=x,y,z,yawDeg,pitchDeg&hideui=1`

## Versions (`data/interior_designs.js`)

- **A · Dom w sosnach** (recommended): warm Nordic. Oiled oak, lime plaster, travertine, linen and
  bouclé, dark bronze. A hearth wall replaces the TV wall, and the layout fixes the problems found
  in the MAG deck.
- **B · MAG Architekci — as presented**: the inspiration deck rebuilt on this model so the two can
  be compared 1:1. Its flaws are kept on purpose.
- **C · Smoked oak & clay**: the same plan as A in a darker palette, with a black clinker hearth.

To add a version, append an entry to `versions` with `extends` (to inherit room layouts),
`palette` / `paletteOverrides`, `finishes`, `rooms` (full room replacement), `itemOverrides` (patch
individual items by id) and `removeItems`. Item types are in `js/interior-design-models.js`
(`IDModels.builders`).

## Project versions (whole house) — `data/project_versions.js`

Pick a version on **index.html**, in the **Project version** card. The choice is saved in localStorage
and applied by every page that loads the wall model: floor plans, facades, 3D objects, MEP, the
furniture planner and the walkthrough. The walkthrough panel has the same selector, and `?pv=<id>`
selects a version through the URL. When a non-base version is active, each page shows a purple badge.

A project version is the **base model plus declared changes**:

- `architecture`: declarative patches (currently `moveDoor`). `js/project-version.js` applies them to
  a *clone* of the seed data before any service reads it. If a patch fails, the page falls back to the
  base model and shows a red badge.
- `allowedArchChanges`: the only entities a version may change, for example `walls:FW_5`.
- `design`: interior-design overrides (`rooms`, `addItems`, `removeItems`). They are applied on top of
  every design style (A/B/C) and use palette keys, so they follow the active style.
- `changes`: the list shown on index.html.

### Changes for all versions (`PROJECT_VERSIONS.common`)

`common.architecture` / `common.allowedArchChanges` / `common.changes` are applied to **every** root
version, base included (forks inherit them from their parent). The seed data in `data/*.js` stays exactly as
drawn; index.html lists these changes above the version cards. Example: door D_FW4_1 of 1.03 moved to
10 cm from the bathroom's east wall.

### Forking a version (`extends`)

Set `extends: '<parentId>'` to fork a version. The fork inherits everything from its parent, and its
own fields are layered on top:

| field | how it is combined |
|---|---|
| `architecture` | parent patches first, then the fork's own |
| `allowedArchChanges` | union of both |
| `design.rooms` | the parent's rooms; a room the fork also defines is replaced by the fork's |
| `design.addItems` | concatenated per room |
| `design.removeItems` | concatenated, so a fork can also remove items its parent added |
| `changes` | only the fork's own list; index.html shows the parent's under "Inherited changes" |

`ProjectVersion.byId()`, `.version` and `.list` always return the resolved (merged) version.
Example: `alt_master_bedW` (bed on the west wall) only re-plans the master-bedroom furniture on top of base; a fork would add `extends: 'alt_master_bedW'`.

Model types added for the master bath: `toiletSubway3` (V&B Subway 3.0 back-to-wall WC, `plateZ` =
height of the flush plate), `featureWall` (pre-wall with a lit niche: `w`, `d`, `h`, `ledgeH`, `nicheH`,
`nicheD`; smooth below the niche, fluted above), and `wallSpout` (`zMount`, `len`).

When you add a version, run:

```sh
node tools/verify/verify_versions.mjs                 # base == seed; diff limited to allowedArchChanges; door notch consistent
node tools/verify/verify_interior.mjs --pv <id>       # furniture vs the variant's walls/windows/door swings
```

`tools/add_project_version_includes.py` adds the loader to any new page that loads `data/walls.js`.

## Plans & wall elevations (furniture_layout.html)

`furniture_layout.html` now opens in **📐 Plans & wall elevations**, rendered by `js/design-2d-viewer.js`. The old
drag-and-drop configurator is still available from the header button **🧩 Legacy configurator**.

- **What it shows:** everything placed in the 3D walkthrough, using the same parametric models and palettes:
  - the active interior design (or *Off* for the base furniture);
  - the fixed kitchen, pantry and laundry joinery;
  - walls, doors (with swings) and windows from the active project version.
- **Views:**
  - **Shift+1:** plan.
  - **Shift+2 to Shift+5:** interior elevations of the selected room's North, East, South and West walls, looking at
    that wall from inside the room. They show the real door and window openings, sill heights, clear height and room width.
- **Tools:**
  - **V select:** shows properties (type, product, position, orientation, bounding box, footprint, materials).
  - **M measure:** 2 points, snapping to wall and room corners, openings and object edges. Hold Shift for orthogonal,
    Alt to turn snapping off.
  - **A area:** polygon; double-click, Enter or click the first point to close. Shows m² and perimeter.
  - **F fit**, **Esc clear**, wheel to zoom, drag to pan.
- **Options:** layers (design, joinery, pendants in plan, dimensions, grid, labels), rendered or line-drawing style,
  and elevation depth (whole room, or only items within 1.2 m of the wall).
- **Deep links:** `furniture_layout.html?pv=base&floor=upper&room=1.02&view=N&design=pines&select=amb_tub`.
  Add `&qa=1` to run the built-in self-test, which writes results to `#d2-qa`.
- **Room data:** room polygons come from `data/rooms.js`, which `tools/geometry/export_rooms.mjs` generates from the
  model survey. Regenerate it after any change to the base walls.

## Verification (run after every design change)

```sh
node tools/geometry/dump_geometry.mjs        # re-survey walls/windows/doors from the model data
node tools/verify/verify_interior.mjs        # static immutability + dynamic placement checks (needs Chrome)
tools/verify/shots.sh /tmp/shots             # review renders (BASELINE=1 adds design-off A/B shots)
```

`verify_interior.mjs` fails if any of the following is true:
- a protected model file differs from git HEAD;
- the legacy baseline was altered;
- geometry code differs from the legacy file;
- an item penetrates a wall, blocks a window, sits in a door swing, overlaps the stairs, stands
  over a floor void, or collides with fixed joinery.

The report is written to `grzybowa/scratch/verify_report.md`.
