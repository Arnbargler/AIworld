# AIworld

A browser-first, procedurally generated 3D world, hosted on a private home server. Explore a modern low-poly environment, meet other human players and eventually interact with locally hosted AI inhabitants.

AIworld is a fresh project inspired by the initial Aworld Godot terrain experiment, not a replacement or modification of that repository.

## Agreed design

- Three.js for browser-side 3D rendering; vanilla JavaScript, HTML and CSS.
- Fixed, finite 1 × 1 km world, with a seeded heightmap rather than voxels.
- Low-poly visual style, with contemporary rural and urban environments.
- Node.js server on Colossus; browser clients on the local network.
- Server-authoritative multiplayer and local resident text chat; persistent world state and player-to-player private chat remain future milestones.
- Local llama.cpp inference for optional two-resident dialogue; independent intelligent inhabitants remain a future milestone.
- Minimal dependencies. Prefer modular, comprehensible code over frameworks and abstractions introduced before they are needed.

## Shared terrain explorer

Open the server URL in a desktop WebGL 2 browser. Click the landscape to capture the mouse. Look with the mouse, move with WASD, hold Shift to sprint and press Space to jump. Esc releases the mouse and pauses movement. M toggles a north-up map with a red position and heading marker. Shift+N toggles pink markers above all spawned Sims and pets. T opens nearby resident chat. In first person, look at a nearby wall switch, seat or bed and left-click to use it; click again or move to stand up or wake up at the foot of the bed. Left-click also activates nearby doors, elevators and vehicles. B toggles performance statistics; G toggles graphics and settings. Click the landscape again to resume.

Open the same URL in another browser or tab to join the current island as another player. The first connection is host. The first player starts flying at the map centre (Y=130 m, raised if needed for clearance). Later arrivals spawn on safe ground near the map centre, independent of the host’s location. After server startup, the host creates the first island in the generation window. Other players wait there until the island is ready. During play the host can reopen the window with Generate. Confirming starts a background generation job. Keep playing on the current island until the new one is ready; then the host starts in the aircraft and other players return to safe ground near the centre. Progress appears during generation. A failed job leaves the current island unchanged. When the host disconnects, controls pass to the longest connected player. Refreshing or reconnecting creates a new connection and spawn, but the same browser identity retains resident relationships in the current island. The island stays in memory even when empty, until Node restarts. Coordinates are in metres at the player's feet. Lakes are shallow enough to wade through. Trees and rocks use solid horizontal collision circles, so jumping cannot clear them. Shadows cover the area around the player.

## Design your own city

The host can choose **Generate → Design island** instead of **Generate island**.
Use the existing Generate settings for the seed, terrain, scenery, population and
rural buildings. Urban counts, layout randomness and procedural city-road controls
do not populate the manual city. The original Generate island option still runs the
unchanged procedural pipeline.

1. Choose a 100–600 m development-area width and click **Prepare terrain**.
   Colossus finds an inland dry square and flattens it with a blended apron.
   The actual width is grid-aligned; if no suitable square fits, reduce the width
   or change the terrain settings.
2. Click **Roads** in the toolbar and choose a straight road, curved road or
   turnaround using the picture cards in the left pane. Draw straight roads
   with two clicks, curves with three (start,
   control, end), and round turnarounds by choosing an access point and centre.
   Intersections become connected road junctions. Independently drawn road ends
   receive shared asphalt/sidewalk miters (or bounded bevels for tight corners),
   so the outside corner is filled in both the plan and simulation. With **Snap road connections**
   enabled, approach a road end, existing junction or street centre line; the
   cyan crosshair and coordinates show the exact connection that will be used.
   The 2 m grid never overrides a road connection. Curve control points and
   turnaround centres remain freely positionable on the grid. Use the mouse wheel to zoom,
   right/middle drag (or Shift-drag) to pan, and **Fit area** to reset the view.
   A stationary right-click cancels the unfinished road, move or duplicate;
   right-click again (or during idle placement) to return to Select. Escape is
   still a keyboard alternative. Cancelling does not undo committed edits.
3. Click **Buildings** and expand Residential, Recreational, Public services,
   Restaurants, Shops & offices, or Religious. Pick any available model and
   place its footprint. Search opens matching categories temporarily; their
   ordinary expanded/collapsed state is restored when search is cleared.
   Each tile has a static front-facing picture rendered from the actual model
   with the model name beneath it; no second WebGL renderer is required.
   Frontage snap aligns the building to the street; disable it for custom
   positioning and rotation. Entrance walks and driveways are generated
   automatically. Streetlights are individually placed using the **Streetlights** catalogue.
   There is no automatic urban infill or lighting placement.
4. Select objects to move, duplicate, rotate or delete; undo/redo edits using the
   buttons or Ctrl+Z/Ctrl+Y. A change that would leave a building or lamp without
   valid street access is rejected; move/delete the dependent objects first.
   The capacity panel estimates beds, jobs and other places using the actual
   selected models.
5. **Save design** downloads a JSON blueprint (seed, settings, area and placements);
   **Load design** recreates the terrain and validates it. Save before leaving
   the browser to preserve your design. It is not a save of live residents.
6. **Start simulation** submits the blueprint to Colossus. The same generation
   worker builds the roads, buildings, navigation and rural scenery and houses
   outside the reserved area. The current island is replaced only after the
   new one is successfully prepared. There is no editing of the live simulation.

The editor is a 2D plan, not a second 3D renderer. All placed models, building
lighting, switches, streetlight illumination and NPC behaviour use the existing
simulation and rendering systems.

## Autonomous test cars

Suitable bends and intersection corners now have small inside chamfers
(1–2.5 m measured along the curb), with matching sidewalk and edge paint.
These are baked into both procedural and authored roads, and the existing
crosswalk generator uses the widened curb geometry. Building footprints,
access paths, turnaround rings and existing gentle curves are protected.
Where buses operate, the shared car/bus connectors prefer a smoother
tangent and give more of a short approach chord to the corner itself,
subject to the same real vehicle clearance checks. Car-only networks retain
their established connectors; local steering can still use the new asphalt.
Regenerate the island to see the changes.

A city with drivable roads now generates up to 1,000 autonomous blue
hatchbacks. **Generate → Shared island → Moving test cars** (0–1,000, default
139 in the browser) is independent of Parked cars. Legacy direct API
configs without the new field retain the original one-car test. Small networks spawn only as many as
fit safely. The larger maximum is a stress test, not a guarantee of free-flowing
traffic or of the normal update budget. Cars drive on the right, follow each other, reserve
intersections one at a time by default, avoid entering blocked exits and yield to
people. Cars may gently steer 0.25–1 m sideways around a nearby car when
their existing route is physically blocked; the original lane/turn remains
in force and they merge back as soon as the pavement and traffic allow.
Normal following and junction reservations still apply. Pedestrians and walking cats/dogs locally skirt the actual car rectangle; when their
next waypoint is occupied, humans can find a bounded local route through or around a stationary queue to a later ordinary route anchor. Walkers finish a collision-checked bypass before resuming their original route, favour a different local direction if a real step is blocked, and approach the original waypoint from the new position rather than turning back toward the old approach line. If no safe route is available they can choose a local waiting refuge outside the next six metres of the blocking car’s committed swept path, preferring sidewalks and reconsidering if neighboring cars or the intended turn change. Real walking collisions still apply and genuine jams remain possible. The existing recovery worker also tries later ordinary anchors when static objects block a waypoint. All approaching cars wait outside intersections with an outdoor on-foot resident within the configured radius (20 m by default) until the last qualifying pedestrian leaves. **G → Traffic → Pedestrian stop radius** is a live host-only 0–50 m slider (0 disables these area closures, not vehicle collision checks); it survives island regeneration. Residents behind the prison perimeter do not qualify. Only cars already physically entering or crossing the intersection may clear; a prior reservation is not permission to enter. The same network builder works for procedural and manual cities.

**Town Shuttle buses:** Generate → Transport → Bus Stops requests two
shuttles per actually placed stop, independently of Moving test cars.
Each road-connected city receives a repeating curbside route; the same
road network, queues, junction reservations and lifeform collision checks
serve both vehicle types. Buses stop, open one front passenger door set
for six simulated traffic seconds, then continue. A 5.2 × 1.85 m cream/teal
shuttle has nine passenger seats: three along each side of an aisle and a
three-person bench against the rear wall, plus a separate driver seat. Boarding,
passenger schedules and player movement inside are a later milestone.

**G → Traffic → Car speed / Bus speed:** independent, live host-only levels 1–20.
Both default to 5 (cars 7 m/s, buses 5.5 m/s); level 1 is one fifth of each
default, and level 20 is the gyrocopter's 32 m/s horizontal limit. The scale
is linear between those anchors. Hover over the value for the target km/h.
The settings survive Generate until server restart. These are cruise targets,
not forced motion: acceleration, braking, corner limits, junction clearance,
local collision avoidance and bus dwell remain active. High-speed stress tests
may cost more CPU because stopping-distance queries and previews grow with speed.

**G → Traffic:** two experimental unsignalized-junction host-only checkboxes, both off by default.
**Safe turn queue bypass** permits a second car or bus at a real junction
only when the two full approach/turn/rear-clearance swept footprints are
disjoint. The original lane queues, receiving-run space, pedestrian
closures and live collision guards still apply. **Priority for vehicles
crossing** puts physically committed vehicles ahead of incoming requests
and steps entered/rear-clearing reservation holders before other vehicles.
Both switches apply live, survive Generate until server restart, and can be
tested independently. Turning bypass off drains existing shared reservations
normally. The same section contains the cruise sliders, pedestrian stop radius,
and local traffic-lane/beacon overlay. B counts bypass grants and crossing
priority grants/moving steps. There are no forced movements or watchdogs.

**Traffic lights:** Generate has a 0–100% light-density slider (UI default
50%, distributing lights across T and other real intersections; legacy API
presets default to 0%). Each approach's pole sits just outside the actual
sidewalk near the incoming driver's right-hand corner, including chamfers.
In Design island, select **Traffic lights** and click an actual intersection
to add/remove its signals; manual designs use only their authored signals.
G can disable all installed lights or set the green duration (5–60 seconds,
default 20). Opposing approaches share a green, amber lasts three seconds,
then all-red lasts one second regardless of intersection occupancy. Existing
reservations and collision checks still constrain conflicting movements.
B counts green phases that begin with outstanding reservations.
Green through/right traffic precedes conflicting green left turns; a fully
stopped right-on-red may go only when the same swept movement checks and
receiving-lane checks permit. Clear green approaches request permission before
braking; moving same-path followers share reservations when exit space and
local clearance allow. Human Sims wait near the curb until their crossing's
road is red and another approach is green; those already on the road can
finish. Only high-scofflaw Sims with sufficiently restless/adventurous
personalities may occasionally disobey, with existing vehicle avoidance
still enforced. B counts pedestrian signal waits and legal/violation
entries. Unsignalized rules remain independently
configurable. B reports installed/active lights, waiting traffic, cumulative
signal wait/crossings/right-on-red, average crossings per minute, compatible
concurrent grants, and clock/grant profiling. Three instanced meshes render
the whole island's signals with no point lights or shadow passes. No jam
timeouts. Regenerate the world to install new signals.

