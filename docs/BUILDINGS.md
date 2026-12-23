# Modular buildings

Medium House 2 is a 16 × 12 m bungalow with a 3.25 m ceiling and 1.6 m openings. The front faces local +Z. An open living and kitchen area connects the entry to two rear bedrooms and a central bathroom. Generated homes have one double bed and one single bed in the two bedrooms, using the shared residential furniture layout.

## Adding a building type

Use [House2](../client/assets/buildings/house2.js) for a compact home with an offset entrance, [Medium House 1](../client/assets/buildings/medium-house1.js) for stairs and upper rooms, [School](../client/assets/buildings/school.js) for an interior with solid fixtures, or [Burger World](../client/assets/buildings/burger-world.js) for an exterior sign and apron. Apartments 1 and Prison have specialized runtime logic.

1. **Author the plan and modules.** Add a module under `client/assets/buildings/` and export the plan, assembled model and front-door parts. Use `compilePlan`, `assembleModules`, `doorParts` and the existing component factories. Use the [furniture catalogue](FURNITURE.md) for desks, seating and other fittings. Reuse the same assembly for rendered geometry and collision. Use `floorY` on upper doors and share the stair elevations between the mesh and the walking logic.
2. **Register the design and its site dimensions.** Add the model, plan and door parts to `low-rise-designs.js` and the placement metadata to `low-rise-sites.js` under the same type. Medium House 1 uses type `mediumHouse1`, list key `mediumHouses1` and render batch label `medium-house-1`. Medium House 2 keeps the bungalow model and its existing world list `bungalows`. `halfWidth`, `front` and `back` give the village planner conservative bounds for the exterior. `entryX` and optional `doorZ` give the actual front-door centre for paths. `footprint` is `[halfWidth, frontDepth, backDepth]` for site lookup and rural path routing. Use `houseSites` for compact designs only if their foundations fit the compact rural pads.
3. **Wire it into Generate and world placement.** Add a model count key to `buildingCountKeys` and its limits and display name to `controls` in `client/settings.js`. Add that key to the relevant `buildingCategories` entry. Generate displays Urban and Rural counts and a Per city checkbox for each category. The server uses the seed to draw a design from the category for each lot. Add the array to `buildingLots` in `lots.js` and use its compact or larger Rural branch. `villages.js` reads `lowRiseSites` for Urban placement. Carry the array through `world.js` for scenery, parked cars and dirt paths, and add it to the model lists used by `generationMenu.enter` in `client/generation.js`. Change the category preset in that file if requested.
4. **Connect rendering, collision and door state.** Include the list in the building-scene check in `client/render.js`. `client/assets/buildings/render.js` reads both low-rise registries and creates instance batches for the shell, glazing and working doors. Include the list in the spatial index in `client/buildings.js` and give `doorId` a unique type prefix. Check that the site lookup radius covers the entrance and exterior fixtures. Include the list in the `openDoors` snapshot gate in `session.js`. Keep `site.id` stable within its type and equal to its position in that type's array, which also indexes its render instance. Keep the door opening order stable across placements. For multistorey designs, use the `storeys` interface in Medium house 1 and check the upper-floor movement rule in `client/movement.js`.
5. **Set any population capacity.** Add the type and its world list to `population.js` if it provides homes or jobs. Choose a residence capacity or define the named roles and their slot counts. For individual units, give each unit its own stable residence ID. Add coverage in `test/population.test.js` when the new type contributes assignments.

### Classic bus stop — transport

The selected green steel-and-glass flat-roof shelter reserves a **6.5 ×
4.5 m** paved lot. Two reusable 2.45 m cedar benches provide three individual
seats apiece. Eight marked-by-data standing slots occupy the open forecourt
with a central access aisle; the sign pole and glazed panels have physical
collision. The entrance faces local +Z, with a fixed 0.8 m urban setback and
the normal automatic pedestrian frontage path. Each placed stop records a
world-space `boarding` pose in the adjacent sidewalk, facing the street.
The editor validates a road-facing access within 2 m of the sidewalk.

Generate offers 0–100 Bus Stops, optionally per city; the existing presets
remain unchanged (zero stops). Rural is disabled because the rural links
are pedestrian dirt paths, not traffic roads. The Transport catalogue
section has an actual-model thumbnail. Six seat approaches and eight
standing approaches reuse existing collision-tested outdoor routing. The
open shelter is not a park leisure destination, residence, job site or
indoor occupancy region. For pedestrian-triggered junction closures only,
Sims within the paved bus stop lot count as sheltered; the adjacent sidewalk,
boarding point and roadway remain ordinary outdoor space. Glazing has no curtains or night-window glow;
the static exterior geometry uses the existing instanced building batches.
No bus routes, vehicle service, scheduled waiting, fares or additional
simulation loop yet. See `test/bus-stop.test.js` for generation, manual
placement, model registration and route accessibility.

### Residential driveways

