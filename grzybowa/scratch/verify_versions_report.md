# Project versions verification

Generated 2026-12-28T15:07:34.644Z

**3 errors**

## Errors
- fence_front.html: unexpected change vs baseline (removed 0 lines, unexpected additions: <!DOCTYPE html> | <html lang="en"> | )
- floor_plan.html: differs from the baseline beyond the documented project-version patches
- index.html: unexpected change vs baseline (removed 0 lines, unexpected additions: <!-- Front Fence Card --> | <a href="fence_front.html" class="room-card facade-card"> | <div>)

## Architecture diffs vs base (every changed field)
- [base] walls:FW_2a walls.38.specs: "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 68+90+68 cm in 1.03 Łazienka, 70+90+317 cm in 1.05 Pokój" → "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 126+90+10 cm in 1.03 Łazienka (door 10 cm from its East wall), 70+90+317 cm in 1.05 Pokój • ALL VERSIONS"
- [base] walls:FW_2a walls.38.doors.0.start: 13855 → 13275
- [base] walls:FW_2a walls.38.doors.0.end: 14755 → 14175
- [base] walls:FW_2a walls.38.doors.0.hingeStart: false → true
- [base] walls:FW_2a walls.38.sides.0.outerLoop.1.0: 13855 → 13275
- [base] walls:FW_2a walls.38.sides.0.outerLoop.2.0: 13855 → 13275
- [base] walls:FW_2a walls.38.sides.0.outerLoop.3.0: 14755 → 14175
- [base] walls:FW_2a walls.38.sides.0.outerLoop.4.0: 14755 → 14175
- [base] walls:FW_2a walls.38.sides.1.outerLoop.5.0: 14755 → 14175
- [base] walls:FW_2a walls.38.sides.1.outerLoop.6.0: 14755 → 14175
- [base] walls:FW_2a walls.38.sides.1.outerLoop.7.0: 13855 → 13275
- [base] walls:FW_2a walls.38.sides.1.outerLoop.8.0: 13855 → 13275
- [alt_master] walls:FW_2a walls.38.specs: "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 68+90+68 cm in 1.03 Łazienka, 70+90+317 cm in 1.05 Pokój" → "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 126+90+10 cm in 1.03 Łazienka (door 10 cm from its East wall), 70+90+317 cm in 1.05 Pokój • ALL VERSIONS"
- [alt_master] walls:FW_2a walls.38.doors.0.start: 13855 → 13275
- [alt_master] walls:FW_2a walls.38.doors.0.end: 14755 → 14175
- [alt_master] walls:FW_2a walls.38.doors.0.hingeStart: false → true
- [alt_master] walls:FW_2a walls.38.sides.0.outerLoop.1.0: 13855 → 13275
- [alt_master] walls:FW_2a walls.38.sides.0.outerLoop.2.0: 13855 → 13275
- [alt_master] walls:FW_2a walls.38.sides.0.outerLoop.3.0: 14755 → 14175
- [alt_master] walls:FW_2a walls.38.sides.0.outerLoop.4.0: 14755 → 14175
- [alt_master] walls:FW_2a walls.38.sides.1.outerLoop.5.0: 14755 → 14175
- [alt_master] walls:FW_2a walls.38.sides.1.outerLoop.6.0: 14755 → 14175
- [alt_master] walls:FW_2a walls.38.sides.1.outerLoop.7.0: 13855 → 13275
- [alt_master] walls:FW_2a walls.38.sides.1.outerLoop.8.0: 13855 → 13275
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
- [alt_master_bedW] walls:FW_2a walls.38.specs: "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 68+90+68 cm in 1.03 Łazienka, 70+90+317 cm in 1.05 Pokój" → "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 126+90+10 cm in 1.03 Łazienka (door 10 cm from its East wall), 70+90+317 cm in 1.05 Pokój • ALL VERSIONS"
- [alt_master_bedW] walls:FW_2a walls.38.doors.0.start: 13855 → 13275
- [alt_master_bedW] walls:FW_2a walls.38.doors.0.end: 14755 → 14175
- [alt_master_bedW] walls:FW_2a walls.38.doors.0.hingeStart: false → true
- [alt_master_bedW] walls:FW_2a walls.38.sides.0.outerLoop.1.0: 13855 → 13275
- [alt_master_bedW] walls:FW_2a walls.38.sides.0.outerLoop.2.0: 13855 → 13275
- [alt_master_bedW] walls:FW_2a walls.38.sides.0.outerLoop.3.0: 14755 → 14175
- [alt_master_bedW] walls:FW_2a walls.38.sides.0.outerLoop.4.0: 14755 → 14175
- [alt_master_bedW] walls:FW_2a walls.38.sides.1.outerLoop.5.0: 14755 → 14175
- [alt_master_bedW] walls:FW_2a walls.38.sides.1.outerLoop.6.0: 14755 → 14175
- [alt_master_bedW] walls:FW_2a walls.38.sides.1.outerLoop.7.0: 13855 → 13275
- [alt_master_bedW] walls:FW_2a walls.38.sides.1.outerLoop.8.0: 13855 → 13275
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
- [bath103_wc_shower] walls:FW_2a walls.38.specs: "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 68+90+68 cm in 1.03 Łazienka, 70+90+317 cm in 1.05 Pokój" → "9,750 × 180 mm (18 cm structural wall) • Continuous from UW_WEST (20,325) to East end of 1.02 Łazienka (10,575); 126+90+10 cm in 1.03 Łazienka (door 10 cm from its East wall), 70+90+317 cm in 1.05 Pokój • ALL VERSIONS"
- [bath103_wc_shower] walls:FW_2a walls.38.doors.0.start: 13855 → 13275
- [bath103_wc_shower] walls:FW_2a walls.38.doors.0.end: 14755 → 14175
- [bath103_wc_shower] walls:FW_2a walls.38.doors.0.hingeStart: false → true
- [bath103_wc_shower] walls:FW_2a walls.38.sides.0.outerLoop.1.0: 13855 → 13275
- [bath103_wc_shower] walls:FW_2a walls.38.sides.0.outerLoop.2.0: 13855 → 13275
- [bath103_wc_shower] walls:FW_2a walls.38.sides.0.outerLoop.3.0: 14755 → 14175
- [bath103_wc_shower] walls:FW_2a walls.38.sides.0.outerLoop.4.0: 14755 → 14175
- [bath103_wc_shower] walls:FW_2a walls.38.sides.1.outerLoop.5.0: 14755 → 14175
- [bath103_wc_shower] walls:FW_2a walls.38.sides.1.outerLoop.6.0: 14755 → 14175
- [bath103_wc_shower] walls:FW_2a walls.38.sides.1.outerLoop.7.0: 13855 → 13275
- [bath103_wc_shower] walls:FW_2a walls.38.sides.1.outerLoop.8.0: 13855 → 13275