In Design island, place bus stops from the Buildings catalogue, select
**Bus routes**, click a stop or the desired side of each street in order,
then **Finish loop**. Arrows show direction; a safe road connection closes
the loop automatically. Roads without stops are allowed. Right-click
cancels the draft, and saved loops support selection/deletion, undo/redo
and JSON export/import. When no routes are authored, automatic routing
still applies. Very tight or disconnected roads may leave stops unserved;
if a route is too short to safely spawn all buses, B reports the shortfall.
No recovery resets or watchdogs.

Press **G → Show traffic lanes / test cars** to see
cyan directions, amber turn connections and yellow car locators. B reports
moving/stopped counts, wait reasons and duration, reservations, crossings,
safety checks, car steering starts/rejoins/rejected decisions and pavement probes, separate Sim and pet bypasses/refuges, Sim queue plans/forward rejoins/probes and alternate bypass directions, separate Sim/pet refuge sweep vetoes/relocations/fallbacks and on-demand car preview counts, radius and closed/total pedestrian junctions, stop arrivals, closure wait car-seconds and stop-zone scan time, pose payload size and fleet timing.
At the top of B, **Traffic inspector** shows the five longest current waits.
Select a car for its actual blocker, lane/run, reservation, and bounded wait
chain; click a car in the chain to locate it. For a pedestrian closure, the inspector identifies one actual sampled resident, their activity, position and distance from the junction; **Locate [name]** opens their existing live map/route locator. The orange ring and distant
beacon follow that car, including after closing B; **Show on map** opens
the overhead map without moving anything. The inspector samples only
while B is open and reports observed mutual waits, never resolves them.
Turn the overlay off
for rendering benchmarks. Cars share five instanced draws and do not
alter building/street lighting. No resident owns or rides these test cars
yet; personal transport and parking are future milestones.

## Run on Colossus

Use Node.js 22 LTS (tested on 22.22.1) with npm. From the repository root run

```sh
npm ci
npm test
npm start
```

The default URL is http://127.0.0.1:8090. Installation needs registry access or a populated npm cache. Once installed, the server and browser need no internet connection. The browser uses [Three.js](https://github.com/mrdoob/three.js/tree/r180) 0.180.0 (MIT, see node_modules/three/LICENSE). Node uses ws 8.23.3 (MIT) for WebSocket connections. All meshes and colours are generated locally.

For LAN testing stop the foreground server with Ctrl+C. Check the interface and port, then enter the private IPv4 address of Colossus when prompted. Choose another free port if needed.

```sh
ip -4 addr
ss -ltn
read -r -p "LAN IPv4 address " LAN_IP
tmux new-session -d -s aiworld-v01 "HOST=$LAN_IP PORT=8090 node server.js"
curl -fsS "http://$LAN_IP:8090/" | head
```

Open the same URL on Thinker. Check mouse capture and release, sprint and jump near a tree, cross a shoreline, toggle M, and compare FPS in both views. The server has no authentication. Keep it on a trusted LAN without port forwarding. The tmux session survives SSH disconnects but does not start on reboot. Stop it with `tmux kill-session -t aiworld-v01`. Restart after edits because the server reads its asset list at startup.

## Implementation

Furniture and doors expose shared [interaction metadata](docs/INTERACTIONS.md) for human, NPC and AI actions. Players and scripted NPCs share validated doors, switches, seating, sleeping, work, exercise, curtains and refrigerator interactions. Some catalogue actions describe future mechanics; see the interaction and behaviour guides for executable actions.

Node starts without an island. A dedicated worker prepares each host-requested island, including its initial NPC routes and cached JSON. The server publishes the new revision and `/world` together once preparation succeeds. The browser sends controls over a same-origin WebSocket at `/play`. `session.js` owns the world and player states, `network.js` handles connections, and `client/movement.js` runs player and gyrocopter physics on the server at 120 simulation steps per second. The separate autonomous traffic prototype updates at 20 Hz. NPCs and pets default to 60 Hz, with a host-only live 60/120 Hz selector in B. Browsers interpolate snapshots sent about 30 times per second. Mouse look remains local. There is an eight-connection limit. Characters can pass through each other. There are no accounts, saved positions or autonomous LLM-controlled residents yet. Nearby NPCs have short LLM-generated conversations and can talk directly to players.

## Game clock and lighting

The AIworld title box shows a single-hand clock. One turn takes one real hour, with dawn at the top and a blue 10-minute night segment at the end. Day runs from 06:00 to 20:00 in 50 real minutes, and night runs from 20:00 to 06:00 in 10 real minutes. Dawn and dusk fit inside those intervals. A newly generated island starts at 20:00 so the lights come on shortly after you join. Hover over the clock for the exact in-game time. Time pauses when the last player leaves and resumes when someone joins.

The visible sun crosses the sky during the 50-minute day and the moon crosses during the 10-minute night. Both fade at the horizon during twilight. Low-poly clouds drift above the gyrocopter’s 250 m ceiling. The sky, fog and water follow the shared clock. After dusk, fixtures throughout the island illuminate nearby surfaces, and windows glow. The renderer looks up lights near each surface in a fixed map-wide grid, so illumination stays on as you approach a village or fly away. Artificial light fades gradually from full strength at 20 m to half strength at 1 km before fog. Streetlights additionally fade their surface illumination smoothly from 35 m to 80 m of true camera distance; beyond 80 m the shader skips their surface contribution entirely. A single static point batch adds a clearly visible warm white/yellow 6-pixel light point above each lamp housing, fully visible by 25 m and unaffected by night fog or distance attenuation (subject to normal camera clipping and real scene occlusion). Their original nearby emissive lenses remain visible; the distant points do not illuminate any surfaces. House windows, porch lights, indoor lamps and other fixture kinds retain their original lighting. Night mist thins to keep distant lights visible. Artificial lights use diffuse illumination with architectural occlusion: opaque walls, floor/ceiling slabs and solid hinged doors block direct lamp light. Windows, open passages and barred doors remain transmissive. Nearby architecture is indexed with the existing light grid; no per-lamp shadow maps or new render passes are required. Ambient light and the existing sun/moon lighting remain separate. Daylight building/terrain shadows use one cached orthographic shadow map (High 2048, Medium 1024, Low 512, or Off). The ground footprint is 130 m; flight uses hysteretic 130/260/520/1040 m light-space spans centred toward the terrain being viewed, with texel-aligned updates. The original complete opaque building casters render into the depth map separately from the displayed LOD, with no visible full-detail refresh frame. Packed vertex normals supply the shadow shader's normal bias even for flat-shaded geometry. Night and overhead-map views do not render a sun shadow pass; all artificial lamp circuits are independent. B reports map coverage, texel size, refresh count and last CPU submission time. NPC contact shadows are separate: only residents and pets within 15 m of the local player's feet in three dimensions retain their small ground contact disc; player avatars are unchanged.

## Player body

Look down to see your body. Press **C** to switch between first-person and third-person chase views. On foot, **V** also lets you select the front-facing view. The default explorer in `client/assets/people/explorer.js` has articulated legs, arms and a head. `client/avatar.js` derives stride, arm swing and jumping from actual local player motion. Ordinary forward human walking uses a distance-synchronized stance/swing curve with heel/toe roll, knee lift, opposing arm swing and subtle torso sway; the existing fast, backward, strafe and animal poses remain. Sole support is approximate on slopes and stairs.

Visit the homes to see the named residents, each assigned to an actual bed or one side of a double bed. Female1's ponytail, jacket and cargo pants are based on the supplied [character reference](docs/references/female1.png). All 22 models use the same joint animation code as the player. The seeded population generator shuffles the 11 templates per gender, with coordinated palette variation on reuse. The two optional higher-detail models can be switched between their detailed and simplified geometry in B.

Dog1, an adult black Labrador, and Cat1, an adult calico, nap on separate lawn spots in Pocket Parks and walk between reachable parks using the shared route worker. The dog naps for 25–60 running seconds, the cat for 40–90, independently seeded; their first nap is shorter. When only one park is reachable they stroll between two lawn spots; with no usable parks they retain safe dry-ground spawns near the map centre. Both use the reusable [quadruped rig](client/assets/animals/rig.js), including a grounded folded-leg nap pose. They stream like active NPCs, with their own speed and activity labels, but are not human residents and consume no jobs, beds or population slots. They have no owners yet.

## Home-based residents

Generate → Shared island → **Population** selects 0–1,000 humans (Generate default 1,000).
The desktop Generate dialog uses three columns; a fixed, large live summary at
the top reports requested residents, sleeping places (two per double), housing
surplus/shortfall, job and student capacity, and urban/rural building counts while
sliders change. All eight small-house designs have two sleeping places (one double or two singles); all six medium-house designs have three places (one double and one single or three singles). After generation, the summary reports
actual capacity; the terrain may not fit every requested building. Hospital and
showroom beds are excluded. Residents own a specific residential furniture
object and slot, with mixed male/female sharing only in double beds. Residents without a home remain in the roster; when a shelter is installed they can visit it, wander, and use actual vacant park benches before falling back to standing breaks.