All small and medium houses use `withHomeDriveway` and `addHomeDriveway`
in [home-driveways.js](../client/assets/buildings/home-driveways.js).
`homeParking` is one local 2.8 × 4.6 m bay, with a separate entrance path.
The lot's `front` includes the pad; `baseFront`, `doorZ` and `footprint`
retain the original shell/front approach data. The existing asphalt
frontage connector joins the pad to the sidewalk. For procedural houses
it is 0.5–0.75 m long, with up to 0.25 m of additional fitting clearance;
large lawn setbacks and deep curve fallbacks are not applied. The manual
editor snaps at 0.5 m and validates and displays both approaches. Rural generation grades the
whole pad before scattering scenery. No apartments, vehicle ownership
or parking behavior are changed.

### Office Buildings — Office Building 1

The first office is the selected horizontal ribbon-window design. The 14.4 ×
12 m tower has one lobby and six repeated 3.25 m office floors (about 23 m
tall), with two rows of three cubicles on each upper floor, an uninterrupted
switchback stair core, receptionist counter, security desk and lobby benches.
Eight full-size 2.6 × 5.1 m marked parking bays flank one side driveway; the
lot bounds are 32 m wide and include the tower offset. Urban lots have a
one-metre sidewalk gap and priority within the per-city reservation group
to retain enough frontage for both the entrance and driveway. No new elevator or
vehicle-parking simulation. The selection uses a real glass sliding door.

Reusable `steelGlassPanel`, `solidSteelPanel` and `steelBeam` in
[steel-panels.js](../client/assets/buildings/steel-panels.js) keep the glazing
separate from the opaque steel frame, with collision on the whole panel.
No curtain masks are allocated for commercial curtain walls. The original
~6.5 cm mullions and pale metal slab bands frame large, tinted panes.
[office-building1.js](../client/assets/buildings/office-building1.js) also
exports a reusable `officeCubicle` assembled from the existing desk, terminal
and chair, with partitions and a clear chair approach. `office-specs.js`
defines the dimensions, side parking and role count for reuse.

The storey geometry and six stair routes share the same tread sampling;
`workplaceRoute` consumes authored design stair routes. Separate bounds
exclude the parking lot from the actual interior, occupancy region and floor
heights. All 36 Office worker seats, the Receptionist counter and the
Security guard seat expose unique computer-work stations through the existing
reservation mechanism. The same day's staff work staggered ordinary daytime
hours, with lunch and home routines. No extra overnight shift is generated.
Occupancy drives the master lighting circuit and closing as in other ordinary
workplaces. The new Office Buildings category supports 0–20 urban and 0–20
rural, with per-city placement and facility dispersion; the preset requests
two per city; since the two new designs were added, actual jobs depend on the mixture. Older explicit configurations default to zero offices.

### Office Buildings 2 and 3 — enclosed towers with virtual elevators

The selected concept #1 is Office Building 2: cream Art Deco pilasters,
recessed punched windows and a stepped crown. Concept #4 is Office Building 3:
charcoal opaque cladding with silver slab-edge bands and a restrained roof.
Both use `office-enclosed.js`, the existing 14.4 × 12 m offset tower footprint
and eight side parking bays. Nine 3.25 m storeys include the ground lobby and
eight identical office floors (five cubicles per floor). Each offers 40 Office
worker seats, one Receptionist and one Security guard (42 jobs). The real
glazing area is about 166 m² per tower versus 909 m² for Office Building 1
(~82% less); opaque wall parts participate in the standard lighting and
NPC/interior visibility occlusion index. No new render pass or LOD policy.
Neither visual appearance nor actual FPS has been measured in a LAN browser yet.

A static enclosed cabin is authored at every floor. The reusable controller
`elevators.js` runs one logical car per site: only the matching landing slider
can open, boarding uses real collision-checked walking, and a door cannot
close while someone obstructs the threshold. Passengers transfer together
after the travel delay (2.5 m/s plus closing/opening pauses), with every door
closed. Six NPC standing places in the cabin, three seconds of open-door
dwell and successive queued stops. The logical queue retains arrival order,
but waiting residents use 24 authored, roughly one-metre-spaced positions in
the cleared public floor area. Restlessness and a seeded draw determine
whether they stand facing roughly toward the elevator or occasionally stroll
to another free position along a validated row or column. During a long
queue, overflow is spread among least-occupied positions; it is not a hard
crowd exclusion system. On boarding, a resident retraces the relevant
waiting leg and follows the clear two-corner approach back to the cabin.
No additional pathfinding requests. Stair labels have been removed and the
stairwell ceiling bulbs replaced by shallow, rear-wall-mounted sconces on
both enclosed designs, including every floor. Human players may ride along; human capacity is
not a strict enforced maximum. Left-click to call; inside the cabin press 1–9.
The worker planner marks two landing waypoints as an explicit reversible
elevator edge; `walkRoute` waits for the controller instead of treating it as
a walk segment. All eight authored emergency stair flights retain the
same geometry, elevations and collision validation; `workplaceRoute` also
supports a `stairsOnly` option. No moving cars or shaft physics, no floor
selection menu beyond the keyboard hint, no emergency power/dispatch logic.
Commands during an active boarding/ride/exit are refused until the safe
landing; waiting calls may be cancelled. The existing Follow trip worker
can use an elevator route, but coordinated following/leader boarding is
not specifically implemented. Test every floor, both directions and shared
human/NPC travel with `node --test test/elevators.test.js`.