## Passed checks
- walkthrough_3d_legacy.html: identical to the baseline walkthrough_3d.html
- east_facade.html: only the project-version loader lines were added
- facade_summary.html: only the project-version loader lines were added
- furniture_layout.html: only the loader lines + documented patches (tools/page_patches/furniture_layout.json)
- north_facade.html: only the project-version loader lines were added
- objects_3d.html: only the project-version loader lines were added
- plumbing.html: only the project-version loader lines were added
- south_facade.html: only the project-version loader lines were added
- west_facade.html: only the project-version loader lines were added
- [base] architecture changes limited to: walls:FW_2a (declared: walls:FW_2a)
- [base] D_FW4_1 on FW_2a: 13275..14175 (900 mm), swingDir -1, hingeStart true
- [alt_master] architecture changes limited to: walls:FW_2a, walls:FW_5 (declared: walls:FW_2a, walls:FW_5)
- [alt_master] D_FW4_1 on FW_2a: 13275..14175 (900 mm), swingDir -1, hingeStart true
- [alt_master] D_FW5_1 on FW_5: 5940..6840 (900 mm), swingDir 1, hingeStart false
- [alt_master_bedW] architecture changes limited to: walls:FW_2a, walls:FW_5 (declared: walls:FW_2a, walls:FW_5)
- [alt_master_bedW] D_FW4_1 on FW_2a: 13275..14175 (900 mm), swingDir -1, hingeStart true
- [alt_master_bedW] D_FW5_1 on FW_5: 5940..6840 (900 mm), swingDir 1, hingeStart false
- [bath103_wc_shower] architecture changes limited to: walls:FW_2a (declared: walls:FW_2a)
- [bath103_wc_shower] D_FW4_1 on FW_2a: 13275..14175 (900 mm), swingDir -1, hingeStart true
