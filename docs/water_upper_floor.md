# Water and sewage pipes: upper bathrooms (1.02 and 1.03)

Cold, hot, circulation and sewage for project versions `base` and `alt_master_bedW`. Both have the same bathrooms, so one design serves both.
It does **not** fit `bath103_wc_mid`: the 1.03 WC stands elsewhere there.

![Plan](water_upper_floor.svg)

Pipe data: `defaultPipes` in `data/pipes.js`. Finished floor is z 3,330, screed top 3,310, insulation 3,160–3,240.

## Fixed positions (never move)

| | x | y |
|---|---|---|
| Water riser: hot / circulation / cold | 12,154 | 4,283 / 4,373 / 4,463 |
| Sewage drop A, Ø110, in the 1.02 pre-wall | 12,958 | 3,267 |
| Sewage drop B, Ø110, in the floor of 1.03 | 13,996 | 4,344 |

Below drop B, a straight Ø110 stack runs down through 0.03 Kotłownia to a Ø110 drop through the ground-floor slab, at the same x and y (z 2,840 to −520; the slab is −220 to −420). A cleanout near the bottom of the stack is recommended (not drawn). Drop A has no stack yet.

The drop positions were measured from a planner screenshot (about ±3 mm). When the planner loads this design, it uses the drops exactly as drawn there.

## Sewage

All runs fall 2 %. Small drains join the Ø110 pipe through 45° branches.

| Drain | Pipe | To drop | Length | Top of pipe below screed top |
|---|---|---|---|---|
| 1.02 WC | Ø110 | A | 1.7 m | 5 mm |
| 1.02 shower | Ø50 | A | 3.0 m | 9 mm |
| 1.02 basin | Ø50 | A | 3.3 m | 3 mm |
| 1.02 bath | Ø50 | A | 1.5 m | 40 mm |
| 1.03 bath | Ø50 | A | 1.1 m | 47 mm |
| 1.03 WC | Ø110 | B | 1.7 m | 5 mm |
| 1.03 shower | Ø50 | B | 2.5 m | 19 mm |
| 1.03 basin | Ø50 | B | 1.8 m | 33 mm |

- Ø110 rests on the concrete at each drop, the lowest it can go. The table shows the highest point of each run, at the fixture.
- The 1.03 bath goes to drop A because that is the natural flow direction; reaching drop B would need a turn against the flow.
- Fittings: two 110/50 branches and one double 110/50/50 branch on A, two 110/50 branches on B, all 45°.

## Water

- **East from the riser:** 1.02 bath mixer (floor box) and the single basin in the middle of the vanity (hot at y 4,950, cold at 5,050, on both sides of its drain).
- **South, then west between the 1.02 WC and shower:** 1.02 WC and shower, then all of 1.03. Water passes the wall between the bathrooms (FW_3) only once.
- **1.03 bath mixer:** pipes go up on the 1.03 side of FW_3, right behind the bath, in a chase about 11 mm deep under the tiles.
- Water no longer runs straight west: the Ø110 pipe from the 1.02 WC to drop A blocks that way, and a Ø110 pipe cannot be crossed inside the floor.
- Water passes **under** the Ø50 drains. Between water pipes there are 6 crossings, all inside the insulation.
- **Circulation:** one loop of 12.7 m, starting at the 1.03 basin. No balancing valve is needed.
- Pipes go up a wall only at the tap. Exception: at the showers they rise beside the tray and run the last 0.6–0.9 m in the wall, because the drain channel lies along the mixer wall.

| Part | Pipe | Lagging |
|---|---|---|
| Riser | as drawn by the owner (project files assume Ø20) | as drawn |
| South mains to the 1.02 shower (hot) and to 1.03 (cold) | Ø25 | hot 9 mm, cold 6 mm |
| Hot main to 1.03, cold east main, cold to 1.03 WC & shower | Ø20 | hot 9 mm, cold 6 mm |
| Everything else | Ø16 | 6–9 mm |

Water: 27 m in the floor, 11 m straight up to taps, 4 m along walls. Sewage: 13 m in the floor.

**Suggestion, not applied:** Ø25 for the hot and cold risers. Estimated peak flow (PN-92/B-01706 formula) is 0.46 l/s hot and 0.54 l/s cold:
2.3 / 2.7 m/s in Ø20 (noisy when several taps run) against 1.5 / 1.8 m/s in Ø25.

Wait for hot water while circulation runs: 1.03 basin none, baths and 1.02 shower under 2 s, 1.03 shower about 3 s, 1.02 basin about 5 s.

## Needed on site

1. **Vent the drops (not drawn).** Without air, a flushing WC can suck the traps dry. Extend drop A to the roof inside the 1.02 pre-wall, and give drop B a vent or an air-admittance valve. This goes above the floor, so it needs the owner's approval.
2. **Thin screed over some drains.** Lay reinforcing mesh over the Ø110 pipes and over the 1.02 basin and shower drains, and keep underfloor-heating pipes off them.
3. **Extra-flat shower drains** in both showers. The outlet centre is only 54 mm (1.02) and 64 mm (1.03) below the finished floor.
4. The basin drains need a shallow chase, about 15 mm deep, in FW_5 and FW_1. FW_5 is behind the bed in `alt_master_bedW`: wrap the pipe against noise.
5. About 11 water-pipe joints end up under the screed. Use fittings approved for screed, pressure-test water, leak-test sewage and photograph everything before pouring.
6. Main water stops and a circulation check valve on the riser in 0.03 (not drawn). One bathroom cannot be shut off separately.
7. **1.03 WC:** keep the 170 mm between the cistern frame and the shower free for the water pipes.

Towel ladders are not connected: they belong on heating or electricity, not on drinking water.
A licensed installer should confirm sizes, slopes and fittings against current standards.

Check after any change: `node tools/verify/verify_pipes.mjs`. It fails if a fixed position moves, a drain does not fall 2 % to a drop, a pipe rises above the screed, or pipes clash or are not connected.