The original Office Building 1 remains unchanged. All three belong to the
existing Office Buildings category; the balanced picker cycles through a
seeded starting design so three successful placements include each model.
No change to the default count or 20-lot limits.

### Recreation and Deco Fitness

`gym.js` assembles a 16 × 12 m Art Deco gym from a compiled shell, ribbon
windows, stepped parapet and a tiled entrance. It contains twelve
exercise stations (three treadmills, three bicycles, two benches, two squat
racks and two mats), a changing area, lockers, a bench and a dumbbell rack.
The separate `exercise-equipment.js` catalogue is reusable in other
recreation designs without changing the furniture store inventory.
Each machine supplies an `exercise` activation, a contact anchor, facing,
collision footprint and floor approaches. Three Trainers circulate through the gym
and one Custodian cleans its walkable aisles (v101). No employee claims a
public exercise station.
The Recreation category mixes gym and Pocket Park using the seeded
balanced model picker, accepting 0–50 urban/rural lots.

### St. Michael's Church (v107)

A 15 × 18 m stone chapel with a burgundy roof, raised bell tower, cross,
faceted arch surrounds and colored glazing. Two banks of three 2.5 × 4.8 m parking
bays flank the 2.8 m entrance path. The lot is 18.4 × 24.2 m, down
from 28.4 × 26.4 m, with unchanged chapel dimensions. The authored urban frontage gap is one metre
from the outside edge of the bays to the sidewalk, independent of density.
The sacristy and altar leave central and side
aisles clear. Ten reusable oak pews provide three separate forward-facing
seat approaches each. Two Priests, two Altar servers and one sweeping
Custodian have separate job slots. Generate has its own Churches category,
with 0–50 urban/rural lots, optional per-city counts, normal dispersion
and a legacy API fallback of zero; Generate Defaults requests 8 Urban per city and 3 Rural. Stained glass has no curtain activators.

### Heritage Fire Hall

Selected concept 1: single-storey red brick, limestone pilasters/arched
apparatus entrance, dark red sectional leaf, and a much taller clock tower
with four clock faces, louvres and pyramidal roof. The shell is 13.6 × 13 m,
tower 16.7 m high; the shared site envelope is 14.6 × 17.75 m with a 5 m
driveway and separate pedestrian approach. The bay contains one stationary
low-poly fire engine; it is part of the static collision/render model,
not a registered vehicle. The crew room has a desk/terminal, table, bench,
galley and two rest beds that do not count as permanent housing.
The shared roll-up door mechanism compresses the open leaf into the header
without moving it sideways or above the roof. Door 0 is the pedestrian
entry; door 1 is the 4.4 × 3.95 m bay, with collision, interaction reach,
multiplayer state, aircraft clearance and analytical light blocker matching
both poses. The hall uses continuous safety-facility lighting (like police);
existing room and façade emitters remain in the world light grid. Two
Firefighter posts and one computer Dispatcher post are covered by shared
day/night teams with the existing handover mechanism, six employment slots.
No emergency dispatch/vehicle movement or clock-hand animation. Generate
has independent 0–5 Urban/Rural Fire Stations counts; Generate Defaults requests three Urban per city and zero Rural. The legacy API fallback remains zero.

### Outdoor public parks

`parks.js` demonstrates a doorless outdoor design. Register its real
footprint and frontage, mark the plan `outdoor:true` and author its paved
rectangles once for both geometry and navigation. Leave panes and doors
empty; the renderer skips glazing, and the chase camera has no indoor
ceiling constraint. Reserve adequate level rural pads, prevent scenery
and parked cars overlapping the park, and test every bench approach.
No residential capacity is required. Each Pocket Park has one Janitor (v101). See BEHAVIOURS.md
for the automatic lunch/idle destination provider.

### Interactive furniture and objects

Use explicit semantic placement IDs for interactive modules. The shared assembly preserves their action slots and transforms their anchors, facing and approach points; future fixtures can define their own via the [interaction authoring guide](INTERACTIONS.md). When copying a storey with manual part offsets, copy its interaction metadata at the same height. Query the actual site to check clear approach endpoints.

### Building smoke test

- Run `npm test`. Use `test/medium-house.test.js` and `test/burger-world.test.js` as patterns for a design-specific test. Check Rural placement, an Urban entrance path and doors in a rotated placement. Cover floor heights for stairs and any aircraft landing or clearance behavior the design exposes.
- Generate seed **Meadow** at **4 m** spacing for quick inspection. Try the category with villages off and a Rural count, then an Urban count with Rural set to zero. For a single-design fixture, use its explicit model key in a server test. Check the door, sidewalks, stairs, windows and lights after dusk. Add a guest tab and verify the same door opens in both clients and stays open for a late joiner.
- Inspect the widest rotation of the building, including signs, awnings and other projections. Current Rural grading uses fixed pad sizes. Larger designs may need changes to `lots.js`, `world.js` scenery and car clearance, and `siteRadius` in `client/buildings.js`. Reuse existing finishes and batches, then compare triangles and calls with **B** at representative counts.

## Authoring a plan

