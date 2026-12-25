# AIworld architecture

## Decisions

| Topic | Direction |
| --- | --- |
| Target | Browser-first, desktop keyboard and mouse initially |
| Visual style | Low-poly, coherent palette |
| Terrain | Procedural heightmap, not voxels |
| Extent | Finite 1,000 × 1,000 metres |
| Geography | Mixed natural, rural and modern urban environments |
| Renderer | Three.js with WebGL 2 |
| Client | Vanilla JavaScript (ES modules), HTML and CSS |
| Server | Node.js, hosted on Colossus |
| Multiplayer | Server-authoritative, WebSocket transport |
| Persistence | SQLite, introduced when needed |
| Local AI | Existing llama.cpp service, asynchronous HTTP/JSON |
| Deployment | Native Node service eventually managed by systemd, Nginx if useful |
| Network scope | LAN only initially; no public exposure |

The implemented stack is Node.js (22 LTS tested), Three.js 0.180.0 and ws 8.23.3. Persistence, private player-to-player chat and independent AI agents are still design directions. Optional short two-resident dialogue and direct player-to-resident chat use asynchronous local inference. Do not add a UI framework, physics engine, ORM, ECS, database, bundled asset collections, or AI orchestration framework merely for future-proofing.

## Boundaries

```
Browser (Three.js, UI, input, local visual interpolation)
        | HTTP and WebSocket
Colossus: Node.js server
        | authoritative simulation and world data
        +-- Island generation / pathfinding worker (one per active island)
        +-- Replacement island worker (only while Generate is running)
        +-- SQLite (later: persistence)
        +-- Local llama.cpp API (optional NPC dialogue; later character intelligence)
```

The server owns the live world, connection-scoped player identities and positions, NPCs, time, shared objects and changes. Durable identities and saves are not yet implemented. Clients load the game from the server and render their own viewpoints. Do not run graphics on Colossus or stream rendered video.

Use plain modules with no dependency on Three.js in the world-generation and simulation layers. Model world data as serializable values, using a consistent coordinate convention: Y up, X/Z horizontal, one unit = one metre. Bounds initially -500 to +500 m for X and Z. The prototype defaults to 2 m height samples (501 × 501), with 1 m (1001 × 1001) and 4 m (251 × 251) options. The entire grid loads at once.

## Manual city blueprints

The optional Design island workflow leaves procedural Generate intact. The
client editor (`client/city-editor.js`) is a north-up canvas plan, with an
in-memory undo/redo history and explicit local JSON file export/import. The
version-1 blueprint stores uniquely identified road primitives (straight,
quadratic curve or turnaround), exact model placements and individual lamps.
`client/city-blueprint.js` is shared by the editor and generation worker:
it compiles realistic road strips, splits connected intersections, checks
full lot footprints and access routes, validates lamp positions and calculates
capacity. After splitting manual intersections, connected degree-two bends
share matching end-cap miters without moving centre lines, regardless of
drawing direction. Acute angles or short links whose miters would invert
the road use bounded convex bevel wedges; a multiarm junction with an
outside sector over 180° receives the same fill. The optional village `roadJoins` record stores those asphalt and outer sidewalk polygons.
Both the editor and the existing single indexed road mesh use the compiled
geometry; mesh clipping removes overlaps with pavement and sidewalks.
Placement, driveway support and prepared-area checks include the finished
road footprints. Both manual and procedural generation also add small
inside-corner chamfers via `client/road-corners.js` on 45–135° sectors
between adjacent road arms. Trace through nearly straight short chords to
check that there is sufficient continuous frontage; try cuts of 2.5, 1.75
or 1 m. Shrink or omit the patch if it conflicts with a building, access
path, authored lamp, lake clearance or the prepared pad. Never chamfer
turnaround rings or gentle chords. The widened asphalt, shifted sidewalk
and replacement edge paint share the existing batched mesh. Procedural
terrain grading and scenery/lamp clearance include the new polygons.
Crosswalk placement tests the actual curb and pedestrian navigation
indexes the patches. No road-centre changes or extra runtime controller. The editor identifies actual road ends and junctions (not curve tessellation
vertices), with a zoom-aware screen-space magnet before grid rounding.
A separate opt-out preserves free placement. The toolbar selects the
editor context (Select, Roads, Buildings, Streetlights); the left pane
shows the matching cards and placement settings. Road cards use the
same road primitives in a static 2D miniature. Building categories are
presentation-only native disclosure groups with session-local open state;
search expands matching groups without changing their ordinary state.
Right-button pointer capture distinguishes a stationary click (cancel
pending draw/move/duplicate, or leave an idle placement tool) from a drag
(pan; preserve the pending operation). No changes to blueprint/model
classification or placement constraints. Static catalogue pictures
use authored mesh geometry, a small CPU orthographic depth-buffer raster
and cached 2D canvases. Only visible catalogue cards generate images;
no additional WebGL context, world-renderer modifications or GPU texture
updates are required. The editor previews static geometry and does not change the active
world or run another WebGL renderer.

`manual-city.js` fits a requested 100–600 m square to dry inland terrain with
a margin, using the same grade/blend routine as the generator. A dedicated
preview worker uses the same seeded terrain stage as final generation.
`design-http.js` exposes same-origin POST preview/start requests for the
current host's browser identity and revision, with a 1 MiB body limit and
bounded object/segment counts, separate from the existing small gameplay
WebSocket. The generation worker independently revalidates the design and
atomically installs the result via the normal island replacement pipeline.
The previous island survives preview or generation failure.

Manual placements compile to the existing roads, villages, lots, paths and
streetlamp arrays; chosen urban models are never randomly substituted or
pruned. The entire development pad is reserved from procedural rural
placement and scenery. Existing rural generation, population assignment,
navigation, collisions, lighting and rendering are reused. The optional
manual argument is only used for Design island. No schema change is needed
for the existing runtime geometry. Blueprint saves are not game-state saves;
there is no live editing, terrain paint or automatic street population.

## Virtual elevators

The enclosed office designs share a static cabin at each landing. The server
alone owns each car's floor, pending calls, passenger requests and travel
state in `elevators.js`; the ordinary door API cannot open its opaque sliding
landing doors. While every landing is closed, an arrival atomically updates
the supported Y position of every occupant, then opens only the destination
door. Client interpolation resets on a floor-sized Y discontinuity rather
than displaying movement through the building. Players call with left-click and
select with digit keys; the server validates proximity, cabin/floor and
destination bounds. NPC work routes carry matching elevator IDs on the two
non-adjacent-floor landing waypoints. The walk action hands that edge to the
car, preserving the same route and reverse traversal for return trips.
Car-owned NPC motion includes collision-checked boarding, exit and short
local waiting walks. The shared office floor plan authors 24 clear waiting
positions and a two-corner connection to the landing. Independent seeded
restlessness choices govern occasional movement between free positions and
idle facing; the original arrival-order queue and car capacity are unchanged.
No per-waiter graph search. Active rides cannot be interrupted midway. No physical car, shaft motion, elevator polling in the
route worker or change to the NPC simulation timestep. Authored stair routes
remain independently usable.

## World generation and consistency

The Generate dialog uses three desktop columns and a sticky live capacity summary.
The first Generate dialog and its Defaults button share the explicit UI
preset in `client/generation.js`: one size-10 city, one lake, 1,000 humans, 1,048 requested
bed places and the user's selected buildings and terrain. Old API configs
continue to validate with the existing `client/settings.js` fallback
values; an existing island's configuration is not overwritten by opening
the dialog.


- Generate deterministic height samples, biome/environment suitability, water, spawn and scenery placement from seed, settings and generator version.
- The server publishes the world definition. Clients either receive canonical generated data or reconstruct from an identical versioned generator and verify consistency before entering. Start with server-generated terrain and prop data; avoid unnecessary duplicated simulation.
- Keep terrain height queries consistent with the actual mesh triangles.
- Keep data generation independent of rendering, networking, and player state.
- Select settlement sites, plan roads, reserve lots and grade building pads before final detail scattering. The shared settings define building categories. The seeded server generator resolves each lot to a design and publishes the resulting model-specific lists. City count and city size replace the old village tiers. Size targets the diameter of a broad, rounded district from 96 m to 90% of island diameter; city count caps size, and terrain fitting tries mildly oval or smaller footprints rather than narrow strips. The serialized `villages` array and building district IDs are retained as internal protocol names. For every city, `city-layout.js` creates the connected road network before assigning buildings: circular-envelope block rows with seeded perimeter variation, selected merged blocks, eased curves and circular quarter-arc turns. Optional dead ends retain one access street and a 24-chord circular turnaround with a central island; the graph remains connected. At zero shape it uses orthogonal roads, and the smallest size uses a single open-ended street. A spatial index and convex footprint tests reject sites that overlap roads, sidewalks, previously reserved buildings or access corridors. Both verges of all road segments are candidates. The allocator merges the driveway-end contact intervals of connected, similarly aligned sidewalk strips, retaining all supporting chords during road pruning. Subsequent model groups prefer nearby frontage on the same verge before returning to the seeded city-wide scan. Block pitch can grow up to 12% for deep civic sites; incomplete placement triggers a comparison with the ordinary pitch. Once terrain fit and lot placement are final, `road-cleanup.js` collapses road chords into junction-to-junction links, protects occupied frontages and requested turnarounds, and connects the protected components using shortest additional links. Unserved branches and vacant block cycles are removed, then any new degree-one endpoint is linked back through omitted original roads: adjacent/nearby pairs first, otherwise the nearest existing road. If no second connection is available, the shortest original closed excursion provides a turnaround rather than restoring the whole vacant grid. A final reverse-delete pass tries entire connected vacant road groups as well as individual links, removing unused excursions and empty tails together. Rather than protecting arbitrary junction-to-junction detours, it limits shortest-path distance inflation between actual frontage-link endpoints and requested turnaround endpoints against a fixed pre-cleanup reference (20%, at least 30 m and at most 60 m). Cached shortest-path trees allow the audit to skip unaffected sources. It protects occupied frontages, turnarounds, connected routes and useful shortcuts. This keeps larger city networks free of accidental dead ends without restoring the entire vacant grid. Requested turnarounds and the original single-street town remain. Where removal changes a junction into a bend, the two road pieces receive matching shared miters; very short leads retain another original connection if a miter would invert the strip. Those initial repairs do not move centre lines or occupied lot anchors. For nonzero city shape a final tangent-matched rounded-bend pass replaces eligible sharp two-way corners, preserving entrance/driveway anchors and rejecting overlaps or unsafe miters. It rejoins curved pieces into contiguous street IDs. Street IDs are split at cuts; junction metadata and road-cleanup counts describe the retained network. The original district reservation is kept, so removed roads leave open green space rather than changing the building positions or planned city size. The city interior is graded in convex cells, together with actual road and lot footprints. Organic terrain fitting uses conservative grid-aligned row intervals around those footprints, rather than reserving the whole bounding rectangle. Non-overlapping fit masks keep independently levelled city cores separate; a smaller serialized footprint also excludes natural scenery only where needed. Rendering, navigation and streetlights use the same serialized road pieces; logical street IDs preserve light and paint spacing across curves.
- Spawn after all terrain, buildings, cars and scenery have been placed. `ground-spawn.js` searches from the centre outwards for dry, traversable, unoccupied ground. The first member of an island is placed in the gyrocopter at X=0, Z=0, Y=130 (raised for collision clearance); other members use the nearest safe ground, never the host’s airborne transform. There is no fixed spawn exclusion zone. Rural prisons are placed after cities.
- Use stable IDs for locations, objects and characters. Never use transient array order or local mesh IDs as durable identity.
- In a shared game, regeneration is a privileged server operation, not a client key that resets the world for everyone.
- Since v72, the host's Generate request starts one replacement worker.
  `prepareIsland` in `island-generation.js` computes the terrain, settlements,
  population, residence/job assignment, initial commute and meal routes,
  and serializes the next revision's downloadable JSON. No live state is
  mutated. While the worker runs, snapshots, interactions, clock and runtime
  pathfinding continue on the old island. The first island has no live state
  until it is ready. Progress and errors are included in snapshots.