Every human receives sixteen stable seeded personality traits (0–100; chattiness 10–90) and an
individual timetable, independent of appearance. Traits change optional activity
choices, cleaning and inspection frequency, leisure preferences, gesture rates,
curtain preference and departure timing without replacing mandatory routines.
Laziness above 90 means a 10% chance to leave a door or refrigerator the
resident opened open after use; below 50 means a 50% chance to close an
already-open door on passage or inspection, or refrigerator on use or inspection.
Other residents leave pre-opened fixtures as found. Elevator, prison and locked
business-door rules and collision checks retain priority.
Scofflaw (0–100) influences occasional unmarked-road route choices and gap checking; the N resident inspector shows the seeded score alongside the other traits. See [personality traits](docs/BEHAVIOURS.md#permanent-personality-traits-v105).
Click a visible resident or their name tag within 35 m (aim the camera centre
while the mouse is captured, or click directly with the cursor released).
The non-modal inspector shows all traits, hunger, comfort need, home,
occupation, current activity and status. Press X or click × to close.
It follows the selected resident's existing snapshots; out-of-range data
is explicitly marked as last observed, and dormant residents have no live needs.
Wake-up times vary from 06:00–07:20 and bedtime from 22:00–23:30. Ordinary
workers depart around 07:45–09:00 and finish around 15:45–17:30. Restaurant
workers (including restaurant janitors) depart 06:45–07:15 and finish
20:45–21:30, with earlier wake times and the same number of employees. Bartenders
depart 13:30–14:30 and finish at 02:00 the next morning, then sleep until late morning.
Pub janitors retain ordinary hours. Any active housed resident can choose
pubs, restaurants, parks, gyms, churches or walks during free time, using individual preferences and needs. Walks are voluntary, not a daily fixed outdoor appointment; the route worker chooses a fresh reachable destination roughly 30–150 m from home, with a brief scenery pause and a normal walk home. Unemployed residents have shorter, personality-adjusted home and leisure intervals. Staying home is still a valid choice.

Up to 1,000 total human residents with validated routes, regardless of occupation, execute
the timetable using
the authoritative shared clock. They wait at home until an outing is due, walk
to a reachable assigned workplace and return after the scheduled end, or plan a voluntary leisure trip with enough time to return before the next obligation. At bedtime they turn off their home lights via a reachable
switch, sleep in their own bed through midnight, wake at their individual time
and turn the lights back on. Late arrivals still finish at the scheduled time,
and a full indoor venue is abandoned after up to ten seconds waiting for a
seat. Visitors select a seeded random reachable seat on arrival, not the same
first seat. A resident can try another nearby leisure destination directly
if full or closed, and if time permits. Each destination is drawn from the three nearest of the chosen
kind. A new world starts
at 20:00, so ordinary workers wait until morning; evening activities already
in progress time-wise may start immediately. No expired outings are replayed.
Each assigned shift includes a seeded, staggered lunch near its midpoint.
Workers leave their stations, walk to a nearby restaurant, pub or park, use a
real seat when available, eat for 60–90 running-world seconds, and walk back
to resume the same job. Night-shift lunch timing crosses midnight correctly.
Explicit shift teams allow only one off-site lunch at a time and require
another available coworker until the estimated return. Lunch destinations are also drawn from the three nearest of each chosen kind.
No available route or inadequate coverage results in a workplace meal instead.
Workers check seating on arrival and use a standing meal if seats remain full.
Patients receive abstract meals while waiting and in bed. Hunger is a server-side need from 0 (satisfied)
to 100 (hungry); it rises with world time, slower while sleeping, and meals
reduce it. Idle hungry residents can eat an abstract meal at home. No food
inventory, payment or food animation yet. Hunger and comfort are visible in
the left-click resident inspector; the N roster shows current activities.

Hospital admissions use temporary routine overrides, not jobs. Existing active
residents reserve a randomly selected available lobby bench seat, walk there and sit for a seeded
1–12 civil hours. After that they stay seated until a ward bed is free and
a worker validates the indoor transfer route. Beds are reserved only when
the patient is ready to transfer; the lobby seat is released when they stand.
They stay in bed for a seeded 6 civil hours to 7 days, then walk home and
resume their own schedule. Their home, job, appearance and preferences are
retained. Admission opportunities target a modest 2–5 occupied/reserved lobby
seats per hospital, even when all wards are full, with a 2–4 civil-day cooldown
after discharge. Shift-team members are excluded until there is a general
long-absence relief mechanism. The N roster also shows patient activities.
Human NPC labels show name, smaller job title and workplace, plus any temporary
status and destination (Patient now; future Prisoner, etc.). The existing
name-tag culling still applies; status changes redraw only the same lazy
texture. See [temporary routine authoring](docs/BEHAVIOURS.md#temporary-routine-overrides-and-hospital-admissions-v69).

Workers reserve furniture interaction slots before commuting, or on arrival when successive shifts share a station. Receptionists,
bartenders, counter workers, cooks, furniture salesmen, teachers and guards stand at their stations; officers
and students sit at their desks. Office workers and office security guards sit at computer workstations. Patients are temporary residents of reserved hospital beds, not employees.
Doctors and nurses make rounds of all six upper wards, climbing stairs and
opening doors as needed. Nurses check each crash cart regardless of occupancy;
doctors walk to an occupied bedside or check the cart when the bed is empty.
Each hospital has a day and night team (one male Doctor, two female Nurses,
one Receptionist each). These role requirements use the existing resident roster.
Police stations (one Receptionist, two Officers per shift) and prisons
(four Guards per shift) also have day and night teams that share the
existing physical job stations.
Their scheduled departures and finishes overlap to allow a real commute and
handover. Incoming staff at shared posts wait at a nearby, seeded standing
position, facing the incumbent, until the post is released and cleared. NPCs
can open prison doors and the gate only at their assigned prison (including
off duty); human player access is unchanged. Shift schedules and station assignments are defined in
`workplace-shifts.js` for any workplace role; all employees count toward the
same 1,000-person cap. Gender-constrained clinical posts are assigned before unrestricted jobs; students are assigned after employment.
At initial dusk generation an on-duty shift team starts at available designated
work stations; subsequent commutes are walked. Round-the-clock staffing
requires enough housed and active residents with valid routes. Other housed residents
have timetables but remain dormant sleepers for now. Within each job-priority
group, distinct residences (including individual apartment units) are preferred;
housemates can also be active. Scheduled bedtime switches leave lights on if
another active housemate is awake.

Press **N** for the complete, searchable resident roster, sorted by surname with
muted blue/pink rows and live activities. Click a name for three actions:
**Show path**, **Follow**, and **Show stats**. Show path draws that resident's
remaining movement route (cyan), position (pink),
next waypoint (white) and destination (amber), in the current 3D view even
outside your stream radius. M remains the manual overhead-map toggle. The
selected resident has a high-contrast, gently pulsing fixed-screen-size pink
target in both views. Distant 3D targets have a 32 m vertical locator beacon,
with the smaller pink diamond retained at the resident for exact position.
Stationary residents show only their position; unhoused inactive residents have
no position or route. Pets appear after people. **Shift+N** independently toggles pink world-wide beacons (the same size as the yellow car markers) for all spawned residents and animals, including those outside NPC proximity streaming. It works in flight, on foot and in the overhead map; the locator-only position feed is requested only while enabled, about every 400 ms. Nearby markers follow existing interpolated poses. **N** reopens the roster, and
**Perf (B) → Show selected NPC route** toggles the overlay; **Clear route**
removes the selection. Statuses refresh only while the roster is open, and the
selected route refreshes only while enabled. Addresses are repeatable instance labels,
e.g. `City 1 · Apartments 1 #1 · Unit 502`, not street names.
**Follow** places your avatar at a free standing point near the resident, then
walks normally behind them using the existing collision and route worker systems.
Right-click anywhere to relinquish automatic movement; a committed elevator ride
finishes safely. Following does not command or interrupt the resident. Unspawned
residents cannot be followed; airborne targets must land before initial placement,
and the observer waits when a followed target flies. Starting while piloting parks
the aircraft safely first. **Show stats** opens the expanded inspector with identity,
assignments, all traits and preferences, schedule, current needs, activity, furniture,
position and conversation/outing state; it refreshes one record independently
of proximity streaming. Ordinary left-click inspection remains compact. Building
resident hovertext has been removed; NPC and showroom furniture tags remain.

The server owns movement and interactions, using 0.35 m local A* grids,
authored stairs and doors and an outdoor path grid. A collision-checked post-pass
removes unnecessary outdoor zigzags while preserving the original walking-surface
preference, turning corridor and exact doorway/stair/interaction endpoints.
Same-storey indoor connectors already shortcut clear straight segments. The route provider supports
all residential designs, supported dining venues, parks, gyms, churches and job stations, including hospital stairs and ward doors and all office storeys, including virtual elevator links. Worker-planned leisure redirects, admissions and household tasks are implemented; lightweight local pedestrian avoidance steers active human residents around nearby peers without modifying their routes. Blocked human walking routes now share bounded recovery: after 0.5 s without meaningful waypoint progress, disable pedestrian steering; after 0.75 s ask the route worker to sweep short forward, sideways and backward detours before a local grid search, after 5 s try nearby later waypoints, and after 10 s replan to the farthest safe ordinary anchor (or a longer outdoor route). A legal wall-adjacent position that fails the stricter outdoor planner clearance can walk to a clear anchor before the long search. If a complete rejoin fails, the worker may propose a 1–3 m escape toward open space and retry from there, avoiding recent escape positions (at most three temporary moves per retry cycle). The original route is unchanged; only collision-checked movement to an exact rejoin point may advance its index. Doors, stairs and elevators are never skipped. At most four recovery jobs are pending island-wide; exhausted attempts on fixed routes remain visibly blocked and retry with backoff instead of teleporting or dropping work/seat reservations. Live-position unhoused trips instead consume the existing recovery-exhaustion event when no meaningful progress resumes, release their trip, and use the bounded alternative walk described below. This also applies to planned seat and local interaction detours, whose existing occupancy/goal fallback remains available. General arbitrary-goal indoor navigation, continuous dynamic replanning, and full crowd simulation remain future work. See [NPC actions and behaviours](docs/BEHAVIOURS.md) for extending
the reusable routines and [Adding NPCs](docs/NPCS.md) for population and beds.

### NPC conversation experiment

Two awake, active human residents within 2.2 m of one another, on the same
level with a clear line of sight and combined chattiness **greater than 98**,
can briefly pause their current routine to chat. Both must be within 24 m of
a human player. Standing residents turn to face each other; an ordinary
seated resident retains the seat and turns their head, if the partner is within
a natural head-turn range. Sleeping, exercising, actively working, medically
admitted, actively commanded and elevator/vehicle occupants are not interrupted.
Resident-to-resident conversations require both participants to be off the
roadway (including crosswalks); sidewalks remain eligible. This restriction
does not apply to player-to-resident chats.
Released followers may chat during **Waiting after command**; expiry of the
original wait or a new order immediately ends the exchange.
Each new exchange captures the actual simulation clock (including the renderer’s
night, dawn and dusk lighting), the local named site, and the other awake grounded
residents visible within 12 m of either speaker on their level. It counts each
bystander once, describes up to five of the closest residents (names only
when both speakers know them from previous completed chats) and includes nearby
people and pets. It lists up to two installed venues per leisure/shop category
within 85 m, with approximate straight-line distances, not guaranteed routes or
opening hours. Personal interests, posture and the next known scheduled activity
provide additional topics. The prompt explicitly disallows invented local
facilities, weather and claims of present sunshine at night. This is one bounded
context snapshot per chat, not a new per-tick sensor or pathfinding workload.
Each exchange requests a seeded random 2–6 alternating lines. Chattiness is a
permanent 10–90 trait; friendliness controls tone instead of eligibility
(and residents below 10 friendliness may swear). Most exchanges simply resume
the original activity. A compatible pair with free time may agree to a shared
visit: hungry residents can eat at a restaurant, comfort-seekers can relax at
a church or park, sociable residents can visit a pub, and athletic residents
can exercise together. Compatible park interests can also prompt a park visit.
Only nearby installed venues may be offered. The model can decline; accepted
offers are revalidated and routed by the server. Both must arrive before the
shared visit starts. They return to their original position and resume their
activity; an original seat is reused only if still free. Shared outings exclude
active commands, including post-command waits, and scheduled duties. No teleport.

Node contacts Colossus's existing local OpenAI-compatible llama.cpp server;
the browser never contacts the model. The defaults match Colossus's discovered llama.cpp router: loopback
`http://127.0.0.1:8082/v1/chat/completions` and model
`Dolphin3.0-Llama3.1-8B-Q8_0`. The ordinary start command needs no AI
environment overrides. Other hosts can override the URL and model alias:

```sh
AIWORLD_AI_URL=http://127.0.0.1:8082/v1/chat/completions AIWORLD_AI_MODEL=Dolphin3.0-Llama3.1-8B-Q8_0 npm start
```

Keep your existing HOST/PORT settings for LAN clients. Set
`AIWORLD_AI_URL=off` to disable inference; optionally supply a local
`AIWORLD_AI_KEY` in the process environment, never in source or the browser.
One request at a time, at least five running seconds between new chat starts,
at most three concurrent performing pairs, and a seeded 60–120-second
per-person cooldown. Timeout after 20 seconds; failure retries no sooner than
30 seconds and releases the pair rather than freezing the game or fabricating
a model response. Speaker text is validated, bounded and drawn in a lazy
depth-tested world speech bubble.

**Social memory:** Residents remember previously completed conversations by
stable resident ID. Recognition is separate from learning a name: each speaker
may introduce themselves, and an observed self-introduction teaches the other
speaker's first name only after the entire exchange finishes. Strangers are not
to address one another by name; obvious slips are corrected before speech.
Interrupted or failed exchanges do not commit memory. One optional short
model-generated recap and each speaker's positive/neutral/negative impression
arrive with the same dialogue response. Malformed/missing recaps fall back to
the actual spoken words; no additional AI request. Each new conversation adds
10 familiarity points; positive/negative impressions change that speaker's
affection by ±6 and trust by ±4 from neutral 50 (clamped 0–100). At least three
conversations, affection ≥65 and trust ≥60 classify a directional friendship.
Other completed contacts are acquaintances; existing housemate, same apartment
building neighbour or coworker associations are noted separately. No marriages
or family relationships are inferred from cohabitation.

The sparse in-memory graph preserves compact contact records, meeting counts,
last encounter, name recognition and feelings after detailed-memory eviction.
Each resident keeps at most three 180-character recaps for each of their 32
most recently contacted people (residents or visitors). Shared recaps are sent just once to the
model, marked with which participant remembers them. No all-resident scans,
pathfinding, additional tick work or database. New island generation or server
restart resets the graph; disconnecting/rejoining the same world does not.
Future persistence and family relationships can use stable IDs.

**N → Show stats → Relationships & memories** displays the selected resident's
contact and learned-name totals, recent contact names/types, counts, last
encounter, familiarity/affection/trust and stored recaps; earlier contacts
remain compactly remembered. The one-resident monitor endpoint supplies these
on demand, not normal NPC wire snapshots. No change to pair eligibility or
outing rules. The model may still ignore conversational instructions or produce
an imperfect summary; automated tests exercise validated metadata and spoken
name recognition, not live Dolphin behavior.

**Talk to residents:** The bottom-left Nearby chat window retains the last
100 audible lines with their speaker and in-world time, even when not looking
at the speaker. Hearing is limited to 8 m, the same level and clear
architectural sight between the listener and speaker; it is not global chat.
Stand (or sit facing them) within 5 m of an awake, available resident and
right-click them, then choose **Chat**, or press **T** to choose their name
and select **Talk** in the panel. This shares the existing command reach;
ambient NPC-to-NPC chat remains within 2.2 m. Explicit
player chat ignores the ambient chattiness threshold/cooldown and may interrupt
an ambient pair, but not sleep, assigned work, active commands, treatment,
exercise, a committed elevator ride or a shared outing. Both participants face
one another and remain engaged until **End chat** or **Esc**, departure,
interruption, regeneration, or two running minutes of inactivity. Click the
landscape again to resume exploration.

Type a message (up to 300 characters) and press Enter or Send. Each turn is a
new asynchronous model request for natural first-person speech, not an
alternating script, preset answer or executable action. The role prompt treats
the interlocutor as another actual person in the resident's physical world,
with the resident's identity, home, job, traits, needs, local conditions,
available social memories and previous actual words. The model may break
character; there is no guarantee of perfect role adherence. Replies appear in
the log and (short excerpt for long replies) the NPC's speech bubble. Other
players within hearing range can hear the words too; this is not private chat.
Only the one selected resident responds. One pending player turn per connection,
oldest first, gets priority over new ambient inference; an existing request is
not preempted unless the selected NPC was a member of that pair. The rest of
the island continues normally. Failures show a UI status, not fabricated NPC
speech. A first-party browser cookie gives each visitor an anonymous social ID
independent of the transient connection/player number. The same browser
profile and server hostname retain that identity across reconnects; another
profile or clearing the cookie starts a new visitor. This is not authentication.

Completed player turns enter the existing resident relationship graph, including
the last 12 role messages (six exchanges) per detailed contact, three recent
conversation recaps and any first name actually introduced by the visitor.
A conversation counts as one meeting, with its recap and impression updated
after each completed turn, not once per sentence. Affection and trust use
the same scores as resident pairs; the model returns an optional NPC
impression alongside its speech, with neutral/factual fallback. No inferred
player feelings. A disconnect never discards previously completed turns,
but unperformed replies do not count. The detailed contact LRU is shared
with NPC-to-NPC memories; compact recognition survives eviction. Inspect the
relationship using N → Show stats. Generate or a Node restart resets all
world-local memories; the on-screen audible log remains connection-local.
No new database, inference service, route requests or tick rate.

B **Colossus AI · conversations** reports inference state, active pairs,
active player chats / queued player turns / completed player replies,
requests/valid replies/failures, active/completed/cancelled shared outings,
known social pairs (including a player-pair count), directional learned names and stored recap references, repeat
chats and chats recalling at least one stored recap, time in flight (not GPU utilization), latency,
and model-reported completion tokens. Best-effort read-only DRM GPU stats
show actual busy percentage and VRAM where the selected Linux driver exposes
those files; otherwise explicitly show Not exposed. Defaults to the first
Intel DRM card; `AIWORLD_GPU_CARD=cardN` selects another. No monitoring
package, privileged process or service changes required. Hardware telemetry
is only sampled every five seconds while B profiling is active.

### NPC commands

Right-click a visible, active human resident within 5 m to open a small
command menu (from the ground or the gyrocopter). Left-click still opens
the read-only inspector. Choose **Follow me** or **Stop following**; the
menu releases mouse capture while open. A passenger already aboard can
also be selected by right-clicking empty space in the cockpit.

A command can interrupt work, lunch, sleep, leisure or hospital admission.
The resident releases its current seat, workstation and other reservations
through the existing interaction rules; if no safe seat exit exists, the
order is rejected. Follow uses a seeded, stable 1.5–3.5 m personal distance,
normal walking speed nearby and faster catch-up if the leader gets ahead.
It uses collision-checked movement and bounded background route requests.
A short command-specific detour uses normal walking clearance, including
open doorways and traversable park lawns. A follower waits within its
personal distance only if a physical walking connection is clear.
Unreachable targets wait/retry rather than teleport. Arbitrary indoor
routes, especially across unrelated apartments, are not guaranteed yet.

If the leader is in a landed gyrocopter, a follower within boarding range
can occupy its actual vacant passenger seat, fly along and remain aboard
until landing. A second follower waits for a free seat. Stop following
while airborne queues a safe disembarkation on landing. After stopping
(on foot or after exiting), the resident waits a seeded 30–90 running-world
seconds, walks home, then reassesses its current schedule. An interrupted
work shift may be resumed if it is still due. The resident's identity, home,
job and needs are unchanged. If the leader disconnects, the same stop and
return sequence runs when the island is active again. Dormant residents
are not commandable; additional commands and Big Boss inference are future
work.

### Try a job as a player

In first person, approach a vacant work station and aim at its furniture until
**Click · Work as [role]** appears. Left-click to walk to the station and adopt
its standing, sitting or lying pose. At a doctor's or nurse's primary cart the
same autonomous ward rounds used by NPCs run until you stop. Click again or move/jump to resume normal control. Occupied (including reserved)
stations cannot be taken; NPCs wait at home for a vacant assigned station until
the end of their shift. There is no payment, treatment or other job-specific
simulation yet.

## Flying the gyrocopter

The first player starts as the orange gyrocopter’s pilot, hovering over the centre of the map. The open cage has two seats. When it is on the ground, approach within five metres and left-click to board. Left-click near the grounded aircraft while someone is piloting to ride as passenger. Passengers can look around independently with the mouse. Both players can exit with a left-click after landing. It flies like a helicopter with simplified hover controls.

- Hold **Space** to lift off. Use **W/S** for forward and reverse, **A/D** for sideways flight. Move the mouse horizontally to steer and vertically to adjust the camera.
- Release movement keys to slow to a hover. Hold **Shift** to descend. Land on clear, dry ground and left-click to step out. The aircraft stays where you parked it. If the pilot disconnects in flight, it returns to a safe ground location with the passenger still seated.
- **C** switches between the cockpit and chase views. **M** toggles the map. Esc releases the mouse. Click again to resume.

The server owns vehicle positions and seats in `vehicles.js`. The browser draws the model in `client/assets/vehicles/gyro.js`. The building kit checks the cabin and main rotor separately. The tail and rotor tilt are approximate, and trees and other scenery still use body clearance.

## Camera and graphics

Press **G** or click **Graphics · G** to open the settings panel on the left. Opening G releases mouse capture for convenient adjustments. B can stay open on the right while you adjust settings; on narrow windows the panels stack with independent scroll areas. NPC Hz and Hide NPC models are in G. Settings apply immediately without moving the player. Rendering quality and the associated local optimization switches are saved in this browser; camera/debug preferences are still session-local. Reset graphics restores the defaults, including the preset-controlled optimization switches. **Select all / Deselect all** in Optimization tests toggle the 23 actual optimizations together, including streaming and deltas. They preserve visual quality (including detailed avatars), render cap, lighting, extra trees, hide-models, route display and NPC Hz. Each switch is still independent. The default camera interpolates between the last two server snapshots, adding about one snapshot interval of delay. Mouse look is immediate unless you choose 15 or 30 ms smoothing. You can also change sensitivity and vertical field of view.

- Enable **Frame graph** in G for the last 120 browser frame intervals. The white line is 16.7 ms, orange bars exceed 25 ms and bars stop at 50 ms. Mean and maximum are calculated over roughly half a second. These timings describe browser animation callbacks and cannot detect tearing during display scanout.
- Strafe around a streetlight while pressing **I** to compare interpolated and direct positioning. The graph shows the current mode. Test mouse smoothing separately with a fixed render scale.
- **Render scale** follows the browser device pixel ratio at Native; 35%, 50% and 75% reduce the drawing-buffer pixel count (50% is one quarter as many pixels). Higher scales supersample, up to 200%.
- **Anti-aliasing:** Off draws directly to a non-multisampled canvas, skipping all AA passes and extra AA buffers. MSAA 2×/4× uses an explicitly multisampled target (limited by GPU support) and resolves to the canvas with color-space conversion; FXAA uses the bundled Three.js shader on a single-sample target. Switching releases the old target, with no reload. The MSAA path now has a presentation pass rather than using the old browser-default canvas MSAA.
- **Sun shadows:** High (2048), Medium (1024), Low (512), Off (releases the map). **View distance:** 125–1,800 m; the overhead map still shows the whole island. **Frame-rate cap:** display refresh, 120, 60 or 30 FPS; uncapped benchmarking overrides it.
- **Local lighting:** Full keeps lamp occlusion; Simple skips the wall/door/floor blocking work and can glow through walls; Off skips local surface lighting, not the shared day/night clock, fixtures or occupancy switches. Nights/interiors are darker in Off. **Water:** Animated or Simple (depth colour, shore and daylight/fog without waves/specular reflection). **Clouds, NPC contact shadows and NPC name tags** can be disabled separately. Speech bubbles and NPC interactions remain available.
- **Low power** applies 75% scale, Off AA, 512 sun map, 500 m view, 60 FPS cap, Simple lighting/water, no clouds/contact shadows. **Very low** applies 50%, Off AA, no sun shadows, 250 m view, 30 FPS cap, no local surface lighting, Simple water, no clouds/contact shadows/name tags. Both enable existing terrain/scenery LOD, retain NPC batching/culling/animation and offscreen interpolation LOD, disable optional detailed NPC avatars, and turn off uncapped benchmark mode. Every setting can then be adjusted independently. Neither preset changes generation, collisions, NPC simulation or network settings. For measured A/B comparisons use the same viewpoint and note the cap.

## Performance and stress testing

Press **B** in play or release the mouse with Esc and click **Performance · B**. B opens a wide diagnostic dashboard on the right: server simulation, routes/network, and browser CPU/scene. FPS, GPU time, server update time and NPC counts are together at the top for screenshots. Toggle G independently for camera/rendering/optimization controls without closing or stopping diagnostics. Opening G alone does not enable the detailed profiler. The graph shows the last 150 frame intervals with a white 33.3 ms line (30 FPS). Average and 95th percentile frame times update about once per second. Lower is better.

The GPU row samples elapsed WebGL time for the scene and any shadow or anti-aliasing passes while Perf is open. It shows average and 95th percentile milliseconds per sampled frame, with the sample count in parentheses. Results arrive asynchronously. Unavailable means the browser did not expose the WebGL 2 timer extension. Compare against 16.67 ms for 60 Hz or 8.33 ms for 120 Hz. GPU timing excludes display presentation and cannot establish visible FPS by itself.

**Server timing (v71):** the original smoothed simulation-step average is
supplemented by recent single-step, complete server update and update-gap
peaks (approximately the last ten seconds), plus the highest server update
since Generate. Complete updates include authoritative ticks and snapshot
encoding/sends; the expected update interval is about 33 ms. Generation work and the brief main-thread installation are timed separately: **Island generation** shows total elapsed time; **Gen worker / install** separates worker preparation from the server-side swap. The browser still has to download and construct the replacement scene. The independent **Path worker** rows show queue activity,
completed/error counts and last/maximum route calculation time. Dynamic leisure
and hospital admission routes run on the same Node worker that generated the active island; neither
a long search nor a slow background job should stop the main simulation.
A* skips collision sweeps for edges that cannot improve the current score and caches static cost evaluations within each search. A bounded revision-local cache shares exact outdoor routes (including unreachable pairs) between route producers. Four of the 64 queue slots are reserved for urgent commands/admissions; optional leisure and unhoused requests back off under pressure, and repeated unchanged unreachable command routes retry after 2, 4, 8 and at most 16 running seconds. B reports recent job-kind search time, rejected requests per second, cancellations and outdoor cache hits/misses. The **NPC route recovery** section shows currently recovering/stuck residents, pending searches, completed recoveries, exhausted recovery cycles, fan/grid/outdoor/clearance-bridge rejoins, completed temporary escape moves and cumulative/average worker search milliseconds since island generation. Only B subscribers receive these extra counters. The single worker is retained for now.
See [background route authoring](docs/BEHAVIOURS.md#background-pathfinding-v71).

**Detailed profiling:** opening B requests opt-in server diagnostics. The server measures all complete updates and samples one of every eight simulation ticks (rotating phase); the one-second reports are sent only to requesting clients. The last viewer closing B stops detailed server measurement. Resident free-time diagnostics sample the whole island once a second while B is open: walking/scenery pauses, venue visits by type, unemployed leisure, planning and no-trip outcomes, intentional outdoor idle, and longest observed continuous standing outdoors. These are passive observations, never inactivity watchdogs. Rows show average/peak milliseconds for NPC controller exclusive of walking, collision-checked walking exclusive of steering, steering, nearby-resident grid, needs, admissions, gestures, occupancy lighting, players/vehicles, pets and residual overhead. Moved/stationary and sleeping/seated counts are sampled averages, not additional populations. Synchronous local planning attempts are timed on every profiled tick (a subset of controller time). Snapshot/context creation, per-peer interest/delta, JSON encoding/sending and changes in worker busy time, requests/searches per second are independently reported. Browser CPU-side elapsed time covers interpolation, NPC model sync, visibility/pose/labels, building visibility, WebGL submission, other frame work, JSON/delta decode, snapshot application and NPC occupancy/track update subsets. GPU elapsed time is separate; B refresh overhead is shown separately. The host can select **NPC Hz: 60 / 120** in G without regenerating; the choice remains shared across clients and persists through Generate until server restart. Player/aircraft physics, elevator travel/doors and snapshots remain at 120/120/~30 Hz respectively. NPC/pet movement scales with elapsed base ticks and countdowns keep their original duration. The server heading reports actual physics and NPC update frequencies; per-tick CPU costs are averaged over physics ticks and NPC counts only over sampled NPC ticks. Changing the rate resets the profiling window for clean comparisons. Close B when not benchmarking.

**Vehicle lifeform lookup:** The same 10 Hz resident index now links occupied 2 m buckets into 8 m tiles, allowing cars and buses to skip empty regions during their braking-distance searches. Exact live coordinates, eligibility, original fine-cell bounds and obstacle ordering are preserved, as are existing pet/player queries, collision sweeps and driver decisions. Pedestrian/social queries still use the original 2 m grid. Compare the B **Lifeform obstacle lookup** and **Nearby resident grid** timings with the previous build.

**Lightweight stopped vehicles (G → Traffic, on by default):** a host-controlled live CPU experiment retained through Generate. After the normal 20 Hz lane queues, junction permissions and exact live lifeform sweep, a driver at exactly zero speed with no active steering skips only its redundant vehicle-grid query, vehicle clearance sweep and steering consideration when a queue/junction cap is exactly zero or the lifeform sweep already requires zero travel. Braking, yield/wait counters, inspector reasons, bus dwell, pose publication and all checks for any possible movement are unchanged. Even a tiny positive permitted movement takes the original path unless a lifeform independently requires zero movement. No cached collision result, slower polling, watchdog or thread. B shows the successful fast-path bookkeeping time and average skipped queue/junction versus lifeform stops per sampled fleet tick, plus the remaining full stopped-controller count and fast-path percentage. Changing the setting resets the recent traffic and detailed server profiling windows; exports include the setting and rows.

**Traffic CPU diagnostics (B):** recent average/peak wall-clock milliseconds per complete fleet tick, sampled one in four 20 Hz ticks and retaining the latest 20 detailed samples (about four seconds at normal cadence). Separates lane queues, junction lock/request/grant work, pedestrian and vehicle queries/sweeps, steering, speed/braking, final collision checks, pose and grid updates. The moving/stopped driver timings are a separate split of driver work, not additional costs to add to the phase totals. Estimated main-thread duty uses recent sampled tick cost and observed tick frequency; instrumentation adds a small measurement cost. Candidate and probe counts are per sampled tick rather than lifetime totals. Closing B (all viewers) clears the detailed window and removes the detailed timing work. All driving rules and safety checks are unchanged.

**Event-driven resting Sims (G, on by default)** is an independent host-controlled server optimization. Established home/shelter sleep, home seating, passive leisure seats, hospital waiting/rest and settled desk work skip routine polling until the existing wake, meal, assignment, lunch, shift or rest deadline/event. Commands, conversations, changed poses/activities and other interrupts immediately return to the ordinary controller at the next NPC tick. Active work, exercise, walking, traffic, needs, admissions, lighting, positions, seat claims and snapshot cadence are unchanged. Existing idle gestures/head tracking still run when due. Toggle in an existing island to compare without regeneration; the choice survives Generate until server restart. B resets its profiling window and shows average sleeping/seated/lying controller calls skipped per sampled NPC tick and estimated controller/gesture calls saved per second. For a useful comparison, keep the population, time-of-day workload, NPC Hz, traffic settings and viewing position comparable. No watchdogs or automatic relocation.

**Separated NPC decisions (G, on by default)** independently skips proven
no-motion waits: idle retry countdowns, unhoused idle deadlines and pending
routes, pending inspection routes, and initialized standing work posts
without rounds, clinical tasks or cleaning. Ordinary failed activity-choice
retries can be staggered in resident-ID slots on a 10 Hz clock (up to about
100 ms later than the existing retry); newly due schedule minutes, pending
leisure plans, commands, conversations, admissions, arrivals and active
actions stay on their previous cadence. NPC Hz, movement/collision/traffic
rules, action durations, seeded preference draws and the separate resting
switch remain unchanged. No new worker or watchdog. B splits the existing
routine/controller measurement into activity/lunch selection, action/routine
execution excluding walking, and decision-gate overhead; it also shows
sampled decisions and controller calls deferred/saved. Changing the host
switch resets the profiling window and survives Generate until restart.
Use **B → Export** to download a readable timestamped text file with all
B rows (including those below the scroll area), the latest traffic inspector,
simulation settings and raw displayed server/traffic CPU samples. No screenshots
or additional server queries are needed.


1. Stand still or hover and wait for loading to settle. Click **Record baseline** and toggle one setting at a time. Compare average and p95 frame times alongside triangles and draw calls.
2. **Extra trees (local test)** adds temporary pines in this tab only. Select Off to remove them. Closing the panel keeps the test running.
3. **Uncapped render FPS** (off by default) submits frames independently of display refresh while the tab is visible. Both counters then measure render submissions per second. The browser or GPU may still throttle rendering, and the screen can only show frames at its refresh rate. Turn this off after benchmarking to reduce GPU load.
4. **NPC mesh batching** (on by default) combines each active human’s opaque body into one rigid-skinned mesh, preserving its geometry, colours, existing animation, name tag and contact shadow. Uncheck it to compare the original individual parts without changing the population or regenerating the island. Allow a few seconds after toggling for mesh creation and shader compilation to settle.
   **NPC detailed avatars** (on by default) switches Female11 (3,575 triangles, 71% in the head/hair) and Male11 (4,692 triangles) to their simplified models (under 1,800). The original 20 models are unchanged. Compare from the same viewpoint with NPC mesh batching on; no regeneration, network traffic or simulation change is needed.
5. **NPC visibility culling** (on by default) skips active human body poses and scene-graph updates outside the rendered camera frustum or fully concealed by opaque architecture. Windows and open passages remain visible; doors use their current poses. Name tags are tested separately. The Perf row counts visible, offscreen and architecture-occluded active bodies; uncheck the option to restore the original rendering path without regenerating.
6. **NPC proximity streaming** (on by default) is a per-connection server preference, not a world or render setting. Only active residents within 120 m horizontally (180 m when aboard an aircraft) are eligible to enter the stream; an existing resident remains until 20 m beyond that radius. The browser creates rigs only for streamed actors and disposes them on exit. Colossus still simulates the whole population. The Perf rows show streamed/total and radius; compare incoming WebSocket KiB/s with the option off, which restores all active snapshots. The larger flight radius reduces rapid appearance at speed, but distant residents may still pop into view. Other players, vehicles, doors, lights, global counts, the first NPC's navigation marker, and remote job-slot reservations are unaffected. The roster and static map still load in full.
7. **NPC network deltas** (on by default) sends complete NPC records once, then only added/removed actors and changed fields at the existing 30 Hz snapshot rate. Unchanged residents, remote job reservations, global NPC counts and the remote debug actor are not retransmitted unnecessarily. The browser reconstructs the same complete state before interpolation and interaction checks. The Perf row **NPC wire records** shows full records or additions/changes and departures in the latest packet. Toggle independently of proximity streaming and compare incoming WebSocket KiB/s after several seconds at the same viewpoint and time of day. No regeneration is required. Older clients receive full records until they explicitly opt in.
8. **Spatial building batching** (off by default) partitions expensive building instance batches into 128 m horizontal cells, keeping their existing vertex buffers/materials and independent door and light circuit state. Batches under 8,192 triangles or already in a single cell stay global. Every 100 ms the client chooses the local or original batch per design/material group, retaining the cheaper original in broad views when the potential triangle savings do not justify more draws. Three.js performs the actual camera and shadow-frustum tests on the active representation. No change to the map, lighting, collision or simulation. The **Building tris / batches** row counts camera-frustum building triangles and visible/selected batch counts, not shadow passes; the existing totals include render passes. Toggle and compare from the same street/airborne viewpoint.
9. **NPC animation LOD** (on by default) independently reduces the frequency of visible active NPC joint poses by 3D distance from the actual rendered camera: full frame rate within 15 m, 30 Hz from 15–40 m, 15 Hz from 40–80 m and 8 Hz beyond 80 m. Visible root position, heading and label still follow the interpolated world pose each frame. Distance-band changes, starting/stopping movement, sitting, lying, pointing and return from culling refresh immediately. Distant limb motion may look stepped. **NPC pose updates / reused** counts fresh evaluations and held poses on the sampled frame; disabling restores full animation updates. No change to mesh triangle counts, server routines, player avatars, network cadence or culling. The renderer still updates world matrices and skinning as needed.
10. **NPC name-tag distance culling** (on by default) shows NPC names within 15 m of the rendered camera; from 15–30 m only names within an 8° cone around the crosshair are eligible, and beyond 30 m all NPC names are hidden. Existing visibility tests still apply. Name textures are allocated on demand and released beyond 35 m to avoid churn at the boundary. **NPC tags shown / textures** counts enabled sprites and allocated NPC name textures, not actual GPU draws. Toggle independently of the bodies, animation LOD and streaming. Navigation debug and furniture labels are unaffected.
11. **Building interior / floor visibility** (off by default) groups opaque interior partitions, fixtures, furniture and apartment floor finishes by level and quadrant. Generated beds participate independently. A group is omitted only outside the eye frustum or when one real opaque box covers its entire bounds, so windows, open doors and stairs stay visible; uncertain cases remain drawn. Door and camera changes immediately revoke outdated proofs. Full architecture is restored for sun shadow refreshes and overhead view. The generation worker prepares static group membership, while client cameras do local visibility checks; no change to NPC routines, interactions or streaming. **Interior hidden / offscreen / total** counts omitted groups in the selected batches and eligible groups; **Interior triangles skipped** counts triangles omitted from those buffers (not necessarily actual GPU savings). The original renderer is retained if the triangle saving does not justify the extra draws. Compare both busy city flights and indoor views; this trades CPU work and calls for fewer triangles.
12. **NPC offscreen interpolation LOD** (on by default) retains all streamed tracks and current snapshots, but staggers visual motion/gait sampling at 10 Hz for actors whose current/previous snapshot positions and held pose are safely outside the rendered frustum. A generous five-metre margin and nearby-resident guard band keep edge crossings smooth; visible/near actors, vehicle passengers and the selected route stay full rate. Turning toward a resident, boarding/exiting, vertical elevator transfers and stream re-entry refresh immediately. This optimization is disabled in the overhead view or with NPC visibility culling off. **NPC interpolation samples / reused** shows freshly sampled versus held visual poses on the latest frame. Uncheck the setting independently for a before/after comparison; neither mode changes server or network rates.
13. **Hide NPC models** in the B header is a render-only A/B test, off by default. Hide local active, dormant and static NPC bodies, pets, NPC passenger rigs, contact shadows and name tags, without stopping track sampling, animation preparation, NPC streaming, interactions/occupancy, server simulation or the selected route overlay. Hidden actors cannot be picked from the world; the roster and existing inspector remain live. The visible count becomes zero and the would-be-visible active count is shown as hidden. Uncheck to show current poses without recreating rigs. Compare both modes from the same fixed viewpoint, keeping all other options unchanged.
14. **Scenery LOD** simplifies pine, oak and birch beyond 180 m and hides small vegetation beyond 100 m. Batches refresh every 10 m. **Terrain culling** lets the camera skip roughly 125 m ground tiles outside its view. Both start off. Tiles preserve mesh triangles and can increase draw calls. Their buffers remain allocated until the next island loads.
15. **Building geometry LOD**, **NPC geometry LOD** and **Terrain geometry LOD** are separate experimental Graphics settings switches (all off by default; no regeneration needed). Use **Record baseline**, enable one in G with B still open, and wait for shaders and samples to settle. Building LOD keeps full detail nearby, progressively drops distant nonstructural furnishing/detail and thin exterior trim faces, and retains original glazing, curtains, doors, emissive parts, circuits, world light emitters and blockers. It takes precedence over the interior/floor visibility experiment; full architecture returns during sunlight shadow refreshes. NPC LOD replaces distant visible human bodies with one shared, lit 84-triangle-per-human batch and skips full joint posing; extremely small bodies can disappear, but nearby/selected/passenger models and all server routines remain intact. Pets keep their normal models until subpixel. Terrain LOD replaces only nearly planar, visually uniform distant ground blocks with exact-edge coarse fans, retains the near mesh and authoritative heights, and takes precedence over Terrain culling. B shows each tier population and omitted triangle count; building/terrain omitted counts cover selected world buffers, not exclusively the camera frustum. Actual submitted triangles/calls, GPU time and frame time remain the benchmark. These options do not alter lighting quality or its schedule.
16. **Building component batching** (off by default) pools byte-identical opaque components across building designs, including compatible door leaves, refrigerator doors/lights and open/closed signs. The original geometry, material (including its world-light shader), transforms, shadow flags and per-component state are unchanged. Windows, curtains, circuit-bearing glass and all other geometry are left untouched. A pool is selected only when it reduces eye-frustum draws without adding submitted triangles compared with the current original/spatial representation; it still contains every instance for shadow-camera rendering. The B **Component draws before / after** rows report camera-frustum calls for the matching components, **Component draws saved / active pools** reports the actual selected savings, and **Matching component batches / pools** reports the world-wide inventory of identical batches. Toggle independently of geometry LOD and spatial batching with the same fixed view and other graphics settings. On a synthetic 202-building town, 216 → 154 camera-only building batches at exactly 1,638,476 building triangles in both modes. No changes to light emitters, circuits, collisions, simulation, server rates, or world generation.
17. Four independent experimental CPU/render-submission switches (G → Graphics settings; all default off; no regeneration):
    - **Static transform cache** freezes only immutable terrain, scenery, roads and building object/world matrices, including lazily attached batching/LOD variants. Instance poses, doors, lighting and dynamic objects still update normally. **Static transforms cached / roots** counts frozen scene nodes and their registered roots.
    - **NPC visibility cache** reuses exact body/tag bounds classifications, and conservative hidden-region proofs for small movements within a 0.35 m guard. Camera changes, door revisions and changed bounds invalidate proofs; uncertain/visible moving actors still receive normal testing. **Visibility queries / exact hits** and **Visibility guard hits / proofs** show per-frame work and reuse. Requires NPC visibility culling.
    - **Distant NPC interpolation** updates ordinary visible NPC gait velocity at 15 Hz when safely beyond 80 m of both player and rendered camera, while calculating the same root coordinates, orientation and continuous walking phase each frame. Close residents, selected actors, passengers, explicit gestures/poses and vertical transitions keep full-rate sampling. **Distant gait samples / reused** counts fresh gait samples and continuous-phase previews. No geometry or server rate change.
    - **Skip unchanged GPU buffers** compares exact Float32 instance matrix/color values for shared NPC geometry batches and door matrices, avoiding redundant buffer version updates. Light circuits, emitter updates, and material/geometry detail remain untouched. **Tracked buffer marks / skipped** and **Buffer upload avoided (since toggle)** count cumulative marks/skips and estimated bytes not marked since toggling (not measured GPU bus bandwidth). All settings compose independently with existing geometry LOD and component pooling. Benchmark at the same stationary viewpoint and simulation time, one switch at a time.
18. Four more independent default-off **Graphics settings** experiments preserve the currently selected detail and lighting:
    - **Static subtree traversal** skips recursive world-matrix calls below registered immutable roots. It includes the static transform cache as a prerequisite; leave Static transform cache on to isolate the additional traversal savings. Camera/shadow render traversal and explicit world-matrix queries still run. **Static matrix visits skipped / roots** counts avoided descendant visits and pruned roots on the sampled frame.
    - **Opaque material sort cache** reuses a prior Three.js opaque-list permutation only when the current native comparator validates every adjacent pair, including stable ties. Changed depth/material/membership/order falls back to the stock sort whenever necessary. Transparent and transmissive sort order is never modified. **Opaque sort reuses / sorts / items** measures the main scene per frame.
    - **Sleeping NPC cache** reuses exact settled lying root tracks, static joint poses and the existing simple-body LOD matrices/colors. Deferred invisible gait damping is applied on wake, relocation or toggle; visibility, name tags, speech, stream membership, lighting, contacts and current LOD selection still update. **Sleeping tracks / joint poses reused** and **Sleeping LOD bodies reused** count per-frame work avoided. No behavior, geometry or animation rate change for awake residents.
    - **Building mixed geometry batching (phase 2)** merges differently shaped compatible opaque door, sign and refrigerator component vertices without reducing triangles; the original material/shader, surface coordinates, colors and shadow flags remain. Retains original authoritative instance batches; only changed component positions are rewritten on door/living-fixture changes. Only use pools when they cost no extra eye-frustum triangles; phase 1 remains active for other eligible sources. Glass, curtains, independently circuit-controlled shell geometry and all emitters stay on their original path. **Mixed component draws before / after**, **Mixed component draws saved / pools** and **Mixed extra buffers / vertices updated** report potential savings relative to unpooled source draws, extra vertex/matrix-copy buffers (bounded at 32 MiB) and rewrites on the sampled frame. These are not hardware FPS measurements. Use overall scene calls to compare with phase 1 already on.
19. To compare 1, 2 and 4 m grids, use Generate with the same seed and other settings. This host operation replaces the shared island. The baseline stays in this tab across generation. Reapply any extra test trees and use the same viewpoint.

Triangles and calls sample the latest rendered frame including extra passes. Frustum counts include entire visible batches, even offscreen instances. Geometry memory counts unique backing buffers in the scene, including cached detached NPC body meshes. The **NPC contact shadows (15 m)** counter counts enabled local NPC shadow discs, before Three.js frustum culling; the hide-models test reports zero. **Textures / sun shadows** reports the estimated active sun-shadow map allocation (eight bytes per map pixel) or the reason it is inactive (night/twilight, map view, or off). Neither measures total GPU memory. Simulation time is a smoothed server step duration. WebSocket rates count payload bytes, excluding framing and the HTTP world download.

## Island settings

As host, release the mouse with Esc and click **Generate**. Edit the seed or choose **Random seed**, adjust the sliders and press **Generate island**. **Defaults** resets the sliders and Per city checkboxes. Cancel or Esc discards edits during play. Reloading keeps the current island.

The current world schema is 77 (distinct from the package version 0.1.0). Generation uses a 1 km square. The default 2 m grid has 501 × 501 samples and 500,000 terrain triangles. Select 1 m for 2,000,000 triangles and higher memory usage, or 4 m for 125,000 triangles and a smaller download. The server validates the host’s generation parameters using `client/settings.js`.

- **Cities** selects 0–20 settlements. **City diameter** selects a shared size from 1–10: size 1 targets a 96 m single-street town, and size 10 targets 90% of the island diameter (783 m on the default 870 m island). Intermediate sizes interpolate between these endpoints. This targets the diameter across a rounded district, nominally similar in both axes, not a guaranteed footprint or capacity. City count limits the maximum size (one: 10, two: 5, three–four: 4, five–seven: 3, eight–twelve: 2, thirteen–twenty: 1). The generator prefers broad circular/oval districts, reducing diameter to avoid water and other cities rather than squeezing them into long strips. Cities are allocated before rural prisons; there is no reserved spawn area. Roads are 6 m wide with 1.5 m sidewalks. There are no village tiers or preset road/lot quotas.
- **Regular ↔ Wonky** varies the regular round-edged grid into irregular, rounded districts with offset rows, curved approaches and shorter streets. **Cul-de-sacs** requests 0–10 circular turnarounds per city, where sufficient room and connectivity permit. The smallest cities use a single street. Buildings can face any suitable curve or straight road; terrain and scenery reservations follow actual road, lot and cell envelopes.
- **Building density** reduces frontage gaps and setbacks; **Layout randomness** varies them by building design. Once buildings are fitted, the generator removes unserved road branches and redundant crossings in empty blocks. It preserves building frontages, local links between developed blocks, requested cul-de-sacs and connected routes between clusters. Accidental dead ends are joined to nearby dead ends where possible, otherwise to another surviving street, reusing the original safe road corridors. Former junctions that become two-way bends have matching pavement and sidewalk miters; original curves are retained. The planned district footprint and building positions are unchanged; vacant blocks become larger open spaces. Larger empty cities retain a loop; the smallest single-street town retains its two ends.
- Each building category has an **Urban** and a **Rural** slider. Check **Per city** to apply the Urban count to every city or leave it unchecked to share across all requested cities. Rural counts apply across the entire island. If urban land runs out, explicit excess urban requests remain unfilled. Rural clusters can form looping dirt paths and join nearby lots up to 50 m apart where a dry route fits. City and rural grading blend into surrounding slopes.
- **Facility distribution** discourages neighbouring copies of the same non-residential building design, including sharing a cul-de-sac. Different shops or restaurants can be neighbours. Per-city reservations are fitted first, with wide office lots prioritised within each reservation group before other buildings compete for frontage. Curved roads and cul-de-sacs have no special priority. The shared allocator allows a wide driveway to span connected, aligned pieces of the same street only when its entire outer edge meets the sidewalk and pavement/lot collisions still pass. Later model groups prefer neighbouring compatible frontage, with the original city-wide scan as fallback. Deep sites can increase preferred block pitch by up to 12%; the ordinary pitch is also tried when the wider grid cannot fit the requested lots. When space is tight, preserve the requested fitted buildings and their usable entrances rather than discard a facility. Rural facilities also prefer separated locations.
- **Defaults** requests one size-10 city (up to 783 m diameter), one lake, 1,000 people, zero parked cars and 139 moving test cars. Small Houses starts at 320 Urban and 20 Rural, Medium Houses at 32 Urban and 8 Rural, and Small Apartments at 15 Urban and zero Rural. The city requests 8 restaurants, 8 schools, 7 homeless shelters, 4 hospitals, 3 fire stations, 3 police stations, 1 furniture store, 8 churches, 12 office buildings, 1 prison, 14 recreation sites and 21 bus stops; 1 prison and 3 churches are rural. Facilities use Per city except recreation and bus stops; housing uses island-wide counts. The preset requests 457 urban buildings, 32 rural buildings and 950 residential sleeping places (680 in mixed small houses, 120 in mixed medium houses and 150 in mixed apartments), with an estimated 662–776 jobs and 80 student places. Terrain defaults: hills 15%, highest peak 35 m, roughness 10%, 2 m grid, island radius 435 m, coast variation 100%; trees 60%, live tree subtypes 100%, dead trees 0%, rocks 35% and ground cover 100%. Density 53%, randomness 71%, city shape 65%, and 0 cul-de-sacs. The first map uses these defaults. Reopening Generate shows the current settings and Defaults does not reset the seed.
- **Prisons** adds 0–5 walled yards, default one Rural. Approach the front and left-click at the sliding gate or the separate checkpoint door. The tower sits above the checkpoint beside the gate. Enter from the street or through the side opening facing the yard. Take the stairs at the back of the room and turn at each landing to reach the covered observation deck. Fly over the wall to land on the open west side of the yard, clear of the projecting lookout. The 5 m gate is too narrow for the main rotor. The yard has no cells or zombie population.
- **Small Apartments** includes six procedural apartment designs with three to seven floors. All share the 50-building Urban/Rural limits; the seed chooses the design. The mixed category estimates ten sleeping places per building on average; after generation, capacity uses the actual individual beds and units. Each private unit has its own light switch.
- **Small Houses** includes eight seeded compact designs (House1–House8). All have two sleeping places; House8 includes a second storey. House5–House8 have light furnishings and usable seating. Left-click at the front door.
- **Medium Houses** selects among six procedural designs, including the original bungalow. Every house has three sleeping places; the four newer designs have one or two storeys, a smaller footprint than the bungalow, bedrooms and light furnishings. The existing shared Urban/Rural limit of 200 remains unchanged.
- **Residential driveways**: every small and medium house has a 2.8 × 4.6 m parking pad beside the front entrance. Procedural lots use a 0.5–1 m connector to the sidewalk, and manual road snapping uses 0.5 m. Standalone rural lots retain their graded pads.
- **Restaurants** mixes seven designs (0–50 urban and 0–50 rural): Burger World, Pub, Taco Town, Fry Stop, Maple Room, The Lantern and 24/7. Five dining restaurants serve meals; pubs and restaurants are lunch/leisure destinations. The 24/7 corner store is staffed around the clock and is not a dining destination. Shopping is not implemented.
- **Furniture Store** places a 26 × 18 m warehouse showroom with a sawtooth glazed roof. Browse one example of every current furniture factory (34), with 14 spare compact display bays. Each nearby exhibit shows its name and category when you are inside. Urban and Rural counts each accept 0–5. One Salesman job uses the existing reception counter; furniture purchases and NPC shopping are not implemented yet.
- **Police Station** places a single-storey cream and charcoal station with a shed roof, new recessed ribbon windows, a two-bay asphalt forecourt and one barred holding room. Left-click at the entry, staff door and cell door. Its Urban and Rural sliders each accept 0–5.
- **Fire Stations** adds a heritage red-brick fire hall, with one 4.4 × 3.95 m roll-up apparatus door, a separate pedestrian entrance, a 16.7 m clock tower, one stationary fire engine, dispatch desk and crew break/rest room. The compact lot measures 14.6 × 17.75 m; the urban vehicle apron connects to the sidewalk through a one-metre driveway. Left-click opens and closes either authoritative door. Two firefighters and a dispatcher share their posts with a relief shift (six job slots total); fixed clock faces and the parked truck are decorative, with emergency calls and driving not simulated. Urban/Rural controls accept 0–5; Generate Defaults requests three Urban per city and zero Rural.
- **Hospital** places a 23.5 × 16 m clinic and four-storey patient tower. A ground-floor reception with five three-seat waiting benches (15 seats), two exam rooms and a side emergency entrance connect to three upper floors with two private single-bed wards with a medical cart in each. The roofline carries a blue H that lights up at night. Left-click to open doors; use the switchback stairs to visit the wards.
- **Schools** places a seeded mix of the original school and red-brick High School. Both have two classrooms, two Teacher jobs and ten Student places; the original has one Janitor and High School has one Receptionist. Left-click at the entrance and follow the lobby into either classroom.
- **Homeless Shelters** adds Art Deco shelters with 24 temporary dormitory beds each, available 24/7. They never count toward permanent housing. When at least one shelter fits, unhoused residents spawn, seek beds as needed, take voluntary walks, visit parks, churches, gyms, restaurants and pubs, and can fill vacant nearby jobs. They do not need a permanent home to choose leisure. Known locked venues are skipped; personal, bounded memories temporarily exclude rejected closed or full venues (90–105 running seconds) and unreachable destinations (60–75 seconds). A failed live-position trip (including a walking route whose bounded recovery is exhausted) can prompt one collision-safe 1–3 m walk in another direction before choosing a fresh destination from the actual new position. Recovery exhaustion is an explicit action failure, rather than waiting for the alternating Route blocked/Recovering route labels to stay blocked for 12 seconds. If that short walk fails, ordinary activity selection resumes without recursively requesting more short walks. The existing route worker supplies this short walk, and actual movement follows it; there is no inactivity watchdog. Doorstep departures and arrivals bridge walkable positions inside the outdoor planner’s extra clearance margin without changing global collision clearance or door permissions. Generate Defaults requests seven urban shelters per city.
- **Recreation** mixes Pocket Park (12 × 12 m, twelve seats) and Deco Fitness (16 × 12 m, twelve exercise stations). Urban/Rural counts each accept 0–50, with Per city placement; the seeded design mix alternates where lots fit. Parks are lunch and leisure destinations; gyms are idle leisure only. The Generate preset requests 14 urban Recreation sites.
- **Churches** places St. Michael’s stone church, with a bell tower, six parking bays on an 18.4 × 24.2 m lot (one metre from the urban sidewalk), thirty pew seats, two Priests, two Altar servers and a Custodian. Independent 0–50 Urban and Rural counts, optional Per city placement; defaults to 8 Urban per city and 3 Rural. Church visits are idle leisure and improve comfort, weighted by the Religious trait.
- **Office Buildings** mixes three designs in seeded balanced order. Office Building 1 is the original seven-storey glass-and-steel tower (38 jobs). Office Building 2 is a cream Art Deco tower and Office Building 3 is a charcoal-and-steel tower; both have nine storeys, five cubicles on each of eight office floors, reception and security (42 jobs each), eight parking bays, enclosed virtual elevator and fully walkable emergency stairs. The two new towers have about 82% less glass area per building than Office Building 1; actual NPC culling/FPS savings depend on the view and settings. Independent 0–20 Urban and Rural counts, Per city supported; defaults to 12 Urban per city and zero Rural. Select 3 per city to request one of each. The existing work, computer animation and occupancy-lighting systems are reused.

**Elevators:** Approach the elevator landing and left-click to call the car. Walk in when its opaque doors open and press **1–9** (1 is lobby). The car closes, waits for the simulated travel time, moves all occupants to the destination cabin and opens there. NPCs call, board, ride and walk out automatically using the same server-side car; normal commuting routes use it. The stairs work independently on every floor. Commands to a resident already boarding/riding/exiting must wait until they reach the landing; a queued call can be interrupted.
- **Shared island** sets the number of parked cars (0–100), Generate default 0. The server saves their seeded placements with the island in memory. Joining downloads the shared island without regenerating it. Parked cars and NPCs have no collision.
- Highest peak sets the summit elevation above sea level. Off removes mountain ridges and leaves natural hills. Flat ↔ Hilly adjusts rolling terrain independently of the ridges. Roughness varies fine detail. Island radius sets the base coastline and coast variation adjusts the size of coves and headlands.
- Lakes sets the total from zero to three. Max lake size ranges from 1 (the original size range) to 5 (roughly five times the maximum area). The seed and available inland space determine which sizes fit. Smaller lakes can appear at any setting. Lakes occupy independently seeded inland locations, including land inside a city. The generator removes intersecting road links before placing lots, retains a connected dry road network and respects a protected bank. Lakes have level water and no outlets; zero lakes leaves only the ocean. The shader animates surface waves.
- All trees sets overall density. Pine, oak, birch and dead trees each have a separate percentage multiplier. Rocks and ground cover also scale independently. Zero disables that group. Elevation, slope, water depth and seeded moisture patterns determine the ground palette and where trees, rock, grass and reeds grow.
- The ocean extends beyond the playable grid. The deep-water boundary is 1.15 m below sea level. Lakes can be crossed on foot.

`geography.js` builds the relief, independent inland lakes and habitats. There is no river/channel generator. `world.js` adds scenery and spawn. The shader in `client/water.js` uses the same grid diagonals as the terrain for the shorelines.

## NPC homes and jobs

Generate shows requested job slots and student places as sliders change. The current island summary shows actual employment capacity, filled and vacant jobs, and actual student capacity. All shifts count as distinct jobs; students do not count as employees.

After generation the server builds a roster of the selected population (0–1,000 people, Generate default 1,000) and two animals. Each record includes a name, model, species and gender. The island data includes the residence and job lists plus the human NPCs’ assignments. All eight small-house styles hold two residents each. All six medium house styles hold three (one double and one single in separate bedrooms, or three singles in separate bedrooms). Apartment units hold one, two or three residents according to their actual bed slots; each building has at least eight sleeping places.

Each human NPC receives a first and last name from [the name lists](npc-names.js). The island seed determines their names, and all players see the same assignments.

Employment capacity is defined in [client/workplace-shifts.js](client/workplace-shifts.js), with dining role definitions in [restaurant-specs.js](client/assets/buildings/restaurant-specs.js).

| Building | Employment slots (both shifts where applicable) |
| --- | --- |
| Burger World, Taco Town, Fry Stop | 1 Counter worker, 1 Cook, 1 Janitor |
| Pub | 2 Bartenders, 1 Janitor |
| Maple Room, The Lantern | 2 Cooks, 3 Servers, 1 Janitor |
| 24/7 | 2 Cashiers, 2 Stock clerks |
| Furniture Store | 1 Salesman |
| Office Building 1 | 36 Office workers, 1 Receptionist, 1 Security guard |
| Office Buildings 2 and 3 (each) | 40 Office workers, 1 Receptionist, 1 Security guard |
| Hospital | 2 Doctors, 4 Nurses, 2 Receptionists, 1 Janitor; 6 temporary ward beds (not jobs) |
| Police Station | 2 Receptionists, 4 Officers |
| Prison | 8 Guards |
| School | 2 Teachers, 1 Janitor; 10 Student places (not jobs) |
| High School | 2 Teachers, 1 Receptionist; 10 Student places (not jobs) |
| Homeless Shelter | No jobs; 24 temporary beds (not housing) |
| Pocket Park | 1 Janitor |
| Deco Fitness | 3 Trainers, 1 Custodian |
| Fire Hall | 4 Firefighters, 2 Dispatchers (2 overlapping shifts, 3 posts) |
| St. Michael’s Church | 2 Priests, 2 Altar servers, 1 Custodian |

Gender-constrained hospital posts are filled first from eligible local residents, followed by unrestricted nearby jobs. Residents without ordinary jobs can take a Student place in the same district after regular jobs are filled. Unassigned places remain available. Later joins use the same roster. Assignments are stored in the island data; active residents follow the timetable described above.

## Adding scenery

The former fixed spawn fences, lights and clearing are gone. City streetlights remain; walk through grass, reeds, flowers and bushes. Fence rails, where placed as authored assets, block movement along their full length.

1. Add a plain JavaScript model under `client/assets/trees`, `rocks`, `vegetation` or `structures`. Use `shapes.js` to describe coloured parts relative to a ground-level origin. The catalogue size range scales the whole model. A positive radius defines a solid circle at unit scale. Only X-aligned fence sections use a half-length.
2. Register the model in `client/assets/catalogue.js`. Keep definitions serializable and independent of Three.js. The server picks up nested asset modules on restart.
3. Add seeded placement rules in `world.js`. Check shore height, spacing, and dynamic spawn clearance. If introducing a primitive shape, implement it in `client/assets/models.js`, which batches coloured parts into one instanced mesh per type and variant.
4. Run `npm test` and inspect the default seed in a browser after restarting.

## Documentation

- [Current checkpoint and handoff](docs/HANDOFF.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Modular buildings](docs/BUILDINGS.md)
- [Adding NPCs](docs/NPCS.md)
- [NPC actions and behaviours](docs/BEHAVIOURS.md)
- [Interactions](docs/INTERACTIONS.md)
- [Furniture catalogue](docs/FURNITURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Development guidance](AGENTS.md)

No Godot, browser extensions, external accounts or paid services are required for the planned players' experience. Do not add asset packs or expose the service outside the local network by default.

**Resident habits:** Every generated dwelling has a compact kitchen waste bin (near existing kitchen furniture or a clear room edge); independently, about half receive a TV. TVs have synchronized power and a shared emissive screen batch. Residents may watch TV as an idle home task; rubbish from meals and recreation persists until picked up. Janitors/custodians collect it on cleaning rounds, including short validated detours, and dispose of carried waste near bins. Curious residents glance at nearby people or aircraft; friends prefer nearby available seats. These use existing event/route/gesture systems rather than per-resident AI inference. **Furniture rearrangement:** Homes and private apartment units retain beds, architectural fixtures and lighting; freestanding furnishings are generated independently. Each receives a kitchen bin and at most two starter pieces selected from televisions, chairs, dining chairs and coffee tables, preferring one usable seat. The generation worker tests each canonical layout against real bed-to-exit and interaction routes, including stairs and doors. Safe items have one or two reserved placements; only two-slot items can be moved. Household cleanliness/restlessness influence the seeded starting placement; restlessness/laziness affect occasional rearranging during the existing home-task schedule. The route worker plans pickup, carry and return before the task starts. The client interpolates the carried prop against the resident pose and animates crouching/lifting/lowering with the shared rig. Placement changes update interaction positions, bin lookup and collision on every client, while powered TVs and occupied furniture cannot be selected. The route planner reserves both possible footprints for the life of the island, and the physical source stays reserved during a carry so interruptions can safely restore it. No extra AI calls, watchdog or global per-frame furniture scan. B diagnostics show eligible objects and active/completed/returned moves. Beds, fixed kitchen/bathroom fittings and existing shared apartment lobby seating remain static. Cramped dwellings can have fewer pieces or a single safe placement. No shopping or persistent ownership economy yet.

**Crosswalks:** Completed procedural and manual road networks receive corner-aligned zebra crossings only at suitable T/X/multiarm intersections, matching the sidewalk width; no midblock, bend or turnaround-ring markings. Most resident routes prefer sidewalks and marked crossings; Scofflaw biases an independent seeded shortcut choice for personal trips. The experimental traffic rule closes any actual T/X/multiarm junction in all directions with an outdoor upright grounded human resident within the host-selected 0–50 m horizontal radius (20 m default; 0 disables closures) and 1.5 m vertically. All approaching cars wait outside until no qualifying resident remains in range. A previous reservation or a completed stop does not permit entry. Only cars already physically entering the crossing (front bumper on the stripe or entering the junction connector) may clear normally, subject to ordinary collision checks. The existing 10 Hz resident grid refresh activates stop zones using preindexed junctions, with no extra per-car pedestrian scan. Only outdoor Sims outside the secure prison perimeter qualify: the local building index checks actual enclosed footprints rather than lots, keeping driveways, sidewalks, parking and parks eligible. The prison yard uses the authored wall and gate boundaries. Each closed node retains one actual trigger from its 10 Hz scan for the read-only B inspector, with name, activity, position, distance and map locator. No marked/unmarked curb admissions, stripe reservations, special crossing bypasses or crossing-specific right-of-way remain. Ordinary pedestrian/car and car/car collision avoidance, Scofflaw route preference and painted stripes are unchanged. B reports closed/total junctions, cars stopped by closures, cumulative stop arrivals, closure wait car-seconds, scan timing and observed mutual waits. No new lighting, inference or watchdog.