Start with `bungalowPlan` in `client/assets/buildings/bungalow.js`. The exported plan is JSON-compatible. Lengths are metres, the origin is the centre of the slab at ground level and Y is up. Edit the plan data to change the building. Meshes and collision rectangles are derived outputs.

- Set the footprint, ceiling height, palette, gable roof rise and overhang. The chimney and covered porch are optional.
- Describe straight wall runs in increasing coordinate order. An X run fixes Z at `at`. A Z run fixes X. Set `exterior` for thicker walls with exterior trim.
- Add openings in increasing order along each run. Each has a kind, centre coordinate (`center`) and clear width. A `window` adds glazing and keeps a solid barrier. A `passage` stays clear. A `door` hinges at the low coordinate along either axis. A `sliding` door travels toward the high coordinate. Leave one leaf width plus 6 cm clear beside it.
- Run `compilePlan` in `client/assets/buildings/kit.js`. It returns parts, panes, collision rectangles and hinge definitions. The current runtime supports one hinged front door on an X wall per bungalow. Interior connections use passages.

## Components and finishes

Import `components` from `client/assets/buildings/components.js` and `assembleModules` from `kit.js`. Combine the factory catalogue with already compiled modules such as `yardModules.guardPost`. Store the placements as JSON and rebuild the assembly locally.

```js
const placements = [
  {name:'column', x:-2, options:{finish:'buff-brick'}},
  {name:'column', x:2, options:{finish:'buff-brick'}},
  {name:'beam', options:{width:4.3, finish:'cedar'}},
  {name:'sidewalk', z:1, options:{width:4}},
  {name:'chainLink', x:3, z:1.5, turn:1}
]
const entry = assembleModules(placements, components)
```

- Use `turn` from 0 to 3. One turn maps local +Z to +X. Geometry, walls, doors, camera tests and walking heights rotate together.
- Structural parts include column, beam, foundation and retainingWall. Site parts include sidewalk, pavement, curb, marking, chainLink, barrier and streetlight. Level slabs have their top at Y = 0. Markings have no flight collision.
- Add `...furniture` from `furniture.js` to the same module library for furnishings. They carry walking bounds where applicable and share the building's opaque batch. See the [module options and placement examples](FURNITURE.md).
- Ramp, balcony and awning start at Z = 0 and extend toward +Z. A ramp climbs to its specified height. Connect its assembly elevation to the site's walking logic. Balconies sit at the current floor height. See the upper floors in `apartments.js` for deck boundaries and railing collision.
- The ceilingLight, streetlight and awning contribute light at night. Lamp positions follow the visible fixtures. A map-wide grid finds the fixtures near each shaded surface, so the lamps stay lit as players approach and leave. For direct lamp shadows,
  `compilePlan` automatically marks opaque wall panels, window sills/headers and its
  default slabs with `blocksLight:true`. Mark any custom opaque architectural box
  (especially multistorey floor slabs) using `assembly().solid(...)` with the same
  arguments as `box(...)`, or `blocksLight:true` on the part. These markers survive
  assembly and height offsets. Do not mark whole window openings, bars or furniture
  collision rectangles as solid: they are not opaque architectural walls. Solid
  hinged doors derive a moving blocker from their existing shared hinge poses.
- Private residential porch fixtures (`lamp.kind:'porch'`) use the separate
  `porchCircuit(site)` in `light-switch.js`. Include new private-house
  designs in that module's porch policy if they should use the same 80%
  master-switch following rule. Visible bulbs and projected light both read
  the independent circuit; the existing instanced shell remains one batch.
  Shared apartment entries and commercial fixtures retain their own lighting rules.
- Ordinary workplaces opt into the shared master switch via
  `ordinaryWorkplaceTypes` and the switch placement catalogue. Continuous
  staffing is derived from covering shift windows; safety facilities retain
  their independent always-powered rules. Keep the interior plan bounds
  aligned with the actual occupied building, not the larger lot.
- Avoid coplanar horizontal box faces on finished walking surfaces. Place
  foundation tops below the visible floor and facade bands below adjacent
  deck surfaces. Apartments 1 now uses these non-overlapping elevations;
  no depth-buffer bias or extra rendering layer is required.
- The optional v73 building interior visibility experiment uses `interior:true` on render primitives eligible for floor/quadrant grouping. The furniture factories, interior wall panels, ceiling fixtures and switches already provide it. Mark custom interior furnishings and floor finishes, but leave exterior architecture, stair treads, transparent panes, and moving doors in their normal batches. Membership is not a visibility assertion; only complete frustum exclusion or a proven real opaque blocker can omit a group. All interaction and collision metadata remains intact.
- The factories list supported dimensions and finishes in their defaults. See `finishes.js` for named presets. Hex integers remain available for flat colours. Wall runs accept `finish` and `interior`. For exterior runs the inward face points toward the plan origin. Individual boxes can override one local face with `face: {normal:[0,-1,0],finish:'plaster'}`.
- Brick joints, siding courses, boards and tiles use distance-filtered shader patterns in local metres. They add no geometry or per-finish draw calls.

## Ribbon and security windows