- The main thread stages actors, reservations, fleet and current membership,
  then installs the prepared world, JSON and revision together, retires the
  old route queue and adopts the prepared worker for live pathfinding.
  New joins and host handoffs during generation are respected. Duplicate
  requests are ignored until completion; errors leave the old island intact.
  Closing the session cancels pending generation. The single worker runs
  initial route planning sequentially; no parallel planner pool is used.

## Rendering and controls

Use Three.js WebGLRenderer, native ES modules, locally served dependencies, mesh batching/instancing for scenery, simple materials, and a limited number of shadow-casting lights. Use pointer lock, WASD, sprint, jump, an overhead camera and a compact debug HUD. Handle release and recapture gracefully. Native HTML/CSS UI for chat and settings.

`client/day-cycle.js` derives the visible sun and moon directions and horizon fades from the shared clock. The lighting rig in `client/night-lighting.js` uses that state for the atmosphere, directional light, fog and water highlights. `client/assets/atmosphere.js` draws the sky at far depth and instances 49 low-poly clouds. Their seeded positions drift with clock time above the 250 m flight ceiling. The overhead camera hides both meshes. The sky and clouds are derived on the client without adding objects to the world payload. Only street fixtures use an additional 35–80 m camera-distance smoothstep fade for surface illumination. The existing light-list texture fourth channel tags the street kind, allowing a distance-squared early skip before cone and architectural-blocker calculations. Non-street lighting and the shared lamp clock are unchanged. A single static depth-tested Points batch places a warm white/yellow six-pixel light point above each actual streetlight housing, fully faded in by 25 m independent of the surface cutoff, with no fog or distance-size attenuation and with normal camera clipping and world-depth occlusion. The night clock controls intensity; no new real lights, textures, shadow passes or network data.

[Spatial building batching](../client/assets/buildings/spatial.js) is a
client-only alternative to island-wide design batches. It lazily partitions
expensive instanced meshes into fixed 128 m X/Z cells (by instance origin),
sharing vertex/index attributes and the existing materials. Where present,
instance-scoped light/circuit attributes are sliced into each local geometry.
The original meshes hold authoritative transforms and circuit values; only
changed local attributes are uploaded, and only changed transforms invalidate
a chunk's bounds. Original meshes and local ones are never visible together.
Small batches (under 8,192 triangles) and single-cell batches stay global.
Every 100 ms the client estimates camera-frustum triangle savings versus extra
submissions, using 8,192 saved triangles per added draw as an initial heuristic.
It selects the global representation in broad views, but never hides individual
instances based on a previous camera test. Native Three.js camera and shadow
frusta cull the active mesh bounds, so objects outside the eye view can still
cast shadows. Both representations are cached for independent B A/B tests.
World lamps, collision, IDs, simulation, and networking are unchanged.
Since v66 this experiment defaults off (still independently toggleable).

[Building interior / floor visibility](../client/assets/buildings/interior-visibility.js)
(v73, off by default) is independent of spatial batching and NPC culling.
The island-generation worker publishes deterministic part-index partitions
per occupied building design in the static world data; clients can also
derive them for older maps. Interior parts use floor/quadrant groups and
generated beds use individual bounds. The original opaque shell stays
available, with the alternate representation sharing vertex attributes
and materials through indexed subsets. Visible instances are compacted
with their original per-instance circuit values. The camera-dependent
proof reuses the opaque architecture index: all eight corners of the
complete transformed group box must be occluded by one convex solid, or
the whole group must be outside the camera frustum. Never approximate
a window, door opening or stair void as a solid floor or wall. Door
changes and view changes immediately revalidate previously hidden groups;
at most 96 new opaque proofs are sought per frame. The client uses a
1,024-triangle-per-extra-draw heuristic to retain the unsplit source when
the split is unlikely to help. Spatial batching is suppressed only for
sources replaced by the alternative batches and restored when not using
them. Shadow refreshes use the original full casters in an isolated depth-map refresh pass, while the visible eye representation remains unchanged. Overhead views still use full geometry.
NPC render visibility, authoritative simulation, collisions, interaction
points, and lighting metadata remain independent. No extra runtime server
worker or inference work is required.

### Avoiding unchanged render work

Four independent session-local, default-off graphics experiments operate on the client only. `static-matrices.js` registers immutable terrain/road/scenery/building roots, caches already evaluated local/world matrices and suspends their automatic updates; child add/remove events handle lazy variants and toggling off restores original flags. Mutable scene nodes, lights and instance data are not frozen. This avoids matrix math but not scene traversal.

`npc-visibility.js` optionally retains exact body and label classifications, and amortizes conservative frustum/opaque-blocker tests for moving hidden bodies with an expanded 0.35 m bounds guard. A guard must have its own complete occlusion/frustum proof, contain the current body, and match the exact camera/door revision. Changed label bounds and uncertain geometry get fresh tests. The existing visibility culling switch remains independent. B exposes query, exact-hit, guard-hit and proof counts.

`npc-distant-interpolation.js` filters safely distant ordinary residents (both camera and player beyond 80 m, previous/current/held positions included) and `shared.js` staggers costly gait-velocity samples at 15 Hz. The normal root interpolation and continuous stride phase still update every visible frame; explicit action poses, selection, passengers, near actors and vertical transitions are excluded. Offscreen interpolation and limb animation LOD retain their independent paths. B reports fresh distant gait evaluations and previews, not a reduced server/snapshot rate.

`gpu-buffer-writes.js` compares Float32-exact writes to shared NPC LOD instance matrices/colors and building door matrices so unchanged buffers need not increment Three.js attribute versions. Bounds/count changes and changed buffers still propagate through spatial/component/LOD variants, and lighting updates bypass the optimization. Counters accumulate since toggling; avoided bytes are an estimate from skipped version marks, not a measurement of actual transfer. B also reports frozen transforms and roots. No change to geometry, light sources, materials, collision, simulation, or networking. The distant gait option approximates far-away gait velocity between samples, not root transforms.

### Additional traversal, ordering, and sleeping caches

The independent **Static subtree traversal** option extends the immutable matrix cache: registered root `updateMatrixWorld` recursion is bypassed while the ancestor transform stays unchanged, and restored if a parent changes. Explicit `updateWorldMatrix` calls, new-child evaluation and removal/thaw still work. The switch implicitly enables static matrix caching even if the earlier option is off. It does not bypass camera/shadow projection traversal, visibility, material updates or scene synchronization.

**Opaque material sort cache** wraps only the stock main-scene render list's opaque array sort via Three r180's exposed `renderer.renderLists`. It never changes Three source, the comparator, depth testing, materials or transparent/transmissive sorting. Cache the previous permutation of original array indices; reconstruct it for the current frame only if length/comparator match and all adjacent pairs satisfy the native comparator, with stable original-index ordering for ties. Otherwise perform the original full sort and refresh the permutation. A different/custom comparator uses the stock path. B reports hits, full sorts and item count; performance depends on camera/material/visibility stability and the browser's native sort cost.

**Sleeping NPC cache** leaves the simulation and visual classification live. Exact settled grounded lying tracks with matching previous/current/held coordinates, angles and bed pose skip root/gait sampling; refresh current metadata at snapshot changes. During this static pose gait velocity is unused; flush accumulated stationary exponential damping before the next normal sample (wake, movement, teleport, option off). Full human rigs reuse previously evaluated exact lying joint transforms, invalidated at pose, visibility, tier, boarding or model changes. Existing simple-body LOD reuses exact Float32 box matrices/colors by resident and lying pose, still writes current compact slots and recomputes bounds on membership changes. Walking, gestures, passengers, labels/speech, lighting and network cadence are unchanged. B reports each cache separately.

### Exact opaque building component batching

