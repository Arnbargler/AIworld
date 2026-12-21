# Building furniture

Import `furniture` from `client/assets/buildings/furniture.js`. Each factory accepts an `options` object and returns a building module for `assembleModules()` or `assembly.add()`. The renderer bakes authored furniture into the building's existing opaque instance batch. Generated residential beds use separate shared instanced batches by model and finish.

## Interaction metadata

Every catalogue module exposes supported action slots, contact anchors, facing and candidate approach points. Existing placements inherit them through assembly. See [Interaction metadata](INTERACTIONS.md) for IDs, floor placement, authoring and the world query API. Doors, switches, sitting/standing, sleep/lie-down/get-up, work, exercise, curtains and refrigerator actions execute through the shared session. Other declared actions may be cosmetic or await an executor; see [NPC behaviours](BEHAVIOURS.md). The three standalone bench modules provide independent slots based on installed seat length: three at 2.1 m or longer, two at 1.4–2.09 m, one below 1.4 m. Backless benches use depth as their seat length. A dining booth provides two per side (four total). A dining chair has one independently reservable seat; round tables have standing contact approaches at all four diagonals for service rounds.

## Catalogue

All factories accept `width`, `height` and `depth` in metres along local X, Y and Z. The table gives the default dimensions. These are nominal sizes, with clearance and overhangs derived from the original model. For example, the counter options size the body in X and Z, and the worktop adds 0.10 m in width and 0.12 m in depth. A chair's depth sizes its seat. Finish options accept a [named building finish](../client/assets/buildings/finishes.js) or a hex colour integer such as `0x28466b`.

| Module | Default width × height × depth (m) | Finish options and defaults |
| --- | --- | --- |
| `desk` | 1.17 × 0.81 × 0.52 | `finish` cedar, `frame` steel |
| `pedestalDesk` | 1.77 × 0.791 × 0.85 | `finish` oak, `frame` dark-concrete |
| `chair` | 0.42 × 0.78 × 0.42 | `finish` blue-siding |
| `officeChair` | 0.48 × 0.93 × 0.48 | `finish` `0x28466b` |
| `bench` | 2.45 × 0.97 × 0.60 | `finish` blue-siding, `frame` steel |
| `pew` | 2.45 × 1.02 × 0.66 | `finish` oak, `frame` cedar |
| `waitingBench` | 2.40 × 0.92 × 0.60 | `finish` `0x28466b`, `frame` steel |
| `backlessBench` | 0.80 × 0.535 × 2.15 | `finish` zinc, `frame` dark-concrete |
| `bed` | 1.12 × 1.00 × 2.22 | `finish` blue-siding (cover), `frame` steel, `base` zinc, `mattress` ivory, `pillow` plaster |
| `examBed` | 1.12 × 0.85 × 2.05 | Same options and finishes as `bed` |
| `domesticBed1` | 1.05 × 1.10 × 2.10 | Traditional wooden frame; `finish` `0x91b5d7`, `frame` oak, `base` oak, `mattress` ivory, `pillow` plaster |
| `domesticBed2` | 1.05 × 0.98 × 2.10 | Upholstered platform; `finish` `0x8eaa93`, `frame` `0x93908c`, `base` `0xe1d8bf`, `mattress` ivory, `pillow` plaster |
| `domesticBed3` | 1.05 × 1.12 × 2.10 | Metal frame; `finish` `0x903b49`, `frame` and `base` `0x343638`, `mattress` ivory, `pillow` plaster |
| `domesticBed4` | 1.05 × 1.02 × 2.10 | Divan with decorative drawers; `finish` `0x4e628a`, `frame` `0xf6f3eb`, `base` `0xe6e0d5`, `mattress` ivory, `pillow` plaster |
| `domesticDoubleBed1` | 1.65 × 1.10 × 2.10 | Traditional timber frame; `finish` `0x91b5d7`, `frame` oak, `base` oak, `mattress` ivory, `pillow` plaster |
| `domesticDoubleBed2` | 1.65 × 0.95 × 2.10 | Modern platform; `finish` `0x8eaa93`, `frame` cedar, `base` slate-metal, `mattress` ivory, `pillow` plaster |
| `domesticDoubleBed3` | 1.65 × 1.18 × 2.10 | Padded divan; `finish` `0x4e628a`, `frame` `0x776e7a`, `base` `0xc4b9b0`, `mattress` ivory, `pillow` plaster |
| `medicalCart` | 0.74 × 1.51 × 0.66 | `finish` zinc, `top` blue-siding, `drawers` ivory, `frame` steel, `screen` `0x61b6aa` |
| `diningBooth` | 2.59 × 1.05 × 1.45 | `finish` red-siding (seats), `frame` steel, `top` ivory |
| `roundTable` | 1.35 × 0.81 × 1.35 | `finish` oak, `frame` steel, `detail` brass-colour |
| `diningChair` | 0.55 × 0.95 × 0.56 | `finish` green upholstery, `frame` cedar, `detail` brass-colour |
| `serviceCounter` | 3.00 × 1.11 × 0.85 | `finish` red-siding, `top` slate-metal, `trim` zinc |
| `receptionCounter` | 4.50 × 1.11 × 0.85 | `finish` sage-siding, `top` slate-metal, `trim` zinc |
| `refrigerator` | 1.66 × 2.35 × 0.98 | `finish` zinc, `trim` steel |