Choose `style:'ribbon'` for recessed, low-profile three-bay glazing with vertical mullions and no transom. The narrower-height `style:'security-slit'` adds close-set vertical bars. Both are reusable opening styles in `kit.js` and produce solid collision from the same opening plan.

## Restaurant variants (v95)

`restaurant-specs.js` defines the four extra models' names, footprint,
dimensions, seating centres and role counts. `restaurant-variants.js`
compiles shells, glazing, signs, kitchen fittings and seating with
ordinary low-rise modules. Each fast-food design has four booths
(16 customer seats) and three jobs (including a Janitor); the two family
restaurants have four and six round tables (16 and 24 seats) with six jobs
apiece (including a Janitor). All
four support rural/urban placement, ordinary workplace occupancy lighting,
multiplayer interactions, hovertext addresses, and shared instancing.
Restaurants select from seven designs by seed (six dining venues plus
24/7), up to 50 Urban and 50 Rural requests. Explicit model counts remain supported.

The family restaurants' three Server jobs reserve unique work slots
at the service counter. Each slot contains a rotated table circuit
and approach offset. Generic work rounds use the route worker to
validate every table leg and return leg. No new NPC update loop or
independent pathfinding system is required. Add future service rounds
through `job-stations.js` with optional `roundLabels` and
`roundApproachOffset` metadata; unchanged hospital rounds retain
their existing labels. Customers reserve seats only upon arrival.

## 24/7 corner store

A 14 × 9 m Streamline Moderne shop with stepped cream parapet, turquoise
and coral faceted canopy, display windows, sliding entrance and a two-sided
roadside 24/7 sign over 8 m tall. Four painted car bays on the paved forecourt
flank a central pedestrian walk. Urban sites declare two independent driveway
accesses in `restaurant-specs.js`; `siteDriveways` also supports the existing
single-driveway police station. Lot fitting, road corner cleanup and paths
use the same list of driveways. Parking is decorative, not a car allocation.

`retail-kit.js` contains reusable stocked gondolas and drink coolers with
walking bounds and inspect contacts. The checkout uses the existing counter
and register. One Cashier and one Stock clerk per day/night shift share
their respective stations (four ordinary resident jobs per shop). The clerk
uses standard mobile work rounds along the aisles. It stays lit on the
24-hour schedule. Although it is in Restaurants for generation, it isn't a
dining/lunch or leisure venue. Stock is decorative: no purchases, inventory
transactions or customer shopping behaviour yet.

## Furniture Store

The 26 × 18 m warehouse showroom in `client/assets/buildings/furniture-store.js` combines the existing building kit with three glazed sawtooth roof spans, an open floor, a timber entrance and geometric FURNITURE lettering. It uses the same shell, glazing and door batches as other low-rise buildings. The showroom's wider rural sites reserve 32 m level cores before ordinary large buildings. All 33 furniture factories appear once at their default size; mounted fittings use plain display stands or the rear wall. Fifteen remaining reserved bays (mostly 2.5 × 1.35 m) fit future compact pieces; wider pieces can use adjacent bays. A clear central aisle runs from the entrance to the back.

`showroomDisplays` is shared data with catalogue IDs, readable names, categories, local location and rotation, label elevations and local collision bounds. `client/showroom-tags.js` uses the shared NPC label helper to recycle one set of camera-facing sprites between stores, showing nearby exhibits only while a player is inside and not viewing the map. The furniture store does not modify the existing furniture factories or house layouts. See [the furniture guide](FURNITURE.md) for adding future stock. Buying, moving furniture and NPC shopping remain future systems; the store has one Salesman job at its reception counter.

## Police Station

The station in `client/assets/buildings/police-station.js` has an 18 × 11 m single-storey plan and an approximately 18.7 × 17.1 m site, with a charcoal shed roof, cream facade, navy POLICE lettering panel and recessed ribbon windows. Two 3 × 5.4 m parking bays have painted lines; village lots include a driveway to the sidewalk with roadside lamps kept out of the bays. Reception has a counter, waiting bench and terminal, with two desks and terminals in the staff room. The rear-right holding cell has a barred window, collidable fixed bars, a simple bench and an interactive barred hinged door. Its three physical job stations are one Receptionist and two Officer positions, shared across day and night teams (six employment slots total). `barParts` and `barredDoorParts` share geometry; the existing shared door-open state controls the leaf, not a separate locking or access-control system. The Police Station category has a legacy API fallback of zero; Generate Defaults requests three Urban per city and zero Rural.

## House1 and House2

The 8 × 8 m House1 in `client/assets/buildings/house.js` combines a compiled shell, entrance awning and ceiling fixtures. The main room connects to a partially open kitchen on the right, a bedroom at the back left and a bathroom at the back right. Interior passages stay open. Each front door uses a shared session ID of the form `h0:0`.

House2 is 7.4 × 7 m with a flat roof, buff brick and an offset cedar entry. Its combined living room and kitchen opens into a bedroom and bathroom. Its front doors have IDs of the form `h2/0:0`. Village paths line up with each design's entrance.

The server grades each compact pad before placing scenery. The renderer shares three instance batches per compact house design. Walking, camera and aircraft queries use a spatial index built once per island.

## House3 and House4