[Component batching](../client/assets/buildings/component-batching.js) is a session-local, independently toggleable B experiment (default off). Building door and living-fixture factories explicitly mark eligible opaque components. The client verifies exact geometry attributes, indices, groups, draw range, material factory shader/cache key, material render state, shadows/layers and component type before pooling. Transparent/glazed and circuit-attribute geometry, morph targets and instance colors are ineligible. Each selected pool uses a single existing geometry and material with concatenated authoritative instance matrices; original transforms and logical IDs are unchanged. Source matrix versions trigger only changed ranges to copy and bounds to invalidate; identical camera/source/spatial state skips reselection. The native frustum representation comparison selects a pool only if at least two eye-frustum draws become one without increasing submitted triangles. All original slots remain in the pool, including offscreen shadow casters and zero-scale switches. Spatial batching remains independent: suppression has separate component and shell-geometry owners, and the selected spatial representation is the reference when enabled. Nothing changes the authoritative light emitters, circuits, curtain passes, occluders or gameplay. The original render path returns immediately when disabled. B reports eligible original batches and pools, active pools, camera-frustum draws before/after and saved. Extra memory is limited to the pooled instance buffers; vertex/index/material buffers are shared. This is not mixed-geometry merging or a multi-draw extension requirement. Shadow-camera submissions may differ because the same full geometry is batched with more conservative aggregate bounds; shadow casters and shading remain the same.

### Mixed opaque component geometry (phase 2)

`mixed-batching.js` is a separate B experiment layered over spatial selection and phase 1. Explicitly marked opaque components are grouped by compatible native render state, material shader key and exact Float32 vertex attribute layout; only nonindexed position/color/surface geometry (plus normalized signed-byte shadow normals) with flat shading (or unlit basic) and no per-instance circuit/color/morph attributes is eligible. A group must contain different geometry, cost at most 150,000 vertices, and fit a 32 MiB world budget for extra expanded buffers and matrix copies. Bake the original Float32 affine instance matrices into positions and transform the packed shadow normals with the inverse-transpose normal matrix without changing any triangular topology, surface coordinates, colors, original material reference, shadow flags or emitters. Source meshes remain authoritative. Track instance-matrix versions and per-slot values; update the affected position/normal ranges and bounds only when state changes. Adaptive selection requires all pool source triangles to be selected by the eye frustum and at least two source submissions. This avoids extra eye geometry and preserves all geometry for whatever shadow camera is active; transparent, per-circuit shell, and other unsupported surfaces remain outside the merger. Merged sources use an independent spatial suppression owner; phase 1 skips pools intersecting a selected mixed group and otherwise runs normally. Disabling disposes the merged vertex buffers and restores original selection. No changes to collisions, network state, lamps, switches or light blockers. CPU-baked positions have Float32 world precision; extra memory/CPU costs and driver FPS require live testing. B distinguishes source-draw savings from actual total calls and reports retained buffer bytes and changed vertices.

### Independent geometry LOD experiments

Three session-local B switches default off. [Building geometry LOD](../client/assets/buildings/geometry-lod.js) uses the actual camera focal pixel height and distance to each site's transformed bounding sphere, with hysteresis and a 25 m full-detail guard band. Full, medium and far instanced representations share baked attributes/materials; compacted transforms and circuit attributes copy by source version. Medium removes nonstructural interior furnishings, far also omits tiny trim or retains only the broad faces of thin nonstructural boxes. Lamp/emissive and light-blocking parts are protected; glazing, curtains, door animation and living fixtures stay in their existing batches. Authoritative lamp lists, light blockers, switches and collision remain exactly unchanged. Building geometry LOD takes precedence over the alternative occlusion-based interior representation; spatial batching still handles unaffected sources. The independent depth-map refresh uses full source casters without changing the main camera selection. The overhead map uses full geometry.

[NPC geometry LOD](../client/npc-geometry-lod.js) uses screen-space size with a 35 m camera/player guard band, and preserves full selected and passenger rigs. Visible distant humans share one world-lit instanced box mesh (84 triangles each), with authored palette and approximate gait/seated/lying stance. The original rig is detached and joint sampling skipped; on return it immediately poses at the current snapshot. Tiny humans/pets may be hidden; pets otherwise keep their full model. This is subsequent to existing visibility classification, independent of animation/interpolation, and does not modify streaming, simulation or contact shadows.

[Terrain geometry LOD](../client/terrain-geometry-lod.js) shares the original positions/colors/material across ~125 m tiles and three index buffers. Distant 4×4 and 8×8 grid blocks become centre fans only if all heights fit a plane to 5 mm and the original colors are close; retain all grid-edge vertices to join neighbouring blocks/tiles without cracks. Ineligible blocks and the nearby terrain remain exact; gameplay ground-height queries and roads are unaltered. No extra server data. Selected-world counts of skipped building/terrain triangles and visible NPCs by LOD complement actual renderer counters; the geometry variants use additional local index/instance memory.

Initially use ground-height interpolation, a finite boundary, and simple static collision volumes for solid props. No realistic rigid body simulation until required; evaluate a dedicated physics library later if justified. Design road and building geometry with eventual pathfinding in mind. Do not treat visuals or client collision as authoritative in multiplayer.

### Local rendering quality

G toggles the settings panel independently of B performance diagnostics; desktop panels sit side by side and narrow screens stack. NPC Hz and the render-only hide-models test also live in G. B alone owns opt-in detailed profiling and the traffic inspector. The per-browser graphics controls are not world configuration. The canvas is
created with antialias false, so Off has no secondary target or fullscreen
AA work. MSAA 2/4 selects supported sample count on a disposable
multisampled Three.js target; FXAA uses a single-sample target and the
existing shader. The resolve/presentation shader converts linear output to
display colour. Changing modes disposes old buffers and retains camera,
simulation and connection. B reports the chosen/effective sample mode
and local render cap. A deadline-based render limiter gates per-frame work
at 30/60/120 FPS (uncapped benchmark overrides), not snapshot/input timers.
Low resolution, shorter frustum/fog, a 512 shadow map or no map, and
separate light quality (full occlusion/simple without blockers/off), static
water and cloud/label/contact-disc toggles trade visual detail for client
GPU/CPU work. Off lighting preserves emissive fixtures and the shared clock;
Simple may bleed through walls. Presets use existing local terrain/scenery
and NPC optimizations. Browser localStorage retains quality fields and those
optimization toggles only, with safe defaults if storage is unavailable.
No extra dependency, simulation LOD, pathfinding or server involvement.

## Assets

Begin with primitive/generated low-poly assets (including irregular boulders rather than cubes). Add curated, stylistically consistent glTF/GLB models when the geometry and asset conventions are established. Record origin and license for every imported asset. Use a semantic asset catalogue with dimensions, pivot, orientation, collider representation, variations, and connection points. Do not purchase or import asset packs automatically.

## Networking and future persistence

**Experimental dedicated snapshot worker** (G, host-only, default off).
The main thread still captures authoritative state and packs traffic poses.
It transfers a V8-serialized snapshot buffer, plus compact staff/debug
context on revision change, to one persistent Node worker. The worker
reuses the same interest filter, delta encoder and fixture/curtain packet
codec as the original synchronous path. It compares furniture by content
on version changes because cloned records lack stable object identity.
It returns encoded peer JSON; the main thread retains socket, chat cursor
and diagnostic ownership. There is no new wire protocol for the browser.
At most one frame is outstanding: a busy worker skips an outbound sample
without delaying simulation. Per-peer epochs and revision checks reject
obsolete frames and force keyframes after a discarded result or mode switch;
a worker error falls back to synchronous encoding. Startup is synchronous
until the worker is ready, and no worker runs with the option off/no players.
B measures binary handoff, worker deserialize/context/deltas/JSON, total
and round trip, delivery and skipped/discarded frames separately. Main duty
includes delivery outside the update timer, not worker processing.
No changes to movement, collision, AI, fixed tick rates or interpolation.


- WebSocket messages carry input, authoritative state and events. Local speech events and explicit player-to-resident chat are implemented; private player-to-player chat is not. Validate message schema, identity, rate, and allowed actions; clients must not directly set authoritative state.
- Use reliable world initialization, bounded snapshots, interpolation, reconnect handling and version negotiation. Start with a small LAN test (~2–8 players, not a capacity guarantee).
- Run simulation at a fixed configurable tick rate, separate from browser rendering, and measure before optimizing.
- Start with server-side state and versioned storage; introduce SQLite when player IDs, world edits and memories actually need durability. Keep initial storage implementation small. Define recovery/restart tests and backup policy.
- Prefer hybrid persistence: time and inexpensive routines can continue when no players are connected; expensive AI calls can pause or reduce frequency.
- LAN-only initially. Do not hard-code machine credentials, secrets or private IP addresses. Bind intentionally, verify port availability and introduce session/authentication before broader access. Use HTTPS/WSS if needed for secure login/voice; do not forward router ports by default. Keep chat retention and AI memory rules explicit.

## Scripted NPC simulation

See [NPC actions and behaviours](BEHAVIOURS.md). The server's active actor map
runs validated actions through the common session/interaction executor. Data-only
activities combine actions, and seeded resident preferences weight eligible
activity opportunities. Sixteen stable personality scores additionally modulate optional
choices, cooldowns and gestures; punctuality varies departure within the authored
work window. Laziness modifies only completed door/fridge uses and actual
inspection stops through the existing authoritative state transitions, with
one seeded draw per eligible event. A detached personality profile is available to a future AI controller
without adding per-tick network fields. Per-step timers, paths and progress stay on individual
actors rather than in shared definitions or the generated world. The browser
interpolates actor snapshots; it does not decide their actions. The current routine provider activates up to 1,000 total reachable housed human residents, including every shift worker,
with individual deterministic world-clock work/leisure/sleep schedules.
`client/workplace-shifts.js` (re-exported by the server-facing `workplace-shifts.js`) defines ordered role shifts and their civil-minute
ranges, physical station indices and optional relief links. Employment slots
are distinct from physical stations, so shifts can share existing desks.
All roles use the same assignment/activation cap and route rules; no
hospital-specific activation or shift scheduling path remains. Hospitals, police
stations and prisons use two overlapping shift teams by default; police and
prison staff reuse the same physical workstations.
The authoritative physics loop remains 120 Hz; human NPC and pet routines run every second physics tick by default (60 Hz). The host may switch to 120 Hz live in G. The session accumulates elapsed base ticks so changing cadence does not discard a half-step; NPC walking, relative waits, retries and point/patrol counters consume those ticks. Manual player actions and elevator door/travel/transfer timing remain at 120 Hz; NPC elevator walking uses the NPC cadence, while vehicle passenger poses remain attached to physics. The nearby resident spatial grid still rebuilds at 10 Hz. No render-distance simulation LOD is applied.

