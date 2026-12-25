# AIworld — current development handoff

**Reviewed 2026-12-25.** This is the authoritative starting summary for a new AI/Codex session, not a chronological changelog. The current implementation includes the NPC Follow me / Stop following milestone (including tight jamb/bench detour recovery), mouse-input and curtain/name-tag fixes, prison access permissions, nearby shared-post shift handovers, local pedestrian avoidance, two optional higher-detail avatar templates, Office Buildings 1–3 (including shared virtual elevator cars and real emergency stairs), independent park-to-park pet routines, the all-resident N roster with selected live route visualization, fixed-pixel map/3D locator and distant 3D beacon, the opt-in B CPU/worker/network breakdown and wide screenshot-ready diagnostics dashboard, the red-brick High School and 24-bed Art Deco shelter with active unhoused residents, and the revised professional Female11 with swept blonde ponytail and head-only detail geometry (world schema 78, package 0.1.0), following the overhead locator checkpoint `76a88ab96d8582115b8c38bbb91ec198de60296b`. The full previous [milestone history (v40–v108 and latest clinical changes)](https://github.com/Arnbargler/AIworld/blob/64e97546f5659f7938312b768b4a5b0fceda1801/docs/HANDOFF.md) is preserved in Git; its older notes may be superseded.

## Latest experiment: dedicated snapshot worker

G → Simulation & render tests has a live host-only **Dedicated snapshot
worker** checkbox, off by default and retained across Generate. Node's
built-in worker threads process the same captured snapshot using the
shared `snapshot-codec.js` interest, NPC delta, curtain/fixture/furniture
and litter encoding. Physics, decision-making, avoidance, traffic, the
authoritative snapshot capture and WebSocket ownership remain on the main
thread. A V8-serialized buffer is transferred to the worker; only the
small static staff/debug context is refreshed on revision changes.
The worker returns per-peer JSON; the main thread adds chat and opt-in
diagnostics immediately before accepted sends. One frame maximum is in
flight: if busy, skip that outbound sample, not a simulation tick.
No pending queue, new timers, watchdogs or third-party dependencies.
A failed worker falls back to the synchronous path; toggle off/on to retry.
A new epoch forces a full keyframe after a discarded result, switch or
connection preference change, and stale revisions are rejected.
The worker is terminated when disabled or the island has no players.

B has a **Snapshot worker** section with current state, submitted/completed/
busy-skipped frames, sent/discarded peer packets, main binary handoff,
worker unpack/context/interest/delta/JSON/total, end-to-end round trip
(including scheduling) and main delivery. The usual main duty/update
average includes asynchronous delivery but excludes worker CPU time.
The existing B export includes the settings and all these measurements.
Timing windows reset on mode/status change. Capture/packing remains in the
main snapshot row; the main delivery cost is amortized in JSON/sends.
Update peak is the largest individual main callback, not worker elapsed
time. Compare both modes at the same population, traffic and time of day.

A synthetic 1,000-resident / 1,000-car codec-only benchmark showed ordinary
structured cloning cost more than the single-client synchronous encoding.
Transferring a V8-serialized buffer reduced median main handoff to about
1.4 ms vs 1.9 ms synchronous encoding for one client; four clients about
1.3 ms vs 5.5 ms. Round trips were roughly 7.6 and 9.7 ms respectively.
These are isolated local measurements, excluding authoritative capture,
actual socket send and competing simulation work, not Colossus speedups.
The checkbox defaults off pending the live A/B. Dedicated tests cover
byte-equivalent decoded frames, changed cloned furniture, new revisions,
live switching, independent stream/delta preferences, in-flight
backpressure/keyframe recovery, permissions and profiling. UI/export
regressions also pass.

## Previous optimization: lightweight stopped vehicles

G → Traffic has a host-only **Lightweight stopped vehicles** checkbox,
enabled by default, live and retained across Generate. The full 20 Hz
queues, junctions, signals, lifeform sweep (humans, pets, players, gyro)
and bus dwell logic still run. If a driver has exactly zero speed,
no steering plan and freshly computed zero permitted travel, skip
the redundant car-grid query, car sweep and steering consideration.
The common braking, wait/yield reasons, pose and movement code stays in
place. Active steering, geometric vehicle conflicts without a hard stop
and any possible movement use the full existing controller on that same
tick. No cached result, new watchdog or thread.
B reports the fast-path bookkeeping time, average skipped queue/junction
and lifeform stops per sampled tick, remaining full stopped drivers and
the fast-path percentage; export includes them and the current setting.
The recent traffic and server CPU windows reset when the setting changes.
A/B tests compare every tick of a mixed fleet for 90 simulated seconds,
including live humans/pets/players/gyro, signals, closures, changing
junction rules, waits, lock grants, steering, route choices and bus
arrivals. Dedicated checks cover exact zero, tiny positive gaps, moving
vehicles, active steering and immediate release; host permissions,
generation retention, UI and export tests also pass.
All 104 targeted traffic, NPC, timing, profiling and UI regression tests
passed. A local synthetic 1,000-car grid with 59/117 junctions closed
and about 982 stopped cars measured a median whole-fleet tick of
3.94 ms off vs 2.63 ms on (33% lower); p95 4.93 vs 3.45 ms.
About 753 stopped cars per sampled tick qualified, with identical final
vehicle poses. This is an isolated gridlock benchmark, not a live
Colossus or whole-server speedup. The full suite was not rerun for this
change; verify with the user's exported A/B samples.

## Previous optimization: separated NPC decisions and B export

G now has an independent host-only Separated NPC decisions switch (on by
default, live and retained across Generate). A conservative gate bypasses
the full runner during known stationary countdowns, unhoused idle/pending
routes, pending inspection routes and simple initialized standing-work
posts until their existing deadline. Ordinary unsuccessful activity-choice
retries are staggered by resident ID on a 10 Hz canonical tick cycle;
a newly due civil minute, pending leisure plan, or any interruption bypasses
the stagger. First choices, movement, work rounds, clinical work, seat
searches, route recovery, collision and signal checks run at the existing
NPC rate. Needs, gestures, lights and separate resting-Sim optimization
remain live. No watchdog or extra thread. B shows exclusive decision
selection/action execution/gate costs within the former controller total,
plus estimated calls deferred/saved. Export downloads all B rows including
off-screen rows, world/host settings and matching raw CPU samples as text.
129 focused and broader regression tests passed, including identical
real-Island walking poses and canonical cooldowns at both NPC rates,
deadline/worker-result wakeups, traffic, commands and B download.
The full suite passed 677 of 679; both failures reproduce on the unchanged
parent (route-smoothing reduction 180 → 126; spatial building frustum
triangle threshold). They are out of scope for this experiment.
An isolated 1,000-actor synthetic controller-only mix (400 settled
standing workers, 300 idle cooldowns, 300 active wait actions) measured
median 0.155 → 0.078 ms per NPC tick with 700 full controller calls skipped.
This is not a whole-server or live Colossus benchmark.
Production savings and live Colossus browser behavior require measurement.

## Previous optimization: coarse vehicle lifeform lookup

The B profile identified human obstacle lookup as the largest single
traffic phase. `npc-nearby.js` now groups occupied 2 m buckets under
aligned 8 m tiles during the same 10 Hz rebuild. Cars and buses call
`queryVehicle` to skip empty regions; the original fine bucket bounds,
x/z traversal and insertion order, actor eligibility and exact live
coordinates are preserved, including movement between rebuilds. The
original fine lookup is untouched for pedestrians and social encounters.
Pets, players, aircraft, braking, swept collision, steering and
junction/traffic signal behaviour are unchanged. No new toggle, timer,
watchdog or cached clearance. Use the existing B Lifeform obstacle lookup,
Nearby resident grid and fleet tick timings to evaluate this single
change on Colossus before further optimizations.
All 127 targeted tests passed, including ordered query equivalence
and identical mixed-fleet poses/locks against the old lookup. A local
synthetic benchmark (1,000 residents and 1,040 vehicle queries per tick,
default-speed braking ranges) measured median pure query cost
2.61 ms → 0.42 ms, same 296 returned candidates per tick. The additional
rebuild work measured about 0.42 ms per 10 Hz refresh in a separate run;
actual production gains may differ. No live Colossus benchmark yet.

## Previous diagnostic: detailed traffic CPU profiling

For the 1,000-car stress test, B now displays recent whole-fleet
tick cost by phase, sampled one in four traffic ticks with a bounded
20-sample window. The separate moving/stopped-at-start rows classify
driver step time, not additional phase work. Actual Hz and estimated
main-thread duty are derived from sample timestamps. Existing candidate
and probe workload is reported per sampled tick. Close B on all clients
to stop the detailed measurements and reset the window. No changes to
driving, collision checks, speeds, signals, scheduling or routing.
The deterministic mixed-fleet regression compares every tick's
vehicle poses, locks and signal phase with profiling on and off.
All 60 targeted traffic and profiling tests pass. Colossus jitter and
actual workload still need to be measured.

## Previous experiment: fixed-time traffic signal phases

The signal clock now advances from the three-second amber through a
fixed one-second all-red interval to the next green regardless of held
junction reservations. In particular, a blocked vehicle can no longer
freeze every approach on red. Existing reservations, conflicting-movement
checks, downstream capacity and local collision avoidance are unchanged.
B counts green phases beginning with outstanding reservations. No new
watchdog or forced entry. Colossus soak testing is still needed.

## Previous fix: signal pole positions and T-intersection coverage

The old pole offset used the length of the first road chord and a 3.8 m
side offset, which could place poles inside chamfered intersections.
`client/traffic-signal-layout.js` now derives each approach's near-side
right-hand location from its actual crosswalk, or adjacent corner angle
without paint, then uses the indexed outer sidewalk/road polygons (including
miters, joins and chamfers) to find a spot just outside the sidewalk.
It avoids nearby paths and existing lamps/trees, uses a small bounded
generation-only search, and records the static pole position and facing on
each arm. No change to signal arbitration or animation/batching. An
exceptional site that cannot fit every head is not signalized rather than
installing an invisible light. Automatic density now shares its budget
between T and other intersections instead of selecting four-ways first.
100% installs all eligible sites with room; manual editor placement retains
authored sets and supports T intersections. Tests validate real polygons,
near-side orientation, instance transforms, density and mixed traffic.
Three larger generated maps (Meadow, Harbour, Cedar) placed complete
sets on all 275 eligible junctions at full density, including 155 T
intersections; no overlapping path positions in those samples. Regenerate
to see new pole poses and signal selections. In-browser visual validation
and Colossus testing remain outstanding.

## Previous milestone: pedestrians obey traffic signals

Human walkers now consult the existing authoritative phase when approaching
the actual asphalt near a signalized intersection (local 10 m zone, including
the painted crossings and adjacent shortcuts). A crossing can begin only
while its road arm is red and another arm group has green; amber/all-red
do not admit new compliant walkers. A 0.45 m forward curb buffer is bounded
by the current walking target. Already-on-road pedestrians continue safely.
The same movement guard covers routine walks, local avoidance, recovery and
NPC follow commands. Waiting is not a route stall. A scofflaw score of at
least 75, plus restlessness of at least 65 or adventurousness of at least
70, enables a small seeded per-junction-visit chance of disobeying (up to
30%, with punctuality adding a little urgency). No per-tick rerolls.
Cars retain existing collision/avoidance behavior; animals and human
players are not signal-governed. The experimental pedestrian stop radius
remains independent; set it to zero to test normal signal flow. B shows
pedestrian wait events/person-seconds and legal/violation roadway entries.
No extra clock, path searches, watchdog or pedestrian signal meshes.
Targeted tests include red/amber/all-red waiting, green release, already
crossing phase changes, persistent personality decisions, unchanged physical
collision vetoes and a green car passing a compliant curb waiter.
Visual and Colossus soak testing remain to be done.

## Previous fix: green-light flow

Green approaches now request a reservation before normal braking begins
(speed-dependent lookahead, capped at 18 m). Cars and buses already moving
along exactly the same green movement can share reservations with followers,
subject to the existing six-lock cap, queue spacing, receiving-run storage,
swept collision and pedestrian vetoes. A stationary leader, conflicting
turn, full exit, amber/red approach or scheduled bus stop before the line
still requires normal waiting/braking. Right-on-red still requires stopping.
No new timers, watchdogs or global searches. In a three-car clear-green
regression at default speed, the two followers previously stopped for about
1.6 s apiece; now all three cross without stopping. Targeted traffic tests
pass, including the mixed-fleet signal soak. Colossus and visual validation
remain to be done.

## Previous milestone: traffic lights

Generate adds a 0–100% density control, default 50% in the UI and 0% for
legacy/API presets. Four-way intersections are prioritized; bends and
turnaround rings are excluded. The manual editor has a Traffic lights tool
to add/remove a set at a real junction; authored designs use only their
placed signals. Old blueprints remain valid. Remove a light before editing
roads that would orphan it. Regeneration installs the new world layout.
G Traffic adds a host-only enable switch (default on) and green duration
slider (5–60 s, default 20). Opposite approaches share a green, 3 s amber
and initially a minimum 1 s all-red awaited rear clearance (the latest
experiment removes that wait). Normal braking may release
only a not-yet-committed reservation at amber; no forced release of a
vehicle inside the intersection. Nonconflicting green movements can share
reservations, through/right before opposing left and safe stopped right-on-red
last. Existing clearance, pedestrian closure and swept avoidance remain.
No watchdog, teleport, new worker, route search or per-head point lights.
Three instanced meshes and a cached phase string render synchronized heads.
B includes signal counts/wait/crossings/throughput/concurrent grants and
separate clock/grant cost. A 120 s local 50-car/10-bus Meadow soak with
eight signalized junctions had 174 signal crossings, 68 concurrent grants,
21 completed right-on-red turns and nine bus arrivals, with no observed
overlap or unreserved external crossing. This is not a full 1,000-car
Colossus benchmark. Visual in-browser and real-server soak still needed.

## Previous milestone: optional traffic junction rules

G now has a dedicated **Traffic** section, grouping the car/bus cruise sliders,
pedestrian stop radius, traffic overlay, and two host-only unchecked-by-default
live switches. Safe turn queue bypass allows a second car/bus reservation
at real junctions only if both approach/turn/rear-clearance swept footprints
are disjoint. Pair compatibility is cached by turn and vehicle type on demand;
no global routing, per-tick geometry search or watchdog. Shared reservations
drain by actual rear clearance even when the option is disabled. Local swerves
are suspended only while sharing; all ordinary lifeform/vehicle collision,
following, exit-space and pedestrian stop rules still apply.
Priority for vehicles crossing orders physically committed eligible requests
ahead of FIFO and updates entered/crossing/rear-clearing reservation holders
before newcomers; existing reservations are never revoked. Both switches
persist through Generate and reset on restart. B has cumulative bypass grants,
priority grants and priority moving steps; counts reset on regeneration.
Tests cover the T-junction example, a chamfered mixed car/bus T, conflicting
turns, blocked exit, active stop zones, live switch-off and host/guest settings.
A local 120-second generated Meadow soak with 50 cars and 10 buses, both
rules on, recorded 154 bypass grants, 225 crossings and 11 bus arrivals,
with no sampled car/bus overlap or unreserved external crossings. Full-size
Colossus performance and traffic soak remain for user testing.

## Previous milestone: chamfered road corners

Generated and manually authored cities may now cut back a sharp inside
curb by 1–2.5 m along each adjacent road edge. Six-metre straight streets
and centre lines remain unchanged. A bounded look along nearly straight
chords supports the procedural city's short render subdivisions. The
new asphalt and matching sidewalk share the existing road mesh, world
grading, crosswalk placement and navigation/collision indexes. Existing
lots/access paths, terrain limits, turnaround rings and gentle curves
are respected; smaller cuts are tried or the corner is left untouched.
In bus-service cities, shared car/bus connectors prefer a smoother
tangent arc and allocate more of a short chord to a chamfered corner;
all normal footprint checks and existing fallback candidates remain.
Early broader connector changes regressed the existing 50-car soak, so
car-only cities retain their prior connector selection and use the new
pavement through existing local steering. No changes to speeds, traffic
reservations, following, avoidance logic, dimensions or watchdog policy.
The controlled 110-degree heading-change bend's sampled opposing car/bus
clearance improves from overlap to none. A separate generated large wonky
city has 332 chamfers (322 full-size, 10 smaller), all level with the road.
An additional 10-stop wonky-city fixture keeps all stops served and the
same 1,270 usable lanes. Focused generation, traffic, navigation, editor,
render and conversation regressions: 130/130 passed.
Live mixed-traffic soak and visual appearance on Colossus remain untested.
Requires regeneration after updating the server.

## Previous milestone: live traffic speed levels

G now has separate host-controlled **Car speed** and **Bus speed** sliders
(1–20). Default level 5 exactly preserves original cruise targets
(7 and 5.5 m/s); level 1 is 20% of default, level 20 is 32 m/s, shared with
the gyrocopter's existing horizontal cap. Changes take effect during ordinary
traffic ticks, use normal acceleration/braking, persist across Generate and
reset after server restart. No change to routes, spawning, turn limits,
collision checks, dwell or watchdog policy. High speeds require a longer
braking preview; live 1,000-car high-speed load has not been benchmarked.
Target km/h appears on hover over either slider value. Focused traffic,
shuttle, profiling controls, server timing, browser assets, session, pets and
vehicle-avoidance tests passed 75/75, including high-speed pedestrian
yielding and bus dwell. Live Colossus/browser testing remains to be done.

## Previous milestone: shortened Town Shuttle

The bus is now 5.2 × 1.85 m, 0.6 m shorter, with nine passenger anchors:
three forward-facing chairs along each side of the aisle and a continuous
three-person bench flush with the inner rear wall. The driver seat, one
front sliding passenger door set and cream/teal six-draw batch remain.
Body length, wheel/axle positions, wheel support probes, door docking
and physical collision bounds use shared geometry constants. Recompile
routes at generation. Only the physical dimensions and seating changed;
normal traffic rules, safety padding, reservations, avoidance, speeds
and dwell time are unchanged. No reverse maneuvers or watchdogs, no
boarding/passenger simulation yet. Live corner congestion requires
Colossus testing. Focused traffic, bus, pet/pedestrian clearance and
manual-road regressions passed 84/84, including the angled mixed-vehicle
clearance case and actual model bounds with open/closed doors.

## Previous milestone: low-cost natural walking

The shared human rig now has an authored stance/swing cycle with pronounced
leg travel, knee lift, heel-first contact/toe push-off, more natural counter
arm swing and torso weight transfer. A 1.30 m nominal cycle (scaled down at
slow speeds) is synchronized to actual travel, including distant gait previews.
A tiny forward-kinematic sole-height estimate changes only the pelvis joint;
no IK, new terrain probes, geometry, joints, server work or network fields.
The 15 m full-rate animation and 30/15/8 Hz tiers, batching, animal cadence,
fast/side/backward gait and interaction pose overrides are retained. At
1.8 m/s, flat-ground synthetic measurements across all 22 human models
found no more than 8.4 cm of ankle travel during mid-stance, roughly
15–19 cm of swing-foot lift and near-level supporting soles. Slopes, stairs,
visual realism and real client FPS still need playtesting. Focused
render/animation suite: 28/28 passed. Full suite: 635/636 passed; the
pre-existing spatial-building frustum triangle threshold failure
(test/spatial-buildings.test.js:115) reproduced on the untouched parent.
The isolated pose-only microbenchmark added about 1.5 ms per 1,000
pose evaluations on the development machine, not a measured FPS impact.

## Previous milestone: route exhaustion and unhoused trip fallback

A Pocket Park visitor exposed an alternating Route blocked / Recovering route
loop: the 20 s retry cycle reset the 12 s continuous blocked-label timer.
The existing exhaustion transition now signals a result only if movement
still makes no meaningful progress. Unhoused live-position walks opt into
that action failure (including failed short walks); other fixed routes keep
their existing recovery and backoff. The existing failure handler releases
claims, remembers the failed venue, and requests one collision-safe 1–3 m
worker reposition before choosing from the new position. No recursive
reposition, new timers, workers, teleportation, collision changes or watchdogs.
Door-wait handling is unchanged. The park regression uses a real tree
obstruction, simulated exhausted recovery replies, actual worker reposition
and physical movement; testing on Colossus is still needed.

## Previous milestone: updated Generate preset

The screenshot-matched startup and Defaults preset requests 139 moving test cars,
zero cul-de-sacs and 21 urban bus stops (island-wide), with all other values
unchanged. The requested totals are 457 urban and 32 rural buildings. Legacy
API fallbacks and historical regression fixtures remain unchanged.

## Previous milestone: narrowed Town Shuttle

At that checkpoint the shuttle was 1.85 m wide rather than 2.2 m, retaining its 5.8 m
length and single front passenger door. The authoritative footprint,
wheel placement, shell, windows, lighting and route clearance use the
same width. The lateral inset from the lane centre is 0.10 m instead
of 0.30 m, leaving 0.95 m between two opposing shuttle bodies on a
straight six-metre road (before collision clearance). Two longitudinal
rows of four individual passenger seats flank the aisle; the driver has
a separate seat. Traffic rules and collision margins are unchanged; no
watchdog or automatic jam recovery. Existing routes are recompiled at
world generation. Focused regressions pass (54 traffic/editor/server and
22 human/pet avoidance tests), including opposing loops and mesh width
with both open and closed doors. Live Colossus testing is still required.

## Previous milestone: Town Shuttle buses and manual bus routes

Generate two cream/teal Town Shuttles per actual city bus
stop, independent of the test-car count. Automatic loops use bus-safe
directed road connections, including streets without stops. The shared
static compiler validates wheel clearance with up to 0.45 m body overhang
on turns, groups reachable stops and attempts evenly spaced spawns.
Unreachable stops and insufficient spawn space remain observable in B.
The same traffic queues, reservations, 20 Hz movement and human/pet
avoidance use the correct vehicle footprint. No watchdogs or passenger
simulation yet. One front sliding door set opens for six seconds at
each stop; passenger seats, a driver seat and aisle are visible inside. The browser uses one
six-draw bus instance group and compact pose tuples. B includes bus
counts, routes/unserved stops, dwelling/arrivals and mixed vehicle
inspector locators; normal dwell is not a jam.

Design island → Buildings → Transport places stops; Bus routes selects
a stop or directed lane and previews a closed route through waypoints.
Finish loop saves it; right-click aborts, route list selection/deletion,
undo/redo and blueprint JSON work normally. Old blueprints without
`busRoutes` remain accepted. Manual cities without authored loops get
automatic service; with authored loops, only their served stops spawn
buses. Procedural generation otherwise remains intact. Test on Colossus
for visual appearance and heavy mixed traffic; no live deployment claimed.

## Previous milestone: event-driven resting Sims

G: host-controlled **Event-driven resting Sims**, enabled by default and
retained across regeneration. The server arms a small deadline/identity
record only in an initialized waiting branch: housed/shelter sleep,
home/park/pub/church/restaurant seats, hospital timed stays or bed-assignment
waits, and settled seated work with no active rounds/clinical/cleaning task.
The ordinary per-NPC iteration tests the record, skips only a proven no-op
controller/recovery update, and runs the real controller at the deadline or
an interrupt. Work lunch/relief, hunger, bed assignment, commands,
conversations and actual pose/seat changes stay authoritative. Idle gesture
calls skip only between existing events; all movement, exercise, pets,
traffic, needs, admissions, social scans, lighting and snapshots remain
unchanged. No watchdogs, per-NPC timers or new workers. B reports sampled
controller skips by sleeping/seated/lying pose and estimated skipped
controller/gesture calls per second. Host toggle resets profiling.
Compare B server routine/controller, gestures, main update duty, rates and
messages/sec at comparable world times with only this toggle changed.
Synthetic controller/gesture-only benchmark on 1,000 sleeping actors:
median 0.040 vs 0.254 ms per tick (optimized vs old); this excludes the rest
of the simulation and does not predict Colossus's whole-server speedup.
Seven focused resting regressions pass. Full suite: 626/627 passed; the
spatial-building frustum triangle-reduction assertion also fails on the
untouched parent commit (verified separately), so it is left unchanged.
The additional hospital assignment regression was run separately after
the full suite started. Live Colossus stress behavior remains unverified.

## Previous milestone: turn-aware car refuges for humans and pets

Human, cat and dog local car avoidance now checks the blocking driver's
committed lane/connector/steering over the next six metres, sampled every
0.25 m, when a moving bypass cannot be found. Cached predictions are reused
for stationary geometry. Refuge candidates extend the existing side/corner
choices with a bounded fan, preferring sidewalks and avoiding the future
car envelope; at most 12 clear candidates and four physical fallback
candidates receive real walking probes. A changed intended turn or offset
can reopen a previously safe refuge even when the vehicle is stationary.
The original trip and live collision guard remain authoritative. The B
panel shows separate Sim/pet sweep vetoes, refuge relocations, physical
fallbacks, and the number of on-demand car previews. No new timers,
watchdogs, worker searches or junction priority changes. Genuine jams can
still occur. Regression tests exercise all three species relocating after
a stationary driver changes its committed turn and then completing their
original walk; the individual collision test isolates the independent
junction-radius rule. Live Colossus stress behavior remains unverified.

## Previous milestone: breakfast and late pub hours

All five dining restaurant types (including Burger World) use staggered
06:45–07:15 departures and 06:00–06:30 wakes; existing 20:45–21:30 ends,
staffing and occupancy-driven door/light logic are retained. Bartenders
still depart 13:30–14:30, finish at 02:00, sleep around 03:00–03:30 and
wake at 10:00–11:00. They reuse the recurring overnight scheduler without
adding shift teams. Pub janitors retain their original ordinary timetable.
Actual opening and closing depend on physical staffing as before; regenerate
the island to apply the new seeded schedules. No new runtime polling.

## Previous milestone: doorstep departures and unavailable leisure venues

Long-distance live-position trips (unhoused residents and commands) bridge
the gap between movement collision clearance and the stricter outdoor A*
margin with a short, swept, collision-checked leg to a valid outdoor anchor.
Both arrival and departure are supported; the global clearance and authored
door/stair/elevator edges are unchanged. Regression tests cover all 42
registered building designs at straight and rotated orientations, with
closed doors and actual movement along both directions.

Personal, at most 16-entry venue memory excludes closed or unusable/full
venues for 90–105 running seconds and unreachable venues for 60–75 seconds.
Housed leisure retains its existing bounded redirects and carries rejected
venues across visits. Unhoused Sims skip known locked entrances, remember
failed visits, and choose from other eligible destinations. After an actual
failed trip they may request one 1–3 m short walk using the existing swept
collision probes, including nearby vehicles and the last four failed
origins; the normal follower executes it before the next choice. A failed
short walk cannot recursively request another short walk. Queue rejection,
cancellation and unavailable worker results do not trigger another search.
Existing job/shelter priorities and preferences remain. B attributes
the new job kind to **Unhoused short walks**. No inactivity watchdog, traffic
rule change, forced movement, AI inference or new polling cadence. Live
Colossus traffic behavior remains to be verified.

## Previous milestone: classic bus stop

Selected classic green steel-and-glass shelter with a 6.5 × 4.5 m paved lot,
two working three-seat benches (six real slots), eight standing approach
slots and a roadside sign. Generate has a Bus Stops count (0–100, per-city
option; default zero), restricted to drivable city roads. The editor has
a Transport category with actual-model thumbnail and validates short
road-facing frontage. Both placement paths record a world-space boarding
pose on the sidewalk. Outdoor collision-aware routing reaches every
seat and waiting slot without designating the stops as park destinations,
jobs or homes. For junction closures only, the paved waiting lot is
classified as sheltered; this prevents waiting passengers blocking all traffic
without exempting the sidewalk or roadway. Other systems still treat it as
outdoors. No buses or autonomous waiting yet, no new per-tick work.
See BUILDINGS.md and test/bus-stop.test.js. Live Colossus appearance
remains to be verified.

## Previous milestone: aerial night lighting balance

The same streetlight point batch now doubles its luminous pixel area at 60 m and beyond (6 px nearby, up to 6 × √2 ≈ 8.49 px, smooth 25–60 m transition), retaining the near-white core and warm yellow rim rather than clipping already-bright RGB. Its original position, depth occlusion, clock, fog exemption and street surface-light cutoff are unchanged. Porch, flood, sign and signal emitters use a second tag in the existing light-list texture: their projected light on horizontal/upward-facing surfaces fades from unchanged at 25 m to 10% at 100 m camera-to-emitter distance. The fade uses the world normal to retain vertical facades/sign lighting and is independent of actual lamp emissive materials, room/fridge lighting, window glow and day/night switches. No new draws, textures, shadow maps, or server work. Shader/list-tag regression tests verify the new fade, actual Three.js point shader injection and existing close-range/indoor behavior; aerial appearance remains to be tested on Colossus.

## Previous milestone: queue-aware car avoidance for animals

Dog1/Cat1 now use the same bounded local multi-car detours, alternate heading selection and forward route rejoining as Sims. The existing species-specific footprint margins and walking speeds are retained; the queue planner uses each species' clearance instead of hardcoded human dimensions. Only nearby obstructions trigger planning, using the existing 10 Hz grid, up to six car rectangles, 12 m rejoin range and at most 32 segment probes per decision. A changed neighboring car can invalidate a waiting refuge even if the primary blocker stays still. A physically blocked pet detour retains its state until the next grid revision, rather than losing the failed heading during its ordinary static-path retry delay. The park follower advances its route index only on physical arrival at a verified later anchor; protected traversals, actual destination and nap routines remain intact. No new worker, polling schedule, intersection rules, watchdog or forced movement.

B adds **Pet queue bypasses / forward rejoins / probes** and **Pet alternate bypass directions**, separate from the existing human and pet bypass counters. Regression tests exercise both species in stationary queues, changed neighboring vehicles, blocked committed detours and protected traversal/refuge behavior, alongside the existing human and pet tests. Actual Colossus traffic stress and visual verification remain pending.

## Previous milestone: global resident beacons and distant streetlight fade

Shift+N toggles pink resident/pet indicators using the same 0.9 m radius, 2 m tall downward cone and 4.1 m offset as the yellow car markers. The revision-scoped /npc-monitor request may include positions=1, reporting compact roster-index/decimetre XYZ tuples for every spawned Sim or animal, including distant, sleeping and unstreamed actors. Unspawned records have no invented position. The existing 400 ms monitor poll makes these requests only while the overlay is enabled, independently of the ordinary N roster and selected route. One lazily allocated instanced mesh follows nearby interpolated poses at up to 20 Hz plus new monitor samples, skips unchanged matrix uploads, and works on foot, in flight and in the overhead map. Turning off the overlay, disconnecting or regeneration rejects stale responses.

Street fixtures have an additional smooth 35–80 m true camera-to-lamp distance fade, skipping their surface contribution before cone/architectural occlusion beyond 80 m. A single depth-tested static point batch becomes fully visible by 25 m independently of that cutoff, uses the existing night clock and leaves the lamp lenses emissive. Its originally six-pixel warm white/yellow core and rim are exempt from fog and distance attenuation. The original point at emitter +0.28 m was inside the housing (4.42 m vs top 4.54 m), so the point is now placed at emitter +0.55 m scaled to the prop, above the real cap. It still respects world-depth occlusion and camera clipping; porch, windows, internal lamps, floodlights and other lighting were initially unchanged (the aerial lighting balance above later dims exterior ground-light pools). No added server lighting work, light textures or shadow passes. Automated tests cover opt-in global position data, toggle and stale request lifecycle, shared indicator geometry, and street-only shader/list tagging and point setup. Actual WebGL visual and performance verification on Colossus remains pending.

## Previous milestone: stable pedestrian bypass and alternate heading

A stationary rotated car reproduced the reported back-and-forth walking loop: the local planner repeatedly discarded an ordinary corner bypass as soon as the direct line briefly cleared, then human steering pulled the Sim toward the obsolete approach line. Both ordinary and queue bypasses now retain their verified moving legs until reached or physically blocked. An invalidated leg favours another heading in the existing local corner/queue planner. The subsequent approach to the unchanged route waypoint begins from the actual new position. Live collision checks, protected route edges, safe refuges, and the existing bounded probe budget remain; no watchdog, new route-search loop or forced movement.

B adds **Sim alternate bypass directions**, counting selected replacement plans with a different first heading after a physically invalidated leg. Regression tests cover both sides of a rotated bumper at 60/120 Hz (one completed bypass) and a newly obstructed detour with the first car still stationary. Colossus visual/stress verification remains pending.

## Previous milestone: live pedestrian radius and queue-aware walking

G **Pedestrian stop radius** is host-controlled, live, 0–50 m in 1 m increments; default 20 m, 0 disables area closures only. The server validates commands and synchronizes the value in normal snapshots, preserving it across regeneration. JunctionStops retains a fixed 20 m spatial index and adjusts the searched cells according to radius. Radius changes invalidate the cached revision even if all pedestrians remain stationary. The existing indoor/prison exclusions and full intersection closure rules remain.

Human vehicle avoidance first tries the usual single-car bypass. When that fails, a bounded local visibility graph uses up to six nearby car rectangles within 12 m and at most 32 real movement probes per decision. If a normal waypoint is occupied, up to three later ordinary route anchors (including a physical point along a long outgoing edge) can be tried. The route only advances upon actually reaching an anchor, without skipping protected door/stair/elevator edges or pretending that an occupied final destination was reached. If no safe bypass exists, the original refuge is retained; nearby car motion/arrival/departure may change that decision even if the original car remains still. Pets originally used only the species-specific single-car planner; the latest milestone extends the queue planner to them. Static obstacles benefit from the first existing worker recovery request considering later ordinary anchors rather than awaiting escalation. All steps remain collision-checked. No watchdog, teleport, forced movement, LLM work or lighting changes.

B displays the actual radius and cumulative Sim queue bypass plans, completed forward rejoins and local segment probes. Tests cover radius changes without a new grid revision, host access and regeneration, slider synchronization, stationary vehicle queues, neighboring-car motion, protected traversals and static furniture obstruction. Colossus stress and visual verification remain for the next pull.

## Previous milestone: pedestrian-activated intersection closures

This experiment **supersedes** the previous marked-crosswalk priority,
admission and local crossing-rejoin milestones below. The runtime
`pedestrian-crossings.js` system is removed. Painted crosswalks, the
existing static bumper-clear stop margins, Scofflaw routing, ordinary
car/walker avoidance and the ambient road-chat restriction are retained.

The traffic graph exports true intersection centres. A 20 m spatial
index in `junction-stops.js` refreshes only on a new nearby-resident grid
revision (10 Hz). Any **outdoor** upright grounded on-foot human resident,
at most 20 m horizontally and 1.5 m vertically from a junction, activates
a full intersection closure in every direction. Indoor residents are excluded via the existing indexed
building lookup and actual enclosed shell dimensions, including rotated
sites and offset office shells; parking, porches, parks and open yards
remain eligible except for the secure prison yard. Its exact local perimeter
and recessed gate exclude outdoor guards on duty behind the fence, regardless
of site rotation. The public side of the gate remains eligible. The lookup is
lazy, at most once per candidate Sim per refresh. No new polling cadence or per-car building checks. All approaching
cars must wait outside the junction **until the last qualifying pedestrian
leaves**. A completed stop or an existing reservation cannot grant entry.
Vehicles already physically entering the stripe/connector or turning through
the junction may clear normally, retaining collision safeguards. Cars caught
between the buffered stop line and physical entry boundary hold position.
Static entry and stop margins are precomputed, not queried per car. No
timer-based reset, special pedestrian reservation, watchdog or new LLM work.
B reports closed/total junctions, current closure-stopped cars, cumulative
stop arrivals, closure wait car-seconds and zone-scan time. The inspector
labels the reason as intersection closed due to a nearby pedestrian. Each
closed node stores one real trigger from the existing scan; B shows their name,
activity, sampled coordinates, distance and junction centre, and Locate reuses
the existing map/route locator. No additional candidate scans or simulation
changes are needed for these diagnostics.

Local regression tests cover range/elevation/posture, indoor/outdoor
transitions, all authored ground-floor indoor interaction approaches, rotated
prison guard posts and gate, trigger replacement and locator, topology without
paint, solo and four-direction closures,
multiple pedestrians, prior reservations, cars at physical entry and the
reopening of the junction. Actual Colossus stress test and visual verification
remain for the next pull.

## Previous milestone: no ambient road conversations

NPC-to-NPC dialogue eligibility rejects pairs if either participant is
standing on actual road pavement at road elevation. The conversation
manager reuses the existing local road index, including a separate
index for paved manual corner joins, at its normal initiation and
half-second ongoing eligibility checks. This applies even with zero
moving cars and includes painted crosswalks; sidewalks and other
off-road spaces remain eligible. Direct player-to-NPC chat, personality
thresholds, cooldowns, routine restoration, car and crossing priority
rules are unchanged. If a pair ends up on the road, the existing
interruption/cancel path clears both speech states and resumes their
controllers. No new ticks, watchdogs, routing or inference requests.

## Previous milestone: local marked-crosswalk pedestrian rejoin

A stress-test wait chain showed a pedestrian waiting for a car that
was itself yielding at the crosswalk; the nearby blocked waypoint
suggested a covered intermediate route point. The local car avoidance planner now receives the current
ordinary route edge from the human route follower. Only when admitted at
a marked crossing and blocked at an intermediate outdoor waypoint, it
tries up to three nearby forward anchors across at most three following
ordinary edges, within 8 m (9 m forward route distance). The shared
one/two-corner rectangle planner checks the entire path to the selected
anchor, limited to 12 m, with the existing walking and fleet collision
probes. The anchor can lie partway along the next long sidewalk edge.
The actor physically walks there before advancing its route index;
forward/reverse routes and protected transitions remain intact.
If no path is safe, the old side-refuge behaviour remains. Cached
bypasses continue toward the chosen anchor, not back toward the blocked
point; a blocked live step invalidates the bypass. No extra worker jobs,
inference, new periodic polling, forced movement, watchdog, car behaviour
or crosswalk priority changes. Unmarked routes and pets are unchanged.
B reports crosswalk bypass attempts / plans / rejoins.

Tests cover forward and reverse routes, synthetic mid-edge anchors,
final/protected/unmarked exclusions, a second blocking car, and an
uncommitted yielding driver and pedestrian both completing the crossing.
Colossus stress-test performance and live browser observation remain
to be checked.

## Previous milestone: consistent marked-crosswalk right-of-way

The live 1,000-car stress test exposed a car/pedestrian mutual wait at
a corner stripe. Only right-of-way arbitration changed. Both curb
admission and driver lookahead now distinguish true oriented car/stripe
occupancy (SAT) from the conservative padded braking box. An uncommitted
stationary car yields, even just outside the painted stripe. An
already-occupying car or an approaching car whose straight braking
envelope would intersect the stripe gets priority over a curbside walker.
If a committed car occupies a stripe before an admitted walker steps
into it, the walker withdraws the curb admission and uses the existing
sidewalk waiting point. A walker already on the marked stripe (including
one whose route starts there) maintains priority, even while paused.
A car physically on the stripe can leave only if the ordinary live
person guards permit it. A curbside change of intent cancels the
admission. All decisions depend on observed current positions and
intent, not on waiting duration.

The existing B direct mutual-wait counter now also includes the
crosswalk-blocker reference. Unmarked crossing policies, Scofflaw,
geometry, vehicle steering, refuge selection, lane queues, scheduling,
junction reservations and normal collision checks remain unchanged.
No watchdog, teleport, forced movement or guarantees of gridlock-free
traffic. Regression cases cover the braking-buffer edge, angled car
footprints, a committed vehicle, curb admission withdrawal, a resident
already crossing, a moving/departing car and voluntary cancellation.

## Previous milestone: larger traffic stress test and independent panels

Generate → Shared island → Moving test cars accepts integers from 0 to
1,000 in both the UI and shared server validation. Browser default stays
50; old direct configs default to one. Existing safe spawn capacity,
20 Hz fleet, local collision/steering and reservations remain unchanged;
small road networks may spawn fewer. The five instanced vehicle batches
and optional debug beacons size their capacity to the world request,
so all spawned vehicles remain visible and inspectable. Compact pose
serialization already supports the enlarged fleet. A synthetic connected
grid regression spawns and steps 1,000 cars, checks overlap, round-trips
IDs, and verifies all five mesh counts and all 1,000 beacons. This does
not promise 1,000 cars at full simulation speed on Colossus.

B toggles Performance (right), G toggles Graphics & settings (left).
Both may remain open and scroll independently; on narrow screens they
stack. G owns all existing camera/rendering/optimization controls, NPC Hz,
Hide NPC models, lane preview and the Frame graph checkbox (formerly
G shortcut). G releases mouse capture when opened; closing either panel
does not close the other. B alone controls detailed CPU/GPU/server
profiling, traffic inspector and Record baseline. Changing an option
resets the measurement window as before; the recorded baseline remains.
No lighting/detail defaults, simulation cadence, network protocol,
world schema or recovery rules changed.

## Previous milestone: crosswalks and Scofflaw

Final road geometry generates zebra crossings only at suitable true
T/X/multiarm intersection corners for procedural and manual worlds
(schema 78). 1.5 m stripes line up with the transverse sidewalks at normal
corners; wonky corners move outward only as necessary (at most 4 m) or
are omitted if no clear placement fits. No midblock, bend or ring
attachment markings. The same road mesh renders them, clipping center
and edge paint. The traffic constructor precomputes bumper-clear
junction stop margins using the actual lane poses, which are reused
when holding for junction reservations and limiting movement into short
receiving runs. Cars already over the stripe can clear normally. The sixteenth
seeded person trait, Scofflaw, is visible in the usual N inspector meter.
Personal outdoor route choices use a 0.5–30.5% shortcut probability
increasing cubically with Scofflaw; ordinary A* favors crosswalks but
unmarked paths are still possible. Shared lunch routes use the ordinary
preference, pets preserve the cheaper-road policy. Route cache keys include
the two policies. No AI inference or independent per-tick decision.

Local curb admission checks existing car buckets, lets a car already
occupying the crossing or unable to brake short of it leave first, and reserves an
admitted marked stripe until observed occupants leave (see current priority rules above). Waiting occurs on
the sidewalk, does not count as a recovery stall and never forces movement.
Unmarked crossings wait for a gap without reserving the stripe. Existing
physical collision, car queues, lane choices and junction locks retain
priority. B exposes marked/unmarked/intentional completions, curb and
crossing counts, stripe reservations, yielding cars, admission mean wait
and observed direct mutual waits. There is no watchdog; real jams remain
possible. Crosswalks are derived when a manual blueprint is started,
not manually authored or dynamically edited.

## Previous milestone: compact residential frontage

All 14 small/medium house designs retain their existing 2.8 × 4.6 m
parking pads, front walls, door approaches and lights. Procedural
streets now place the pad end 0.5–0.75 m from the outer sidewalk edge,
with at most another 0.25 m to fit a curved frontage. Failed fits try
other lots instead of pushing a house several metres back. The manual
editor snaps new or repositioned homes with a 0.5 m connector. Existing
authored positions and standalone rural lots are unchanged.

## Previous milestone: pet car avoidance

Car #15 was blocked by Cat1 for 911.8 seconds in the live simulation.
Pets already collided with vehicles but were explicitly excluded from
`vehicleSteering`. Active cats and dogs now reuse the same 10 Hz local
rectangle bypass and side-refuge planner as humans. A cat uses a 0.65 m
refuge margin beyond the car rectangle and a dog 0.9 m (longer body); both
leave the driver's yielding envelope. Ordinary terrain/vehicle collision,
pet gait speed and park route/naps remain unchanged. No new worker
search, extra human scan, watchdog or forced movement. B has separate
pet bypass/clear/refuge counts and the inspector identifies the blocking
pet and any refuge; animal status reflects actual steering or waiting.
Regression fixtures cover both animals at a stopped car bumper at 60 Hz
and a cat's covered waypoint refuge at 120 Hz, including resumption,
collision checks and exact trip completion. Human pedestrian avoidance
remains unchanged.

## Previous milestone: local car avoidance

At 20 Hz a car physically blocked by another car may choose a small (0.25,
0.5, 0.75 or 1 m) left/right offset relative to its current route. The
Hermite steering ramp follows forward progress, never wall-clock wait
duration; the car slows to a 2.5 m/s target and rejoins when a checked
return ramp is safe. Existing lanes, route choices, queue following, exit-space
checks, reservations and rear-clearance release are unchanged. No overtaking
of ordinary queues, crossing a reservation stop line, teleporting, reversing
or watchdog. Candidate and final offset poses use the worker's existing
asphalt polygon buckets, live car rectangles and pedestrian clearance.
Failed geometry checks are cached until the encounter changes and limited
to five evaluations per second per eligible car. Only offset cars pay the
extra runtime pavement checks. The B inspector reports local offset/target;
fleet B reports car steering active/starts/rejoins, decisions/rejections,
candidate/pose probes and pavement vetoes/stopped. No extra wire pose fields,
lights, graphics or LLM work. A deterministic eight-car manual turnaround
that locks up without steering progresses with it; more tightly packed
turnarounds may still jam. Accident physics, resident driving traits and
emergency calls remain future milestones.

## Previous milestone: residential driveway models

All eight Small Houses and six Medium Houses (including the legacy bungalow)
now have one 2.8 × 4.6 m asphalt parking pad beside the front door. The shared
site data exposes `homeParking` (local position, width, length and yaw) and
separate road-facing driveway access; building walls, beds and lighting are
unchanged. Procedural cities use the compact residential frontage above,
preserve the earlier streetlight budget, and reject frontage that cannot
connect across the full driveway width. The manual editor previews
and validates the driveway alongside the separate pedestrian path. Older
manual designs with insufficient setbacks may need their homes repositioned.

Rural compact plots have directional rectangular graded pads, with fixed
frontage after grading; irregular cottage clusters retain free rotation with
larger level cores. Standalone rural pads have no automatic paved road to
the island network. Dense small islands can fit fewer homes than before;
the ordinary Meadow 1,000-house stress test still fits at all grid sizes.
Prop and random parked-car placement excludes parking pads. The changed city
layout also exposed a seated shift-relief fallback measuring from the route
goal rather than the chair; it now checks the chair clearance along the
existing approach. Ownership,
parking reservations and vehicle trip planning remain future milestones.

## Previous milestone: autonomous traffic, phase 2

Generate has a **Moving test cars** slider (0–1,000, browser default 50; legacy direct configs retain one), separate from
Parked cars. Spawn count is limited by safe lane capacity on small maps.
The phase-1 validated right-hand lane graph is unchanged. `traffic-runs.js`
merges degree-two curve chords into continuous directional queues; the
fleet sorts only active lane queues at 20 Hz and brakes for the next car.
Real junctions use first-waiting reservations with a stop line and receiving
lane space check; a car may choose another legal exit when its preferred
one is full. A reservation remains until the rear clears. Individual route
tie breaking distributes travel. The 8 m vehicle grid also supports
pedestrian collision; local car rectangle lookahead and final swept checks
avoid collisions. Existing pedestrian yielding and gyro control remain.
No watchdog, teleports, LLM, physics engine or forced recovery.

All cars use five shared instanced rendering batches, original geometry,
wheel roll, contact shadow and independent brake-lens colours. No changes
to existing lighting or LOD. Compact car pose tuples use centimetres and
milliradians on the wire; decoding happens before browser snapshot use.
B shows fleet size, moving/stopped, speed, following/junction/downstream/
pedestrian/clearance waits, reservation/grant/crossing counts, longest wait,
safety probes/vetoes, distance and turn counts, pose bytes and profiled
20 Hz tick average/peak. **Graphics settings → Show traffic lanes / test
cars** uses two static line batches plus one instanced beacon batch.
All are still unowned, non-boardable test cars; parking and resident trips
are later work. A 50-car, 5×5 manual street grid test runs ten simulated
minutes and checks physical overlap and throughput. Dense and unusually
shaped procedural cities still need on-Colossus playtesting.

### Follow-up: traffic inspector and jam diagnosis

B now has a collapsible traffic inspector above the performance columns:
the five longest currently waiting cars, with selectable orange locator,
precise blocker identity, car lane/run and held junction reservations,
plus a bounded dependency chain of up to 12 cars. When the offending Sim
is specifically waiting for a car, the chain can expose a mutual wait.
The blocker also includes the Sim's observed state, current position,
avoidance waypoint and refuge. Click a car in the chain to locate the
root of a queue; **Show on map** switches to overhead and closes B,
keeping the locator active. **Clear locator** removes it. Selection resets
on world replacement/disconnect. Server samples actual existing blocking
checks only while B profiling is enabled and sends inspector samples to
subscribed viewers at 1 Hz, with immediate selection changes. No traffic
or pedestrian behavior was altered, no watchdogs or forced recovery.
The screenshots of Sims waiting alongside queued cars are a suspected
mutual-yield jam; use the inspector to identify the responsible chain
before making any future behavioral change.

### Follow-up: pedestrian/car standoffs and browser startup

Vehicle-aware pedestrian steering reuses the 10 Hz encounter cadence and
8 m live vehicle grid. It selects collision-checked one/two-corner bypasses
of the 3.6 × 1.65 m rectangle with clearance; if a car occupies the next
waypoint, move to an accessible side refuge until the car clears. This
preserves the original route and protected edges, and no progress reset
or watchdog is needed. Local physical bypass motion is not a route stall.
Recovery worker snapshots include type/yaw and use matching car footprints.
B reports bypass plans, clears and refuges. Tests exercise stationary and
rotated cars, genuine yielding/resuming, occupied waypoints and worker
clearance. Existing lighting and graphics are unchanged.

The prior browser connection hang was a missing `traffic-wire.js` HTTP
entry. `server.js` now enumerates only authored client JavaScript plus
explicit browser resources, rather than a duplicate manual module list.
The HTTP dependency graph and WebSocket startup test checks the traffic
module too and verifies server-only files remain unavailable.

## Previous milestone: sparse generated residential furnishings

All residential designs now have unfurnished private shells except beds,
fixed kitchen/bathroom fixtures, switches and lights. Existing shared
apartment lobby seats stay in place. Each dwelling gets a compact bin and
at most two seeded starter pieces: a 50% TV roll plus chair, dining chair
or coffee table choices, preferring a usable seat. One or two collision-
checked placement slots per item are validated on the canonical design
against bed/exit and fixed interaction routes, including other approved
furniture. No non-colliding residential fallback. The selected subset is
installed before population, using an independent seed stream. Single-slot
items are usable but not mobile; two positions are reserved for movable
items and the existing event-driven chore handles pickup/carry/put-down.
Home-seat routes support both placements; the actual seat is reserved when
the rest event begins. Shopping remains future work. No new lighting,
LLM calls or watchdogs.

## Previous milestone: unified activation and bulk optimization controls

B opens/closes performance diagnostics; G opens/closes graphics settings. The old F and F3 game
bindings are removed. Left-click activates aimed furniture, or falls back
to nearby doors, elevators and vehicle boarding; landed pilots and
passengers click to exit. Mouse capture, NPC inspection/commands, chat,
number-key elevator floors, and server validation are unchanged.
Graphics settings has Select all / Deselect all for the 23 actual
optimizations, dispatching existing individual change handlers (including
network stream/delta negotiation), with one profiling-window reset.
Quality and standalone diagnostic controls are untouched. Existing
per-browser persistence and session-local scopes remain.

## Previous milestone: resident litter, televisions, glances and social seating

Generated houses and individual apartment units each receive one compact
kitchen bin and independently have a 50% chance of owning a television.
The current milestone replaces the original non-blocking residential fallback with real validated physical placements. Parks have outdoor bins, and indoor cleaning workplaces
receive a compact disposal bin near the janitorial base. The showroom has
33 models, including both bins and the TV. The server synchronizes TV power
and persistent litter through versioned fixture packets, including late joins.
TV watching is a standing home inspection task for owners; laziness influences
selection and whether the TV is left on. TV screens are emissive geometry,
not additional scene lights. Litter comes from completed food and outdoor
leisure activities; tidy residents and janitors collect actual items via
2 m spatial buckets at existing route events. Cleaners can make one local
detour at a patrol stop and return to their original checkpoint. Garbage
remains until collected, capped at 2,048 items per island (generation resets
it); carried waste is disposed of near bins. No watchdog or background
global garbage sweep. Curious residents glance independently of body yaw
at nearby people and aircraft via existing staggered encounter checks.
Friends (existing relationship thresholds) bias ordinary available-seat
selection without reserving or displacing anyone. See resident-living tests.

## Previous milestone: resident laziness and door habits

All generated humans, including dormant/unhoused residents, now have an
independently seeded 0–100 laziness score (15 personality traits overall).
The existing inspector and conversational personality profile include it.
When a resident opens a normal door or refrigerator, laziness >90 leaves
it open 10% of the time. Laziness <50 closes a previously open ordinary
door or refrigerator with 50% chance on traversal/use or a real inspection.
Other scores close self-opened fixtures and leave already-open ones as found.
`npc-door-habits.js` uses an independent deterministic event counter,
one roll per eligible completed interaction, never per movement tick.
Door passage and existing inspection worker stops use real door IDs;
fridge completion releases the reservation even if left open and retains
its synchronized lamp. Interrupted tasks clean up self-opened fridges.
No watchdog, additional scans, new timers or path searches; existing
collision, prison, elevator, workplace access and player controls prevail.
Tests exercise exact thresholds, probability distribution, forward/reverse
house door passage, secure closure, and reachable door/fridge inspections.

## Previous milestone: contextual city-editor catalogues

The top toolbar now selects Roads, Buildings, Streetlights or Select.
The left pane switches to matching placement controls and picture cards.
Road thumbnails use actual authored straight/curve/turnaround geometry;
the streetlight has a simple plan symbol. Roads remembers the last road
type. Buildings are in six native collapsible groups (Residential,
Recreational, Public services, Restaurants, Shops & offices, Religious);
all 41 models remain available, including the convenience store under
commerce. Residential retains the small-house/medium-house/apartment
subheadings. Open groups are remembered for the editor session; search
temporarily expands matching groups and restores the original state.
Display grouping does not touch generator categories or model keys.

A stationary right-click on the plan cancels unfinished road construction,
move or duplication without undoing a committed object. It leaves the road
tool ready for another attempt; a subsequent right-click or one during
idle building/streetlight placement returns to Select. A right-drag of
at least five screen pixels pans without cancelling the operation.
Middle drag and Shift-drag remain pan alternatives; Escape remains a
keyboard backup. No changes to building snap, roads, lighting, simulation
or blueprint schema. Native editor interaction tests cover category
and mode switching, search/cache state, right-click cancellation,
right-drag panning, and no accidental edit after abort. Live browser
layout still needs user playtesting.

## Previous milestone: filled manual road corners

Manual roads now repair the outside gap at connected bends. After the
existing centreline-intersection split, degree-two ends receive matching
asphalt and sidewalk miters for either drawing direction. Existing curve
miters are retained. When a tight angle or short segment cannot support
a positive-length miter, bounded bevel wedges fill the gap instead;
irregular multi-arm junctions also fill exposed outer sectors. No
automatic new streets or altered centre lines. Optional `roadJoins`
polygons are compiled from the existing version-1 blueprint and passed
to the existing road mesh alongside standard roads. Mesh clipping avoids
overlaid corner faces; the 2D editor fills the joined road layers in one
path. Building, access and streetlight placement checks include the
actual finished footprint. At that checkpoint procedural generation, lighting,
pathfinding graph, road widths and the saved blueprint schema were unchanged;
the later chamfer milestone applies inside patches to both workflows.
Native tests raycast asphalt and sidewalk at the previously missing
corners and verify tight/short links, T/X intersections, multi-arm
junctions, generation serialization and deterministic cap matching.
Existing saved designs are recompiled when loaded; if a newly filled
corner overlaps a placed object, validation requires moving it.
Live browser/Colossus appearance remains a playtest item.

## Previous milestone: visual catalogue and magnetic road connections

The manual editor keeps its 2D drafting plan. Every catalogue model has a
small front-facing, slightly raised image and readable model name. The
renderer-independent thumbnail raster uses the actual authored geometry,
closed door leaves and flat finish colours; no extra WebGL context, live
renderer work or new assets. Pictures are rasterized when the cards become
visible and cached for searches and subsequent visits. The park uses a
higher view to expose its paths. Tested all 41 unique nonempty thumbnails
and inspected a contact sheet; live browser tile layout remains to be tested.

Snap road connections is enabled independently of grid/frontage snap.
The magnet prioritizes true street endpoints and connected junctions, then
projects onto the nearest centre line, using raw pointer coordinates and a
zoom-dependent pixel radius. Real nodes are marked and the selected
connection gets a cyan crosshair and named snap status. Curve control points
and turnaround centres are not magnetized; moved road anchors ignore their
own original road. Added topology and editor event-flow regression checks.
No changes to procedural generation, saved-blueprint schema or simulation
rendering/lighting.

## Previous milestone: optional manual city editor

Generate → Design island is a separate host-only workflow. Keep procedural
Generate island and its defaults intact. Choose a 100–600 m square, prepare
seeded preflattened terrain on Colossus, manually draw straight/curved roads
and turnarounds, select exact catalogue models, and place streetlights one
at a time. Snap, collision/access checks, automatic door walks and driveways,
pan/zoom, move/rotate/duplicate/delete, 120-entry undo/redo, capacity estimates
and JSON blueprint save/load are implemented. Road junctions are split at
actual intersections; colocated road overlaps and inaccessible lots/lamps
are rejected. No auto-population, terrain paint or live-city editing.
Rural buildings/scenery remain procedural outside the reserved development
area. The existing simulation, navigation and lighting consume standard
world structures; no new runtime renderer or NPC behavior.

The server preview worker and bounded, same-origin host/revision HTTP
requests are separate from gameplay messages. Final generation revalidates
the blueprint in the existing replacement worker and keeps the current
world on failure. A seeded procedural world fixture was byte-identical
before and after the manual pipeline was added. The full native test suite
passed 515/515, and the new editor event-flow test checks preparation,
placement, undo/redo, save/load and submission. Live browser appearance
and Colossus playtesting remain outstanding.

## Previous milestone: purposeful free time without watchdogs

Remove the scheduled ten-metre walk and long outdoor wait. Housed residents retain home exit routes and choose fresh, preference/need-weighted walks or venue visits through the existing bounded worker. Walks seek sidewalk destinations 30–150 m away, pause briefly and return normally. Unemployed residents get shorter home/leisure intervals. Unhoused residents share the leisure weights, visit actual parks, gym equipment, church pews and restaurant/pub seats, and continue choosing from their live location; work and shelter sleep still take precedence. Existing route recovery and seat/door handling are unchanged. No inactivity watchdog, teleport or forced change of routine. B samples global free-time activity and outdoor inactivity once per second only when subscribed; the sampler never modifies an actor. The longest standing duration is measured only while B is active. No rendering or lighting changes.

New native tests cover varied walks with return budgets, leisure preferences and installed venues, actual unhoused church travel and seat use, plus passive B observations and opt-in WebSocket reporting. Colossus full-city behavior and B appearance remain playtest items.

## Previous milestone: mixed civic frontage and Generate preset

The road-first allocator now checks complete driveway-edge contact against
connected, similarly aligned street strips instead of requiring every
driveway centre to fit inside one short road chord. Every supporting chord
is retained during pruning and protected from corner trimming. Pavement,
footprint, access corridor and dry-terrain checks are retained; parking
aprons keep their authored dimensions. Different model groups preferentially
infill alongside already placed lots on the same street verge; fallback
is the original seeded round-robin scan. Duplicate-model workplace
dispersion remains in place. Deep lots can increase preferred block pitch
by up to 12%; if placement is incomplete, compare with the ordinary pitch.
No geometry, lighting, NPC simulation, rural layout or API fallback
changes. The user's Generate Defaults now requests 436 urban/32 rural,
1,000 residents, 950 beds, 662–776 jobs and 80 students (full table below).
Regeneration is required for existing islands.

Paired deterministic layout checks at 4 m spacing, population zero and the
new request counts: Meadow retained 436/436 urban sites; Harbour retained
432/436 (four apartments did not fit in either version). Using a proximity
proxy (unlike category, similar heading, within 35 m and 13 m local depth),
civic neighbours increased 11→12 and 21→27 respectively; church neighbours
changed 0→3 and 5→4. Not a guarantee for every seed. Legacy dense regression
now bounds retained network length rather than requiring removal of an
absolute number of loops from a changed candidate grid; exact synthetic
vacant-loop removal is still tested. The dense six-apartment catalogue
fixture retains about 10.4 km of roads versus 15.6 km previously, with all
287 pedestrian frontages. Full suite first run: 502 passed, three
assertions reflected old single-chord/300-second assumptions; the complete
27-test village suite and 23-test navigation/frontage/defaults rerun passed
after updating those checks to use actual sidewalk-edge coverage and a
distance-proportional bounded trip budget. No remaining test failures
across these runs. Live Colossus/browser rendering and FPS are untested.

## Previous milestone: heritage fire hall

Selected concept #1, narrowed to one apparatus bay and a taller clock
tower. Shared `fire-station-specs.js` and `fire-station.js` define a red-brick
13.6 × 13 m hall (14.6 × 17.75 m lot), four clock faces, 16.7 m tower,
4.4 × 3.95 m sectional roll-up door, and a separate, routable pedestrian
door. One stationary fire engine, furnished break/rest room and dispatch
terminal. Six employable slots cover two Firefighter and one Dispatcher
post across two shared day/night shifts; rest beds are not homes. All
geometry uses the shared renderer and ordinary safety-facility night lamps.
A new roll-up leaf type retracts into the lintel via compressed instance
transform; server walking/aircraft collision, interaction/sight checks,
snapshot state, light occluder and render pose are aligned. Door-closing
checks prevent trapping occupants in its threshold. No emergency-call
system, operational vehicle or animated clock. Set Generate → Fire
Stations Urban/Rural to 1–5; the legacy API fallback remains zero. No changes to the church or other model detail.
Full suite: 502/502 passed (129.0 s), focused interactions/curtains/
generator/fire hall tests 19/19. Offline Blender preview rendered the
actual baked mesh and confirmed the exterior proportions. The Chromium
wrapper cannot launch its missing executable here; live browser pixels,
interactive multiplayer and FPS remain for the Colossus test.

## Previous milestone: compact church lot

St. Michael's Church retains its 15 × 18 m chapel, bell tower, stained
glass, lighting, thirty pew seats and five jobs. Its parking has two
three-bay banks (six total instead of ten); bays are 2.5 × 4.8 m with
a 2.8 m central walk and one-metre urban asphalt aprons. The shared
`church-specs.js` dimensions drive both visual parking and urban lot
placement, reducing the overall lot from 28.4 × 26.4 m to 18.4 × 24.2 m
(35% narrower, 8% shorter, 41% less land). Rural pad reservations and
church-specific scenery/lookup margins shrink in accordance with the
new envelope. Existing generated islands need regeneration for the
new lot and frontage positions. A six-bay geometry and footprint
regression complements the existing parking-apron, seating, job and
worker-route tests. The full-church redirect regression uses a larger
time bound within the resident's schedule because the new layout
places the alternative church farther away. No production NPC routine
or pathfinding changes. Full suite: 499/500 (119.6 s) before the
redirect test duration adjustment; corrected church suite: 5/5. All
other full-suite tests passed; full suite was not repeated after the
test-only adjustment. Exterior concept images are not in the repository.
Four exterior fire hall concepts were offered before the heritage hall milestone.

## Previous milestone: sunlight shadows and aerial flicker

The user reported never seeing building sun shadows and buildings
flickering from the helicopter only when shadows were enabled. The baked
flat-shaded model/ground/road/dirt/static-NPC geometries omitted normals,
but Three r180's shadow vertex shader uses vertex normals for normalBias.
Supply normalized signed-byte normals (3 bytes per vertex, no extra
triangles; flat shading and UV/material data unchanged). Shared LOD,
interior, terrain and phase-1 batching buffers retain the normals.
Mixed geometry pools transform and re-pack shadow normals and update
them with door poses; still bounded at 32 MiB. Synthetic mixed fixture
keeps 216 → 154 → 125 draw calls at the same 1,638,476 triangles,
with 8,999,360 extra pooled bytes (previously 8,172,080).

A second issue was forcing full architecture in the displayed frame on
every directional shadow refresh, then switching straight back to LOD.
Use original full opaque building casters within a separate cached depth
refresh via a discarded 1x1 offscreen color pass, restore visibility in
finally, and retain eye geometry/lighting optimizations throughout.
Sun camera coverage remains 130 m on foot; flight uses 130/260/520/1040 m
light-space footprints following the view toward terrain, altitude
hysteresis, texel snapping and scaled depth range. High/Medium/Low/Off
map sizes remain unchanged, with broader aerial coverage trading off
texel detail and possibly refresh cost. B reports sun coverage/texel
and refresh count/last CPU submission time. No changes to occupancy
lighting, windows, individual fixtures, detail geometry, NPC contact
shadows, world generation or server simulation.

Focused CPU regressions verify normals on generated surfaces, rotated
and dirty mixed normals, full shadow-only visibility and restoration,
aerial projection, coverage hysteresis and cached depth-map refresh
logic. Full suite initially 498/499 passed (127.8 s); the served-module
graph caught the missing new JS allowlist entries in server.js. Corrected
and reran 35 focused tests (35/35, including the previously failing
module-graph test); full suite was not repeated after that allowlist-only
fix. Actual daylight pixels/flicker/FPS need Colossus browser tests:
the available Chromium wrapper still lacks its executable. User's
latest pathfinding capture: 26 currently stuck/0 pending, 722 recovered
vs 685 exhausted attempts (~51% of those outcomes), 30 fan rejoins,
1 outdoor rejoin, 0 grid/bridge/escape moves, 2,117 searches at
1.21 ms average. Previous capture 19 stuck, 179/238 outcomes (~43%),
2.38 ms average; not a controlled benchmark (370 vs 219 moving).
Pathfinding changes are not part of this shadow milestone.

## Previous milestone: directional NPC detours and escape/replan

Global ordinary human route recovery responds at 0.75 seconds after
the existing 0.5-second stall detection, with later escalation at 5/10
seconds. The existing worker tries collision-swept 1/2/3 m fan probes
in eight directions, then the fine grid. A legal position close to a
wall/prop can fail the stricter outdoor search start clearance; a
physically walked bridge to a valid anchor precedes a long replan.
When no complete rejoin is available, an escape into open space may
backtrack or sidestep; at most three escapes per retry cycle, eight
recent positions remembered across retry cycles, and no advancement
of the original waypoint or reservation release until a real rejoin.
Hold at the escape point during replanning. Four concurrent recovery
jobs maximum, no new main-thread searches or changes to simulation
frequency, rendering, lighting, or player/pet movement. Protected
door/stair/elevator edges remain authoritative. Door interaction
selects the exact annotated door within the existing reach rather
than the nearest unrelated one. No teleport or bypass of access rules.

B → Routes & network → NPC route recovery adds Fan / grid rejoins,
Outdoor / clearance bridge rejoins and Temporary escape moves
(cumulative completed movements since generation). The existing
stuck/pending, recovered/exhausted and worker timing rows remain.
Regression fixtures reproduce the Lantern table/chairs, a parked
vehicle, a legal wall-hugging start rejected by outdoor A*, and a
temporary escape retaining its route and rejecting repeat positions.
Validation: 495/495 native Node tests passed (131.9 s), including the
three new wall-bridge and temporary-escape regressions. Colossus deployment
and a long-running 1,002-resident live comparison remain user-side;
genuinely inaccessible destinations can still block.

## Previous milestone: traversal, opaque sort, sleeping cache, mixed geometry

Four independent default-off session-local switches in G → Graphics settings. **Static subtree traversal** extends the earlier static transform cache to skip recursive matrix updates at immutable group roots; selecting it also enables freezing, so isolate its gain with Static transform cache already on. Newly attached/removed variants are evaluated/thawed immediately and changed parent transforms fall back. Normal camera/shadow traversal remains. **Opaque material sort cache** validates the previous opaque list permutation using the actual Three r180 comparator and stable tie order (fallback to stock sort); does not patch Three source or affect transparent/transmissive lists. **Sleeping NPC cache** reuses exact settled lying root tracks, full rig joints and simple-body Float32 matrices/colors; defers unused stationary gait damping until wake or toggle. Visibility, metadata/labels/interaction state, network ticks, geometry and lights remain live. **Building mixed geometry batching (phase 2)** uses compatible differently shaped opaque component batches (doors, signs, fridges) with original materials, vertex colors/surface data and shadow flags; bake affine positions into bounded extra buffers, selectively rewrite changed slots, respect spatial choice and let phase 1 handle remaining sources. Glass, curtains, shell/other circuit attributes and emitters unaffected. The 32 MiB world budget includes position/color/surface arrays and matrix copies, and each pool is bounded at 150,000 vertices. Disabling releases merged buffers. No scene regeneration.

B exposes skipped static matrix visits/roots, native opaque sort hits/misses/items, reused sleeping tracks/rig poses/LOD bodies, mixed source draws before/after, saved/pools and extra bytes/updated vertices. Synthetic city: 216 source building draws → 154 with phase 1 → 125 with both, exactly 1,638,476 triangles, 8,172,080 extra bytes. Mixed-only 139 draws. Full native Node suite: 492/492 passed (116.5 s). Seven new tests check native sort order including ties and transparent lists, root matrix lifecycle, sleep-to-wake gait and exact rig/LOD payloads, mixed Float32 triangles and lamp/door/fixture/circuit preservation, LOD/spatial composition and toggle restoration. Compare the options at a fixed viewpoint plus busy moving/day/night/indoor views; only actual browser tests measure FPS. The local Chromium launcher exists but its actual executable is missing; the attempted real WebGL pixel/shader comparison could not run. Previous user observed static transform cache alone ~105→130 FPS, visibility cache +5–10 FPS, buffer check ~+5 FPS; all prior optimizations together B 292 FPS vs 8.9 ms baseline, 1,785,412 triangles / 295 calls, 1,002 active residents. Those were user-side samples, not controlled automated benchmarks.

## Previous milestone: avoid unchanged client render work

G → Graphics settings adds four independent default-off, session-local experiments: **Static transform cache** (immutable scene roots only, including lazy variants), **NPC visibility cache** (exact bounds classifications and conservative 0.35 m hidden-region guards invalidated by camera/doors/bounds), **Distant NPC interpolation** (15 Hz ordinary gait velocity beyond 80 m from player and camera, with exact full-rate displayed root transforms and continuous stride phase), and **Skip unchanged GPU buffers** (Float32-exact shared NPC instance matrix/color and building door-matrix dirty marks). Close/selected/passenger/explicit-pose and vertical-transition actors keep full gait evaluation. No geometry, material, lighting, server cadence or behavior change. Door state, light circuits and dynamic emitters still update normally. B rows show frozen nodes/roots, visibility queries/exact/guard hits/proofs, distant gait samples/previews, and cumulative buffer marks/skips plus estimated avoided bytes since toggling, not actual GPU bandwidth. All compose with existing LOD and component pooling.

Full native Node suite: 485/485 passed (132.7 s). Six focused regression tests verify static matrix lifecycle, camera/door/tag invalidation, exact distant root interpolation, GPU dirty versions and instance membership, and combined LOD/pooling/door/circuit behavior. Synthetic 120-frame distant walk: 15 rate-limited gait samples and 104 previews (initial sample separate). NPC buffer fixture: 10 update requests, 5 actual marks, 5 skips (3,444 estimated bytes). These are correctness/work counters, not measured FPS. Actual WebGL rendering and driver savings need the user's same-viewpoint A/B test.

## Previous milestone: identical building component pools (phase 1)

G → Graphics settings → **Building component batching** (session-local, default off) pools identical separately animated opaque component geometry/material across building designs: door leaves, refrigerator doors/light panels, business OPEN/CLOSED signs. No mixed-geometry merging or changes to transparency, glazing, curtain passes, emitters, light blockers, individual circuit switches, collision or simulation. Exact source mesh/material buffers are shared, per-instance transforms copied by version, all slots retained including shadow casters and zero-scale signs/lights. The eye-frustum comparison selects the pool only when it saves calls without adding submitted triangles relative to the active original/spatial representation; cache stationary views and source versions. Independent component and shell suppression owners prevent LOD/interior/spatial toggles from duplicating or hiding geometry. See `client/assets/buildings/component-batching.js`, `spatial.js`, and `test/component-batching.test.js`.

Synthetic 202-building scene: 216 → 154 camera-frustum building batches (70 matching original batches → 8 pools), exactly 1,638,476 triangles both modes. Tests compare complete visible instance payloads including original material/geometry, movement, signs, fridge illumination, curtain and light circuits, shadow flags, independent toggle combinations and restoration. B reports matching batches/pools and actual selected component draws before/after/saved; use Record baseline with existing LOD switches unchanged. Validation: all 479/479 native Node tests passed (118.4 s), including the served browser module graph. At the separate 130 m helicopter test viewpoint with geometry LOD enabled, 214 → 152 building batches at exactly 827,600 triangles. Actual WebGL appearance, render FPS on Thinker and Colossus deployment remain user-side. Phase 2 mixed-geometry opaque merging and phase 3 window batching not implemented.

## Previous milestone: independent geometry LOD and B A/B diagnostics

Three session-local switches in G → Graphics settings start off for clean benchmarking: Building geometry LOD, NPC geometry LOD, Terrain geometry LOD. They are independent of one another and of existing lighting, shadow quality, simulation and network controls. Building LOD prioritizes full nearby geometry and uses medium/far indexed shell variants with shared material/vertex/circuit buffers, exact lamps and light-blockers, exact existing glass/curtains/door/living fixture batches, and hysteresis. It supersedes interior/floor visibility for the shell; full architecture returns during a directional shadow refresh. NPC LOD retains near, selected and passenger rigs, batches distant visible humans into one world-lit 84-triangle-per-human mesh, skips their full joint poses, and omits extremely tiny bodies (pets otherwise retain normal geometry). Terrain LOD simplifies only approximately planar, same-color distant patches with full perimeter vertices; exact nearby terrain and authoritative collision/road heights remain untouched. These are client-only changes; world schema remains 75. See the new geometry LOD modules and tests.

Synthetic camera-only benchmark (300 houses, 50 apartments, helicopter at -87.4/130/233.9): building triangles 2,444,400 → 1,321,200, draw calls 11 → 10. A flat 8×8 terrain block drops from 128 to 32 triangles. B shows full/medium/far counts, omitted triangles and baseline deltas for actual submissions. World-wide building/terrain omitted counts are not GPU measurements. Initial activation allocates cached index/instance data; distant detail/poses are approximate. Actual browser appearance, WebGL shaders, Thinker FPS and Colossus deployment remain to be verified by user.

## Previous milestone: global NPC walking recovery

Human NPC route followers (commutes, work rounds, outings, commands, planned
seat/interaction detours) detect no meaningful progress over 0.5 running
seconds, suspend pedestrian steering and escalate at 2/5/10 seconds to a
local waypoint detour, nearby safe waypoint and remaining ordinary span
replan. The existing bounded route worker does the heavy search; at most
four recovery jobs are accepted concurrently per island and normal queue
reserve/backpressure policies apply. Worker replies are checked against the
actor's current position, every move respects actual collision/vehicle
checks and exact anchors, and protected doors/stairs/elevators are never
skipped. Immutable authored routes and reservations remain in place;
exhausted cycles stay visibly blocked and retry with backoff. Active
recovery tickets are cancelled on interruption; new islands reset counters.
B NPC route recovery shows currently stuck, pending, recovered, failed,
search count and cumulative/average worker ms (B subscribers only).
Tests reproduce a server blocked by the central table in The Lantern,
then physically walk a worker-planned detour; cover reverse/protected
edges, vehicles, cadence, bounded jobs/cancellation and B display.
Validation: all 464 existing native Node tests passed (128.9 s); after the
final outcome-counter refinement, all 59 focused tests passed, including
six new recovery regressions (13.8 s).
Colossus and browser playtesting remain user-side; no host service was
changed.

## Previous milestone: graphics quality and low-power profiles

G → Graphics settings includes independent Off/FXAA/MSAA 2×/4×, 35–200% render scale, 125–1800 m view distance, 512/1024/2048/off sunlight shadow map, display/30/60/120 FPS cap, full/simple/off local light quality, simple/animated water, clouds, NPC name tags and NPC contact shadows. Off AA renders directly into the single-sample WebGL canvas (no target/quad). MSAA uses a multisampled target limited by device capabilities; FXAA remains a separate shader pass. Both dispose resources on switches. This changes the default high-quality MSAA path to an explicit resolve/presentation pass; compare on real GPUs. Sun shadows Off releases the map. Full local lighting uses architectural blockers; Simple can leak through walls and Off darkens interiors/night without changing the clock or emissive fixtures. Simple water skips waves/reflections but keeps depth/shore colour and day/night haze. Uncapped benchmarking explicitly overrides the local FPS cap.

Low power (75%, AA Off, 512 shadows, 500 m, 60 FPS, simple lighting/water) and Very low (50%, AA Off, no sun shadows, 250 m, 30 FPS, local lighting off, simple water) also use existing scenery LOD, terrain culling, low-detail avatars and unchanged default NPC visibility/animation/batching/interpolation optimizations, disable clouds and contact shadows; Very low disables name tags. Presets do not change network, server rates, NPC behavior, generation or collisions. Rendering quality and preset-controlled optimization choices persist locally; Reset graphics returns defaults. B reports effective AA and cap alongside pixel count, render/GPU timings and scene stats. Validation: all 464/464 native Node tests passed (101.1 s), including AA render-target selection/resize/disposal using a renderer stub, 60/75/120/144 Hz render limiter, persistent preset/reset controls, hidden-cloud transforms, contact-shadow/name-tag toggles and lamp quality uniforms; served browser module graph also verified. Local Chromium executable unavailable; real WebGL shader/driver compatibility, appearance and FPS gains require user testing.

## Previous milestone: shared visitor memories and right-click Chat

Direct player conversations now use the existing SocialMemory graph, not per-connection transcript storage. An anonymous random HttpOnly SameSite=Strict cookie (issued on page load or a WebSocket upgrade, valid for one year) yields a stable visitor ID within a browser profile and hostname. Numeric connection and avatar IDs remain separate. Reconnects retain world-local relationships, but a different browser/profile/hostname or cleared cookie is a new visitor. This is not login/authentication, and the graph is still RAM-only: Generate or Node restart clears it. Tabs using the same cookie share a social identity.

Each completed reply saves actual user and NPC words (last 12 role messages) alongside bounded recap, introduction/name recognition and resident affection/trust using the same contact edges and 32-contact detail LRU as NPC dialogue. One chat session counts as one encounter; consecutive exchanges revise its recap and impression without farming familiarity or affection per sentence. Compact records survive detail eviction. Optional JSON reply metadata travels in the same inference response, with support for plain speech, factual recap and neutral fallback; no invented player emotions or executable actions. Previously delivered turns survive disconnects, but pending/cancelled replies do not enter memory. The listening log still clears with the connection. N → Show stats displays visitor relationships/recaps with learned names; B includes player pairs in the known-pair/name/recap and recall counters.

Right-click a nearby human resident and choose Chat to open the existing one-on-one panel directly, without relying on its last dropdown update. Direct chat and the dropdown now share the existing 5 m command range, retaining awake/availability, sight and same-floor checks. Ambient pairs still use 2.2 m. This adds no dependencies, pathfinding or simulation tick change. Automated validation: all 460/460 native Node tests passed (108.9 s), including shared graph/LRU retention and eviction, name learning, encounter score updates, the direct Chat menu and stale-dropdown shortcut, HTTP/WS identity issuance and stable reconnect with actual mock inference. Actual Dolphin role/metadata adherence, live browser visual testing and Colossus deployment remain user-side checks; local Chromium unavailable.

## Previous milestone: nearby speech log and direct player dialogue (superseded identity/history/range above)

The bottom-left Nearby chat panel listens to actual utterances within 8 m, with same-level architectural sight checks and no dependency on the camera, NPC model rendering, or stream radius. The server sends changed per-connection dropdown/session state and sequence-numbered new text events (100 retained lines); the browser safely renders text, handles world-load events and never duplicates an utterance. T releases mouse capture; select an available resident within the existing 2.2 m range and Talk. Both characters stop and turn toward each other; the server gates ordinary gameplay input and keeps the resident's route and seat intact. Direct initiation ignores ambient chattiness and cooldown, can interrupt an ambient pair, but excludes sleeping, working, commanded (except unexpired waiting), exercising, medically overridden, vehicle/elevator and shared-outing states. End chat/Esc, invalid availability, command, disconnect, world replacement or 120 running seconds idle releases attention. Explicit player speech is heard locally too. Only the selected resident replies.

PlayerChats uses the existing LocalInference service, one pending message per member, oldest queued turn before new ambient work, and one active HTTP request globally. Each typed message (max 300 characters) requests plain first-person speech (max 500 characters), not a prewritten answer, alternating dialogue script, tool or game action. The prompt grounds this specific resident in their real embodied world with current local conditions, identity, home, occupation, traits, needs, interests, known social contacts and actual conversation history; model role adherence is not guaranteed. The last six completed exchanges per NPC are kept for up to 32 recent contacts per connection; these are separate from the NPC-to-NPC graph and are cleared on reconnect/new island. NPC speech bubbles show the reply or a shortened excerpt; the log shows the full reply. Failures/backoff/queue expiry produce UI status rather than fake dialogue. No dependency, database, pathfinding, GPU setup or simulation-frequency change. B adds active player sessions, queued turns and completed replies. All 457 native Node tests passed (105.1 s). Tests cover plain-text model API, turn ordering, bounded history, ambient speech emission, range/doors/floors, exclusivity, posing, browser panel state/deduplication and a real two-client WebSocket session with mock inference. Local Chromium executable was unavailable, so visual appearance, real Dolphin responses/role adherence and Colossus deployment remain user-side checks.

## Previous milestone: resident social memory and relationships

The world-local SocialMemory graph in npc-social-memory.js stores directed contacts lazily by resident ID after a fully performed dialogue. A real self-introduction teaches the listener the partner's first name; unknown-name vocatives are corrected and shared bystander names are supplied only when both know them. The same inference reply may include a short recap (180 characters) and positive/neutral/negative impressions for A and B; invalid/missing recaps and corrected dialogues fall back to performed speech. Each completed chat adds 10 familiarity, and each side's positive/negative impression changes affection/trust by ±6/±4 from neutral 50 (0–100). Friend is directional after three or more chats with affection ≥65 and trust ≥60; otherwise acquaintances. Existing coworker/housemate/same-building neighbour associations are descriptive, not automatic family or name knowledge. Compact recognition, counts, last encounter and scores persist through recap eviction. At most 32 recent detailed contacts/person, each with three recaps; shared recaps are deduplicated in prompts with rememberedBy flags. No extra inference, routing or tick workload. N → Show stats shows the selected resident's recent relationships and memories via npc-monitor only; B adds known-pair/name/recap and repeat/recall counters. Graph resets on Generate or process restart, not on player disconnect. No SQLite yet. All 447 native Node tests passed (100.8 s), including repeated-chat prompt recall, spoken introductions, directional feelings, capped recap retention and eviction, interrupted exchanges, selected-inspector memory payload and actual local HTTP mock inference. Actual Dolphin recall, tone/impression quality, time-to-reply and inspector visual appearance remain user-side playtests.

## Previous milestone: grounded NPC conversations

The npc-chat-context.js module builds one bounded observation snapshot when a pair begins a chat: actual civil time and renderer lighting state; named local site; counts and up to five nearby awake, grounded residents (within 12 m of either speaker, same level, architectural sight checks); nearby unnamed people and pets; up to two installed locations per leisure/shop type within 85 m with approximate distances. Each speaker also has posture, up to two strong leisure interests and their next known scheduled activity. The prompt instructs the model not to claim sunshine at night or invent local venues, weather or opening hours. Counts are deduplicated and the query reuses the nearby-resident grid and venue catalogue without path searches. The existing inference cadence, outing validation and simulation frequency are unchanged. All 442 native Node tests passed (104.4 s), including day/night/twilight, deduplicated and bounded nearby observations, actual venue names, and closed-door sight checks. Actual Dolphin compliance, token/latency change and user-side conversations remain to be playtested.

## Previous milestone: roster observation and resident stats

The N roster opens a context menu for Show path, Follow and Show stats. Follow is an authoritative command to the player, not the resident: one collision-checked nearby teleport, followed by ordinary walking, doors and elevator queues via the existing route worker. Right-click cancels; committed elevator rides finish safely. An unspawned or airborne resident cannot be the initial destination. A target that takes flight is waited for on the ground. Leaving the pilot seat for observation safely parks the aircraft. Expanded stats independently poll one resident at one Hz, including remote and dormant residents, while ordinary left-click keeps the compact inspector. Building resident hovertext and its graphics option are removed; NPC and showroom furniture tags remain. All 439 native Node tests passed (101.4 s), including player-only nearby placement, continued walking and stopping, the seated target approach, aircraft parking, and roster action selection. Browser appearance, full-city observation and Colossus behavior require user playtesting.

## Previous milestone: chattiness, dialogue tone and shared visits

Chattiness is independently seeded 10–90; a pair chats only above combined 98. Friendliness sets each resident's tone (below 10 may swear; speech is not profanity-filtered). The model requests a seeded 2–6 line exchange and may return an optional allowlisted shared outing kind. The social outing controller checks needs, preferences, availability, timetable and nearby installed venues before offering and again before departure. The socialTrip job uses the existing bounded route worker; both residents walk to distinct real furniture interactions, stay together for 25–45 seconds, apply existing hunger/comfort relief, and walk back to resume their original routines. Seat ownership is checked at arrival, not held while travelling. Commands take priority, and trips are limited to three concurrently. See the current README and Behaviours guide for exact thresholds. B shows active/completed/cancelled outings alongside local inference metrics. The default Colossus inference endpoint/model are unchanged. Live Dolphin compliance, busy-city performance and browser appearance remain user playtest items; the generated-island mock-inference/worker restaurant visit from two park seats is covered by automated tests.

## Start here

1. Read [AGENTS.md](../AGENTS.md), [README](../README.md), this handoff and [Architecture](ARCHITECTURE.md).
2. Use [Building registration](BUILDINGS.md#adding-a-building-type), [Furniture](FURNITURE.md), [Interactions](INTERACTIONS.md), [NPC authoring](NPCS.md) and [Behaviours](BEHAVIOURS.md) when modifying those systems. [Roadmap](ROADMAP.md) records completed and future milestones; do not treat historical limits as current defaults.
3. Inspect the actual branch, `git status` and latest commits before editing. Run `npm ci` if dependencies are absent, then `npm test`. For a requested change, add focused regression tests, run the full suite, commit and verify the GitHub push. Do not claim Colossus is updated until verified.

## Direction and boundaries

- Original browser-first low-poly town/island simulation, finite 1 km × 1 km; no Godot runtime, game engine, physics library or frontend framework. Procedurally authored geometry and modular building components, rather than downloaded meshes.
- Colossus hosts one Node.js process; ordinary LAN browsers render Three.js locally. Pinned dependencies: Three.js 0.180.0 and ws 8.23.3. Prefer vanilla ES modules and built-in APIs. Runtime is intentionally lightweight.
- Authoritative state belongs to the server. Generator and route jobs are pure serializable work on Node workers. Rendering, animation, culling, controls and local diagnostics belong to the browser. Do not use render visibility to stop an NPC's simulation or silently teleport a resident to fake routine completion.
- Preserve the user's iterative playtest-first approach. Prefer reuse of existing slots, action runner, modular plans, rig poses and workers over adding a subsystem for every new building or behavior. Add expensive features only when measurements justify them. Art Deco is a preferred style, not a requirement for every building.

## Running and testing

```sh
npm ci
npm test
npm start
```

Node 22 LTS is the documented deployment target; the latest full suite also passed on Node 24.24.0. Defaults: loopback `127.0.0.1:8090`; configurable private IPv4 `HOST` and `PORT`. Only trusted LAN; no accounts/authentication, public binding or exposure. The user's Colossus copy is normally pulled from GitHub and restarted in tmux. See README for commands; do not change host services, bindings or restart a running game without permission. A docs-only pull requires no restart.

The host opens Generate (initially no world), generates a new shared island, and starts in the gyrocopter above the map centre at 130 m. Later humans join on safe ground near the centre. Up to eight browser connections. Host transfer to longest-connected member if host leaves. Shared world stays in memory until server restart, with clock paused when empty. Server player/gyro physics fixed step 120 Hz, autonomous test traffic 20 Hz; NPC/pet updates default to 60 Hz, host-selectable live 60/120 Hz from B (persists across Generate, resets on server restart). Snapshots about 30 Hz. B reports measured rates separately, and resets the detailed profile window on a rate change. NPC movement and relative timers consume base ticks; elevators retain 120 Hz shared cabin/door timing, with NPC walking at the selected cadence. The grid stays at 10 Hz. The clock starts at 20:00, 50 real minutes of daylight and 10 of night per civil day.

**Post-command conversation and Colossus defaults validation:** 434/434 native Node tests passed (114.7 s). Released followers in the actual timed `waiting` phase may participate in the same nearby two-person conversations; following, stopping and returning actors remain excluded. The original wait continues during inference and dialogue, and its expiry or a new command cancels the pair before a return route begins. The partner's wait remains unchanged, even if the other expires first. The default URL is now `http://127.0.0.1:8082/v1/chat/completions` and the model alias is `Dolphin3.0-Llama3.1-8B-Q8_0`, matching the user's Colossus router listener and listed model ID (the previous `local` alias returned HTTP 400). Environment overrides and the disabled mode still work. The endpoint and model ID are confirmed by user-provided terminal output, not a live inference test from this workspace; actual deployment remains user-side.

**First local AI dialogue milestone validation:** 432/432 native Node tests passed (104.4 s). Nearby awake human pairs (combined friendliness ≥150, within 2.2 m and within 24 m of a player) temporarily suspend their controller, face each other or turn a seated head, and perform 2–4 validated alternating speech lines. The prompt includes occupation, activity, all thirteen traits, hunger and comfort, civil time and location. The original route, furniture reservation and timetable are preserved. Commands take priority; work/medical, exercise, vehicle/elevator and sleeping actors are excluded. One asynchronous request at a time, at least five seconds between starts, at most three pairs, seeded 60–120-second cooldown, 20-second HTTP timeout and 30-second error backoff. The service is optional (`AIWORLD_AI_URL=off`), configurable URL/model alias (initial defaults 8081 and `local`, superseded above) and optional server-only API key. At this initial milestone the actual Colossus port, model alias, inference speed, speech bubble appearance/B layout and hardware telemetry were unverified. A real loopback HTTP mock and generated park at 60 Hz verified facing, alternating speakers, controller pause, command interruption, disposal, errors/timeouts and cancellation. A separate local HTTP startup verified the new speech module is served. Browser binary unavailable. No live GPU or Colossus service was modified. B reports request/counter/latency/token metrics and best-effort read-only DRM busy/VRAM metrics (Intel default or `AIWORLD_GPU_CARD`); 'Not exposed' is expected if the driver does not provide compatible files. In-flight request time is not hardware utilization.

**User endurance baseline (2026-12-22, prior dialogue milestone):** 1,002 active residents after 8 h 51 min Node uptime; 557 MiB Node RSS, 412 MiB Chrome tab footprint, 61.9% lifetime process CPU, 23 GiB RAM available, no swap. Night snapshot: 247 FPS, 17.01/26.29 ms average/10-second peak main update, 120 physics/60 NPC Hz, 109,228 completed routes including 38,023 no-route outcomes, 0 rejected and 0 errors. 455.6 synchronous local planning attempts/s with only 0.092 ms/update. The substantial no-route rate and unexpectedly frequent local checks are future behavior investigations, not evidence of a saturated worker. No startup memory comparison is available.

**Pathfinding and park seating milestone validation:** 421/421 native Node tests passed (97.5 s). In a local Meadow benchmark of 20 outdoor home-to-park routes, the exact same route outputs took 3475 ms before and 1633 ms after reducing redundant A* collision checks; repeated exact requests hit the shared 2048-entry per-world outdoor route cache. Queue admission reserves four of the 64 slots for commands and admissions, optional leisure retries are staggered, and repeatedly blocked command routes back off to 16 s but retry when the nearby door opens or the actor/goal moves meaningfully. Unhoused residents now walk to and use available park benches before standing as a fallback; tests cover each of 12 seats as the sole vacancy and a full park. B reports per-kind worker search costs, queue pressure and cache statistics. There is still one route worker and NPC frequency remains 60 Hz by default. Browser appearance and live performance on Colossus remain untested; compare worker utilization, queue depth/rejections, search kinds and cache hits in a busy world after allowing the initial queue to settle.

**60/120 Hz NPC cadence milestone validation:** 414/414 native Node tests passed (122 s), including the original 120 Hz and new 60 Hz shared elevator journeys, host/revision validation, elapsed-step conservation during a live rate change, walking speed and odd countdowns, unchanged physics cadence and ten-Hz pedestrian-grid refresh, and independent B rate/population counters. The complete suite runs with the new 60 Hz default. Browser appearance and performance on Colossus remain untested; compare the same busy viewpoint at both rates with B after waiting for fresh sampling windows.

**Previous locator checkpoint validation:** 394/394 native Node tests passed on Node 24.24.0 (136 s), including the map/3D NPC locator and distant beacon (fixed pixel size, mode switching, live/remote position, clear and texture disposal), plus five profiling tests for disjoint timing categories, worker counter deltas, unchanged NPC snapshots, opt-in WebSocket reporting and B UI lifecycle. Existing command-worker detours from tight legal door-jamb and park-bench positions, near/far follow distances, no teleportation and prison access checks continue to pass. The B control IDs and UI logic were verified, but actual B layout, map/3D locator and beacon appearance and Colossus profiling are untested (Chromium binary unavailable). Previous Generate counter and Defaults-reset tests, the roster UI lifecycle, and Female11 head-only geometry regressions continue to pass. Actual Generate layout requires a visual playtest (browser binary unavailable). The generated 1,002-entry roster and revision checking were verified against the live local HTTP endpoint. Actual browser rendering was not verified (browser binary unavailable); the roster layout and 3D route display require user playtesting. Five new pet tests cover stable animal identity and lawn starts outside the human cap, real background park-to-park walks and returning naps with no teleportation, inactive-clock behavior, single/no-park fallbacks, grounded folded-leg poses and streamed client animation. All changed/new JavaScript files passed `node --check`. Previous full Generate Defaults test (Meadow, schema 74) housed and activated 1,000 people, employed both towers' 76 workers, and verified 45 female11 and 46 male11 models at 5,068 and 4,672 triangles. No actual browser or Colossus deployment was performed; pet nap appearance and full-city travel/FPS remain to be assessed in playtests. Revised Female11 costs 3,575 triangles including contact shadow; 2,543 are in the head/hair, and all additional cost over its 1,558-triangle fallback is head-only. Geometry was independently rendered from the actual meshes in Blender at portrait and full-body scales, but in-game appearance remains a user playtest. Meadow + Generate Defaults has 45 Female11 residents: Karen Carter (original blonde/cream/green palette, NPC 0005, City 1 · House 1 #2, active/unemployed), Tammy Phillips (day-shift nurse), and Tracy Phillips (office worker) are convenient examples. Existing office visual/crowded-stairwell and avatar playtests also remain user-side. The previous synthetic 1,000-moving-actor / 500 head-on-pair benchmark measured the movement loop at 0.405 ms/tick without pedestrian avoidance and 0.656 ms/tick with it; not a full server or Colossus FPS benchmark.

**New tower validation:** 397/397 full-suite tests passed on Node 24.24.0 (147 s). Focused tests cover all 84 workstations, balanced
three-model placement, reduced glazing, stairs walked up/down with doors
closed, all closed-door elevator transfers, shared human/NPC riders and
reversible multi-floor NPC queue trips. Live Colossus/browser appearance,
peak-hour crowd behavior and actual FPS have not been tested. A synthetic 16-entrant queue completed in 118.65 simulated seconds with at most six NPCs aboard; all 84 new employment assignments had valid routines in the Meadow 130-person fixture. Set Office
Buildings to three per city to request both new models plus the original.

**School and shelter milestone (400/400 tests passed, 161 s):** High School joins the Schools inventory in a
seeded balanced mix, with two teachers, one receptionist and ten student places.
The optional 24-bed Art Deco shelter activates otherwise unhoused residents,
with temporary exclusive sleep claims and worker-planned parks/wandering.
Residents with a bed assignment retain normal routines; no shelter keeps legacy
inactive-unhoused behavior. Shelter beds are excluded from housing counts; the
Generate summary shows their separate capacity. The shelter fixtures are
visual only apart from beds/seating. Unhoused workers can fill nearby vacancy
slots and reserve shared posts once vacant. No change to default building counts.
All 24 beds and all 13 High School job/student destinations pass path tests;
the actual worker walks an unhoused resident from outside into a reserved bed. A separate smoke simulation completed shelter sleep, wake/bed release, walking to a park, relaxing, and walking around town; an unhoused receptionist reached the correct High School counter and computer work pose.
Actual browser appearance, busy shelter traffic, and Colossus FPS need playtest.

**Elevator lobby and stairwell refinement (402/402 tests passed, 131 s):** Both enclosed office models
share the new rear-wall sconces and no longer have STAIRS lettering.
The logical elevator queue retains arrival order but each of its floors now
offers 24 authored waiting places; seeded restlessness drives occasional
slow walks to neighboring vacant places, with staggered pauses and facing
within about 25 degrees of the elevator when stationary. A boarding waiter
retraces the relevant short leg before entering. No new pathfinding jobs.
The focused tests verify wall fixtures and all lobby segments on every
floor, plus 16 concurrent waiters, distinct positions, facing, wandering,
arrival-order boarding, interlocked doors and correct floor exits. A separate
40-worker synthetic rush occupied all 24 waiting places and completed all floor
transfers in 243 simulation seconds; this is not an FPS benchmark.
In-game appearance and crowded-lobby FPS are not measured.

## Performance investigation (before simulation LOD)

B defaults to three screenshot-ready columns (server simulation, routes/network,
browser CPU/scene); the graphics settings tab preserves all toggles. The top row
contains FPS, independent GPU time, complete server-update average and actual
tick rate, active/streamed/visible residents. Closing B disables detailed
profiling unless another connected viewer has it open. Profile one in eight
rotating ticks, all complete server updates and local planning attempts, and all
visible diagnostic frames/snapshot messages. Controller/steering/walk timing
categories are exclusive; synchronous local planning and client NPC track/
occupancy timing are labelled subsets. Path-worker busy percentage measures
dispatch-to-reply wall time. Actual server ticks, routine rates, NPC population,
generation and graphics defaults are deliberately unchanged. Capture one busy
street and one quiet view at the same population and settings; compare client
CPU/GPU and server update duty/tick rate before introducing simulation LOD.
The user's first matched-population playtest had 831 active residents in
both screenshots: busy/quiet 52/303 FPS, 570/151 streamed, 185/12 visible,
651/241 calls, 3.52/2.36 million triangles, WebGL CPU submission 10.44/2.15
ms, GPU 6.61/1.67 ms, NPC track/inspector snapshot update 3.46/.50 ms,
server complete update 26.07/20.97 ms, worker busy 5.2/89.8%. The
different viewpoints cannot isolate buildings versus residents, but
pathfinding is not the primary direct client FPS bottleneck. The next
client-only pass replaces quadratic snapshot track membership with an ID
Set; samples safely offscreen tracks at staggered 10 Hz (visible, nearby,
selected and passengers full rate); adds an independent B interpolation
toggle and fresh/reused counter; and adds **Hide NPC models** in the B
header. Hiding keeps the simulator, networks, visual pose preparation,
roster and selected route running, while suppressing body/shadow/label
rendering and NPC picking. Re-test at fixed busy/quiet viewpoints with
the same graphics settings, models visible and hidden. No server tick,
pathfinding, steering, population, generation or protocol changes; do
not change simulation cadence until the next performance screenshots.
**Validation:** 405/405 full-suite tests passed (Node 24.24.0, 120 s).
The focused regressions cover linear membership, 10 Hz stagger/reuse,
near/frustum/selected/rider guards, camera-turn resumption, teleport and
stream re-entry, passenger hiding and B local-only toggle wiring.
A synthetic 570-track / 185-visible comparison at 60 Hz averaged 249 fresh
samples with offscreen LOD versus 570 without. It is not a live FPS
benchmark. Chromium's executable is unavailable; the in-game A/B,
visual transitions and actual Colossus performance need user testing.

The next user playtest (1,002 active, mostly asleep) gave 92/147 FPS with
models visible/hidden at the identical busy location, 605/314 calls,
3.043/2.772 million triangles and 7.77/4.06 ms WebGL submission. The quiet
view gave 426/449 FPS and identical triangle/call counts. The next pass
retains NPC/pet contact discs only within 15 m of the local player's feet
in 3D, preserves baked/held pose visibility and seated/lying/passenger
rules, and counts enabled discs in B. No changes to avatar body polygons,
player shadows, simulation, tick rate, networking or route worker.
The daylight shadow camera now explicitly refreshes its projection matrix
after setting its ±65 m bounds (Three.js also refreshes this on shadow map
allocation); in flight the existing 130 m patch now follows the terrain
beneath the aircraft instead of its altitude. Turning sun shadows back on requests a refresh; existing
High/Medium/Off settings are retained, and B shows active estimated shadow
memory or night/twilight, map view, off. The last screenshots were nighttime,
so absence of sun shadows there was expected even before the fix.
Ground centring may include more daylight casters during flight; benchmark
day and night separately. **Validation:** 409/409 automated tests passed
(Node 24.24.0, 128 s), including four new tests for 3D range and cached
pose transitions, static/dormant shadows, actual projection bounds and
ground anchor/daylight refresh. A separate Three.js shadow-frustum check
at aircraft Y=130 m and ground Y=18 m included the ground directly beneath
the player at all five sampled daylight angles with the new anchor,
versus only one of five with the old aircraft-altitude anchor. Browser
appearance and FPS remain untested (no working Chromium binary).

## Current world and content

- City count 0–20; common diameter 1–10 (96 m single street up to 90% of island diameter). Larger count limits max size. No village tiers, road:building ratio or reserved central spawn parcel. Older `villages`/`perVillage` names are internal compatibility keys, not old layout logic.
- Wonky controls the perimeter variation and curved road layout; cul-de-sacs 0–10 per city. Road-first placement fits actual rotated footprints, both sides of suitable curves/straights. Final road cleanup protects occupied frontage and connected routes, removes vacant excursions, reconnects accidental ends where feasible and rounds eligible exposed bends. Dispersion discourages adjacent copies of the same nonresidential design, not different designs. No special geometry preference for cul-de-sac facilities.
- Up to three independently placed inland lakes, including inside the intended city envelope. Wet links/bank conflicts are removed; lots are fitted to the largest connected dry road network. No rivers, outlets or bridges. Actual counts and shape depend on dry terrain and space; do not promise that every request fits.
- Eight small houses (2 sleep places each), six medium houses (3 each), six small apartment designs (at least 8 each), each private apartment a distinct home. Residential beds are actual interaction slots, not abstract headcount. Lightly furnished newer houses, private/common curtains, benches and private light switches. Generated furniture shares geometry/collision/metadata.
- Restaurants: Burger World, Pub, Taco Town, Fry Stop, Maple Room, The Lantern and 24/7 corner store. Restaurants and Small Apartments have independent category limits of 50 urban and 50 rural. Recreation mixes Pocket Park and Deco Fitness; medium park removed. Schools, hospitals, police, furniture store, prison, St. Michael’s Church (own 0–50 category). See README employment table for exact roles/capacity. Church has 30 independent oak pew seats, ten parking bays with one-metre urban sidewalk gap, stained glass and five staff.
- Generator UI preset and lower-level API fallback are deliberately different. Change `generateDefaults` in `client/generation.js` only when updating the user's startup/Defaults preset; retain legacy fixture/API defaults in `client/settings.js`.

### Current Generate preset

The desktop Generate dialog uses a three-column responsive layout for terrain, settlement and building controls. The sticky top header shows large live requested capacity counters (residents, residential bed places, surplus/shortfall, jobs including shifts, student places, and urban/rural buildings); requested estimates remain distinct from the current island’s actual results. The footer stays accessible while scrolling. Defaults resets the city-size ceiling before applying its preset. World generation logic is unchanged.

| Group | Values |
| --- | --- |
| Island/terrain | radius 435 m, coast 100%, hills 15%, peak 35 m, roughness 10%, spacing 2 m, 1 lake (max size 1) |
| Scenery | trees 60%, live tree subtypes 100%, dead trees 0%, rocks 35%, ground cover 100% |
| City | 1, diameter 10, density 53%, randomness 71%, Wonky 65%, cul-de-sacs 0 |
| Population | 1,000 humans, 0 parked cars, 139 moving test cars |
| Housing (urban/rural) | small 320/20, medium 32/8, apartments 15/0 |
| Facilities (urban/rural) | restaurants 8/0, schools 8/0 (mixed School/High School), homeless shelters 7/0, hospitals 4/0, fire stations 3/0, police 3/0, furniture store 1/0, churches 8/3, office buildings 12/0, prison 1/1, recreation 14/0, bus stops 21/0 |

Restaurants, schools, shelters, hospitals, fire stations, police, furniture store, churches, prisons and office buildings have Per city enabled; housing, recreation and bus stops do not. Requested totals: 457 urban + 32 rural buildings, 950 estimated bed places, 662–776 jobs and 80 student places. Actual fitted counts and appointments can be smaller. `fixtures/generation-presets.js` freezes older regression fixtures separately.

Office Building 1 adds a 14.4 × 12 m seven-storey tower, eight marked side parking bays, six Cubicle workstations on each office floor, one Receptionist and one Security guard (38 jobs total). The Office Buildings category is dispersed with 0–20 Urban/Rural counts and Per city. Reuses the existing computer, workstation reservations, authored stair flights, occupancy lighting and job routine; modular commercial glass/steel panels and cubicles are reusable. The original tower has no lift. Office Building 2 (Art Deco) and 3 (charcoal/steel) use nine storeys including a lobby, 40 cubicles, reception and security (42 jobs per tower), the same side parking and much less glazing. The same category cycles through all three by seed. Left-click calls the opaque-door virtual car; 1–9 selects a destination inside. NPC route edges wait for shared boarding, atomic closed-door transfer, and real exit; stair movement is independent. No physical lift, toilets or new driving/parking behavior. See [Office Buildings](BUILDINGS.md#office-buildings--office-building-1).

## Living residents

- 0–1,000 humans plus Dog1/Cat1, generated names, stable individual IDs, 22 reusable humanoid templates (11 per gender), seeded shuffled template cycles and colour variants. Assigned real beds and job slots; mixed-sex sharing only in double beds. No patient job. Up to 1,000 **total** active human residents including all shifts; unreachable housed residents may remain dormant sleepers. When a shelter fits, unhoused residents become active, otherwise remain inactive roster entries. Shelter beds never count as permanent housing. Job assignments prioritize constrained Doctor (male) and Nurse (female) slots before other jobs, then Student places. No employment/inactive cap exception.
- Dog1/Cat1: same stable animal records, separate `Island.petActors`, `world.petActive` IDs and shared NPC snapshot/streaming/delta pipeline. Spawn napping on different park lawns where possible, then walk between nearby reachable Pocket Parks. Seeded dog naps 25–60 running seconds and cat naps 40–90 (initial 5–20); independent speeds near 1.55/1.05 m/s. Single-park strolls and unreachable-park retries; without parks the original static dry-ground spawns remain. Shared route worker, collision-checked walking and vehicle avoidance/refuges, no human needs/jobs/beds/commands; no ownership/pairing yet. New code in `npc-pets.js` and `pet-routes.js`.
- Permanent seeded speed 85.0–105.0% of 1.8 m/s in 0.1-point increments; repeated percentages possible. Soft local pedestrian avoidance uses a 2 m spatial hash refreshed at 10 Hz and a collision-checked lateral offset up to 0.65 m. Prefer a 1 m gap, slow below 0.5 m; exact waypoint/door/stair and work takeover arrivals preserved. No route replanning or solid NPC collisions. The nearby query is reused for chattiness-gated conversations. Fifteen personality traits in `record.traits`: cleanliness, sociability, friendliness, curiosity, athleticism, industriousness, punctuality, privacy, restlessness, techAffinity, adventurousness, frugality, religious, chattiness (10–90), laziness. Independent per-activity interests. `personalityProfile(record)` returns a detached normalized profile suitable for a future AI controller.
- Server owns schedules, hunger/comfort (0 satisfied → 100 deprived), home/work occupancy and temporary statuses. Scheduled sleep, work, staggered mid-shift lunch (on-site fallback if coverage/route insufficient), voluntary walks, free-time visits and household tasks. Staff roles/shift ranges in shared `client/workplace-shifts.js`. Ordinary dining staff span lunch/dinner; hospital, prison, police and 24/7 have day/night teams. Closing/light control is occupancy-driven for ordinary dining venues, pub, school and furniture store. At shared shift posts, the incoming resident waits facing the incumbent from a seeded nearby standing position, then reserves and walks into the post after it is physically clear. At prison doors, only NPCs employed at that specific prison can open the gate or doors; off-duty guards and human players retain access. Open doors can still be traversed.
- Leisure is shared, not a pub demo. Pubs, five dining restaurants, Pocket Park, gym and church are eligible during free time; parks/dining/pub also lunch destinations. 24/7 is retail, not yet a shopping/meal destination. Choose among nearest three of selected type, with familiarity weighting for leisure. No advance seat availability check. Random reachable seat on arrival, bounded wait/redirect if full or closed, then a safe return. Church relaxes comfort; gym has separate workout equipment and poses.
- Temporary override system supports hospital admissions without changing resident identity or occupation. Existing eligible residents wait on one of 15 lobby seats for 1–12 civil hours, then wait for a real free ward bed (six per hospital). Transfer route is worker planned and reservations authoritative; inpatient stays 6 h–7 days, followed by return home and cooldown. Explicit shift teams excluded until long-absence relief exists. Nurses visit carts regardless of occupancy; doctors check occupied beds or the cart if empty. No medical diagnosis or treatment simulation.
- Idle inspection uses safe local routes and cooldown of at least a civil hour. Curtains closed at 95% opacity, seeded home/unit/building colours, shared common areas open initially; privacy trait governs resident preference. Fridge 2–3 civil min, window look 4–6, sweep 8–12, straighten 3–5. Watch/phone/stretch idle gestures, friendliness-scaled waves with recipient 12-hour cooldown, staff cleaning, service, shelf and computer poses. Chores/restocking are largely cosmetic; no inventory, payments or object displacement. Last home occupant out/first in updates private lights; porch light follows actual master transitions with 80% chance.
- Click a resident body/name tag within 35 m to inspect static traits and live needs/activity, X to close. Building resident labels removed. N roster context actions: Show path, Follow, Show stats; M map (cyan selected path, next waypoint).

### Resident commands

Right-click a visible active human within 5 m (including from a gyro) to
follow or stop following; an aboard passenger can also be selected by
right-clicking empty cockpit space. Left-click inspection remains unchanged.
Right-button press opens commands directly rather than relying on the native
context-menu event. Selection filters for eligible residents in player range
before ray picking; a missed command target closes stale inspection and shows
feedback. Closed curtains write depth in a separate shared geometry pass
before glazing and NPC name tags, so foreground text is not obscured by curtains.
Orders supersede routine work/sleep/temporary overrides, release real
reservations and cancel pending leisure routes. Follow maintains a seeded
1.5–3.5 m gap; a landed gyro can carry one actual NPC passenger. A stop
in flight waits for landing and a safe exit. After a seeded 30–90 running
seconds, the NPC walks home before reassessing its current schedule
(including a still-due interrupted shift). No teleport on route failure:
retry and report blocked state. General arbitrary indoor and cross-floor
apartment navigation is not guaranteed. Dormant residents remain read-only.

## Code map and extension contracts

| Area | Where to look |
| --- | --- |
| World geometry, generation | `world.js`, `geography.js`, `lots.js`, `villages.js`, `city-layout.js`, `road-cleanup.js`, `grading.js`, `dirt-paths.js`, `ground-spawn.js` |
| Settings, estimates, preset | `client/settings.js`, `client/job-capacity.js`, `client/generation.js`, `fixtures/generation-presets.js` |
| Server and transport | `server.js`, `session.js`, `network.js`, `server-timing.js`, `vehicles.js`, `client/shared.js` |
| Modular content | `client/assets/buildings/`, especially shared spec files, `low-rise-designs.js`, `low-rise-sites.js`, `residential-beds.js`, `furniture.js`, `interaction-kit.js`, `job-stations.js` |
| Resident identity and assignment | `npc-roster.js`, `npc-names.js`, `population.js`, `resident-homes.js`, `addresses.js`, `npc-personality.js`, `npc-mobility.js`, `npc-schedule.js`, `client/workplace-shifts.js` |
| Behavior/execution | `npc-activities.js` (data), `npc-controller.js` (selector/sequencer), `npc-actions.js` (mechanics), `session.js` (validation and exclusive claims) |
| Optional activity and needs | `npc-leisure.js`, `npc-lunch.js`, `npc-seats.js`, `npc-needs.js`, `npc-inspection.js`, `npc-home-tasks.js`, `npc-idle-gestures.js`, `lighting-occupancy.js` |
| Temporary routines | `npc-overrides.js`, `npc-admissions.js`, `npc-unhoused.js` (temporary shelter sleep, outdoor walks, shared leisure venues and vacant jobs) |
| Detailed B profiling | `server-profile.js`, `network.js`, `session.js`, `npc-actions.js`, `pathfinding.js`, `client/performance.js`, `client/main.js`, `client/render.js`, `client/shared.js` |
| Follow commands | `npc-commands.js`, `client/npc-command-menu.js`, `vehicles.js`, commandTrip in `route-jobs.js`, movement-matched short detours in `navigation.js` |
| Pet routines and park routes | `npc-pets.js`, `pet-routes.js`, `client/assets/animals/rig.js` |
| Local pedestrian encounters | `npc-nearby.js`, `npc-avoidance.js`, shared `walkPoint` in `npc-actions.js` |
| Route and island jobs | `navigation.js`, `route-smoothing.js`, `inspection-routes.js`, `route-jobs.js`, `pathfinding.js`, `pathfinding-worker.js`, `island-generation.js` |
| Client pose/UI | `client/npcs.js`, `client/avatar.js`, `client/assets/people/rig.js`, `client/assets/people/batch.js`, `client/assets/animals/rig.js`, `client/npc-inspector.js`, `client/building-tags.js` |
| Rendering/visibility | `client/render.js`, `client/assets/buildings/render.js`, `client/night-lighting.js`, `client/light-occlusion.js`, `client/npc-animation-lod.js`, `client/npc-name-tags.js`, `client/npc-visibility.js` |
| Diagnostics | `client/performance.js`, `client/graphics.js`, `client/gpu-timer.js`, `client/index.html` |

Use metres, Y up, stable semantic IDs and collision consistent with rendered triangles. Author a new building through the registration checklist, including world arrays, footprints, doors, interaction approaches, jobs/beds and route tests. Use a new data entry instead of a new controller when possible. Optional behavior uses `traitValue`, `traitRange`, `activityWeight`; mandatory work/sleep/override routines retain precedence. Route requests are serializable and bounded; the main thread alone chooses/reserves/executes against current state. Pose changes belong to the existing rig and must remain compatible with batching, interpolation, animation LOD and snapshot deltas.

## Domestic furniture

`furniture-layout.js` validates generated alternate placements per canonical
building design; `furniture-moves.js` runs one worker-planned chore within
ordinary free time. Bins, TVs, optional chairs and coffee tables participate
where room layout permits; beds, fixed fixtures and common-space seats remain fixed.
Routes reserve both slots, interactions and bin positions refresh on commits,
and cancelled moves restore their source. Client furniture events update
instanced transforms and the shared rig; only active carries animate. B shows
eligible/active and completed/returned counts. No LLM or watchdog.

## Performance and known limits

Colossus already handles generation + navigation on one worker per island: initial routes and JSON prepared off the main thread, atomic installation, reuse worker for runtime routes. A second worker prepares a replacement while live play continues. Runtime queue accepts up to 64 jobs, one running; no blocking A* fallback for worker errors. Same-city long routes have a bounded coarser-grid fallback; no-path results are normal failures, not proof of a disconnected graph. Never weaken collision validation just to reduce reported failures.

B **Performance** opens the diagnostic dashboard with baseline comparison; G **Graphics & settings** independently opens the existing controls. Default ON: NPC mesh batching, NPC detailed avatars (higher-detail male/female pair only), visibility culling, proximity streaming (120 m walk/180 m flight +20 m hysteresis), NPC field deltas, animation LOD (full rate within 15 m, then 30/15/8 Hz), NPC name-tag culling (15 m, gaze to 30 m). Default OFF: uncapped render FPS, spatial building batching, building component batching, interior/floor visibility, building geometry LOD, NPC geometry LOD, terrain geometry LOD, scenery LOD, terrain culling, selected NPC route overlay, static transform cache, NPC visibility cache, distant NPC interpolation, skip unchanged GPU buffers, static subtree traversal, opaque material sort cache, sleeping NPC cache, mixed building geometry batching (phase 2). **N** opens the surname-sorted full resident roster; click a name for Show path, Follow or Show stats; M toggles the map manually. The fixed-pixel high-contrast pulsing pink target is visible in both cameras, sits above the head in 3D, and adds a 32 m vertical beacon when the selected resident is over 25 m from the player in 3D. The small pink diamond remains at the resident for precision. /npc-monitor supplies live activities, one selected path and one selected detailed record independent of proximity streaming. Spatial/interior batching saves triangles but may add draws or CPU cost; keep independent options for different hardware. No optimization skips authoritative NPC behavior.

Compare same scene, sim time and camera before changing defaults. Uncapped FPS is render submissions, not visible refresh. Server step/update/gap peaks are separate from GPU/CPU render metrics, and route-worker peaks are off-main-thread. Target network interval ~33 ms; no-path counts can rise without an exception. Geometry/texture estimates do not measure full GPU memory. User observed large reductions in network traffic from deltas and improvement from animation LOD/worker navigation; no universal FPS guarantee.

Potential follow-ups only if requested: inspect pathological long cul-de-sac journeys and remaining empty road loops using deterministic seeds; diagnose no-path reasons, avoid broad graph rewrites without a regression fixture; visual checks for staircase/window/floor/interaction geometry in newly authored models (prior z-fighting fixes used non-overlapping geometry/depth treatment). Full crowd simulation, social conversations between passing NPCs, long-term housing transitions, shopping/inventory/economy, relief staffing, prison sentences, chat, persistence and robust arbitrary-goal pathfinding are not implemented.

## Big Boss — future, not implemented

The intended first autonomous local-LLM character is one resident with normal needs/sleep/routines, initially believing they belong in the world. Later they may discover its simulated nature and be able to direct scripted residents. Keep everyone else on inexpensive deterministic logic; no LLM call per NPC or simulation tick. A hybrid design is preferred: the model chooses goals/intentions and observes compact world state, the existing game engine validates actions, reserves real resources, computes routes and animates joints.

Use a configurable asynchronous local llama.cpp endpoint, bounded decision intervals/queue, timeout/fallback to scripted behavior and a detached read-only world/personality view. Do not grant arbitrary JavaScript, OS commands, database access or direct authoritative mutations from model output. Reuse activities, temporary overrides and route worker jobs through validated commands. Durable memories/identity, economy, chat and persistence can be added when explicitly requested. No chosen model, LLM tool protocol or inference integration is committed yet. Reuse the existing `issueNpcCommand` entry point for the initial Follow/Stop commands rather than inventing a second interface.

Keep this handoff concise and current: edit the corresponding sections rather than appending another obsolete checkpoint. Git history preserves earlier decisions and diffs.
