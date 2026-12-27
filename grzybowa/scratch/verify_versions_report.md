# Project versions verification

Generated 2026-12-27T11:55:08.504Z

**0 errors**

## Errors
- none

## Architecture diffs vs base (every changed field)
- [alt_master] walls:FW_5 walls.42.specs: "120 × 3,770 mm (377 cm) • 139 cm North pier (Z=3170..4560) + 90×210 cm door (Z=4560..5460) + 148 cm South pier (Z=5460..6940)" → "120 × 3,770 mm (377 cm) • 277 cm North pier (Z=3170..5940) + 90×210 cm door (Z=5940..6840, opens into 1.02, hinge at Z=6840) + 10 cm South pier (Z=6840..6940) • VARIANT alt_master"
- [alt_master] walls:FW_5 walls.42.doors.0.start: 4560 → 5940
- [alt_master] walls:FW_5 walls.42.doors.0.end: 5460 → 6840
- [alt_master] walls:FW_5 walls.42.doors.0.swingDir: -1 → 1
- [alt_master] walls:FW_5 walls.42.doors.0.hingeStart: true → false
- [alt_master] walls:FW_5 walls.42.sides.0.outerLoop.1.1: 5460 → 6840
- [alt_master] walls:FW_5 walls.42.sides.0.outerLoop.2.1: 5460 → 6840
- [alt_master] walls:FW_5 walls.42.sides.0.outerLoop.3.1: 4560 → 5940
- [alt_master] walls:FW_5 walls.42.sides.0.outerLoop.4.1: 4560 → 5940
- [alt_master] walls:FW_5 walls.42.sides.1.outerLoop.1.1: 4560 → 5940
- [alt_master] walls:FW_5 walls.42.sides.1.outerLoop.2.1: 4560 → 5940
- [alt_master] walls:FW_5 walls.42.sides.1.outerLoop.3.1: 5460 → 6840
- [alt_master] walls:FW_5 walls.42.sides.1.outerLoop.4.1: 5460 → 6840
- [alt_master_bedW] walls:FW_5 walls.42.specs: "120 × 3,770 mm (377 cm) • 139 cm North pier (Z=3170..4560) + 90×210 cm door (Z=4560..5460) + 148 cm South pier (Z=5460..6940)" → "120 × 3,770 mm (377 cm) • 277 cm North pier (Z=3170..5940) + 90×210 cm door (Z=5940..6840, opens into 1.02, hinge at Z=6840) + 10 cm South pier (Z=6840..6940) • VARIANT alt_master"
- [alt_master_bedW] walls:FW_5 walls.42.doors.0.start: 4560 → 5940
- [alt_master_bedW] walls:FW_5 walls.42.doors.0.end: 5460 → 6840
- [alt_master_bedW] walls:FW_5 walls.42.doors.0.swingDir: -1 → 1
- [alt_master_bedW] walls:FW_5 walls.42.doors.0.hingeStart: true → false
- [alt_master_bedW] walls:FW_5 walls.42.sides.0.outerLoop.1.1: 5460 → 6840
- [alt_master_bedW] walls:FW_5 walls.42.sides.0.outerLoop.2.1: 5460 → 6840
- [alt_master_bedW] walls:FW_5 walls.42.sides.0.outerLoop.3.1: 4560 → 5940
- [alt_master_bedW] walls:FW_5 walls.42.sides.0.outerLoop.4.1: 4560 → 5940
- [alt_master_bedW] walls:FW_5 walls.42.sides.1.outerLoop.1.1: 4560 → 5940
- [alt_master_bedW] walls:FW_5 walls.42.sides.1.outerLoop.2.1: 4560 → 5940
- [alt_master_bedW] walls:FW_5 walls.42.sides.1.outerLoop.3.1: 5460 → 6840
- [alt_master_bedW] walls:FW_5 walls.42.sides.1.outerLoop.4.1: 5460 → 6840

## Passed checks
- walkthrough_3d_legacy.html: identical to the baseline walkthrough_3d.html
- east_facade.html: only the project-version loader lines were added
- facade_summary.html: only the project-version loader lines were added
- floor_plan.html: only the loader lines + documented patches (tools/page_patches/floor_plan.json)
- furniture_layout.html: only the loader lines + documented patches (tools/page_patches/furniture_layout.json)
- index.html: only the project-version loader lines were added
- north_facade.html: only the project-version loader lines were added
- objects_3d.html: only the project-version loader lines were added
- plumbing.html: only the project-version loader lines were added
- south_facade.html: only the project-version loader lines were added
- west_facade.html: only the project-version loader lines were added
- [base] architecture identical to base
- [alt_master] architecture changes limited to: walls:FW_5 (declared: walls:FW_5)
- [alt_master] D_FW5_1 on FW_5: 5940..6840 (900 mm), swingDir 1, hingeStart false
- [alt_master_bedW] architecture changes limited to: walls:FW_5 (declared: walls:FW_5)
- [alt_master_bedW] D_FW5_1 on FW_5: 5940..6840 (900 mm), swingDir 1, hingeStart false