The independent host setting `restingNpcEvents` (G, default on) optimizes passive human routines without lowering the NPC cadence. Only initialized waiting branches in `npc-actions.js`, `npc-leisure.js` and `npc-unhoused.js` arm `npc-resting.js` with their existing absolute world-minute/second deadline or hospital assignment event. The actor remains in the ordinary loop: a cheap identity/deadline gate bypasses the routine/recovery dispatch only while the exact action, position, pose and claims remain current. Commands, conversations, outings, point gestures, pending recovery, changed activity/override/work or assignment/hunger events bypass dormancy. Due actions always execute their existing completion/stand-up, meals and work-release logic; blocked exits retain normal retries. Seated idle gestures are evaluated on their existing encounter/hour/overlay events; active gestures never pause. Needs, admissions, nearby-resident index, conversation service, lighting occupancy, movement, pet/traffic physics and snapshotting stay live. No per-resident timers, watchdogs, wall-clock relocation or schema changes. B counts skipped routines by sleeping/seated/other lying pose and skipped no-op gesture calls, sampled per NPC tick; toggling resets profiling.

The separate host setting `separatedNpcDecisions` (G, default on) retains
the same ordered actor iteration and 60/120 Hz action dispatch for all
movement and interruptions. `npc-decisions.js` skips only known stationary
waits (canonical cooldown decrement, unhoused idle/pending-route state,
pending inspection route, and an explicit initialized standing-work deadline
with pose/action/claim validation). Failed ordinary activity selections
may retry in stable resident-ID slots on a canonical 12-tick/10 Hz period;
a new civil minute, due schedule or pending leisure result bypasses that
staggering. Existing first choices and action transitions run immediately.
The separate resting-Sim optimization and all movement/avoidance handlers
remain independent. B samples decision selection, gate overhead and
remaining routine execution as exclusive subdivisions of the existing
non-walking controller row; the sampling window resets upon toggle.
B Export serializes displayed DOM rows and small matching sampled metrics
to a client-side text download, only on click, without further network work.

The controller binds absolute world-minute deadlines; scheduling pauses with
the island and requires no per-resident timers. Worker-planned home/work/leisure/admission routes are implemented. Follow commands use a bounded direct-movement/worker-route approach and validated return-home paths; comprehensive arbitrary indoor destinations and continuous replanning remain future work. Unhoused residents use bounded worker trips to shelter beds, parks and jobs, with no permanent residence assignment.
The human population is generated independently of the avatar catalogue, with
stable individual IDs and seeded appearance. Real bed-slot ownership resolves dormant sleeping poses at homes; only nearby
sleepers are baked by the client. Unhoused residents have no spawn pose unless an actual homeless shelter is placed; then their outdoor spawn and temporary sleep/park routines use the normal authoritative actor and worker systems.
The two existing animals are separate from the human actor map and cap.
When a reachable park exists, `petParkPlans` selects species-separated lawn
starts, publishes `world.petActive` and removes the fallback static spawns.
`Island.petActors` uses clock-based walk/nap state, the existing background
`petTrip` route job and shared collision-checked `walkPoint`. Pets share the
existing NPC snapshot, interest and delta pipeline; no separate networking
channel, human needs, beds, jobs, or ownership relationship. A single park
supports a local stroll; absent parks retain the original dry-ground spawns.
Active human body parts are batched into one vertex-coloured rigid-skinned mesh
per resident, driven by the existing 13 joint pivots. The Perf checkbox can
restore the original individual meshes for comparison without changing the
simulation, triangle geometry or snapshot transport. Independently, active
NPC visibility culling uses the actual rendered camera frustum and conservative
opaque architectural box tests to detach hidden rigs and skip their pose
updates. Visibility is local only; the server continues every active routine.
[Animation LOD](../client/npc-animation-lod.js) runs after visibility:
visible active bodies sample their articulated local joint poses at the full
render rate inside 15 m of the eye, 30 Hz at 15–40 m, 15 Hz at 40–80 m and
8 Hz beyond, using 3D distance including aircraft altitude. Hashed actor IDs
stagger absolute-time sample buckets without replaying missed samples.
Root translation and yaw, name positions and the cached flat contact shadow
follow the interpolated actor every frame. Changes of rate, movement/rest
mode or seat/bed anchor, pointing gestures, reattachment and mesh recreation
invalidate the held pose. Both body renderers use this scheduler; the
checkbox defaults on and disabling it restores per-frame pose evaluation.
World-matrix traversal and GPU skinning still run when required. No change
to server simulation, navigation, networking, collision, player avatars
or geometry. The Perf panel distinguishes visible bodies from newly posed
and reused bodies on the sampled frame.
[Walking gait](../client/walking-gait.js) shares the actual-distance phase
clock between local/remote locomotion and distant-phase previews. Normal
human forward walking uses one 20-interval stance/swing angle curve with
half-cycle leg offsets (60% stance), a nominal 1.30 m cycle scaled at low
speed, heel/toe pitch, knee lift and opposite arm motion. A small
forward-kinematic sole-height estimate adjusts only the existing pelvis
joint on level ground, not the root or navigation. Upper-body sway and
counter-rotation reuse chest transforms. The same 13 joints, mesh geometry,
batching and pose sampling tiers remain; no IK, extra terrain queries,
network fields or server work. Fast movement, backward/sideways walking
and pets retain the legacy gait, with blending for speed/direction changes.
Interaction poses continue to override walking joints.
[Name-tag distance culling](../client/npc-name-tags.js) is a separate local
render option, on by default: actual 3D camera-to-label distance allows names
within 15 m, an 8° central gaze cone allows names from 15–30 m, and names
beyond 30 m are hidden. Active labels that fail this gate skip the independent
frustum/occlusion test; body visibility is unchanged. Lazy canvas textures
are retained within 35 m and released beyond it or on removal. Animal and dormant resident labels share the policy; moving pets additionally display their current activity. The server roster, navigation
overlays and furniture labels remain separate. Human tags use one canvas sprite
with name, smaller role/workplace, an optional live status/destination,
and the current action (the snapshot state passed through pose interpolation).
Unchanged text never redraws the texture, and hidden labels defer repainting.
Separately, [NPC interest management](../npc-interest.js) projects the full
authoritative snapshot into a per-connection replacement list using the
authoritative player X/Z, entering at 120 m or 180 m in a vehicle, leaving
20 m farther out. The server retains all actor records and executes all
routines at unchanged tick rate; only transport membership changes. A
connection can disable this projection via a boolean `npcStream` message.
Membership resets on each world revision; the preference survives generation
and the browser reapplies it on reconnect. Global population and staffing
counts, a separate debug-only copy of the first actor when distant, and
remote job and temporary-routine reservations remain available without distant body snapshots.
The initial map/roster and all non-NPC live state remain shared. The client
disposes departed rigs and builds them at the latest authoritative pose on
re-entry. The full internal snapshot is still computed once per network tick;
each socket serializes its own projection.

The next layer, [NPC deltas](../npc-delta.js), is independent of proximity
streaming and operates after interest management. New browsers opt in via
`{type:"npcDelta",enabled:true}`; legacy clients continue receiving full
`npcs` arrays. Each socket holds a last-sent baseline keyed by NPC ID.
The first enabled snapshot, new world revision, re-enable, or unexpected
actor reorder sends a full list. Later packets replace that list with
`npcDelta` containing optional `add: [[index, fullRecord]]`,
`change: [[id, changedFields, optionalRemovedFieldNames]]`, and
`remove: [id]` arrays. Unchanged fields and actors are omitted; explicit
field removals distinguish a stopped interaction from a continuing one.
Nested fields compare by serialized content, with per-tick signatures
shared across recipients. NPC summary, remote debug record and remote
work reservations are sent only on change (null clears missing metadata).
Non-NPC fields remain complete snapshots. No coordinate quantization,
simulation LOD, binary protocol or change to tick rates.

On reliable ordered WebSockets the baseline advances only when a send
passes the socket/backpressure check. New sockets negotiate from scratch.
The [browser decoder](../client/npc-delta.js) applies every received packet,
even while the world JSON is loading, and rebuilds the complete ordered
list before updating poses, rigs, occupancy and debug. A missing matching
baseline triggers reconnect. Perf independently toggles delta mode and
reports the latest wire record count and received payload rate.

## AI inhabitants (later)

Start with one autonomous embodied resident (working name Big Boss), then expand only if requested. The intended character initially believes they are an ordinary inhabitant, follows a sleep schedule and may later discover the nature of the world. Scripted residents remain inexpensive; the validated server-side command interface in `npc-commands.js` now supports human-issued Follow me and Stop following; it accepts an authoritative issuer actor so Big Boss can reuse it when inference is added. The first inference integration, `ai-inference.js` and `npc-conversations.js`, supplies bounded optional two-resident dialogue, not independent AI agents. Separate character identities, goals, personalities, relationships, world knowledge and memories. Share Colossus's loaded model through a configurable endpoint. Only the server contacts the inference service; requests are asynchronous, rate-limited and queued. AI receives a compact world view and can propose structured allowed actions such as speak, move to a known location or interact with an available object. The game validates all actions; model output cannot execute arbitrary code.