Both 8 × 8 m designs reuse the compact pads, interior room layout conventions and working front doors. House3 has sage siding, cedar entry panels and a single shed roof using a triangular end-panel primitive. House4 rotates the existing gable roof module while leaving the brick shell and entrance facing the street. Both expose two residence slots and are seeded variants in Small Houses.

## House5–House8 (v94)

The compact catalogue now has eight designs. `small-house-specs.js`
supplies the shared footprints, storey counts and bed placements used by
`small-house-variants.js`, the generator and residential bed resolver.
The four new homes have 7–8 m shell dimensions, two real sleep slots,
working front doors, master switches and separate porch circuits,
bench seating, a counter and refrigerator. Three are single-storey
and one has a second storey with a switchback stair, cutout slab and
reachable upstairs seats and beds. All use the existing residential
routines, shared components and instanced batches. Small Houses
continues to select designs by seed with no change to its count limits.
The capacity preview distinguishes exact explicit single/double counts
from the two-per-house mixed catalogue count.

## Pub

The 9 × 8 m Pub combines cream siding and buff brick under two flat roof levels. Its geometric PUB sign reuses the restaurant lettering kit. Two booths flank a clear entrance aisle; a solid service counter and back bar leave a staff aisle accessible on the right. The pub is a seeded variant in Restaurants with two Bartender job slots and one Janitor.

## Hospital