Mounted fittings also accept `baseY`, the height of their base above the module's origin. It defaults to 0. They use the supporting furniture or wall for walking collision. Their mesh parts contribute to flight collision through the building kit.

| Mounted module | Default width × height × depth (m) | Finish options and defaults |
| --- | --- | --- |
| `computerTerminal` | 0.54 × 0.49 × 0.395 | `frame` steel, `screen` `0x547d8e`, `keyboard` zinc |
| `cashRegister` | 0.42 × 0.37 × 0.435 | `finish` steel, `display` slate-metal |
| `rangeHood` | 4.60 × 0.92 × 1.03 | `finish` zinc |
| `cooktop` | 0.53 × 0.035 × 0.52 | `finish` steel |
| `chalkboard` | 3.75 × 1.17 × 0.285 | `frame` cedar, `finish` `0x32604e` |
| `windowCounter` | 2.42 × 0.13 × 1.03 | `finish` steel |

## Domestic beds

Domestic Bed 1–4 are interchangeable single beds with the same centered 1.05 × 2.10 m walking footprint and the headboard at local −Z. Their default models use 120, 108, 180 and 120 triangles respectively. The divan's two drawer fronts face local +X and are decorative only. The original hospital `bed` and `examBed` are unchanged. Domestic Double Bed 1–3 share a 1.65 × 2.10 m footprint, with two pillows and two distinct lying slots. The three meshes use 132, 84 and 156 triangles. Both single and double beds are available as reusable modules.

For example, to place a traditional bed against a bedroom wall with a green cover:

```js
{name:'domesticBed1', x:-2, z:-3, turn:1, options:{finish:0x8eaa93}}
```

All seven accept the same dimension and finish option names. The styles within each size can be exchanged without moving the bed.

Generated small houses contain two sleeping places (one double or two singles), medium houses contain three, and apartment units contain one to three. Matching pairs of singles use the same seeded style with independently randomized covers. `residential-beds.js` defines room-local locations, floor elevations, common walking footprints and stable placement IDs using the shared design specifications for newer buildings. Each generated site carries a `beds` array of seeded model IDs and cover finishes; matching render batches, walking collision and interaction slots use the same layout. Inspect a site's beds with `homeBeds(site)` or query the installed sleeping slots through `siteInteractions(site)`. Bed slots have explicit collision-checked foot exits. Player sleep/lie-down/get-up actions work with a shared static lying pose; NPC schedules use the resident’s assigned bed slot and any authored stair flight.

## Furniture showroom

The Furniture Store (`furnitureStores` in generation settings) displays one example of each current factory. Its placement list and categories live in `client/assets/buildings/furniture-store.js`; `showroomDisplays` exposes stable catalogue IDs, readable names, categories and positions for labels or later shopping logic. When adding a furniture factory, assign it a spare showroom bay and category. Floor-standing exhibits use the original collision bounds; mounted fixtures use a display stand or wall. Use adjacent bays for oversized items. Stock is not consumed and no purchase or carry mechanics exist yet.

## Placement

Place furniture by its local X/Z pivot. Floor furniture starts at Y = 0 in its storey. Desk and seat pivots are centred on their body. Chair backs are on +Z, the `bench` back is on −Z, the `waitingBench` back is on +Z, and the bed headboard is on −Z. A booth has benches on either side of its table along X. Use `turn` values 0–3 for quarter turns. One turn maps local +Z to +X. Walking bounds travel with the parts, including the separate seat and table footprints of a booth.

For a layout in `client/assets/buildings/`, combine furniture, structural components and a compiled shell in the same assembly.

```js
import { components } from './components.js'
import { furniture } from './furniture.js'
import { assembleModules, compilePlan } from './kit.js'

const reception = assembleModules([
  {name:'receptionCounter', options:{width:3.45, finish:'slate-metal'}},
  {name:'computerTerminal', x:-.8, options:{baseY:1.11}}
], furniture)

const furnishedBuilding = assembleModules([
  {name:'shell'},
  {name:'reception', x:-5.9, z:-.15, turn:2},
  {name:'waitingBench', x:-8.35, z:2.9, turn:3, options:{finish:'sage-siding'}}
], {...components, ...furniture, shell:compilePlan(plan), reception})
```

Assemble furniture for an upper floor with that floor's shell and keep its walking bounds in the corresponding storey. See [the hospital](../client/assets/buildings/hospital.js) for the floor elevation and collision setup.
