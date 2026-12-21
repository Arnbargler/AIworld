# AIworld handoff

Start with [AGENTS.md](../AGENTS.md) and the [README](../README.md). The project runs on Node 22 with locally served Three.js and WebSocket assets.

Use the [building registration checklist](BUILDINGS.md#adding-a-building-type) to take a new plan through Generate, collision and multiplayer doors. Use [Adding NPCs](NPCS.md) to extend the model catalogue or place new characters in their homes. [Architecture](ARCHITECTURE.md) explains the server and browser boundaries, and the [roadmap](ROADMAP.md) lists the planned systems.

## What works

- The host generates a seeded 1 km island. Late joiners load the same island and receive the current clock, open doors and vehicle state. The island lives in memory for the lifetime of the server.
- All settlements use one city layout. Generate requests 0–20 cities and a common diameter setting 1–10, from a 96 m single-street town to 90% of island diameter. Curved roads, cul-de-sacs, density and seeded building categories remain. Terrain may limit the number or extent of cities. The internal world.villages and perVillage keys remain for compatibility with existing navigation, jobs and multiplayer state; every generated settlement is a City. Rural clusters and shared dirt paths remain independent.
- The analog clock starts at dusk and runs a 50-minute day and 10-minute night. The visible sun and moon cross the sky in their respective phases, and one batch of clouds drifts above flight height. A map-wide light grid shades nearby surfaces around each fixture throughout the island. The Perf panel shows render submissions, geometry and GPU time when the browser exposes a timer query.
- Generate Population controls 0–1,000 named humans with actual home bed-slot and job assignments. Every human receives a seeded daily timetable; up to 1,000 total reachable housed residents (all roles and shifts count) execute clock-based routines. Other housed humans are dormant sleepers, rendered nearby; unhoused residents remain recorded without a spawn. Dog1 and Cat1 find safe natural ground near the centre. Generate reports requested and actual bed and job capacity.
- Female1's procedural mesh uses the supplied [character reference](references/female1.png) as a design guide. The game serves procedural meshes. The PNG is kept with the design references.

## Where to look

| Area | Entry points |
| --- | --- |
| Shared generation | `world.js`, `geography.js`, `lots.js`, `villages.js`, `city-layout.js`, `road-cleanup.js`, `grading.js`, `dirt-paths.js` |
| Generate settings and presets | `client/settings.js`, `client/generation.js` |
| Server and multiplayer | `server.js`, `network.js`, `session.js`, `vehicles.js`, `client/shared.js` |
| Building plans and collision | [Building kit](BUILDINGS.md), `client/assets/buildings/`, `client/buildings.js`, `client/movement.js` |
| NPC records and names | `world.population.npcs`, `npc-roster.js`, `npc-names.js`, `population.js` (`resident-homes.js` resolves bed poses) |
| NPC meshes and poses | [Adding NPCs](NPCS.md), `client/npcs.js`, `client/assets/people/`, `client/assets/animals/` |
| Rendering and clock | `client/render.js`, `client/assets/atmosphere.js`, `client/night-lighting.js`, `client/day-cycle.js`, `client/performance.js` |

Keep world data deterministic and JSON-serializable. Terrain collision must sample the rendered triangle diagonals. Doors use stable building and opening IDs. NPC records keep an ID, name, model and species separately. When generating multiple copies of a character model, give each copy its own stable NPC ID.

## Compact church frontage and clinical rounds

Urban churches have an authored one-metre driveway gap between the outer
parking edges and sidewalk. Density-based setback and the extra-setback
fallback are bypassed only for designs specifying `frontGap`. The whole
church, its ten parking places and frontage paths move toward the road.

Hospital rounds use the six cart/bed pairs in the upper wards. Doctors
check occupancy on arrival and follow a validated short bedside detour
when occupied; otherwise they check the cart. Nurses always check carts.
The shared work state machine returns to the cart before a shift or lunch
can interrupt a bedside detour. Roles may declare `requiredGender`; doctors
are male, nurses female, without changing the population or roster. Eligible
local residents fill constrained posts before unrestricted ones.

## Generate preset refresh

The requested screenshot preset uses one size-10 city, one lake, 475 urban
and 32 rural lots, 1,048 estimated beds, 245–311 jobs and 80 student places.
The startup and Defaults button share the preset; existing islands and
legacy API fallback settings are unchanged. The prior preset is frozen in
`fixtures/generation-presets.js` for the historical geometry/spawn tests.

## Hospitality hours, closed-venue retries and seating (v108)

World schema 73. The reusable ordinary employment `hours` data in the shared
role catalogue keeps all five dining restaurant designs staffed from
lunch through dinner without adding posts or explicit day/night teams.
The same seeded timetable/lunch logic remains in use. Pubs and 24/7 shops
retain their existing hours; workplace occupancy still owns doors/signs/lights.

Leisure routing marks the exterior entrance waypoint and corresponding
home-route index. On discovering a locked door, the NPC retraces only to
that safe exterior point and requests a new worker route, excluding already
rejected venues. Full and closed venues share the existing two-redirect,
five-second planning and return-deadline limits. The nearest-three selection
policy is unchanged. No new workers or recurring wire fields.

The shared seat order helper makes public leisure, lunch, gym and private home
seating preferences independently seeded per attempt; hospital admission
selects from shuffled free lobby seats before the existing reservation and
validated route. Assigned beds and job stations remain fixed. Occupancy and
collision checks still run at the authoritative server; in-progress detours
recheck a stolen seat at most twice per running-world second and always
claim it atomically on arrival.

## St. Michael's Church (v107)

World schema 72. Churches have a dedicated 0–50 Generate category, five ordinary jobs and
30 exclusive pew seats. Site registration covers roads, parking accesses,
collision, rendering, addresses, job estimates, door IDs and rural placement.
The religious trait (0–100) is independently seeded and included in the
resident inspector and detached future-AI personality profile.
Churches are idle-only leisure venues, open independently of work shifts;
the route worker chooses among the nearest three as usual, without occupancy
queries. On arrival the existing seat action waits/retries before the shared
redirect logic selects another venue. Sitting at church satisfies comfort
through the existing relax action. No church-specific tick or network fields.
Tests cover all seat routes, five work stations, worker trip, full-venue
redirect and comfort recovery. Visual LAN review remains a manual check.

## Live resident inspector and independent lakes (v106)

World schema 71 replaces the former outlet/channel data with seeded lake
metadata (centre, radius, aspect, phase, elevation). There is no flowing-water
geometry or drainage pass. Lake centres are sampled independently of city
placement; lakes have a dry rim and terrain-relative flat water surface.
The city fitter permits inland wet areas inside larger city envelopes, removes
entire intersecting junction-to-junction links, retains the largest connected
dry road component, and re-allocates lots using the lake-bank clearance test.
Corner rounding also checks that clearance. Sparse/small towns prefer dry
sites. Lakes may reduce the achievable building count; no bridges are added.

The browser inspector uses a click-only rendered-camera ray against visible
resident bodies/name tags with existing opaque architecture occlusion.
The panel is non-modal; show seeded roster personality and existing streamed
needs, activity and job/home data. No new wire fields, worker or per-frame scan.
X or the close button dismisses it. Outside streaming range last-known data
is marked stale; dormant residents display no invented needs.

## Permanent NPC personality (v105)

World schema 70. Each human receives 12 deterministic named 0–100 scores
in the authoritative resident record; no new NPCs, workers, renderer
state or recurring network fields. Optional activity probabilities,
household tasks, inspection, leisure familiarity/dwell, idle gestures
and work-departure timing now use those traits. Straightening furniture
at home reuses the existing worker and pose. Required duties, sleep,
admissions and shift coverage stay authoritative. Frugality is a
destination preference, not money. The AI-facing `personalityProfile(record)`
helper and extension contract are in [BEHAVIOURS](BEHAVIOURS.md#permanent-personality-traits-v105).
New profiles are generated on a new island. No AI controller is introduced.

## Shared everyday actions (v104)

- World schema 69. Human records get a deterministic friendliness score 0–100.
  Residents can wave during close encounters (5 m, same floor, sight check),
  with probability 0–20% according to friendliness and one shared recipient
  cooldown of 12 civil hours. Encounter checks are staggered, not per-render.
- While standing or seated idle, each person has staggered hourly draws for
  watch (15%, 2 s) and phone (10%, 6 s); standing also allows stretch (5%,
  4 s). These are cosmetic overlays on the existing shared rig and NPC
  delta stream; they never reserve a seat or interrupt a schedule.
- Idle home tasks reuse the inspection worker and return to the schedule
  origin: refrigerator 2–3 civil minutes, window 4–6, sweeping 8–12. A task
  has a 1–3 hour seeded cooldown, must fit the time until the next obligation,
  and cannot invent or access another unit's furniture. The refrigerator
  uses the usual validated activation contact, a temporary reservation,
  shared moving leaf and independently switched short-range lamp. It
  reduces hunger by 25, without inventory or economy.
- Existing non-continuous workplaces managed by occupancy lighting turn
  OPEN/CLOSED signs and lock/unlock their front entrance with first/last
  physical employee presence. Employees may enter to reopen; customers can
  leave, and voluntary trips to newly closed businesses reverse safely.
  24-hour facilities stay open. Unstaffed buildings remain manual; gyms
  stay available to leisure visitors.
- Workplace round metadata adds optional collision-checked stops for wiping
  dining tables, inspecting/restocking shop shelves and straightening seats.
  Existing cleaning patrols and reserved stations remain; police officers,
  receptionists and the staffed guard-house desk use computer poses.
  These chores are cosmetic, not stock, furniture physics, or transactions.
- Open fridge and entrance lock state travel only when changed, with
  revision/late-join keyframes. Fridge lights use the existing world lamp
  grid. No new dependencies.

## Exact-design facility distribution (v103)

All frontage now follows one seeded ordering, whether straight, curved or a
cul-de-sac. After the city's dry-land fit, the generator scores duplicate
non-residential **models**, not categories: a Burger World and Fry Shop can
be neighbours, while two Burger Worlds have a spacing penalty. Schools,
hospitals, police stations, prisons, furniture stores, parks and gyms follow
the same rule. Sharing a cul-de-sac is strongly discouraged for matching
models; otherwise the immediate 45 m neighbourhood and a softer block-scale
spacing target apply. Two bounded repair sweeps relocate individual lots or
exchange eligible frontages, rechecking both building footprints, entrances,
driveways and the original dry-land reservation. Counts and reservations
are preserved even if no better placement is available. Rural repeated
facilities prefer separate pads; mixed equal-sized rural pads can exchange
design assignments. Housing is not scored for clustering. All work is
generation-only; regenerate to see the layout. Supersedes v97 below.

## 24/7 corner store (v102)

The new Art Deco convenience store is a seeded seventh Restaurants variant;
both category sliders now allow 50. The two daily shifts each have a Cashier
and a Stock clerk, sharing physical posts and reusing the normal work rounds
and relief system. The store doesn't join dining/leisure providers. Four
forecourt bays, paired driveways, a central footpath and an elevated roadside
sign use the ordinary lot, collision and rendering systems. Stocked shelves
and beverage coolers are reusable inspectable modules, not economic stock.
See [the building guide](BUILDINGS.md#247-corner-store).

## Gym staffing and cleaning patrols (v101)

Gym: three Trainers and one Custodian. Pocket Park, School, Hospital and
each of the six restaurant designs add one Janitor. These are ordinary
jobs, allocated from the existing resident population and included in
Generate's job count; the eight round-the-clock hospital staff are unchanged.
Trainers circulate without reserving exercise equipment. Cleaners patrol
authored, collision-checked aisle/path/landing points at 40% of their normal
personal walking speed, including all hospital storeys. The reusable work
rounds system handles lunch, shift end, doors and reservations. A low-poly
broom and two-handed sweep pose are allocated lazily for rendered cleaners;
the normal delta and pose-LOD systems handle animation state changes.
See [mobile work rounds](BEHAVIOURS.md#mobile-work-rounds-v101).

## Stairwell glazing and curtain colours (v100)

Apartments 2–6 had an opaque rear stair partition in front of a real facade
window. The shared stairs now extend to the facade, with longer half-landings,
no duplicate rear slab/wall, and sconces mounted on the facade's inner face.
Apartments 1 already had a single exterior wall. Geometry tests check visible
standing approaches for every wall window across all six designs, and the
existing navigation tests exercise the extended landings.

Closed wall-window curtains are 95% opaque with reduced glow and a deterministic
16-colour palette. Private apartments share colour within the unit; common
spaces, houses and nonresidential buildings share one colour per building.
All authored wall windows now have curtains; nonresidential/common state starts
open. Decorative roof glazing and sliding glazed doors remain unchanged.
The renderer adds only two exact 24-bit instance words (8 bytes per building);
all window state still uses the original delta protocol. See
[interactions](INTERACTIONS.md#residential-curtains-v98).

## Deco Fitness and Recreation (v99)

The Recreation Generate category replaces Small/Medium Parks: it contains
Pocket Park and the new 16 × 12 m Deco Fitness gym. Medium Park geometry,
placement, controls and runtime registration were removed. The seeded
balanced picker alternates the designs within each urban request group and
rural group, subject to available lots. Defaults remain zero.
Twelve functional workout stations share the ordinary leisure itinerary,
worker, exclusive occupation and return-home systems. The gym is idle
leisure only; parks remain eligible for lunch. No fitness need, gym jobs
or new network protocol were added. Workout poses use existing articulated
joints and LOD; model and gameplay tests cover rotation, clear access,
reservation, route worker, activity completion and pose transitions.
See [BEHAVIOURS](BEHAVIOURS.md#exercise-stations-v99).

## Idle inspection and curtains (v98)

Reusable idle inspection tours use the pathfinding worker, seeded 60–180 civil-minute
cooldowns and existing activation metadata. All residential wall-window panes have
curtain IDs; private states are seeded, common curtains start open. Individual
curtain state uses compact synchronized 24-bit masks and the existing glass mesh
(originally 70% closed opacity; 95% in v100). Housemates can disagree. See [behaviours](BEHAVIOURS.md#idle-inspection-v98)
and [interactions](INTERACTIONS.md#residential-curtains-v98). Target GPU and live
Colossus browser measurements remain outstanding.

## Workplace distribution (v97, superseded by v103)

After fitting a city's roads and lots to dry land, generation tries one
refined placement if same-category workplaces are crowded. It prefers roughly
one and a half block pitches of separation (up to 100 m), including across
different restaurant designs. Valid frontage, footprint, access, the existing
dry-land reservation and per-city inventory still take precedence. If space
is scarce, the farthest valid frontage is considered; the original plan wins
if any placed model/reservation counts change or crowding does not improve.
Single-street towns, housing and parks retain their normal placement rules,
and rural placement is unchanged. New employment categories can opt in
with `disperse: true` in the shared building catalogue. This requires a new
Generate; existing islands are unchanged and no per-tick work is added.

## Building hovertext visibility (v96)

Building labels default on (still toggleable in F3), with their own
conservative building-volume gaze and 220 m surface-distance range.
The roofline anchor remains when it fits the screen; for nearby
tall buildings keep the label at the visible edge. Label size scales
with view distance. Selection runs at 10 Hz, displays up to four
non-overlapping labels, and retains at most twelve textures. The map
view and disabled overlay clear all label resources. The NPC name-tag
rules and server data are unchanged.

## Restaurant catalogue and table-service circuits (v95)

Four additional low-poly restaurants join the existing Restaurants
category: two fast-food designs (one counter worker and one cook each)
and two family restaurants (two cooks and three servers each). The
mixed category's requested employment preview reports the minimum
and maximum; the generated employment capacity still comes from actual
lots and roles. New round tables and upholstered dining chairs are
normal reusable showroom furniture; each chair has an individual sit
slot. Customers use the same meal/leisure destination and occupancy
checks as existing venues. The work-station circuit metadata now allows
custom status labels and approach ordering: restaurant servers visit
every table from separate reserved counter stations, return between
circuits and use ordinary shift/lunch/lighting rules. Table service
is a movement/status activity, not an order or economy simulation.
See [BUILDINGS.md](BUILDINGS.md#restaurant-variants-v95).

## Small house catalogue (v94)

House5–House8 extend Small Houses to eight seeded variants. Each new
house has two sleep slots and compact dimensions, light furnishings,
and the same door, bed, seat, light and occupancy handling as existing
homes. One has an authored two-storey stair route. Explicit model keys
are supported in both city and rural lots. The Generate preview now
counts two spaces per mixed small house without claiming that every
space is a single bed; the default total is unchanged (1,011).
See [BUILDINGS.md](BUILDINGS.md#house5house8-v94).

## Medium house catalogue and roofline labels (v93)

Added four more Medium Houses (3–6), each with real three-person
capacity and a site footprint smaller than the bungalow. Two have one
double and one single bedroom; two have three single bedrooms. The
shared specification/compiler uses existing doors, furniture, stair
geometry, private lighting and bed-slot ownership. Medium Houses
selects among all six models; defaults and category count limits remain.
Generate now reports mixed medium-house spaces independently of the
actual single/double composition. Building hovertext is centred over
the roof or highest authored model detail; its 15/30/35 m visibility
thresholds apply to the new anchor. See [BUILDINGS.md](BUILDINGS.md).

## Small apartment catalogue and resident labels (v92)

Added four procedural apartment models (Apartments 3–6), with three to
seven storeys and 9–12 sleeping places each. A shared specification and
model compiler drive placement, stairs, apartment IDs, private lighting,
bed ownership and navigation. The existing Small Apartments category
selects all six designs without changing its limit or defaults.
The pre-generation mixed sleeping-place estimate remains ten per building;
the generated count comes from actual slots. F3 → Building resident
hovertext (default off) shows each building address plus its assigned
residents and occupations using the NPC tag distance/gaze thresholds.
Static roster indexing includes residents beyond the client's stream.
See [BUILDINGS.md](BUILDINGS.md#more-small-apartment-designs-v92).

## Shared leisure visits (v91)

Removed the special Unit 502 pub route and its scheduled pub window.
Generation plans only ordinary work/walk routines, and the N-panel
`npcFocus` record is observational. Free-time visits are now available
to every active housed resident during gaps in either kind of work schedule.
Pubs, restaurants and parks share the recipe and `leisureTrip` route worker.
Activity types are weighted by seeded preferences and a separate draw
chooses among the nearest three destinations of that type. No capacity
check takes place before travelling. Full indoor venues wait up to ten
running-world seconds for seats and then try a different venue directly,
with at most two redirects if a valid round trip fits the next obligation.
Park visits can relax standing. Restaurants relieve hunger with the
existing abstract meal action. Lunch also chooses among three nearest
destinations, while retaining its coverage, shift return and standing-meal
fallback rules. The worker retains entrance-pair route caches, and
the main thread retains the single bounded queue and authoritative claims.
See [BEHAVIOURS.md](BEHAVIOURS.md#reusable-free-time-visits-v91).

## Frontage-demand road cleanup (v90)

The previous reverse-delete check judged alternate lengths between arbitrary
road junctions and rejected any removal involving three or more attachment
nodes. This kept empty blocks between occupied neighbourhoods. The final
cleanup now tries connected vacant groups as well as individual optional
links. It evaluates shortest trips between the endpoints of actual occupied
frontage links and requested turnaround links, not junctions in empty fields.
The distance reference is fixed before the last cleanup pass, with a small
detour allowance (20%, minimum 30 m and maximum 60 m) to keep important
connecting corridors. Dijkstra shortest-path trees are cached; only sources
whose retained paths are affected by a proposed cut are recomputed. This is
a conservative road-centreline proxy for actual door-to-door navigation,
not a traffic simulation. Connectivity, occupied roads, requested
turnarounds, positive inner edges and no new bare road ends remain required.
Corner rounding, lot placement and live NPC behavior are unchanged.

In four size-10 one-city tests using the Generate preset with 100% density,
65% Wonky and 3 cul-de-sacs, v90 removes an additional 880–1,597 m of road
versus v89, retaining all 288 access paths in each (4 m grid; population 0).
For Meadow, extra cleanup removes 1,424 m, dropping crossroads from 218 to
172. Building access, complete curb joins and positive road-strip dimensions
are covered by regression tests. All calculations run in generation only;
visual testing on Colossus remains outstanding.

## Vacant loop trimming and rounded post-cleanup bends (v89)

The leaf-reconnection fallback no longer restores a whole empty road
component to close one end: it selects the shortest available closed
excursion in the original graph. A second cleanup transaction removes vacant
links and any resulting empty tails together, discarding disconnected empty
components. Occupied frontages, requested circular turnarounds, existing
connectivity and the absence of new bare ends are mandatory. Two-attachment
detours are removed only if the remaining connection is no longer than the
removed excursion; building-serving loops remain where needed. The existing
miter safety check also applies to each accepted removal.

For nonzero city shape, `roundPrunedCorners` in `city-layout.js` rounds
eligible post-pruning right-angle bends using tangent-matched nine-chord
curves. It tries 12, 10, 8 and 6.5 m trim distances, across short tangent
leads where necessary. It checks lot footprints, driveway/door access,
adjacent pavement, positive-width miters and gentle heading changes.
If an arc cannot fit, the original complete corner remains. Zero shape
stays orthogonal; original requested turnaround rings stay unchanged.
Street chains, road lights, paint, geometry and navigation all consume
the final road list. This is generation-worker work only; no per-frame
or NPC behavior changes. The road-cleanup stats count additional empty
links, metres removed and rounded corners. Live visual testing is pending.

## Looped roads and complete corners (v88)

The first road-cleanup pass could produce a tree-like connected network,
with bare dead ends and missing outside corner wedges. After connecting
all occupied links, the generator now restores the shortest useful
original corridors between dead ends (preferring nearby pairs) or back
to the surviving network. The original graph contains no bare ends
except the one-street size-1 town; requested circular turnarounds retain
their access and count. Existing lot positions and routes to frontages
are retained. Where a junction becomes a two-way bend the shared road
strip miters are recomputed without moving the centreline. If the inner
edge would become inverted, retain another original link and close any
new ends. This uses the existing mesh builder and sidewalk navigation
surface with no additional draw batch. Long intra-city NPC journeys
(200 m or more) fall back to the existing wider/coarser long-distance
grid if both fine-grid searches fail.

For the 45-building, size-10 Meadow example with shape 65 and three
turnarounds, 8 accidental ends are reconnected, 32 of 200 original
junctions survive, and 11,964 m of road remain removed. Tests check
matching outer curb edges, rays striking asphalt and concrete in the
former missing corner, short tangent safety, connectivity and routing
across the sparse city. A separate 18-city check (six seeds, three
shape settings) found no bare ends, inverted strips, ungraded corners
or unmatched two-way joins. All 281 Node tests pass. Live visual inspection is outstanding.

## Connected city road cleanup (v87)

After the final city fit and building placement, `road-cleanup.js` traces
the road pieces as whole junction-to-junction links. It preserves frontage
links (including driveways), short local connections between developed
junctions and requested cul-de-sacs with their access junctions. It joins
the remaining protected components by shortest additional road paths,
then drops redundant empty branches and block loops. Curved links are
kept intact; disconnected runs get separate street IDs for paint and lamps.
The original reserved and graded district, lot positions, seed and capacity
are unchanged. Vacant blocks become open grass. Streetlights and
navigation use the cleaned network. Each city has `roadCleanup` diagnostics
for removed links/metres and junction counts before/after. The Road to
houses slider and ratio calculation are gone; older presets carrying that
field are accepted and ignore it. No new client work or simulation loop.
All 278 Node tests pass. A size-10 Meadow city with 45 buildings and three
cul-de-sacs retains 23 of 200 junctions, removing 12,782 m of road while
preserving all frontages and a route between distant lots. The default
two-city preset (4 m test grid) retains all 302 Urban buildings and removes
2,223 m of road. Live visual checks on Colossus remain outstanding.

## Size-aware bench seating and hospital waiting (v86)

All standalone benches derive independent seat slots from installed length:
three at 2.1 m or longer, two from 1.4 m, one below that. The depth axis is
used for backless benches. Parks now have 12/24 seats, and the narrowed
1.85 m apartment bench still has two. The hospital lobby has five benches
with 15 seats; no added ward beds, jobs or residents. Patients reserve a seat
only after their worker-planned commute is valid, actually sit for seeded
1–12 civil hours, then wait on that bench until a ward place and indoor
route are available. The oldest ready waiter is preferred, and a bed is
reserved atomically before transfer. The bench is released on standing. Ward
stay durations, discharge cooldowns and shift-team protections are unchanged.
The generic assignment actions and buildingTransfer route job can be reused
for future temporary routines; no path search runs synchronously in the
simulation loop. Inspect hospital wait states with N.

## Rounded city diameters (v85)

The same road graph now fills a circular-envelope arrangement of connected blocks rather than a rectangular strip. Zero shape maintains regular orthogonal streets; Wonky introduces perimeter variations, rounded road curves and staggered blocks. Size targets the maximum extent across the broad district in street-grid coordinates; orientation, perimeter and actual terrain make it approximate rather than a perfect circle. Single-city placements favour the island centre, try a round or mildly oval layout, and reduce diameter rather than forcing a narrow strip. The Generate diameter slider is count-limited in both client and server, with actual generated diameter shown after placement. Rural lots use the actual padded city mask rather than the whole bounding rectangle, so unused corner land remains available with clearance from city pavement. All existing road, sidewalk, building, NPC and collision checks remain.

## Central city land and aerial spawn (v84)

Removed the fixed spawn pad, fence/lamp props, vegetation and parking exclusion, grading shield and settlement/rural placement exclusions. Urban generation takes precedence over rural prison reservations. Multiple-city placement softly favours spacing across the island and can retry an organic outline when an existing city limits frontage. The host now appears already piloting the gyrocopter at map centre and Y=130 (greater only for collision clearance); other players and animals find safe dry ground after the island is built. Re-generation assigns the current host the pilot seat. If the pilot leaves midair, the aircraft returns to clear ground with its passenger. All existing flight and boarding controls remain.

Generate displays live requested job capacity and student places using the shared role catalogue, plus actual filled/vacant jobs and student capacity in its current-island summary. The role catalogue is now browser-served as well as server-imported; no duplicated shift counts.

## Unified settlement generation (v83)

Removed the tier-specific village layout and separate demand-sized city planner. City count plus size now drive the same road graph, then the existing lot allocator reserves per-city buildings and fills available frontage. Size 5 is the two-city UI default; old presets without a city size are migrated to a common size. The generator tries full length with alternate proportions before reducing the size when terrain, water or reserved sites constrain placement. Older sections below document historical implementations, not current settings.

## Irregular city footprints and cul-de-sacs (v82)

Generate exposes **Cul-de-sacs** (0–10 target per city; defaults to 3 in
the UI, 0 for legacy API presets). The slider works even at zero Wonky.
The original rectangular layout is preserved when both controls are zero.
Villages are unchanged. A cul-de-sac is a single approach connected to a
24-chord mitered circular road around a small central island. Some replace
nonessential interior connections and some extend the perimeter; road
clearance and graph connectivity constrain the actual count.

Wonky now changes the width and lateral position of entire rows of blocks
to produce visibly tapered, offset silhouettes rather than rectangular
grids with clipped corners. The road-first lot allocator gives some
small footprints priority on curves and turnarounds, rotating buildings
and checking complete footprints and entrance paths. Large lots still
consider any suitable frontage.

Organic city terrain reservations use grid-aligned row intervals around
actual cell, road and lot envelopes, including a dry-land margin.
Two cities' reservations cannot overlap. A smaller serialized footprint
allows natural vegetation in unused corners. The old bounding boxes are
retained for rural-lot separation and backward compatibility.
Regenerate the world to apply these settings. Capacity and cul-de-sac
count remain terrain- and geometry-limited; live browser testing is
still required.

## Road-first organic cities (v81)

Replaces the v80 nonzero city-shape algorithm. Zero retains the exact
legacy rectangular generator; villages are unchanged. The existing
Rectangular ↔ Wonky slider now controls unequal block dimensions,
seeded lateral shifts, clipping of end blocks and the merging of some
adjacent blocks. Streets may be shorter than their neighbours.
Right-angle bends at degree-two corners become nine-piece circular arcs;
between junctions, smooth cubic connectors have straight tangent leads.
Intersections meet at right angles rather than using abrupt bends.

`city-layout.js` constructs the connected road graph first and traces
logical streets. Road pieces share mitered edges; the same serialized
strips are used for rendering, lights, grading and pedestrian navigation.
All verges, including curve chords, supply potential building lots.
The generator reserves large footprints first and fills remaining space
with smaller buildings. Indexed convex polygon tests reject pavement,
sidewalk, building and access-corridor overlaps. Doorways are aligned to
the actual road segment, and driveway sites require space for both access
points. Lot spacing derives from the existing density and randomness
settings; road-to-houses scaling is approximate for organic grids.

City capacity remains subject to dry land and feasible site geometry.
Regenerate to see the change. Live hardware testing remains necessary.

## Angular and curved city streets (v80)

Generate → Settlements includes **Rectangular ↔ Wonky** (0–100%). The
UI preset defaults to 65%; old API presets and explicitly rectangular
cities retain the original grid at 0. Villages are unaffected. Straight
building frontages shift laterally and the two perimeter edges taper
independently. Cross streets connect successive frontages; selected outer
spans gain 3–5 short chords of a gentle outward curve from 25% upward.
The seeded drift, taper and bow slopes are bounded below 1:1, so actual
road-to-frontage junctions remain at least 45°. A bend within a single
street is not an intersection.

Road pieces share mitered pavement and sidewalk edges, using the existing
road mesh. Logical cross-street IDs keep lamp allocation and paint dash
spacing continuous across their pieces. The renderer filters disjoint
pavement cuts before clipping. Navigation indexes the same mitered
surfaces. Lot widths reserve the swept road clearance for both sides of
each frontage; convex interior strips plus road footprints keep grading
flat at bends without passing a concave polygon to the terrain grader.

On the Meadow UI preset (2 m grid), 0, 65 and 100 all placed 302 urban
buildings, 1,000 housed residents and 122 road lights in two cities.
At 100 the smallest measured junction was 65.5°. Terrain fit can still
reduce the number of buildings for other seeds or settings. Regenerate
to apply the new shape. Live browser and target-machine checks remain
outstanding.

## Road-network streetlights and live resident activity tags (v79)

Streetlights use 80% of the former frontage-based count (rounded per
settlement), distributed by road length, including streets without buildings.
Poles alternate verges where possible and avoid junctions, entrance paths,
driveways, buildings and tree trunks. Fixed spawn-area lights remain unchanged.
No new random draws or changes to lot placement or world-state networking.
Regenerate the island to see the new placement.

Resident overhead tags include a separate current-action line sourced from
the existing server snapshot, and dormant sleepers show Sleeping. Existing
role, workplace and temporary status are retained. Canvas textures are
redrawn only for visible tags when text changes; distance/gaze and occlusion
culling remain in effect. Animals retain their existing tags.

## Occupancy-driven light switching and floor depth (v78)

Colossus tracks actual private-home and assigned workplace presence at the
interior boundary. The last resident outside turns off their home circuit;
returning residents relight it. Sleeping/dormant housemates count as present.
Ordinary workplaces start closed if staffed but empty, turn on for the first
employee to arrive, and turn off after the last employee leaves, including
offsite lunch. Schools count students as occupants too, and now have master
switches alongside furniture stores, pubs and Burger World. Continuous shift
facilities and shared apartment lights are unchanged. Manual player control is
retained, and an occupied player room is not darkened by NPC departures.
Automatic events use the same authoritative power executor and 80% residential
porch follow policy, without a switch detour or new pathfinding.

Apartments 1 had a foundation top exactly coplanar with the ground-floor
slabs and facade trim coplanar with each upper floor/deck. Move the foundation
top to the slab underside and lower trim tops by 3 cm. No new render pass or
change to the authored walking elevations.

## Residential porch-light following (v77)

The six private-house designs use independent porch circuits derived from
the existing master switch. On an actual master transition, an out-of-sync
porch has an 80% chance to follow (including turning back on); otherwise it
retains its existing state. Server-seeded per-house transition counters reset
with the island. NPC and player switches share the same rule; no NPC activity,
switch, draw call or new wire message is needed. Apartment common entrances
and commercial circuits are unchanged.

## Individual resident walking speeds (v76)

Give each human a stable seeded walking-speed percentage, 85.0–105.0% of
the existing 1.8 m/s base, in 0.1 percentage-point steps. Store it in the
resident record and derive the actor's movement speed once when created.
All shared walking actions and optional outing/meal timing use the same
speed. Manual player work retains the base speed. This reduces synchronized
walking stacks but is not crowd collision or passing logic.

## Apartments 2 stair lighting and residential seating (v75)

Mount the open stairwell fixtures on the rear wall instead of unsupported
ceiling positions. Replace the living-room chair with a compact wall bench.
Add a reusable low-priority stay-at-home activity for reachable private
seats, with prevalidated round trips, ordinary seat occupancy and
clock-bounded relaxation. Work, sleep, park visits and temporary routines
retain priority.

## Apartments 2 — Art Deco (v74)

Add the compact six-storey design chosen by the user: a common ground lobby
and one double-bed apartment on each of five upper floors, with independent
unit lights, shared stairs and reusable interaction points. Art Deco is a
preferred architectural style for future building designs. Both apartment
models contribute ten places to the existing Small Apartments slider; the
requested counter reports the mixed apartment places separately. See
[the building kit](BUILDINGS.md#apartments-2-art-deco) for the model contract.

## Building interior visibility and integrated graphics panel (v73)

The F3 panel now combines graphics settings and comparison options in two
columns, retaining the compact metrics-only monitor during pointer lock.
Shadows have one Off/Medium/High selector. The new interior/floor visibility
checkbox is independently testable and defaults off. Worker-prepared grouping
metadata is static; the client uses current camera and doors to prove
occlusion, preserving glass, openings, and all NPC/interaction behavior.
Shadow refreshes and map view retain complete geometry. See
[Architecture](ARCHITECTURE.md#rendering-and-controls) and [the building kit](BUILDINGS.md)
for the authoring contract. On the 50-apartment street-view automated fixture
building triangle submissions fell from 1,679,400 to 1,257,480 with six to
24 camera-frustum batches. That is not a measured FPS improvement; compare
street, indoor, and busy aerial views on actual client hardware.

## Background world generation (v72)

Generate builds the replacement world in a worker while the current island
keeps running. Terrain, lots, bed/job assignment, resident routine and meal
routes, and the downloadable JSON are prepared off the main thread. The
worker then becomes the new island's dedicated runtime route worker.
Only the host can request generation; one request at a time. A failed
generation leaves the old island intact. Players still respawn on the new
island when it is ready.

## Background pathfinding and peak timing (v71)

A dedicated Node worker runs expensive live park and hospital routes.
The reusable `island.pathfinding` queue accepts up to 64 outstanding tickets,
one search at a time, with admission priority. Static route caches live in
the worker. Results never mutate authoritative state; the simulation
rechecks actor/bed/schedule eligibility before starting a routine. Map
regeneration cancels pending routes and terminates the previous worker.
Short interaction detours remain synchronous; generation-time planning moves to the worker in v72.
See [background pathfinding](BEHAVIOURS.md#background-pathfinding-v71) for future
providers. F3 now exposes 10-second step/update/gap peaks, the map-lifetime
peak update, and worker running/queued, result counts and calculation times.
The whole-update budget is approximately 33 ms. A high worker route time
does not imply the server update itself was blocked.

## Public parks and comfort (v70)

Small Parks (Pocket Park, 12 × 12 m, eight seats) and Medium Parks (Town
Square, 32 × 28 m, sixteen seats) are independent Urban/Rural categories.
Both use the same instanced building shell and interactive two-slot benches,
with no doors, interior light circuits, job or residential capacity. The
existing Generate preset is unchanged (new counts default to zero). Add
parks via the new sliders. See [BEHAVIOURS](BEHAVIOURS.md#public-parks-and-comfort-v70)
for the reusable park destination contract.

Active residents can take a break there from home or work. Comfort need
increases during waking hours and recovers during sleep or park rest.
High comfort need outranks voluntary outings; work, sleep, and medical
overrides retain priority. Park leisure checks are staggered, at most one
visit per dawn-based day, and only start from home if the estimated round
trip, seating and rest fit the next obligation. The server caches routes
and now queues new leisure connections on the dedicated v71 pathfinding worker.
The existing proximity/visibility/batching/delta optimizations still apply.
No dedicated park employees or extra population. Park lunch uses the
existing shift coverage, route and hunger mechanics.

## Temporary routine overrides and hospital admissions (v69)

Patient is no longer a job. A clock-gated provider admits existing active
residents to real ward beds at safe home boundaries; beds are reserved
before departure. The reusable temporary override controller suspends
daily routine selection without modifying the permanent resident record.
Patients follow validated door/stair/sidewalk paths, lie down, stay for
6 civil hours to 7 days (weighted toward shorter stays), receive abstract
meals, release the bed at discharge, walk home, and resume normal schedules.
Target 40–80% occupancy, stagger facility checks, prevent immediate
readmission for 2–4 days. Explicit shift-team workers are temporarily
ineligible to preserve continuous staffing. No special population cap.
The compact override status and shared bed reservations participate in
existing proximity streaming/network deltas. Human name tags include
smaller job/shift, workplace and temporary status/destination in the
same lazy texture; culling thresholds are unchanged. See
[BEHAVIOURS](BEHAVIOURS.md#temporary-routine-overrides-and-hospital-admissions-v69)
for the generic provider contract. Prison sentences, illness, treatment,
relief staffing and mid-routine interruptions remain future work.

## Lunch breaks and resident needs (v68)

All ordinary and explicit work shifts have a seeded lunch window near the
midpoint, including overnight shifts. The generic work action runs a nested
break, then resumes its original seat/standing pose or ward rounds. Restaurant
and pub meal destinations are registered in navigation.js; one nearest
reachable venue per kind is cached per workplace, with station-specific
route connectors. Choices weigh individual preference and route distance,
current seat availability and enough time to return. Meals last 60–90 running
seconds with the clock's existing day/night acceleration. Actual dining
seats are claimed by the existing interaction system, with nearby seat fallback;
if occupied on arrival and no alternative is found in ten seconds, the
resident eats standing. If no appropriate destination, insufficient shift
time, or no coworker can provide coverage, eat at the station. Patients eat
at their beds. Explicit shift teams allow at most one off-site break per
building and check actual colleagues' scheduled availability. This preserves
building-level coverage, not continuous staffing of every specialty.
Work reservations remain held; off-site breaks don't count as on duty.

The new server-side `npc-needs.js` registry includes hunger (0–100;
higher means hungrier). Active humans accrue hunger once per changed world
minute, more slowly asleep, and eating reduces it. Idle hungry residents
may eat an abstract meal at home. Needs pause with the simulation;
snapshots use five-point hunger bins and only changed lunch state is sent
by deltas. N debug includes hunger, lunch destination/status and global
lunching/away counts, listing streamed lunching residents first. The original
cyan route remains the main commute/outing. No economy, food props,
nutritional modelling or eating animation yet. See BEHAVIOURS.md for the
park destination provider contract.

## NPC name-tag culling and three-person medium homes (v67)

**F3 → NPC name-tag distance culling** defaults on. NPC names are eligible
within 15 m of the rendered camera, limited to the central 8° gaze cone
between 15 and 30 m, and hidden beyond 30 m. Distances include altitude.
This gates the separate active name visibility test, not body visibility or
animation; the server and transport are unchanged. Dormant resident and
animal labels use the same distance policy. Canvases/textures are created
only when needed and released outside a 35 m retention radius or when
their actor is removed. The independent **NPC tags shown / textures** metric
counts selected visible sprites and allocated textures, not actual
camera-frustum draw calls. Debug and furniture labels still use the original
world-tag path. Unchecking restores distance-unlimited NPC name tags, with
the existing visibility culling still applicable.

Both medium-house layouts now have a double bed in the original bedroom
and a seeded single in the other bedroom, with stable bed placement IDs.
The shared home-bed layout drives visual instances, collision, sleep
interactions, capacity and ownership. Both upstairs bedroom doors in
Medium House 1 route to the existing staircase; every bed retains foot
approach and wake-up points. Small houses still have two single beds,
and double sharing still requires a male/female pair. The existing Generate
preset slider values stay unchanged; requested capacity becomes 1,011
(989 single beds, 11 doubles), up from 1,000. Actual capacity still depends
on placed buildings and compatible occupancy. Regenerate to apply the new
housing layout and assignments. Live LAN frame rates and visual results
remain to be measured.

## NPC animation LOD and Generate preset (v66)

The user's street-level v65 comparison on Thinker showed fewer submitted
building triangles (2,485,528 → 1,953,004) but 126 → 150 total calls and
521 → 416 render FPS. Visible NPC counts also changed (2 → 9), so it is
not a fully controlled benchmark. Spatial building batching is now
**off by default**, but still available for A/B tests on other machines.

**F3 → NPC animation LOD** defaults on, independently of batching, culling
and networking. Visible active residents use actual 3D camera distance:
full-rate inside 15 m, 30 Hz at 15–40 m, 15 Hz at 40–80 m, 8 Hz farther.
The ID-staggered absolute time buckets skip repeated joint and flat
contact-shadow evaluation, while the interpolated root position, yaw and
label update every frame. Movement/rest transitions, changing seat/bed
anchors, pointing, LOD-band changes, renewed visibility and batching
rebuilds refresh immediately. No new meshes, no server changes. Three.js
still traverses world matrices and skins the meshes; this only reduces
pose evaluation and contact-shadow updates, not draw calls. The new
**NPC pose updates / reused** row counts full evaluations versus held
poses for the sampled frame. Distant limb motion is intentionally stepped;
actual FPS and visual quality still need LAN/browser testing. Automated
tests cover both mesh modes, cadence, staggering, immediate transitions,
cached shadows, interpolation and toggling. All 218 Node tests pass,
including the recursive HTTP browser module smoke test.

The Generate startup and Defaults button use the user's screenshot
settings, including two cities, population 1,000, 58 cars, 219/20
urban/rural small houses, 3/8 medium houses, 50 urban apartments, 8
restaurants, 3 schools, 2 hospitals, 1 police station and 1 furniture
store per city, and one rural prison. Terrain hills 15%, peak 35 m,
roughness 10%, grid 2 m, radius 435 m, coast 100%, zero lakes, lake size 1;
trees 60%, subtype 100%, rocks 35%, ground cover 100%. Road ratio 100%,
density 65%, layout randomness 50%. The seed and API fallback defaults
are unchanged. Tested the `Meadow` preset: two cities, 1,000 actual bed
places, 1,000 housed residents. New defaults request 302 urban and 29
rural buildings; placement is still seed/terrain dependent.

## Spatial building batching (v65)

The user confirmed v64 reduced observed inbound WebSocket traffic to
50.7 KiB/s at 1,000 active, 266 streamed and six changed NPC records,
versus an earlier 4,718 KiB/s at a different viewpoint. 102 render FPS,
over four million triangles. Not a controlled benchmark.

The browser now lazily subdivides expensive building instance meshes into
128 m horizontal grid cells. Source meshes retain the original transform
and circuit arrays. Chunk meshes share original geometry vertex attributes
and materials; only their instance transforms and per-instance attributes
are copied. Door edits update copies and invalidate affected bounds; light
switches update the relevant circuit attribute, without duplicated lamp
metadata. This covers opaque shells/furniture, windows and door leaves,
including patio panes and residential bed variants when their batches
meet the 8,192 triangle threshold. Smaller/single-cell batches stay global.
At 100 ms intervals use the selected camera to estimate savings; retain the
original batch when splitting adds calls without enough savings, using
8,192 saved triangles per additional call as a starting heuristic.
Native frustum testing remains in control per render pass; shadows are
not clipped by main-camera visibility. No per-frame re-baking or new
dependency. Both representations are kept in memory for the A/B toggle
(default on), with only one drawn for each source mesh. Shared materials
and geometry objects are disposed once on landscape disposal.

**F3 → Spatial building batching** toggles this independently. Building
tris / batches reports camera-only submitted building triangles and
visible/selected batches. The existing total triangle/call rows include
other objects and shadow passes. Regression on Meadow (300 small houses,
50 apartments plus services, one dense city) with a street-level camera:
1,714,740 → 326,760 submitted building triangles, 26 → 26 visible
building draws (~81% lower triangle count). Wide map view kept the same
69 draws and 2,424,668 building triangles. Aerial view 2,420,504 →
2,354,872 building triangles, 63 → 67 building draws. These are frustum
counts, not actual GPU timings. Additional tests compare all instance
attributes and matrices after light/door edits, switching modes,
re-enabling, wide-view fallback and separate shadow-style frustum bounds
on 100 apartment buildings. All 214 Node tests pass. LAN browser FPS, transparency ordering and
visual shadow quality remain to be checked by the user. Z-fighting and
NPC animation LOD are left untouched for independent tests.

## NPC network delta updates (v64)

The user measured 1,000 active residents on Thinker at up to 539 render
FPS indoors, 164 outdoors at night, and a worst observed 87 in morning
traffic. Outdoors the incoming WS rate was about 4,700 KiB/s (298
streamed residents); up to 4,971 KiB/s with 392 streamed during daytime.
These are user observations, not controlled benchmarks.

Added per-connection field-level JSON deltas after interest management,
with complete keyframes on initial opt-in, regeneration and re-enable,
and explicit actor and optional-field removal. First contact remains
compatible with older full-snapshot clients. No changes to the 1,000
active cap, proximity radius, simulation or rendering. Global debug,
staffing counts and remote work reservations are cached and transmitted
when changed. The browser reconstructs complete immutable-by-convention
records before the existing rendering/interaction pipeline, including
while downloading the map. No position quantization or new dependency.
See [Architecture](ARCHITECTURE.md#scripted-npc-simulation) for the
packet layout. F3 → NPC network deltas (default on in the new browser)
can be toggled without regeneration; NPC wire records and WS KiB/s show
the immediate packet record count and payload rate.

Synthetic test: 400 streamed residents, 160 moving at each of 30
simulated snapshots, 3,470.6 → 325.9 KiB/s (90.6% reduction), excluding
the initial keyframe. Exact reconstructed JSON equality. WebSocket
integration exercises independent clients, toggles, re-entry and
revision changes. Actual 1,000-actor fixture with proximity streaming disabled also compares
complete decoded state against the full snapshot across 30 simulated
dusk updates: 8,811.4 → 45.0 KiB/s (99.5% reduction), excluding the initial
keyframe. Most actors are stationary at dusk; not a rush-hour benchmark.
All 211 Node tests pass.
Live LAN and browser FPS/traffic comparison remain outstanding. Z-fighting
fix and animation/building optimizations are separate future tasks.

## Apartment inventory limit (v63)

Small Apartments now accepts 0–50 in each Urban and Rural slider, including
legacy Apartments 1 settings. Each building houses ten residents; no NPC
cap/geometry or allocation change. The city planner's grouping by lot
depth intentionally places similar-sized apartment buildings on the
same frontages to minimize unused ground. The user asked why this happens;
the layout policy remains unchanged pending a decision on mixed-use
street layouts. On Meadow, a 50 Urban + 50 Rural apartment-only fixture
tests 1,000 actual bed spaces. All 206 Node tests pass. The user's v62 screenshot showed about
185 render FPS, 608 active residents and 193 streamed; not a controlled
benchmark.

## Cities and tighter density (v62)

The user found that one huge village could not hold the requested 300+
houses (the pre-existing limit is 60 total lots), leaving only 182 active
residents. Added the Cities slider (default 0), using the same Urban/Rural
and Per village/city counts. Cities have no preset maximum road or lot
count. The city planner packs similar-depth lots on shared frontage
streets, balances the frontage widths in metres, joins a grid of cross
streets, and tries multiple proportions and orientations on dry land.
The fit can shrink the requested lots if terrain, spawn, coastline, water
or other districts prevent a larger plan. Explicit missing Urban requests
remain unplaced rather than automatically creating Rural buildings.

The shared density curve through 65 is unchanged; higher settings now
progressively suppress the extra gaps and setbacks due to layout
randomness. At 100, a minimum 1 m lot gap and 1.2 m setback beyond the
sidewalk remain, along with the existing building envelope, path, parking
and road clearances. No separate city-only density slider or override.
The original settlement size limits, seeded category selection and NPC
optimization switches remain unchanged. City addresses use City N.

On Meadow, with 4 m grid, no lakes, one city, density 100, 300 small
houses, 20 apartments, one hospital, one police station, one prison and
four restaurants, the generator placed every requested lot and supplied
800 beds. A synthetic dry terrain test fits 1,000 houses with more than
20 roads (not an actual island capacity promise).

A separate server-side v62 stress test used Meadow, 4 m grid, no lakes,
island radius 435 m, coast variation 0, density 100, one city, 400 small
houses, 20 apartments, one hospital, one prison, one police station, four
restaurants, one school, population 1,000. All 428 buildings fit; the
city had 15 roads and a roughly 400 × 320 m bounding pad, 1,000 beds and
exactly 1,000 active residents including all 22 shift workers (11 on
duty). Generation and route planning took about 41.5 seconds on the
development host; 120 simulation ticks and proximity projection passed
with 58 NPCs streamed to the player at spawn. Not a full-day or live FPS
benchmark. Visual validation and real performance remain to be tested
on Colossus/Thinker. All 205 Node tests pass, including new high-density,
city overlap, road connectivity, urban/rural quota and staffed city regressions.

## 1,000 active residents and checkpoint workstation (v61)

The user reported that v60 ran at about 50 FPS on a 2014 Core i3 NUC with
8 GB RAM with the optimizations enabled, versus roughly 1 FPS without
them. User observation, not a controlled benchmark.

The common active-resident limit is now 1,000, the maximum Generate
population. All jobs and shift teams are included, with the existing
bed and route requirements. Mesh batching, visibility culling, proximity
streaming, the 120 Hz simulation and 30 Hz snapshot timing are unchanged.
The larger stress map requires enough actually placed, reachable beds.

The reusable checkpoint room now includes the catalogue pedestal desk,
computer terminal and office chair facing the front window. The installed
chair is Guard station index 0, replacing its old standing window-counter
work slot; two shift employees share it, and the three yard posts remain
unchanged. No increase in guard job capacity. Existing access and stairs
remain usable. Player and NPC work use the same seated reservation.

The regression uses the Meadow seed, 4 m grid, no lakes, four large
villages, 50 urban small houses, 20 urban apartments, eight restaurants,
one hospital and prison per village, four police stations, 300 rural
small houses, 20 rural apartments and population 1,000. Actual capacity
is 1,100 beds. All 1,000 get homes and validated active routines, with
88 shift workers (32 hospital, 24 police, 32 prison), 44 per team.
The focused server-side test generated the island and advanced 120
ticks; it is not a full-day 1,000-actor performance benchmark. The
small two-team fixtures exercise complete schedules and handover. Browser
appearance, LAN FPS and Colossus performance still require a live test.
All 201 Node tests pass, including the 1,000-actor snapshot and the
per-client proximity-filter/full-list toggle.

## Police and prison day/night staffing (v60)

The user reported roughly 150 FPS at the worst outdoor viewpoint and up to
700 FPS indoors on the v59 optimized client. These are observations on
Thinker, not a controlled benchmark.

Police stations now offer one Receptionist and two Officer positions per
shift (six employment slots total); prisons offer four Guard positions per
shift (eight employment slots total). Both use the existing generic shift
definitions and bounded handover, with the same physical workstation
indices for both teams. The hospital's two teams are unchanged. All
workers still count toward the strict 500 active-resident limit; no
population or role exemptions, new geometry, or rendering changes.
Full staffing requires enough assigned, housed, reachable active workers.
A shared station may be briefly vacant while the successor takes it.

The production police/prison fixture walks both teams through a full
world-day cycle, verifying 14 employees, seven physical posts, sleep,
work, relief, and no simultaneous occupation of any shared post. The
650-resident stress fixture reaches exactly 500 active, including 32
hospital staff and 18 police staff at the three successfully placed
stations. All 201 Node tests pass. Live validation on Colossus/Thinker
is outstanding.

## Common 500-resident cap and reusable workplace shifts (v59)

The user requested removal of the hospital cap exemption. The route planner
now caps the entire human actor list at 500, including both teams at every
hospital, students and patients. A real assigned bed and validated route
are still required. Shift positions compete for residents alongside all
employment roles; student/patient assignments follow regular employment.
Activation uses the existing distinct-home preference for all workers, no
hospital-specific priority. The same commute-distance policy applies to
all jobs (within a village, allow valid longer commutes; outside villages,
retain the 160 m gate). No extra population is generated for shifts.

[workplace-shifts.js](../workplace-shifts.js) now declares all workplace roles.
Use `shiftedRole` with ordered, named shifts, seeded time ranges, physical
station indices per shift, and optional bounded handover minutes. Employment
slots are distinct from physical station indices; a successor may reuse a
station without adding geometry and commutes prior to claiming it at the
validated approach. The generic shift runner handles recurring civil work/
sleep windows, initial on-duty placement, and relief links (no bitwise slot
pair or hospital-specific scheduler). Hospital roles retain their existing
separate physical carts and day/night staffing. Police and prison defaults
remain as before, but a regression configures two teams in both workplaces
using the seven existing work stations, and walks/sleeps/works both teams
through a complete world-day cycle with no double booking or significant
handover gap. See [shift authoring](BEHAVIOURS.md#reusable-workplace-shifts-and-multi-stop-rounds).
The N overlay now reports generic shift-worker totals. Crowd avoidance,
live timetable editing and job-specific tasks remain future work.

The Meadow stress fixture uses 4 m grid, no lakes, four large villages,
50 urban small houses, 20 urban apartments, eight restaurants, one
hospital per village, four police stations, 180 rural small houses,
16 rural apartments and population 650. All 650 housed; exactly 500
active including 32 shift workers, 150 dormant. All 201 Node tests passed.
A separate development-host synthetic timing sample generated the map in
20.8 s and advanced 21,600 ticks across 90 seconds from dusk and 90 from
early morning (~07:10 to 07:35). Mean 0.116 ms, p95 0.251 ms, max 53.6 ms
per tick; mean snapshot + projection + streamed JSON serialization
0.468 ms (includes off-toggle projection but not full-list serialization).
At one village center, 25–28 of 500 residents streamed, estimating
340 KiB/s at 30 Hz vs 4,622 KiB/s with streaming disabled. This is not a
worst-case commute/crowd, full-day 500-actor benchmark, or live network/GPU
test. Actual performance on Colossus/Thinker is outstanding. Keep all
three existing NPC performance switches on for the 500-resident test.

The user's v58 on-device screenshots showed 208 active, 51 streamed, 33
posed, 266 draws and 411 uncapped render FPS with all three NPC optimizations
enabled; initial unoptimized capture showed 9,236 draws and 16 FPS. Different
world times and FPS-cap settings preclude a fully controlled comparison.

## Per-player NPC proximity streaming (v58)

On Thinker with 208 active residents, the user's v57 screenshots showed
121 render FPS / 520 calls with batching and culling, vs 25 FPS / 4,880
calls with batching off but culling on, vs 18 FPS / 6,707 calls with both
off. GPU time stayed near 3–4 ms. Incoming WS payload was roughly
2,200–3,200 KiB/s. The different captures are not a fixed-time benchmark.

The server previously serialized every actor's full state to every
connection at ~30 Hz, regardless of client visibility. The new
`npc-interest.js` projection uses each authoritative player position:
120 m horizontal entry on foot, 180 m aboard a vehicle, and an extra
20 m exit buffer. A per-connection boolean `npcStream` message toggles the
projection; the browser's independent **NPC proximity streaming** Perf
checkbox starts on. Revision changes reset the interest set; reconnect
restores the checkbox preference. The full simulation, route planning,
population cap, doors/lights, players, vehicles and initial world download
are unchanged. The server still computes the full actor snapshot once;
each connection serializes its own projection. Global active/hospital counts,
the original debug route's actor state (even if far away), and distant
job reservations are available independently of streamed body poses.
The full NPC roster is still in the world definition. The other navigation
status rows list streamed residents. The browser creates rigs on entry and
disposes them and their interpolation tracks on exit, starting re-entry
from the current position. The original two render checkboxes are independent.
Distant visible residents can pop in at the streaming boundary, and entering
a crowded area can temporarily incur rig construction/shader work.

Perf reports NPC streamed / active, the server-confirmed radius and the
existing WS KiB/s and rendering statistics. At initial dusk in the v57 Meadow
fixture (232 active; 200 ordinary + 32 staff), sampling the same snapshot at
four village centers gave 19–69 streamed on foot and 33–87 aboard an aircraft.
The full payload was about 61.0 KB; walking payloads 6.7–18.8 KB (69–89%
smaller), aircraft payloads 10.4–23.4 KB (62–83% smaller). At 30 Hz these
represent about 197–552 KiB/s walking, 303–685 KiB/s flying, versus 1,788
KiB/s unfiltered. At spawn on foot four actors streamed, about 75 KiB/s
(96% smaller). These are synthetic initial-dusk comparisons, not actual
LAN throughput or live browser FPS; actor distribution and activity vary.
Dense areas may include most or all residents. No delta encoding, lower
simulation rate, or additional NPC rendering optimization is included.
All 198 Node tests passed, including two real loopback WebSocket clients,
revision/flight/boundary handling, reservation/debug preservation and
departure/re-entry rig disposal. Live Thinker/Colossus verification remains
outstanding.

## 200 ordinary active residents (v57)

Raise the ordinary active-resident cap from 50 to 200. Reachable assigned
hospital staff remain outside that cap: both day/night teams, eight staff per
fully staffed hospital. Housed residents without an active route remain dormant;
no extra residents or beds are generated to satisfy the cap. Leave NPC batching,
visibility culling, route planning, simulation frequency and networking unchanged
so the population increase can be measured independently. The user reported
approximately another 100 render FPS from v56 visibility culling on Thinker.

The regression fixture uses Meadow, 4 m spacing, no lakes, four large villages,
50 small houses, 20 apartments, eight restaurants, one hospital per village,
four police stations and 310 requested residents. Actual generation produced
274 housed residents, 200 ordinary active actors, 32 hospital staff (16 day,
16 night) and 42 dormant sleepers. The test checks roster/bed uniqueness,
snapshot coverage and finite positions after advancing simulation time.

A local single-player synthetic benchmark of this fixture measured generation
at 16.5 s, 43,200 simulation ticks (180 seconds each from dusk and dawn at
120 Hz) at 0.089 ms mean, 0.176 ms p95 and 26.95 ms maximum per tick.
Snapshot serialization at 30 Hz averaged 0.486 ms and 92,376 bytes
(115,111 bytes p95), about 2.64 MiB/s per client before WebSocket framing.
These measurements are from the development environment, not Colossus or
Thinker, and do not include a live browser or LAN connection or all-day load.
Watch generation time, frame time, simulation spikes and incoming WebSocket
traffic in Perf, particularly during commuting hours. All 194 Node tests passed.

## Active NPC visibility culling (v56)

Perf has a separate **NPC visibility culling** checkbox, on by default, and a
**NPC posed / offscreen / occluded** row. Active human body bounds come from
the authored joint reach, or the tighter authored lying pose. Use the actual
perspective camera after calculating its eye/chase/cockpit position. Outside
the frustum, or fully behind a single solid architecture blocker, the rig
detaches from the scene graph and skips poses, matrix updates and draw
submission. Its interpolated state remains current and it reattaches immediately
when revealed. Name tags are tested separately. Partial occlusion stays visible,
as do uncertain cases, windows, open passages and near-plane clipping. The
same light-occluder geometry supplies the oriented boxes, current door poses
and stair/floor slabs; a fixed BVH rejects irrelevant boxes. Exact results are
cached only while the camera, actor pose and door state are unchanged.
Previously successful blockers can be retested against new geometry bounds.
Memory stats count retained detached geometry; disposal covers detached rigs.
No distance cutoffs, animation throttling of visible actors, networking,
population or server simulation changes. Dormant sleepers, animals and
player/visitor renderers are unchanged.

In a local Node scene-graph test with 82 sleeping actors drawn from seed
Meadow (4 m, three large villages, 20 small houses, eight apartments, 120
requested residents, 4,698 architecture blockers), 8 bodies remained posed
from an elevated view (61 offscreen, 13 occluded), and 1 from a street view
(40 offscreen, 41 occluded). For 1,000 frames of pose and matrix updates,
local CPU time including visibility checks changed from approximately 0.80
to 0.08 ms/frame at the fixed elevated view, 0.73 to 0.30 with a moving
camera, and 0.74 to 0.03 at street level. These are synthetic pose/scene-graph
measurements on the development host, excluding WebGL frame rendering,
terrain and networking. Actual Thinker results depend on viewpoint and NPC
motion. Live browser validation is outstanding; automatic tests cover the
body envelope for all 20 models, door-cache invalidation, windows, gaps,
near clipping, floor slabs, partial visibility and hide/reveal/disposal.
All 194 Node tests passed.

The user's v55 on-device comparison already showed 267 vs 54 render FPS,
306 vs 2,300 total draws for 82 active residents, with terrain culling
different between screenshots. Both GPU timings were around 2.5 ms.
Preserve batching and other settings for the independent v56 comparison.

## NPC body mesh batching (v55)

Thinker's v54 worst-case screenshot showed about 45 render FPS, 2,836 draw
calls, 1.76 million triangles, 2.39 ms GPU time and 0.278 ms server step time.
To isolate draw-submission overhead, active humans now use one opaque
vertex-coloured rigid-skinned body mesh each. The original indexed triangles,
material colours, articulated poses, shadow, tag, world lighting and update
frequency remain. The 13 existing pose pivots drive the skeleton; source
parts are disposed once baked. Conservative hip-relative frustum bounds cover
all rigid poses. Skeleton textures are disposed on toggle or regeneration.
Standalone player/visitor rigs, dormant sleepers and animals are untouched.

**F3 → NPC mesh batching** defaults on. Disable it to rebuild the active human
rigs using the original unbatched rendering path while preserving live NPC
states. Enable it again to restore the batches. Compare at the same viewpoint
after shader compilation has settled. Other rendering settings, active cap,
navigation, occlusion policy, network rates and server simulation are untouched.

In a local 66-human fixture using seeded appearance variants, the NPC-only
body mesh count fell from 2,956 to 66 (97.8% fewer). Counting the separate
contact shadows and name tags when all are visible, the estimated NPC-only
submissions fell from 3,088 to 198 (93.6% fewer); the mesh triangle total was
unchanged at 104,912. These are scene graph counts, not WebGL frame timings.
Tests compare every indexed triangle, colour and posed vertex across all
20 models (including sleep, sit, walking, and pointing) and verify the
toggle disposes replaced resources. All 187 Node tests pass. Live browser rendering, shader compilation
and FPS on Thinker remain outstanding.

## Larger active population (v54)

The ordinary resident cap rises from six to 50; both reachable hospital shift
teams remain exempt. Active selection still requires a real assigned bed and
validated routes. Within each job-priority group, distinct residences are
preferred (each apartment unit counts separately), then eligible housemates
fill remaining places. The previous one-per-building rule and 36-attempt
limit are removed. NPC bedtime switches avoid darkening a home with another
awake active resident, even if that housemate is away; dormant sleepers do
not participate in this rule. Player switch interactions remain unrestricted.
No additional crowd avoidance or rendering changes were introduced.

A local Node workload used seed Meadow, spacing 4, two large villages, 36
small houses, ten apartments, four restaurants, two hospitals, two police
stations and population 180. The resulting 172 housed residents included
50 ordinary active actors, 16 active hospital staff, and 106 dormant sleepers
(eight unhoused). Compared with v53 on the same fixture, build time was
approximately 9.9 s versus 6.5 s; across 43,200 simulation ticks sampling
180 s at dusk and 180 s from dawn, mean step time was 0.035 ms versus
0.025 ms (p95 0.064 vs 0.040 ms). Mean JSON snapshot size was 26,705 vs
10,105 bytes, or about 782 vs 296 KiB/s per client at 30 Hz before transport
overhead. These are local Node measurements, not browser/GPU benchmarks;
the workstation and live Colossus LAN performance remain to be measured.
All 185 Node tests pass, including the 66-actor fixture, shared-home bedtime
and wake-up cycles, and full hospital relief and ward coverage.

## Surface-preserving outdoor route smoothing (v53)

Outdoor weighted A* retains its existing grid and cost model. After search,
`route-smoothing.js` removes straight redundant waypoints and tests longer
shortcuts with a bounded 40 m lookahead, a narrow corridor around the original
path, and separate surface-exposure budgets for distance off preferred
sidewalk/dirt paths and distance on ordinary ground. Surface classification
uses the generated strip widths without the A* padding. Accepted shortcuts
must pass the existing swept collision, prop clearance, water and slope
checks. Exact route endpoints remain unchanged. Existing local indoor
shortcuts, door transitions and all authored stairs are untouched.

Across 64 planned routes sampled using four seeds and four village/rural
configs, outdoor waypoints (including endpoints) fell from 570 to 317
(44% fewer); one village path went from 29 to 7. This is a waypoint count,
not an FPS benchmark. Five focused tests cover angled sidewalks, corner
surface preservation, obstacles/water/grade checks, exact home stair and
door preservation and real forward/reverse outdoor movement. Existing
apartment/pub, job-station and 24-hour hospital shift tests cover complete
journeys. The six ordinary actor limit and hospital staffing exemption
remain unchanged. Live browser inspection and Colossus timing are outstanding.

## Hospital shift teams and expanded job stations (v52)

Burger World now has one Cook at cooktop 3 behind the cashier, and each
Furniture Store has one Salesman at the existing reception counter. Both use
the standard player/NPC work interaction, and are ordinary daytime jobs.
No furniture geometry changed. Hospital staffing doubles to two teams:
each has one Doctor, two Nurses and one Receptionist. Six Patient places
remain unchanged. Even staff job indices are day, odd indices night. Each
team has its own counter positions and crash-cart stations, with overlap
for commutes and handover. Hospital staff are assigned before other ordinary
jobs and before patient/student places.

All assigned hospital staff with validated commutes are active, above the
ordinary six-person cap, even off duty. They may share a residential building
with another active staff member. At generation (20:00) the night team starts
at work with its current shift already in progress; future shifts start at
home. Inadequate housing or unreachable commutes can still leave vacancies.
A shift's civil-minute schedule can start before dawn or end after midnight.
Day workers depart around 03:50–04:10 and finish around 18:30–18:40; night
workers depart around 16:10–16:30 and finish around 06:30–06:40 next day.
These are commute/deadline windows (not fixed arrival times); sleep windows
also rotate. If relief is delayed, outgoing staff wait up to two in-world
hours past their deadline rather than abandon a staffed post immediately.
The world clock still pauses with no connected clients.

Medical `roundTo` is now an ordered list of installed object IDs. Each
staff member starts at a different cart and visits the other ward carts
and all three ground-floor exam rooms. `workplaceStation` preplans each
leg and a direct return to the base; `doWork` runs the same multi-stop circuit
for NPCs and players, returning to the base at shift end. No added crowd
avoidance or job-specific treatment animations. N debug shows hospital role,
shift and active/on-duty counts.

Tests walk all 38 stations and all six entire medical circuits, including
each return leg. A full uninterrupted game-clock cycle checks both teams'
coverage, sleep, rounds on all four floors, handovers and the ordinary cap.
Live browser/Colossus inspection remains outstanding.

## Shared job stations and medical rounds (v51)

All 32 existing job capacities map to distinct installed-object interaction
slots: hospital reception, doctor/nurse carts (one medical worker per ward
floor), six ward beds, police counter and two office chairs, two pub bar
positions, restaurant register, two classroom boards and ten student chairs,
prison checkpoint and three existing yard floodlight posts. No geometry or
new roles were added. The station is keyed by building, role and slot index.
The server reserves it before an NPC commutes, and waits at home if occupied.

Player first-person left-click on the work slot uses the same routine, with
a free slot required; click again, F or movement cancels. Medical work repeats
cart-to-cart rounds through both ward doors on the assigned floor, pausing
at each cart. Other roles occupy their standing/sitting/lying station until
shift end or player cancellation. Hospital stairs are linked to the existing
collision-checked indoor grid via the authored stair path. All job routes
are tested forward and backward, with shared reservation and pose tests.
The active population cap remains six. Actual job-specific actions (e.g.
medical treatment or operating a register), pay, crowd avoidance and general
path recovery are not implemented. Live Colossus/browser validation is
outstanding.

## Generate categories

Generator v50 picks a building design from its category for each lot using the world seed. **Per village** applies the Urban count to each village. Rural counts always apply across the island. The preset also requests one village of each size and zero lakes.

| Category | Designs | Default Urban | Default Rural |
| --- | --- | ---: | ---: |
| Small Houses | House1, House2, House3, House4 | 110 | 20 |
| Medium Houses | Medium House 1, Medium House 2 | 27 | 8 |
| Small Apartments | Apartments 1 | 10 | 0 |
| Restaurants | Burger World, Pub | 1 per village | 0 |
| School | School | 1 per village | 0 |
| Hospital | Hospital | 0 | 0 |
| Police Station | Police Station | 0 | 0 |
| Furniture Store | Furniture Store | 0 | 0 |
| Prisons | Prison | 0 | 0 |

Add designs to an existing category in `client/settings.js`. Generate builds the sliders from `buildingCategories`. The generator still accepts explicit model counts for fixtures and older configurations. Medium House 2 keeps the `bungalows` world list and model count key so existing runtime lookups still work. Follow the [building registration checklist](BUILDINGS.md#adding-a-building-type) for placement, collision, doors and population.

## Pick up the checkpoint

1. Run `npm ci` and `npm test` on Node 22. Start locally with `npm start` and open `http://127.0.0.1:8090` in a WebGL 2 browser.
2. Generate seed `Meadow` using **Defaults** and 4 m terrain for a fast smoke test. For a new building, generate it by itself as a Rural building with villages off, then try it in an Urban lot.
3. Open a guest tab. Check that both clients see the same home residents, NPC routine states and time, then open a door with **F** and check it on both clients. Turn around at spawn to inspect the animal models; visit homes to inspect sleepers.
4. A fresh island starts at dusk. Check that fixture lighting stays visible as you fly away, then look for the moon and moving clouds. Press **M** to check the overhead map, which hides the sky and clouds. Press **F3** for GPU time where supported. For landing tests, set one Rural prison with villages disabled and bring the gyrocopter down inside the open yard. **C** switches between the cockpit and chase views. Use the [README](../README.md#flying-the-gyrocopter) for flight controls.

## World-clock resident timetables (v50)

All human records now contain a deterministic `schedule` generated by
`npc-schedule.js`: wake (06:00–07:20), bed (22:00–23:30), work depart/end
(ordinary daytime shifts, later bartender shifts), walk and pub windows.
Unemployed residents have `work:null`. Schedule times are civil minutes
after midnight. The scheduler translates them into monotonically increasing
absolute minutes using the shared dawn-based clock, so a bedtime on day 1
can wait for day 2's wake time even across midnight.

The six-actor cap and one-per-residential-building selection remain unchanged.
Choose the pub visitor among residents without a job so the demo doesn't
override an assigned shift; workers with an available route commute to the
assigned building, with the existing walk fallback if travel is unavailable.
The activity provider supplies outing and home-sleep opportunities. Work and
sleep are obligations, voluntary activities use the existing preference
selector. Outings start at most once per dawn-based day within their window;
no expired outing is replayed. `waitUntil` waits against the shared clock
instead of real-second demonstration timers. The existing clock pauses with
no connected players. Dinner/pub visits leave on schedule even without a seat;
sleep uses the existing switch, bed-slot reservation, get-up and switch-on
actions. No late-start teleportation or clock-speed changes.

A newly generated island begins at 20:00 as before. Workers whose shift has
already ended stay at home until tomorrow; a current evening window can start
immediately. **N** shows the primary resident's timetable and upcoming event/
deadline for every active actor. Workplaces are still lobby visits; actual
role-specific tasks, opening hours, multiple leisure opportunities per person,
crowd handling and activation of the dormant population are future work.
Dormant sleepers have schedules as data but do not yet move or operate switches.

## Home-based population and daily routine demonstration (v49)

The population allocator now resolves real domestic sleep slots from each
generated home and stores the bed object and slot ID on every assigned resident.
A shared double can house one male and one female only. No human lineup remains.
The Generate panel calculates requested sleeping places live, including per-village
and rural quotas, and reports actual capacity and housed/unhoused counts after
generation. Hospital/showroom beds are excluded.

Up to six resident actors start at their assigned bed feet, staggered, with
one active actor per residential building; other housed residents are dormant
sleepers and their slot is reserved. Only nearby sleepers are rendered on demand
(maximum 48). Unhoused residents remain records. The provider prefers a reachable
pub trip and adds assigned workplace lobby visits or short walks. The reusable
activities return to the owned bed, operate reachable home switches (including
the upstairs bedroom/downstairs switch in Medium House 1), sleep for 20 seconds,
wake and turn the lights on. Dormant residents are static and their switches
are unchanged. The primary route and all active states are shown with **N**.
These are accelerated loops, not day-clock schedules or actual job mechanics.
No general crowd/path replanning, bed purchase, or shelter has been added.

## Furnished apartments and sleep actions (v48)

All ten units of Apartments 1 now have a seeded single-bed style and cover colour,
with stable unit bed IDs and matching residence IDs. The two singles in a small
house share one randomly chosen model but have independent cover colours.
Every bed slot (including the hospital and showroom) now has a collision-clear
foot exit. House 2's beds turn across the bedroom, and showroom singles face the
sales aisle, to make those approaches accessible.

Players can aim at a mattress and click Sleep (or Lie down for exam beds).
Click, F, or move to get up at the bed's foot. The authoritative session locks
movement, reserves each lying slot independently, and synchronizes a shared
supine character pose. `useObject` accepts `sleep` and `lieDown` for a
nearby bed, with a separate `getUp` action for future NPC schedules. No automatic
sleep schedule, night skipping, needs model, ownership or individual home-bed
assignment has been introduced. The existing pub demo remains unchanged.
Live browser pose and camera inspection remain outstanding.

## Residential beds (v47)

Added Domestic Double Bed 1–3 (traditional timber, modern platform, padded
divan) with a shared 1.65 × 2.10 m footprint and two independent sleeping slots.
The showroom displays all 27 catalogue items and retains 21 compact expansion
bays. All four small-house designs receive two single beds; both medium-house
designs receive one double. The Medium House 2 capacity is now two, not four.
Generated bed styles and eight cover colours vary independently by site seed.
Stable bed IDs, floor-specific walking collision, aircraft bounds and bed
interaction geometry share the room layouts in
`client/assets/buildings/residential-beds.js`. Beds are grouped into shared
instanced render batches, separate from the building shell/doors.
Apartments, NPC sleeping, animation and per-resident bed assignment remain
future work. See [Furniture](FURNITURE.md) for authoring and queries.
Live Colossus rendering and frame-rate checks remain outstanding.

## Independent population and appearance catalogue (v46)

Generate → Shared island → **Population** sets 0–1,000 humans (default 20).
The server generates unique resident IDs, names, activity preferences and
home/job assignments independently of the twenty human avatar meshes. Repeated
models have coordinated seeded hair and garment colours (top, trim, pants, shoes).
The original example of each model retains its authored palette. The seeded
generator preserves existing names and appearances when increasing the count;
the housing/job allocation can change. Unhoused residents remain in the roster,
and the Generate summary reports the shortfall. Dog1 and Cat1 are separate.
At spawn, up to forty actual humans are displayed in two rows, avoiding an
unbounded number of baked meshes and name tags. The current one active demo
resident is resolved from the full roster and may not be in that preview.
The same appearance data is passed to both the baked and animated rig.
See [Adding NPCs](NPCS.md#register-an-avatar-or-resident) for the model/roster
authoring path. Tests cover a 1,000-person population, 0/1 populations,
the preview cap, names and IDs, seeded palettes, home capacity, all twenty
unchanged geometries, and the appearance of residents outside the preview.
All other residents remain inactive for now.

## Reusable NPC action and behaviour system

See [NPC actions and behaviours](BEHAVIOURS.md) for the mechanic contract, activity
catalogue, seeded preferences and step-by-step authoring examples. The original
pub-specific controller is removed; `npc-actions.js` contains reusable mechanics,
`npc-activities.js` describes the pub trip as data, `npc-personality.js` assigns
seeded interests to all human residents, and `npc-controller.js` selects and
runs available activities with independent step memory. Door, seat and light-switch
actions share the session executor. The server maintains an ID-keyed active
NPC map, but still activates/renders only the demo resident in production.
The six interests include five unimplemented activity definitions; those cannot
be selected until real mechanics and opportunities exist. The pub trip's timing
and collision/occupancy handling remain the same. **N** now shows activity/action
along with the navigation status.

## Nearby alternative seating

Standard, waiting-room and backless benches now have two independent, evenly
spaced seat slots; the dining booth continues to have two per side. Geometry
and collision footprints are unchanged throughout the existing buildings and
furniture store. The shared occupancy query in `session.js` prevents double
booking. `planNearbySeat` in `navigation.js` finds the nearest free reachable
same-storey slot within 8 m and routes to a validated approach. The roaming pub
NPC tries his preferred seat first, reselects if a player claims an alternative
en route, and retries once per second if all nearby seats are unavailable. When
done, he walks back to the main return route. The debug white waypoint tracks the
active detour. General crowd avoidance and cross-building replanning are not
included.

## Seated-player connection fix

The first successful player sit previously crashed the snapshot broadcast:
disabling the nearby-door lookup returned boolean `false` instead of an absent
door target, so accessing its door label threw. Seated players now have no door
or boarding prompt, while their authoritative seat pose remains in snapshots.
Regression tests serialize two occupied player seats and the player sitting
opposite the roaming NPC, including a late join, the NPC's return home, and
standing up. The fix applies to all player seating, not just the pub.

## First roaming NPC and readable addresses

`addresses.js` assigns each site a deterministic district/design/instance address.
Population residences include that address and, for apartments, the unit number;
the stable building and residence IDs remain unchanged. These are instance labels,
not a street-naming scheme.

`navigation.js` plans one reusable round trip through Apartments 1 and Pub: local
0.35 m A* grids use the existing collision bounds and test both door poses, explicit
portal edges open the right doors, and `switchback`/`stairStack` expose centre-line
routes derived from their tread layout. A local coarse outdoor grid prefers
sidewalks, frontage paths and dirt routes and rejects blocked or wet terrain.
The shared `walkRoute` action advances the resident at 1.8 m/s in the existing server tick with
collision and floor-height queries; the normal session seat and door executor
includes that actor. The selected resident actually owns Unit 502 without double
assignments; if necessary the demo moves a resident to the vacant unit and drops
an incompatible cross-district job. No other residents move.

The static route is sent once in `world.npcDemo`; snapshots carry only the live
actor pose/state, activity/action, route index, direction and optional next waypoint. The browser removes the chosen resident
from the baked lineup and animates his shared humanoid rig. **N** or **F3 → Show NPC
navigation** displays the route, home/pub addresses, coordinates and trip count;
**M** displays the coloured markers on the island map.

Test coverage includes address determinism, wall routing, complete timed trips on
rotated village and rural terrain, every stair/door, shared seat reservation, late
joins, pause and regeneration. The first slice has no general all-building indoor
routing, crowd avoidance, general dynamic route replanning or NPC daily schedule.
When his preferred booth seat is occupied, he searches for a nearby reachable seat;
when the route is temporarily blocked or all seats are unavailable, he waits and retries. Live browser and Colossus performance inspection remain outstanding.

## Architectural lamp occlusion

Direct fixture illumination now tests the segment from a shaded surface to the lamp
against nearby oriented solid boxes. The wall compiler tags its real opaque panels,
sills, headers and slabs; custom floor slabs and solid tower walls use the same
metadata. Glass, open passages and bars do not create opaque blockers. Solid door
blockers follow their synchronized hinge pose. A spatial hash narrows blocker lists
per light and grid cell, and switched-off lamps skip the shader's visibility work.
There are no added mesh batches, per-lamp shadow maps or server simulation changes.
The effect is limited to direct lamp lighting; ambient light, sun/moon shadows and
furniture/person shadowing are unchanged.

All 141 Node tests pass, including rotated walls/openings, apartment floors, every
building design, candidate-list completeness and moving door blocker updates. The
injected lamp shader also compiled and rendered a blocked and unblocked pixel using
Mesa software OpenGL ES 3. Full WebGL browser inspection and Thinker FPS comparison
remain outstanding. Use F3 to compare the same scene before/after the change.

## Light circuits and seated interactions

All six house designs, Pub and Burger World have one low-poly front-entry master
switch. Apartments 1 has a private switch inside each of its ten unit entrances; its
old lobby master switch is gone. Each switch powers the unit's three fixtures and
window/patio glow. All shared lobby, stairwell and entrance lighting stays powered.
The switches expose the matching existing population residence IDs for future NPC
routines. Hospital and police lights also remain powered; other unswitched lights
retain automatic dusk behavior. The instanced apartment shell and glazing use a
ten-bit power mask and per-vertex unit selector, preserving the existing draw batches.
The existing emitter texture receives only changed fixture colours. The shared day/night lighting and original F-key doors
remain intact. In first-person pointer lock, aim at a nearby switch or seat and left-click.
The session validates aim, range, approach and occupancy, synchronizes circuit/seat/gesture
state, and supports click or movement to stand. The common human rig points its left arm and
adopts a seated pose; General NPC schedules, other appliance/bed actions, smooth seat transitions
and detailed inverse kinematics are not yet implemented. See [Interaction metadata](INTERACTIONS.md).

## Interaction metadata (previous checkpoint)

Every shared furniture module and existing furnished building now exposes data-only interaction records. The shared assembly transforms slots and scopes IDs through placements, including repeated classroom desks, hospital wards and the prison checkpoint. The query API also exposes existing doors with their original door IDs. `siteInteractions(site)` and `worldInteractions(world)` derive world-space anchor and approach data, filtering endpoints against walking collision. See [Interaction metadata](INTERACTIONS.md) for authoring and future execution. All 127 Node tests pass; serialized parts, panes, walking walls and doors exactly match the previous revision for all models. No new controls or animation are added, and there is no mutable appliance state, route planning, reservation or NPC execution yet. Live browser inspection remains outstanding.

## Browser startup fix

The HTTP allowlist now includes `world-tags.js` and `showroom-tags.js`. Missing modules caused the initial Connecting screen to stall before the WebSocket opened. The HTTP smoke test follows static imports from the served HTML entry point and verifies a real WebSocket handshake. Restart Node after pulling to refresh the asset cache.

## Furniture Store (v45)

The 26 × 18 m industrial showroom has three glazed sawtooth roof spans, a timber entrance, FURNITURE lettering, an open sales floor, one display of each of the 24 current catalogue modules and 24 marked compact expansion bays. Its separate 0–5 Urban/Rural category defaults to zero, and standalone placement reserves wider pads before ordinary buildings. The 5,904-triangle building (shell, stock, glazing and door) shares three instanced geometry batches. Each display has a stable catalogue ID, readable name, category and local position for future shopping. Nearby labels reuse the NPC label helper and a single set of sprites for the occupied showroom. The store has no purchasing, stock depletion, NPC shopping or employment logic yet. All 120 Node tests pass; showroom visual quality and target GPU performance await live browser testing.

## Furniture catalogue

Use the [furniture catalogue](FURNITURE.md) for desks, seating, beds, carts, counters and other fittings. Place them through the building kit so walking bounds and render parts share the same offsets and quarter turns.

All 114 Node tests pass, including furniture resizing, rotated walking and aircraft collision, and building batch reuse. The refactored designs match their previous baked mesh attributes and walking bounds. Live browser and Colossus checks remain outstanding.

## Domestic bed catalogue

Added Domestic Bed 1–4 (`domesticBed1` through `domesticBed4`) to the shared furniture catalogue. The four styles have a common 1.05 × 2.10 m footprint, a −Z headboard, configurable dimensions/finishes and matching walking bounds after rotation. Their baked meshes contain 120, 108, 180 and 120 triangles respectively. The original hospital beds remain unchanged. No automatic placement or building plan changes are included. All 116 tests pass, including the domestic geometry, resizing, palette and rotation tests. Live browser inspection is still pending.

## Police Station (v44)

Design 4 from the concept sheet: 18 × 11 m single-storey station with an asymmetric shed roof, charcoal/cream finishes, low recessed ribbon windows and geometric POLICE lettering. The roughly 18.7 × 17.1 m site includes two 3 × 5.4 m asphalt parking bays with painted white lines. Urban sites connect the forecourt to the sidewalk with an asphalt driveway, with no foliage or streetlights in the bays. Reception, two officer desks and one barred holding cell are walkable. Shared door state controls the barred cell door as well as the exterior and staff doors. No actual vehicle driving, access permissions or NPC schedules are added. Police Station is a separate 0–5 Urban/Rural category with a Per village checkbox and default zero; one Receptionist and two Officer job slots per station. The model uses 3,976 triangles including doors and glazing in four instance batches. All 110 Node tests pass, including the new window geometry, marked bays, generation and shared doors. Browser visual and target GPU performance checks remain outstanding.

## Hospital (v43)

The hospital has a 23.5 × 16 m single-storey clinic and a four-storey rear-right patient tower. Reception, two examination rooms, and a side emergency entrance with a treatment bed share the ground level. The upper three floors each contain two private single-bed wards with medical carts and a central switchback stairwell whose side walls meet the ward fronts. It has separate geometric HOSPITAL and EMERGENCY lettering, plus a high emissive blue H. Its job metadata offers one Doctor, two Nurse, one Receptionist and six Patient slots; patients and students are assigned only after ordinary jobs. Hospital is an independent Urban/Rural category (0–5 per slider, default zero); it uses existing instanced building batches, shared doors, lights, terrain grading and aircraft collision. The complete model uses 19,668 triangles (including glazing and ten moving leaves) in three instance batches. All 106 Node tests pass, including climbing and descending all tower floors, opening the side emergency door, ward privacy and furniture collision, and job assignment priority. Assignments are metadata; NPC travel and routines are not implemented yet. Browser verification and target GPU performance checks are still outstanding.

## New building content (v41)

House3 has sage siding and a shed roof; House4 has red brick and a rotated gable. Both use 8 × 8 m plans and two residence slots. Pub has a 9 × 8 m plan, stepped flat roofs, a geometric PUB sign, booths, a bar and two Bartender job slots. All three use the shared low-rise batches, collisions, door IDs and seeded category placement. The Generate preset and category slider limits remain unchanged. Measured mesh triangles per copy (shell, glazing and door): House1 2,056; House3 1,936; House4 2,032; Pub 2,160. All 102 Node tests pass, including new Rural and Urban placement, rotated entrances, synchronized doors, fixture lighting, geometry budgets and bartender assignments. Live browser and Colossus visual/performance checks are still outstanding.

## Performance baseline (v40, before the new buildings)

On the local Node 22.22.1 process, the Generate preset for `Meadow` placed 4 villages, 120 Urban buildings, 28 Rural buildings and 22 NPCs. Generation times are medians of three runs after a warm-up and exclude JSON serialization. World sizes are uncompressed JSON.

| Terrain grid | Generation | World JSON size |
| --- | ---: | ---: |
| 4 m | 72 ms | 1.9 MiB |
| 2 m | 132 ms | 6.0 MiB |
| 1 m | 451 ms | 22.4 MiB |

The preset produces 23 building instance batches across shells, glazing and moving door parts. Standing NPCs use a baked body mesh, a contact shadow and a name sprite per character. These counts support adding a few new designs with the current rendering paths. Measure GPU average and p95 with **F3** on the target machine at a fixed view, render scale and shadow setting. Capture daylight over a village and a dusk view with its lights on. Use the [performance walkthrough](../README.md#performance-and-stress-testing) for comparisons.

Local Chromium smoke checks covered the category form and placement, sun and moon, dusk fade, cloud drift and overhead camera. The atmosphere adds one sky draw and one instanced cloud draw in the normal view, with no cloud shadow pass. GPU frame time for that checkpoint still needs a measurement on the target hardware.

If a later milestone increases the number of NPC copies substantially, profile the active and nearby dormant residents' draw calls and tags first. If a new building makes a dense district slower at night, compare day and dusk timings before changing the lighting system. The 4 m grid is useful for faster iteration and smaller world downloads. Follow the README for private LAN testing on Colossus.

## Where the design discussion stopped

The last discussion proposed a few authored personality profiles with small seeded variations in sociability, curiosity, caution and preference for routine. One concrete preference, such as a favorite hangout, can make each NPC easier to recognize. Home and job can supply scheduled destinations. Personality can influence choices when an activity completes or a nearby event occurs.

Treat that as a proposal for the next requested slice. NPC schedules, pathfinding, conversations, clothing or hair palette randomization, and LLM integration are future work. Persistent saves and the interactive building editor are also future milestones.