The hospital in `client/assets/buildings/hospital.js` has a 23.5 × 16 m ground-level clinic, four-storey rear-right tower, furnished reception, two examination rooms, side emergency entrance and six upstairs single-patient rooms, each with one bed and a low-poly medical cart with drawers, casters and a monitor. The tower uses the existing stair stack for its three switchbacks and floor slabs with a stairwell opening. The upper stair enclosure walls meet the ward fronts without gaps. Each floor has separate collision walls and door elevations; the lower clinic wing does not gain virtual upper floors. Three blue emissive geometric strokes form the elevated H, while the shared lettering kit forms the HOSPITAL and EMERGENCY signs. The hospital uses the existing 24 m large rural pads, with wider site/aircraft and scenery clearance. Its independent Hospital category has a legacy API fallback of zero (Generate Defaults requests four urban per city) and provides one Doctor, two Nurse and one Receptionist per shift (two shifts), one ordinary daytime Janitor, plus six ward bed interaction slots per site for temporary admissions (not jobs). Shift roles are defined in [workplace-shifts.js](../workplace-shifts.js); see [shift authoring](BEHAVIOURS.md#reusable-workplace-shifts-and-multi-stop-rounds).

## Medium House 1

The 8.4 × 7.8 m two-storey house uses the shared switchback stairs, roof, awning and lighting. An upstairs slab fits around the stair opening. Rendering and movement share the same tread elevations, and upper doors use an explicit height in metres.

### Medium Houses 3–6 (v93)

`medium-house-specs.js` defines four new plans, their footprint, room
divisions, and distinct bed types. `medium-house-variants.js` compiles
their geometry and furnishings with the shared kit, with two plans using
authoritative switchback stair routes. All four are smaller than the
original bungalow, including their projections. Two have a double
bedroom and smaller single bedroom; two have three single bedrooms.
Every house exposes three actual sleep slots, a master light switch,
a porch circuit and reachable bench seats. Private home routes consume
the design stair routes, and occupancy lighting spans all registered
storeys. The existing Medium Houses category chooses among six designs
with the same slider limit. Its requested bed counter reports mixed
medium-house spaces separately because the single/double mixture is
known only after generation.

Set `style:'double-hung'` on any `kind:'window'` opening to reuse the tall window style. It has a substantial meeting rail, a divided upper sash and a clear lower pane. It supports both wall axes and remains part of the shared glazing batch.

## Burger World

The 14 × 12 m restaurant in `client/assets/buildings/burger-world.js` uses the shared wall, window, awning, slab and lighting modules. The furniture catalogue provides booths, service counters and kitchen equipment. The open kitchen is accessible around the right end of the counter. A double-sided pole sign marks the site and uses geometric lettering from `restaurant-kit.js`.

The shell, fixtures and sign share one opaque instance batch. Windows and working front doors use separate batches. The counter, booths and signpost are solid during walking, and aircraft clearance includes the sign. One Counter worker, one Cook and one Janitor work here.

## School

The single-storey school uses a shared shell, awning, ceiling lights and geometric sign lettering. A front lobby opens into two classrooms, each with five student desks and a teacher desk. The desks have walking collision. The front door uses shared session state. Two Teachers, one Janitor and ten Student places use the shared workplace system.

### High School

The Schools generator category now alternates the original school with a seeded
starting choice of the 18 × 13 m red-brick High School. Paired tall sash windows,
cream lintels and cornice, and a flat roof distinguish the new design. It reuses
the two furnished classrooms, ten student places and two actual teacher stations,
and adds a lobby reception counter with one receptionist station instead of the
original school's janitor. School and High School each offer three paid jobs.
There are no beds or showers in High School.

## Homeless Shelter (Art Deco)

The 20 × 17 m single-storey shelter uses stepped cream stone bands, vertical
pilasters, green entrance doors and a common lounge. The two dormitories each
contain twelve independently claimable single beds, with a central washroom
and modeled toilets, sinks and shower bays. The sanitary fixtures are decorative,
not new NPC actions. All 24 bed exits use existing walking collision and sleep
interactions. The shelter is open/lit at all hours. It has its own category with
Urban/Rural/Per city controls (default zero), no assigned homes or jobs, and
its temporary bed capacity is shown separately from residential sleeping places.
Unhoused people are physical active residents only when at least one shelter fits.
See [NPCs](NPCS.md) for the reservation and routine behavior.

## Apartments 1

The 20 × 16 m apartment plan in `client/assets/buildings/apartments.js` repeats five storeys at 3.5 m intervals. Each lobby serves two mirrored units. Kitchen and bathroom floors use separate finishes. IDs 0–10 identify the entrance and ten unit doors. IDs 11–18 identify sliding doors to the upper balconies. Frames and glass share transforms in two extra instance batches across all copies. Interior passages stay open.

`storeyPlan` uses the shared compiler without the bungalow roof or default slabs. `atHeight` places each module. The slabs leave a central opening for the switchback stairs. The stair module generates both visible treads and walking heights from a common rise, run and step count. The third-person camera switches to first person in the stairwell.

## Apartments 2 (Art Deco)

The user prefers Art Deco architectural styles for future designs.
`apartments2.js` uses a 12 × 13 m rectangular shell, buff brick, dark green
and cream stepped bands, inset vertical stairwell windows, wraparound bay
glazing and a stepped roof crown. The `deco-bay` and `deco-lobby` window styles
in the shared kit are reusable; the geometric sign alphabet also supports
digits. The ground floor is a common lobby with two two-person benches,
not a residence.

Five floors above the lobby (3.5 m intervals) each have one private
one-bedroom unit, numbered 201, 301, 401, 501 and 601. Every apartment uses
one independently randomized double-bed module; the living room has a
bench, chair and compact kitchen, with a separate tiled bathroom. All ten
sleeping slots use the shared home assignment, male/female double-bed
allocation rules and validated foot exits. The stairs, light-switch
interaction, NPC movement, door collision, and placement use the shared
building systems. Each unit entry faces the common side staircase;
`homeExit` uses the same collision-checked door traversal for a Z-axis
opening as for a front entrance and follows all actual stair treads.

The Small Apartments category selects all six designs deterministically;
its 50-building slider limit is unchanged. Mixed capacity is an estimate
of ten places per building (the mean across the catalogue); actual capacity
comes from generated sleep slots. `apartmentUnitsFor(type)` selects the
independent residence/circuit namespace and the corresponding per-building
shader bit mask; common lobby/stair fixtures always retain power.

## More small apartment designs (v92)

`apartment-specs.js` defines the dimensions, floor count, facade style,
whether ground floor is residential, and bedroom count per storey.
`apartment-variants.js` compiles these into model geometry, separate
non-overlapping floor slabs, walkable stairs, door anchors, private circuits
and furniture interactions. Apartments 3–6 have 9, 9, 10 and 12 bed slots
respectively, supplied by `residential-beds.js`. The same specification
feeds the generator's category and explicit model controls, footprint,
unit numbers and capacity estimate. `homeExit` consumes the actual stair
routes and private door rather than a special routine per design.
Add future variations through the specifications and compiler, with a
bed-route test at every floor, rather than copying the NPC systems.

Building resident hovertext is a local developer option in B (default on).
`client/building-tags.js` indexes the generated address/home/job roster once,
then positions labels above the highest authored model part (cached per
design). Building-volume selection allows a 35-degree cone (65 degrees
within 25 m) out to 220 m from a conservative bounding sphere, independently
of the NPC tag distance rule. At 10 Hz the browser selects up to four
targets, scales their labels by distance, and avoids overlapping labels.
Normally the sprite is depth-tested at the roofline; if its roof anchor
would be offscreen it clamps to the visible edge so tall buildings can
be identified at street level. Textures are lazily allocated, with a
twelve-texture LRU cap, and cleared when disabled or in map view. It lists assigned residents, not visitors or
real-time physical occupancy. No extra simulation or network payload is needed.

## Prison and reusable modules

The 32 × 24 m enclosure in `client/assets/buildings/prison.js` has a 5 m sliding gate and a 6 × 6 m checkpoint. The checkpoint forms the ground floor of the tower beside the gate. Its street door and yard-side opening lead into the same room. At the rear, the Apartments 1 stair system uses three pairs of shorter flights to reach a 10.5 m observation deck. The centre of the yard is clear. Four guard stations are staffed by four guards per shift (eight total job slots over day and night). The checkpoint has a pedestal desk, computer terminal and office chair facing the street window. The chair is the seated Guard job station for both shifts, while the three yard guard positions remain standing. Both entrances and the stair approach remain clear.

`prisonPlan` is a JSON-compatible list of named placements. `assembleModules` looks up each name in a supplied library and translates geometry, windows, wall bounds, door anchors, walking heights and camera constraints together. Add modules from other designs to the same library. For example, a bungalow and a separate checkpoint can share one assembly.

```js
const layout = assembleModules([
  {name:'bungalow'},
  {name:'checkpoint',x:14,z:4},
  {name:'floodlight',x:10,z:9}
], {...yardModules,bungalow})
```

Use `yard-kit.js` for perimeter runs, railings, sliding gates, checkpoint rooms and towers. The `guardPost` module combines the checkpoint and tower in one placement using `watchtower(colors,{withCheckpoint:true})`. Both remain available as standalone modules. Module placements support X and Z offsets and quarter turns. World sites can also use `yaw` in radians in villages and rural rings. The renderer groups moving leaves by motion type and size using the design's door-part templates. New combinations still need a suitable world footprint and matching door meshes.

## City plans

With cities enabled, `lots.js` places cities before Rural prison sites. Urban counts marked Per city are reserved before shared counts. `villages.js` fits one unified network from `city-layout.js` to dry land. City size 1 targets a 96 m street, and size 10 targets 90% of the island diameter. The size sets the diameter of a rounded district; mildly oval layouts and smaller fallback diameters handle limited terrain. City count limits maximum diameter. Each layout uses the same footprint, access corridor and collision checks for all building types. The shared density curve attenuates randomness and excessive setbacks above 65. No legacy village road or lot quotas remain.

The generator rotates each city by a seeded angle and fits the city envelope to coastal land and other districts, removes road links intersecting inland lakes and protected banks, and keeps the largest connected dry network. It keeps other city cores free; there is no dedicated spawn parcel. The cached island contains each city's bounds, road centrelines and corner miters, paths, lamps and trees. Sites keep their regular IDs, orientations and village indices.

`client/assets/roads.js` draws a single indexed mesh for the pavement, paint and paths. Pavement and sidewalks share a miter at perimeter corners. Asphalt is 6 m wide and sidewalks are 1.5 m wide. Entrance paths meet the outer sidewalk edge. City diameter, building density and footprint requirements determine the initial street layout. After fitting lots, the generator protects each entrance and driveway frontage and prunes unused links while keeping occupied districts connected. Accidental dead ends are connected via original unused corridors, preferentially to another dead end. After pruning, newly exposed corner joins share matching end miters at both pavement and sidewalk widths. Eligible post-pruning bends may be rounded while preserving entrance and driveway anchors. The original building and entrance locations remain fixed. Road meshes, paint, streetlights and navigation use only the remaining road pieces.

After village placement, `lots.js` places the Rural building counts on standalone dry lots at least 24 m beyond village pads. Urban requests are limited to village lots. Older generation settings with a single count per building still allow overflow onto standalone lots. Both settings use the same model IDs and collision system.

Rural lots can form uneven rings of three to six buildings with the entrances facing inward. Their level pads support freely angled foundations. Where space is tight, the generator also uses smaller standalone pads. After grading, `dirt-paths.js` tries to close each loop and connects nearby rural entrances up to 50 m apart. The 1.25 m paths route around rotated footprints and water. The server saves them with the island and the client projects them onto the terrain triangles.

Once every lot is reserved, `grading.js` levels the cores and blends into the original heightmap. In villages, the level surface includes the outer sidewalks, the blocks within the road loop and the occupied lots from sidewalk to rear wall. A narrow grid-dependent margin supports the terrain triangles beneath this footprint. The broader placement bounds still reserve space for the angled layout. The transition is 12 m around compact rural houses, 16 m around other standalone buildings, and 24 m around prisons and villages. It widens on steeper ground. Nearby transitions blend where they overlap, with level cores taking precedence. Water samples are protected.

Cars use scattered placements outside city bounds. Cities have local streets; rural paths remain independent. Animals find safe ground near the centre after generation.

## Runtime

The server grades dry lots before placing vegetation and records each site's ID, position and orientation in the cached world. Door IDs in the session snapshot identify open doors and gates. Closing a door onto an occupant is blocked. The client renders shared batches for shells, glazing and doors, and the server checks movement in local coordinates. Flight collision follows the assembled parts, including lot rotation, the sliding gate position and the height of overhangs.

## Aircraft clearance

The server derives local collision boxes from each design once on first use. Ordinary parts and glazing block flight. Use `assembly().landing(...)` for level pavement that supports skids and `paint(...)` for markings that should have no collision. Both take the same arguments as `box(...)`. These properties travel with the part when a module is placed. The prison court and its apron are examples.

The gyrocopter uses a 1.6 m body radius and a 3.6 m main rotor radius. Angled pieces use enclosing boxes. Tail and rotor tilt are approximate. Doorways and wall openings still require enough clearance for the rotor. Player exits use the walking surface and wall checks. Run `node --test test/flight.test.js` to exercise the two-seat landing and clearance checks.

Building designs share a kit. No interactive editor is included. For a different footprint, review the fixed pad margins in `lots.js`, placement clearances in `world.js` and the site lookup in `client/buildings.js`. Run `node --test test/components.test.js test/house.test.js test/medium-house.test.js test/burger-world.test.js test/new-buildings.test.js test/hospital.test.js test/police-station.test.js test/furniture-store.test.js test/buildings.test.js test/apartments.test.js test/prison.test.js` after editing the kit.
