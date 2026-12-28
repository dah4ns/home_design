# Interior design verification report

Generated 2026-12-28T22:13:54.061Z — base `eae3fad` — project version `bath103_wc_shower`

**0 errors, 8 warnings** — 466 item placements checked.

## Errors
- none

## Warnings
- [pines] hal_pendant (pendant) centre (13348, 10145) is not inside any surveyed room
- [pines] ves_bench (bench) overlaps ves_plant (plant)
- [pines] bal_lounge (outdoorLounge) overlaps bal_grass2 (plant)
- [mag] mag_sofa (sofa) overlaps mag_bench (ottoman)
- [mag] mag_sofa (sofa) overlaps mag_coffee (coffeeTable)
- [mag] bal_lounge (outdoorLounge) overlaps bal_grass2 (plant)
- [smoked] ves_bench (bench) overlaps ves_plant (plant)
- [smoked] bal_lounge (outdoorLounge) overlaps bal_grass2 (plant)

## Passed checks
- unchanged vs eae3fad: data/walls.js
- unchanged vs eae3fad: data/windows.js
- unchanged vs eae3fad: data/stairs.js
- unchanged vs eae3fad: data/furniture.js
- unchanged vs eae3fad: data/room_furniture.js
- unchanged vs eae3fad: data/pipes.js
- unchanged vs eae3fad: data/sockets.js
- unchanged vs eae3fad: js/wall-service.js
- unchanged vs eae3fad: js/window-component.js
- unchanged vs eae3fad: js/window-store.js
- unchanged vs eae3fad: js/stair-component.js
- unchanged vs eae3fad: js/coordinate-service.js
- unchanged vs eae3fad: js/room-furniture-store.js
- unchanged vs eae3fad: js/persistence.js
- walkthrough_3d_legacy.html == eae3fad:walkthrough_3d.html
- geometry code identical: buildSceneMeshes()
- geometry code identical: createBuilder()
- geometry code identical: pushVertex()
- geometry code identical: computeTriNormal()
- geometry code identical: addTriangle3D()
- geometry code identical: addQuad3D()
- geometry code identical: addBoxZUp()
- geometry code identical: addOpenVerticalBoxZUp()
- geometry code identical: signedArea2D()
- geometry code identical: ptInTri2D()
- geometry code identical: earClip2D()
- geometry code identical: pointInPolygon2D()
- geometry code identical: addWallFace3D()
- geometry code identical: addEarthlineLamellasOnFace3D()
- geometry code identical: addWallReveals3D()
- geometry code identical: computeContinuousStairZ()
- geometry code identical: computeCameraEyeZ()
- geometry code identical: computeTargetFloorZ()