The conversation layer scans only the existing nearby-resident index, at most
twice per running second when the single request slot is available. It
preserves both controllers, furniture claims and routes while facing/performing;
post-command waiting allows dialogue while its original deadline is still in the future; expiry cancels the chat before the return route. A new command, admission, invalid pose, lost observer, failure, island replacement
or disconnect cancels the pair. Ambient pair eligibility also checks both
participants against the existing local road-strip index, including asphalt
corner joins, at initiation and the regular half-second eligibility recheck.
Only actual roadway at the resident’s level excludes conversation; sidewalks
and direct player chats are unaffected. No new NPC tick, search or watchdog.
One asynchronous server-only HTTP request
generates the exchange using detached traits, needs, job and activity context.
The npc-chat-context.js module captures the renderer’s actual day/night/twilight state,
civil clock, nearby named site, deduplicated local human/pet presence with
architectural sight checks, and real venues/distances from the shared leisure
provider catalogue plus retail landmarks. One bounded snapshot at chat start
reuses the encounter grid; no routing, per-tick perception or global population
queries are introduced. Bystander names are shared only when both speakers have
learned them. Venue presence is not opening
hours, availability or route confirmation.
Validated 2–6 line alternating text, an optional allowlisted outing kind and
bounded optional recap/impression fields are accepted. The world-local sparse
SocialMemory graph indexes directed contacts by resident or stable visitor ID: compact identity
and score records outlive the 32-contact detailed LRU, which retains three
180-character recaps per contact. Commit only on completed speech; learn names
from actual introductions, deduplicate shared recaps in the next prompt. No
second inference call, relationship tick or database. Counters update on writes
and selected resident inspection alone reads recent contact details; ordinary
NPC deltas remain unchanged. The graph is replaced on generation, remains
through reconnects, and is not persisted to disk. The social outing controller rechecks the offer and manages
paired temporary outings; the socialTrip worker job plans bounded routes to
distinct real furniture approaches. Both use normal movement, access and
interaction checks. Original controllers are paused and restored on return,
or interrupted by a command. Conversation state is an
optional NPC delta field; client speech textures are allocated only for
visible close speakers, updated per line and disposed at the end or on cull.
No LLM or GPU is required for routine simulation.

Direct player chat is an exclusive reservation in `player-chat.js`, owned
by the authoritative member and resident. The normal controller and player
movement remain paused without modifying any saved route or seat. Both actors
turn toward one another; pose, same-level sight, range and availability are
validated on start, message and periodically during the session. Direct chat
uses the shared 5 m command reach and the right-click Chat shortcut; ambient
pairs retain their 2.2 m radius. A nearby-grid query at 2 Hz supplies up to 24
available dropdown targets. Explicit player
chat ignores ambient chattiness and cooldown but respects unavailable states.
LocalInference keeps one in-flight job; player turns are bounded to one pending
message per active member, oldest queued first before the ambient scan. Each
request uses a single-resident role prompt and bounded actual message history,
with a fresh perception snapshot and known resident memories. The model returns
speech plus optional short recap and NPC impression metadata; ordinary text
also works. No actions or canned fallback. Direct dialogue retains 12 role
messages per detailed contact in the resident's existing 32-contact social
LRU. Each completed turn updates the same encounter's recap, actual introduced
name and directional impression without increasing the meeting count again.
Player feelings are not inferred. The stable visitor ID is derived from an
opaque random first-party HttpOnly SameSite=Strict cookie issued on GET /
or WebSocket upgrade (one year lifetime). The numeric connection ID and
spawn are independent. Reconnecting via the same browser and hostname
retrieves the same visitor's world-local graph edges; tabs in a profile share
that identity. The cookie is not authentication for this trusted LAN sim.
Raw cookie tokens are never included in prompts or state packets. Idle expiry,
cancellation, disconnect and world replacement clean up reservations and
outstanding inference; completed memories remain until world replacement or
process restart.

At the moment a line is spoken, all members within the 8 m same-level sight
test receive one sequence-numbered event in a 100-line ring. The network adds
only changed player-chat state and unseen events to that connection's
snapshot, independent of model visibility, camera and NPC streaming.
The browser merges events received while loading a world and renders text
without HTML interpretation. The panel releases pointer lock and gates normal
gameplay input while chatting; server input is also gated. The visible speech log resets with the player connection or world revision.
Completed direct transcripts remain in the world-local graph across reconnects.

B AI metrics are opt-in, like existing detailed profiling. Inference
in-flight time measures the full request, not GPU hardware utilization.
`server-gpu.js` samples available read-only DRM counters asynchronously
every five seconds, selecting the Intel card by default or an explicit
`AIWORLD_GPU_CARD`; unavailable counters are labelled as such. Never assume
an Intel/xe driver exposes generic busy or VRAM sysfs attributes.

Godot is not part of this project. AI decisions will not control animation or each simulation tick. Failure or outage must not freeze the game. Text chat first, optional voice later using the existing Whisper.cpp/Piper approach. Do not add a separate AI framework or vector database until justified.

## Deployment

During the prototype, serve the application with a single Node process, directly on a chosen free LAN port, with no CDN dependency. Check the existing services on Colossus before binding a port. Use a systemd service and optional Nginx reverse proxy once requirements are established. Serve static assets with correct MIME types and no directory traversal. Do not claim a deployment is active before testing it from another LAN machine.

### Lunch and needs

The authoritative shift executor interrupts `doWork` for one seeded lunch
window per occurrence, reuses the validated route walker, seated interaction
and eat action, and returns to the reserved station. Restaurant/pub routes
are planned and cached at generation per workplace/destination and per physical
station rather than searched each tick. Generic explicit shift teams coordinate
a single off-site break at a time with a real covering worker. Inadequate
coverage or an unavailable destination leads to an on-site meal. Needs advance
once per changed absolute civil minute in the session; only active humans
are simulated. Five-point quantized hunger, lunch phase and away/on-duty
status use the existing per-connection interest and delta protocols. No
client-side AI, meal physics, economics, or new service is required.

### Temporary routines

`npc-overrides.js` owns a generic runtime state separate from the permanent
resident record. An event provider requests a validated temporary activity
at an idle home boundary; the shared controller takes that activity ahead of
the daily schedule. `npc-admissions.js` supplies deterministic lobby and ward-capacity,
candidate and duration policy. Searches are staggered by world minutes and
bounded, never run every render or simulation tick. Lobby seats and ward beds use atomic shared
interaction reservations. A seated civil-time wait precedes the worker-planned
ward transfer; no ward reservation is held while awaiting capacity. Resource keys are global snapshot metadata even
when their owner is outside the connection's NPC stream. The live compact
override fields use the existing delta protocol; no per-frame label rebuild.
Regeneration resets override state with the rest of the in-memory island.
See [authoring temporary events](BEHAVIOURS.md#temporary-routine-overrides-and-hospital-admissions-v69).


### Doorstep clearance and failed outings

Live-position command and unhoused trips can connect a walkable exterior
endpoint to the strict outdoor search via a bounded 0.75–3 m swept local
bridge. It uses closed-door collision checks on both arrival and departure;
interior routes retain explicit door, stair and elevator actions. The static
outdoor search envelope is not widened or weakened. At failed unhoused trip
events only, the worker can plan a single 1–3 m alternative walk using the
same movement probes, a local vehicle snapshot and four recent failed origins.
The normal action follows the route, or abandons it if no safe move exists.
The existing route-recovery exhaustion transition reports a one-shot result
after the attempted movement still makes no meaningful progress; successful
rejoins, active vehicle avoidance and transient clearing do not fail the trip.
Only live-position unhoused walks opt into this failure result. This replaces
the continuous blocked-label timer for walking, which could be reset by the
recovery retry cycle before it expired. Door-wait handling and fixed-route
retry behavior remain unchanged. The existing trip failure handler clears
claims and recovery state, remembers the rejected venue, requests at most one
short worker walk, then chooses from the final live position. A failed short
walk does not recursively request another one.
Personal venue rejection memory is capped at 16 entries, pruned on activity
selection, and shared by housed and unhoused leisure; no timer scans or
global venue blacklist. Closed/full rejections cool down for 90–105 running
seconds; no-route rejections for 60–75 seconds. No new worker or watchdog.

### Runtime pathfinding (v71)

The expensive dynamic park, hospital commute and hospital ward-transfer searches run on a dedicated
Node worker thread. Since v72, the generation worker becomes the route worker for the active
island revision, retaining its static geometry and resident data. The worker
reuses the existing navigation algorithms (including door/stair endpoints
and sidewalk-preserving smoothing), geometry indices and lazy static route
caches. The main simulation never waits for it: `PathfindingQueue` accepts
small serializable request tickets, with one running search, a total cap of
64 accepted jobs and priority for admissions/commands, with four slots reserved for urgent requests. Optional callers stagger rejected retries; unchanged failed command routes back off to a maximum of 16 running seconds (reset when the endpoints change). Only the main thread may
reserve slots, select activities or move actors; completed routes are
consumed at simulation boundaries after checking current state. Worker
errors do not fall back to blocking A*. Old workers/tickets are cancelled
on regeneration, and the world clock is started after generation completes.

Human walking actions now share a stall-recovery layer (`npc-route-recovery.js`)
on the main thread. A 0.5 s base-tick progress watchdog suppresses soft
pedestrian steering, then the existing worker accepts bounded recovery jobs
at 0.75/5/10 s to reconnect the next point, nearby later ordinary points, or
the farthest safe anchor before a protected door/stair/elevator edge.
The worker sweeps a bounded 1/2/3 m fan (forward, sideways and backward)
before a fine-grid search. Same-floor searches use the movement radius,
current/closed door poses and captured vehicles; longer outdoor replans
reuse the outdoor planner, bridging a valid near-wall start to an exact
strict-clearance anchor when necessary. On final-stage failure a bounded
escape probe favors a point with multiple clear exits and excludes recent
positions. The resident walks there and holds while the worker replans;
an escape is not a waypoint arrival. Up to three escapes per retry cycle,
with the last eight positions retained across retries, limit oscillation.
Door lookup requests the exact annotated door instead of the closest one;
the existing reach and access rules still apply.
Each returned proposal is checked against the actor's current start and
walked through the normal live collision checks, without mutating route
geometry, reserving extra slots or advancing across protected edges.
Four accepted recovery tickets at most coexist across the island; rejected
requests back off, failed cycles remain visible and periodically retry, and
interruptions cancel stale work. B-only counters reset on regeneration;
recovery search time is attributed to its own worker job kind. B separately counts physically completed fan/grid/outdoor/bridge rejoins and temporary escapes. Planned
seat/local point detours use the same follower and retain their existing
goal/occupancy fallback. Normal player and pet movement is unchanged.

A* caches vertex costs and checks a candidate score before attempting a swept edge, without relaxing any collision checks on accepted edges. Exact ordered outdoor endpoints, search mode and smoothing mode share a bounded 2,048-entry LRU cache for the immutable world (including negative results). The worker reports per-job-kind cumulative search elapsed milliseconds, searches, no-route results, rejected and cancelled requests plus cache counters; B displays deltas and the last/peak job kind. Generation-time commute/lunch preplanning runs in the generation thread;
short interactive local detours remain synchronous on the server. Same-city outdoor journeys of 200 m or more reuse the existing coarser, wider long-distance grid if both fine-grid searches fail; the per-search visit cap and swept collision tests remain unchanged. See [authoring route jobs](BEHAVIOURS.md#background-pathfinding-v71)
for the reusable interface for future destinations and AI intentions.
B reports recent (approximately 10 seconds) peak single simulation step,
whole main-thread network update (including snapshot serialization/sends),
inter-update start gap, map-lifetime peak update, and independent worker
work/queue timings. Generation elapsed, worker preparation and main-thread installation times
are reported separately in B. Message transfer/deserialization and browser
scene rebuild still have a cost; generation is not guaranteed to finish faster. The network
update publishes completed previous-callback samples, not unfinished timing.

B now opts a peer into detailed profiling using a connection-local
`profiling` preference (no authority or simulation changes). While any
peer requests it, `server-profile.js` aggregates one-second windows of
every complete network update and one rotating sample per eight simulation
ticks, avoiding per-actor clock calls on ordinary ticks. The sampled
controller timings subtract walking and steering subsets; sampled movement
and posture counts clarify stationary load. Local seat and walk planning
attempts are measured on all profiled ticks independently. Profile windows
are sent only to opted-in viewers, once per second, reset on Generate or a change of NPC rate and
stop when the last viewer closes B/disconnects. Route worker statistics
report dispatch-to-reply duty and search/request counter deltas, not OS
CPU usage. Client-side timings distinguish frame CPU wall time, NPC
interpolation/model sync/culling/pose/labels, building visibility, WebGL
submission, WebSocket decoding/application and NPC occupancy/track-update
subsets. GPU time uses the existing asynchronous WebGL timer. B displays measured physics and NPC updates/sec independently. Phase timings are averaged across physics ticks, whereas NPC population counts are averaged only over sampled NPC updates. Changing the host-controlled rate does not affect the client render or network snapshot rate; use B data before considering simulation LOD.

The first busy/quiet playtest (831 active residents in each) showed 52 vs
303 FPS, 570 vs 151 streamed tracks and 185 vs 12 visible actors. Browser
CPU-side render submission rose from 2.15 to 10.44 ms/frame while GPU time
rose from 1.67 to 6.61 ms; path-worker busy time was not correlated with
the low FPS. The two viewpoints also contain different architecture, so
this is not an isolated NPC-render benchmark. Client track membership now
uses an O(n) ID-set pass per snapshot. After the actual render camera is
positioned, a conservative padded frustum test against both snapshot endpoints
and the held pose permits staggered 10 Hz offscreen interpolation while
keeping full-rate sampling for near/visible residents, riders and the
selected route. Arrival/turn/transfer refreshes are immediate. B exposes
an independent interpolation A/B toggle and frame sampling/reuse counts.
The B hide-models test suppresses the NPC render subtrees (including riders
parented to aircraft seats) and picking while preserving track, pose and
tag preparation, simulation, networking and roster/route data. This is
not simulation LOD, and does not require changes to the world schema.

The city render-only A/B at 1,002 active actors showed 92/147 FPS,
605/314 draw calls and 3.043/2.772 million triangles with NPCs shown/hidden.
The next pass limits resident and pet contact discs to 15 m in three
dimensions from the rendered local player's feet, regardless of camera mode.
The per-pose visibility flag is retained independently from the distance
check so approaching a held animation pose restores its disc immediately
without drawing a seated, sleeping or passenger disc. Static/dormant
residents use the same range rule; the player avatar is unchanged.
The B counter counts enabled discs before camera-frustum culling.

Directional shadow projection is explicit and updated when coverage
changes. Flat-shaded baked model, ground, road, dirt-path and static NPC
geometries carry normalized signed-byte vertex normals (3 bytes/vertex)
for Three's shadow-map normal bias; visible lighting still uses
flat-shaded face derivatives. Terrain tiles and geometry variants
share the normal buffers, and mixed component pools transform normals
with the normal matrix, including changed door transforms. A cached
depth refresh uses the original full opaque building representations
through a discarded 1x1 offscreen color pass, restores all visibility
in finally, and leaves eye LOD and interior culling unchanged. It does
not run on ordinary frames, at night, or in the overhead map. Ground
coverage stays 130 m; flight uses stepped 130/260/520/1040 m coverage
with altitude hysteresis, terrain-centred view-directed anchor and
light-plane texel alignment. The same 512/1024/2048 maps are retained.
Wider footprints trade distant shadow resolution and refresh cost
for coverage. B reports active map memory, status, light-space span,
texel size, cumulative refreshes and last CPU submission ms. No
artificial lamp or simulation change, and no new permanent shadow lights.

### Resident inspection and water obstacles

The compact inspector uses the roster for immutable traits and assignment IDs
and the delta-reconstructed snapshots for current needs and activity. Picking
occurs on click using the rendered camera and opaque architecture index. The
expanded roster stats action additionally polls one selected record at one Hz
via the revision-scoped /npc-monitor endpoint; no global NPC streaming is needed. Shift+N separately toggles the all-resident beacon overlay, extending the same demand-driven monitor request with a flat list of roster indices and decimetre XYZ coordinates (all spawned humans and pets, not merely the normal local stream). The client polls at the existing approximately 400 ms cadence only when enabled, ignores stale generations and disabled requests, and uses one pink instance batch with the same cone geometry and offset as traffic beacons. Nearby positions reuse streamed interpolation; updates are capped at 20 Hz except on new monitor samples, and unchanged matrices are not reuploaded. No AI or simulation changes.
The roster context menu also offers path visualization and player observation.
The server validates a one-time standing placement and then advances the player's
follow controller at the player physics cadence using the existing command
movement/route worker, including local collision, doors and elevator queues.
Right-click releases the controller; a committed elevator trip finishes safely.
Observation never issues a command to the target. Building resident hovertext
is no longer part of the scene or graphics preferences.

Lakes are independent of settlement placement. The generation worker fits
city envelopes to land, treats inland lakes as fixed obstacles, removes wet
road links and re-allocates lots on the largest connected dry network. The
same final road/lot geometry feeds grading and navigation.


### Domestic furniture rearrangement

`client/buildings.js` proposes one or two candidate slots per furniture item, preserving
door aisles, existing approaches, physical clearance and local connectivity.
`furniture-layout.js` validates real home egress and local interaction paths
against the combined reservations on a canonical site; results are cached per
design. Private dwellings retain beds, fixed kitchen/bathroom fittings and lighting; shared apartment lobbies retain their authored seats. Each dwelling independently selects a bin and up to two optional approved furniture items, including a 50% TV roll and a preference for a seat. Only two-slot items are mobile; even one-slot items collide physically and reserve their footprints. No decorative non-colliding residential fallback. Generated traits influence initial
slot selection. Home rest routes include both potential seat positions; at the start of a rest event the live location is selected and reserved until the rest ends. Domestic tasks can use the existing annotated home-exit stairs/doors to access other floors. The existing home-task provider triggers a single bounded
`furnitureMove` route-worker request, not a recurring search. `furniture-moves.js`
reserves the object, walks via the normal controller, lifts, carries, lowers,
commits and returns. The destination is checked for occupants at pickup and
placement. An interrupted move restores the source and releases its claim.
The immutable union of both slot footprints participates in route generation
and execution, while actual walking/player collision uses the installed slot;
the source remains physically reserved during a carry for rollback. Worker
interaction caches and litter-bin indexes are refreshed on changes.

The server sends versioned furniture events to each peer; unchanged entries are
not transmitted and only active carries update render instance matrices each
frame, following the existing sampled NPC pose. Movable furniture batches are
excluded from immutable spatial splits so an instance cannot be rendered at
its stale position. Powered television screens follow the installed position;
other lighting/render controls are unchanged. B statistics count eligible
items and active/completed/returned moves. Private authored chairs/benches are no longer baked into residential shells. Unrestricted room editing, purchases, and durable island saves are not implemented.

### Town Shuttle (public transport phase 1)

The pure road graph and vehicle footprint modules live in `client/` and
are re-exported at their original server paths. `bus-routes.js` builds a
bus-safe directed subgraph, checking wheel clearance and bounded body
overhang on the real asphalt geometry. It computes strongly connected
components and shortest directed connections between stop docks or editor
waypoints; route work happens during generation/editor compilation, not
live driving. Procedural loops group by city/component; explicit version-1
blueprint `busRoutes` store snapped waypoints and override automatic loops
in that city. A stop belongs to the first authored route that serves it.
The generator requests 2 buses per actual stop and spreads them along
each loop, before test cars; insufficient space/unreachable stops are
reported rather than forced. Turns are bus-compatible where possible
only in villages with bus stops. At widened corners the shared car/bus
connector favours a tangent arc, with more of a short approach chord
allocated to the turn and less to its gentle continuation. The old
footprint validation and candidate fallback remain authoritative.

Each 5.2 × 1.85 m shuttle follows its immutable lane sequence and dock
offsets at the existing 20 Hz traffic cadence; its front door opens for
six traffic seconds per arrival. Mixed vehicle following, reservations,
swept clearance and nearby human/pet avoidance reuse the existing traffic
controller with actual dimensions. A 0.10 m inset from the lane centre leaves
0.95 m between oncoming shuttles on straight roads before safety padding.
Three single passenger seats on each side flank the centre aisle; the
rear bench has three separate passenger slots, plus a separate driver seat.
Wheel support probes, model axles, door/dock offsets and all collision
checks use the shared dimensions. No bus overtaking, watchdog or
passenger simulation. Compact bus pose tuples include route/door/stop
state; one six-draw instance group holds all buses, with animated sliding
door leaves, visible seats and windows. The B inspector and stats include
buses, distinguish normal dwell from traffic waits, and report route and
spawn counts. Editor route direction/selection and save/undo use ordinary
blueprint state, with a lazily cached static bus graph per compiled layout.

### Autonomous traffic (phase 2)

The generation worker constructs an immutable directed lane network from
each settlement's final roads and asphalt join polygons. Car-only lane
selection retains the original road strips and pre-existing bevels, while
local steering uses all paved polygons. Offset lanes at shared endpoints
use the renderer's miters; short curve chords retain positive lane length.
Cubic connectors and straight lanes are sampled against nearby asphalt
polygons with a 3.6 × 1.65 m footprint; invalid connections and terminal
chains with no continuous exit are excluded from autonomous routing.
The Generate control requests 0–1,000 autonomous cars (browser default 139; legacy direct configs retain one), independent
of parked cars and resident population. Spawn locations are distributed across
viable directed runs at 16 m intervals with clearance at junctions; sparse maps
may spawn fewer. Instanced fleet meshes and optional debug beacons allocate to the requested world count, not the old 50-car ceiling. Each car chooses a least-visited legal continuation, with
individual tie-breaking to spread routes. There is no global A* in the loop.

`traffic-runs.js` collapses unambiguous degree-two road chords into continuous
directional lane queues. At 20 Hz, active queues are sorted by longitudinal
position; a car brakes for its nearest leader. By default, a single reservation per
junction is granted in waiting-arrival order only when the receiving run has
space. If the preferred exit is full, another legal available exit may be
chosen at that decision point. The reservation lasts until the car's rear
clears the connector. Two independently switchable host rules in G → Traffic
default off. Safe turn queue bypass permits at most one additional reservation
at real junctions when both actual approach, connector and rear-clear swept
rectangles (including bus inset and vehicle dimensions) are disjoint. The
per-turn/type pair verdicts in `traffic-movements.js` are cached on first
contested request; temporary segment boxes are discarded. No same receiving
run, active local steering or too-short receiving run is admitted to sharing.
While shared, both participants stay on their validated lane paths; ordinary
live collision vetoes, pedestrian closures and receiving-run checks remain.
Disabling bypass lets existing reservations drain without revocation.
Crossing priority prefers physically entered eligible requests to FIFO and
steps entered, turning and rear-clearing reservation owners before approaching
vehicles. Noncommitted requests keep waiting order, acquired reservations
remain valid, and blocking conditions still apply. No dedicated overtaking
lanes, watchdog or forced movements.

Signalized junctions use the same queues and cached swept comparisons.
`client/traffic-signal-layout.js` selects real 3–6-arm road endpoints (never
two-arm bends or turnaround rings) deterministically from the density
control, sharing each city's selection budget proportionally across T
and other intersections. At full density the previous phase-index order
is preserved. Static pole poses are placed beside the near-side crossing
on the incoming driver's right, or calculated from the corner angle where
there is no stripe. A local polygon index uses the same mitered outer
road/sidewalk strips and joins as the renderer, plus nearby paths and
furnishings, to find a clear exterior verge. No fixed first-segment offset;
an exceptional junction without room for every pole is not signalized.
The generated poses include head facing, so the renderer needs no
per-frame geometry queries. Manual blueprint signals are snapped and validated
against those same endpoints; old designs load without lights. World layout
includes static opposite-approach groups, replicated once with the world.
`traffic-signals.js` maps incoming lanes to groups and advances fixed-time
green (20 s default, 5–60 s adjustable), 3 s amber and exactly 1 s all-red
on the existing 20 Hz clock. The phase advances even when previous
reservations remain; B counts these green transitions. Existing reservations
continue to protect conflicting movements until actual clearance. Amber may release a not-yet-entered reservation
only if normal braking can still stop its driver before the stop line;
committed vehicles are never revoked. A stopped right-on-red is considered
only during another group's green, after green straight/right and left
requests. Compatible movements from different approaches may hold multiple
reservations (bounded to six). On green, a moving admitted leader and its
followers on the exact same incoming run and connector may also share locks
if receiving-run storage and local spacing allow; other intersecting swept
corridors or shared receiving runs remain mutually exclusive. Green requests
look ahead to normal braking distance (capped at 18 m), excluding buses
with a scheduled stop before the line. Existing pedestrian closures, exit
space and car/lifeform collision vetoes remain authoritative. G disable
restores ordinary unsignalized admission and safely drains existing locks;
enable starts with the timed all-red interval. Host settings survive regeneration.
One cached phase string travels in snapshots; `client/assets/traffic-signals.js`
uses three static instance batches, updating only lens colors on phase
changes. No extra timers, worker, resident queries, per-head lights,
global routing or elapsed-wait recovery. B separately profiles phase clock
and signal grant arbitration and counts live stopped vehicles, completed
crossings/right-on-red, cumulative wait and compatible concurrent grants.
`npc-traffic-signals.js` indexes signalized junctions locally (10 m) and
associates generated crosswalk stripes with the nearest originating arm
group. The shared `walkPoint` checks only actual proposed human steps
toward asphalt, including a short curb lookahead bounded by the target.
A red road arm can be crossed during another group's green; no new
compliant entries on amber/all-red. Existing walkers already on asphalt,
animals, human players and unsignalized roads remain governed by ordinary
collision checks. Red-light violation eligibility requires scofflaw >=75
and restlessness >=65 or adventurousness >=70; a seeded per-encounter draw
incorporates those traits and punctuality (at most 30%). It is not rerolled
while waiting. Waiting pauses route-recovery progress tracking rather
than triggering path requests. B accumulates wait events/person-seconds
and legal/violation roadway entries. No extra phase clock or worker.
A spatial vehicle grid gives local swept rectangle checks and pedestrian
collision queries, avoiding global car-pair or resident scans. Existing
nearby-resident grid and small player/pet/aircraft sets provide pedestrian
yielding. At each existing 10 Hz resident-grid refresh, `npc-nearby.js`
also links the occupied 2 m buckets into aligned 8 m tiles. Vehicle queries
visit only intersecting tiles and eligible original fine buckets, restore
the original x-major/z-minor bucket order and preserve per-bucket insertion
order, live eligibility and exact distance/height tests. Actor references
and the original refresh cadence are shared; the 2 m pedestrian/social
lookup remains unchanged. No cached collision results, additional
resident scans, altered avoidance checks or pet/player/aircraft changes. Cars consume six base ticks per 20 Hz step, with 7 m/s default cruise and
3.4 m/s turn targets (buses 5.5 and 2.7 m/s). G independently sets either
cruise level (1–20, default 5); the host command is revision-scoped, validated
and retained through island generation. Snapshots synchronize both levels.
The shared scale interpolates from one fifth of the default at 1 to the default
at 5 and the helicopter’s 32 m/s at 20. Cached cruise targets are read on
traffic ticks; no change to cadence or route generation. Existing turn,
steering, stopping-distance and bus-stop constraints still apply. They pause
on an empty island. No watchdog, reset,
forced recovery, rigid-body engine or teleport.

The optional lightweight stopped-vehicle controller is a conservative
branch inside the existing driver step, not a lower-frequency simulation.
After fresh queue/junction permissions and the unchanged live lifeform
sweep, exact zero speed and absence of steering allow a skip if a fresh
queue/junction cap is zero or the lifeform sweep limit is at most 0.5 m.
The original vehicle sweep always returns a nonnegative limit, so it
cannot change the zero movement or the existing reason precedence; the
original steering eligibility is also false. All actual movement,
including very small positive permissions, still enters the original
vehicle sweep, steering, braking and final collision checks. Shared
brake/pose/wait bookkeeping and bus dwell remain unchanged. Reevaluate
the condition every 20 Hz tick; no stale clearance, watchdog, epsilon or
timer. The host can disable it live in G, retaining their choice across
generation. Successful skip counters and exclusive bookkeeping time
are in B's sampled traffic workload; reset its recent window and the
server profile on a toggle. The actual overlap-probe counter intentionally
decreases because redundant probes are no longer executed.

Local car steering in `traffic-steering.js` preserves the immutable lane
route, following gap and junction reservation. A physical vehicle obstruction,
not the duration of a wait, triggers a bounded search of 0.25/0.5/0.75/1 m
left/right offsets. Hermite ramps over forward travel produce a continuous
position and tangent (2.5 m/s target while offset). Candidate probes reuse the
local vehicle grid, pedestrian clearance and the worker's existing pavement
polygon buckets, which remain server-side. Only a safe forward ramp that
improves the clearance is admitted. Offset cars still brake and check their
live midpoint/endpoint footprints, including pedestrians and pavement; they
return to the centreline when a safe ramp exists. Failed decisions are throttled
to five checks per second and cached until local geometry changes; time alone
does not cause a new maneuver, reservation release or position reset. Dense
traffic can still jam. This is not a physical crash/injury system.

Human pedestrians and walking cats/dogs also query the live vehicle grid at the existing 10 Hz
encounter cadence. `npc-vehicle-avoidance.js` uses the shared oriented
rectangle (`vehicle-footprint.js`), unlike the short human-to-human sidestep.
It chooses a bounded one- or two-corner bypass with real movement collision
probes, retaining the original route waypoint. All moving bypasses (not just queue paths) commit to their verified legs until completion or a blocked live step, skipping repeat vehicle queries during successful detours. An invalid leg makes the next local plan favour a different heading, still subject to ordinary collision checks and the same probe budget. After the bypass, pedestrian steering uses the actual new position as the approach origin for the unchanged waypoint, rather than returning to the old approach line. If that waypoint is under
the vehicle, human walkers first try a bounded visibility graph using up to six nearby car rectangles, a 12 m candidate radius and at most 32 walk segment probes per decision. Up to three later ordinary route anchors (including a point on a long outbound edge) may be reached physically before the immutable route index advances. This never skips a door, stair or elevator, nor an occupied final destination. If no safe route exists, a side refuge lets the driver proceed before the walker resumes; changes in nearby car poses reopen the local decision even if the primary car stays still. Refuge selection uses the blocking driver's committed lane, turn and steering plan to sample up to six metres of future car footprints at 0.25 m intervals. Samples are created only on demand and cached until the driver's path geometry changes. Existing side/corner candidates are expanded by two offsets and an eight-direction fan within five metres, favouring sidewalks/off-road ground over asphalt. A clearance envelope rejects future swept-path conflicts before walking probes; at most 12 safe candidates and four physical fallback candidates receive the existing collision probes. If the future sweep changes and intersects a committed refuge, it is reconsidered on the existing grid refresh, even if the car position is unchanged. There is no timer-based retry, and if no fully clear refuge is reachable a physical retreat may still leave a genuine jam. B separately counts human/pet candidate sweep vetoes, relocations and fallback selections; the shared preview counter counts cache misses. The existing worker also considers nearby later ordinary anchors on its first static-obstacle recovery request. The cat uses a tighter refuge and the longer dog a wider
one, both outside the driver's yielding envelope. Their existing park route,
walking speed, naps and normal collision guard are unchanged; the same
cached local planner is used only during walking. No new worker job or
pet watchdog. Pets show Walking around car or Waiting for car and use
separate bypass/rejoin/refuge counters in B. Local bypass progress (even sideways/backwards) and safe
refuge waiting do not count as a route stall. Every actual walking step
still checks current vehicle positions; protected door/stair/elevator edges
retain direct traversal. The existing background recovery worker receives
car type and yaw and uses the same rectangular clearance rather than a
centre-radius approximation. Other vehicle collision behavior is unchanged.

The immutable routing graph stays server-side. The diagnostics-only
`/traffic-lanes?revision=` request returns a cached compact line preview;
two line batches and one instanced beacon batch appear only on demand.
`client/traffic-wire.js` packs car poses into quantized integer tuples
(centimetres, milliradians) once per snapshot, leaving the server state
and regular aircraft snapshot unchanged. The browser reconstructs car
poses and interpolates five shared instance batches (body, contact disc,
wheels, front lenses, rear lenses with per-instance brake colours).
Existing scene lighting and geometry detail are preserved; moving cars
do not cast frozen sun shadows or add projected headlights.

B reports requested/spawned cars, moving/stopped, mean speed, waiting
reasons, current/longest waits, junction reservations and crossings, safe bypass grants and crossing-priority grants/moving steps,
cumulative local safety probes/vetoes, car steering active/starts/rejoins, attempts/no safe detour, candidate/pose probes and pavement vetoes, separate pedestrian and pet bypass/clear/refuge counts, Sim alternate bypass directions, fleet distance, actual lanes
visited, yield car-seconds, compact pose bytes, and profiled tick
average/peak. Timing is accumulated only during B profiling; counters
are since generation. Dense unusual topology can still produce real
traffic jams; they remain observable rather than being hidden by resets.
The B-only `traffic-profile.js` workload sampler measures one complete
fleet tick in four, including all moving and stationary drivers. A
bounded 20-sample recent window reports average/peak milliseconds per
tick of stop-zone scans, diagnostic reference reset, lane queues, junction
lock/clock upkeep, entry/exit requests and arbitration, lifeform queries
and swept clearance, car grid queries and swept clearance (exclusive),
local steering, braking/bus stop control, final collision/pavement vetoes,
pose/bookkeeping, and spatial grid updates. Remaining unclassified
time is reported separately. Moving/stopped-at-start driver step totals
overlap the phase breakdown and are not additive. Candidate and existing
overlap/steering probe counts are averaged per sampled fleet tick;
actual tick frequency and estimated traffic wall-time duty use the
sample timestamps, not the target Hz. These are server elapsed time
estimates including sampling overhead, not OS CPU utilization. Cached
reports travel only in existing B traffic stats; the window is dropped
when profiling stops, with no new timers, actor queries or traffic rules.

The B traffic inspector is observational. While any viewer profiles,
the existing queue, exit-space, pedestrian and local car overlap probes
retain their actual blocking references for the last step. A selected
car's lane, run, intended next lane, held junction reservations, immediate
blocker, current steering offset/target, and up to 12 car nodes in a wait chain are reported; a downstream
blocker represents the preferred exit when all exits are full. Resident
blockers include names, current activity, observed car-refuge wait and
waypoint. A repeated car in the chain indicates a possible circular wait
(including an explicitly waiting pedestrian); no time threshold triggers
recovery. The top five continuous waits plus the viewer's selection are
sent only to B subscribers at 1 Hz, with immediate selection updates.
The orange selected-car locator uses existing interpolated vehicle poses,
independent of the lane overlay, and persists when B closes. No new
collision queries, physics decisions, route searches or watchdogs.

### Pedestrian crossings

`crosswalks.js` derives static stripe records from the final road graph
for both city generators. Only real three-or-more-arm intersections
receive crossings, excluding turnaround-ring attachments. At orthogonal
corners the 1.5 m stripe is centered on the perpendicular sidewalk
(3.75 m along the arm from the junction). Angled arms may shift outward
by up to 4 m to find the nearest safe corner; tight or obstructed corners
are skipped rather than receiving a midblock crossing. Actual paved
samples, non-overlapping stripes and sidewalk refuge tests reject
unsuitable geometry and nearby props. The striped paint is baked into
the same indexed road mesh and clips the center and curb-edge paint. No traffic geometry,
road lanes, lighting or lot generation is changed.

Outdoor A* treats marked stripes as preferred paths and charges extra for
unmarked asphalt, including junction pavement under nominal clipped
sidewalk strips. The shared route cache distinguishes ordinary and
shortcut policies; resident commutes, leisure, commands and other
individual trips get a seeded Scofflaw-based route draw. Shared meal
routes and recovery use the ordinary preference. It is a preference, not
an absolute ban on unmarked roads, when markings are absent or a long
detour is uneconomical. Pets use the original cheaper-road policy.
The route may still use a crossing even on a shortcut draw.

The experiment replaces marked and unmarked curb/gap admission,
crossing reservations, pedestrian right-of-way and the crossing-specific
forward rejoin. `traffic-network.js` exports plain junction points for actual
three-or-more-arm nodes, excluding turnaround attachments, regardless of
whether stripes were successfully painted. `junction-stops.js` indexes them
into 20 m cells. Each new 10 Hz resident-grid revision scans the occupied
resident buckets and tests the nearby junction cells covering the configured radius with squared
distance (nine cells at the default 20 m). G exposes a host-only live 0–50 m radius, mirrored in snapshots and preserved across regeneration; changing it invalidates the cached grid revision, and zero disables area closures. Upright grounded human residents on foot within the configured radius horizontally
and 1.5 m vertically activate the node; seated, lying, vehicle occupants,
pets, players and residents inside buildings do not. A potentially activating
Sim is checked once per grid refresh against the existing local building
index and authored enclosed footprints (including offset office shells
and rotated buildings), not lot extents. Driveways, sidewalks, parking,
parks and ordinary open courtyards remain eligible. The secure prison yard is
excluded using its actual rotated perimeter and recessed gate, including the
three outdoor guard posts; the public side of the gate remains eligible.
No per-car building scan or visibility query is required.

On activation every incoming approach is closed, not an ordinary four-way
stop. Cars brake at the existing continuous-approach stop margin and hold
until the last qualifying pedestrian leaves the zone. A full stop and a
previously granted reservation do not authorize entry. Cars caught beyond
the buffered stop line but short of the entry boundary hold their current
position. Vehicles already physically entering (front bumper on the
painted stripe or entering the connector) or traversing the junction may
clear normally under existing reservations, exit capacity and collision
checks. Static bumper margins and the approximate physical entry boundary
are calculated once per approach, using the continuous lane and existing
stripe geometry; unusually short approaches retain bounded margins. Exit
movement is capped at the next closed approach line. No dwell timer or
timed reservation release is introduced. When the zone deactivates,
ordinary reservation and exit-clearance rules resume. Local pedestrian and
car collision guards and avoidance apply everywhere.

B displays closed/total junctions, current closure-reason vehicles,
cumulative stop arrivals, closure wait car-seconds and profiled zone-scan
average/peak; the inspector identifies the full pedestrian closure. The existing
10 Hz scan retains one actual triggering resident per closed node (sampled
activity, position and junction distance), still skipping additional candidates
for an already active node. The inspector exposes this witness in a direct
closure or queued wait chain, and its Locate button reuses the existing resident
map/route locator. Paint and Scofflaw routing are unchanged. No extra scans, new worker, per-frame
client work, collision bypass or watchdog; actual long waits are possible.

Parking ownership, resident driving routines and mode choice remain
separate milestones.
