# AIworld roadmap

Each milestone should result in a runnable, testable increment. No speculative frameworks. This is a milestone/history checklist, not the current configuration or package version; later items supersede earlier limits. See [HANDOFF.md](HANDOFF.md) for the current state.

## v0.1 — Browser terrain explorer

- [x] Initialize a small Node.js project with pinned Three.js dependency and lockfile.
- [x] Serve the client and required assets locally on a configurable LAN port.
- [x] Generate a deterministic 1 x 1 km heightmap on the server.
- [x] Render flat-shaded terrain, sky, lake, low-poly trees and irregular rocks.
- [x] First-person controls, ground collision, walkable slopes, finite bounds, jump/sprint.
- [x] Overhead map camera, seed selection/regeneration in prototype mode, FPS and coordinates HUD.
- [x] Native tests for same/different seeds, bounds, spawn, height interpolation and prop placement.
- [x] Verify the browser client on Thinker over Wi-Fi/LAN; test rendering quality and FPS (manual user tests; latest changes still require manual checks).
- [x] Document the development workflow and how to run the server without external internet services.

Acceptance: a user on the LAN opens a URL with a modern browser and can explore the entire finite 3D landscape, with no need to install a game or engine.

## v0.2 — Shared world

- [x] WebSocket networking, server-authoritative fixed-step simulation.
- [x] One shared seed/version, player join/leave, movement and state synchronization.
- [x] Browser interpolation, reconnect, unique player identity and simple avatar representation.
- [x] Test two concurrent clients without duplicated/reset world state.

## v0.3 — Chat and persistence

- [x] Local speech history and direct player-to-NPC text chat.
- [ ] Player-to-player private chat, persistent identity and basic session/permission handling.
- [ ] SQLite persistence for world definition, player state and durable changes.
- [ ] Restart recovery, backup strategy and deliberate chat retention policy.
- [x] Shared day/night time, analog clock, and visible sun and moon.
- [ ] Durable identities and versioned saves.
- [ ] Native service deployment on Colossus; Nginx if useful.

## v0.4 — Environments

- [x] Terrain refinement and a procedural low-poly scenery collection.
- [x] Independently placed inland lakes and lake-aware connected city generation (v106).
- [x] Slowly drifting low-poly clouds above flight height.
- [ ] Semantic asset catalogue; consistent collision and scale.
- [x] Data-only furniture and door interaction slots, placement IDs and world-space approach points.
- [x] Sparse seeded starter furnishings in every residential design, preserving beds and fixed fixtures, with safe one/two-slot furniture and event-driven pickup/carry/put-down chores.
- [x] Player house/restaurant master switches, independent apartment unit switches and seating with synchronized state and reusable pointing/seated poses.
- [x] Furnished houses and apartment units, shared bed occupancy, player sleep/get-up, and clear foot exits.
- [x] Office Buildings category: first seven-storey ribbon-window tower, modular glass/steel panels, 36 cubicles and 38 reachable jobs.
- [x] Office Buildings 2 (Art Deco) and 3 (charcoal/steel): nine storeys, 40 cubicles and 42 jobs each, opaque façades, static-cabin elevators shared by NPCs and humans, independent walkable emergency stairs.
- [x] Seeded settlements (now unified cities) with mixed street angles, modular enterable buildings and Urban/Rural category controls.
- [x] Demand-sized connected cities and denser upper-end spacing for all settlement types.
- [x] Reusable bounded household chores, idle gestures and friendliness-based waves, openable lit refrigerators, staff entrance/sign state and optional work-round chores.
- [x] Per-design facility dispersion and neutral straight/curved/cul-de-sac frontage preference, preserving fitted inventory.
- [x] Initial apartment/pub NPC route (superseded by reusable leisure), generated building address labels and route/map debug overlay.
- [x] Size-aware seating (up to three places per bench) and nearby reachable seat fallback when the preferred seat is occupied.
- [x] Collision- and surface-preserving outdoor path simplification; retain door/stair transitions.
- [x] Soft local pedestrian avoidance between nearby active human residents without route replanning.
- [x] Bounded global walking-route stall recovery via the shared worker, protected edge preservation and B outcomes/costs; directional fan detours, near-wall clearance bridges, bounded temporary escape/replan moves and method counters.
- [ ] General indoor navigation for all buildings, dynamic replanning and full crowd simulation.
- [x] Nearby paired dialogue based on combined chattiness greater than 98, with availability and cooldown checks; friendliness drives dialogue tone.
- [x] Ambient resident pairs cannot chat on actual road asphalt, including crosswalks and corner joins; sidewalk and direct player chats retain normal eligibility.
- [x] Validated shared outings to restaurants, churches, parks, pubs and gyms, with real navigation and resumed routines.

## v0.5 — First AI inhabitant

- [x] Named NPC roster, human and quadruped rigs, and home and job assignments.
- [x] Dog1 and Cat1 independently walk between parks and take seeded lawn naps with the existing route worker and NPC streaming.
- [ ] Human/pet ownership pairs and owner-related pet routines.
- [x] Thirteen seeded personality traits (12 original + Religious), shared trait-aware decisions and future AI-readable profile (v105–107).
- [x] Click-to-inspect resident traits, live needs and activity (v106).
- [x] Heritage Fire Hall: one apparatus bay, tall clock tower, synchronized roll-up door, static fire engine, crew facilities and three shared day/night posts.
- [ ] Fire engine driving, emergency calls and response routines.
- [x] St. Michael’s Church, reusable pews, religious trait and comfort-restoring leisure visits (v107).
- [x] Venue-specific restaurant hours, closed entrance leisure redirects and seeded seat preferences (v108).
- [x] Independent population setting (0–1,000), reusable avatar colours and home-based spawns.
- [x] Two original higher-detail residents among 22 seeded-shuffled humanoid templates; independent B detail switch for the pair with legacy-budget fallback geometry. Female11 later redesigned with a 3,575-triangle economy mesh, focusing on the sculpted face and swept ponytail.
- [x] Reusable action/activity runner, seeded personal preferences and weighted eligible-activity selection; pub, workplace visit, walk and overnight sleep use the catalogue.
- [x] Real furniture-slot bed ownership, live Generate capacity counter and a bounded group of active residents.
- [x] Individual seeded clock-based wake, work, leisure and sleep timetables for the bounded active group.
- [x] Assigned work slots, shared NPC/player reservations and job poses; medical ward rounds with door and stair navigation.
- [x] Day/night hospital teams and multi-floor medical rounds; cook and showroom salesman work stations.
- [x] Historical: expand to 50 ordinary residents plus hospital teams; superseded by the common 1,000-person cap.
- [x] Batch active human bodies into one articulated mesh per NPC; add live local A/B performance toggle.
- [x] Active NPC frustum and conservative architecture occlusion culling, with independent live local A/B toggle.
- [x] Historical: expand to 200 ordinary residents plus hospital teams; superseded by the common 1,000-person cap.
- [x] Per-player NPC proximity streaming with hysteresis, live A/B toggle, global debug counts and streamed rig lifecycle.
- [x] Replace the hospital staffing exception with a strict 500-total active resident cap and reusable data-defined role shifts, shared stations and handover.
- [x] Enable round-the-clock police and prison staffing using existing shared workstations and the general shift system.
- [x] Raise the total active limit to 1,000 and add a shared seated checkpoint guard workstation.
- [x] NPC field-level snapshot deltas layered over proximity streaming, independent live A/B toggle and byte-count regression.
- [x] Adaptive spatial building batches with shared geometry/materials and independent live performance toggle.
- [x] Global exact opaque component instancing across building designs (doors, signs, refrigerators and their lamp meshes), frustum-adaptive selection and independent B A/B diagnostics; no geometry/lighting reductions.
- [x] Independently switchable static matrix caching, conservative moving-hidden NPC visibility reuse, distant gait sampling and unchanged instance-buffer suppression with B work counters; preserve geometry, root transforms and lighting.
- [x] Independent static subtree matrix-traversal pruning, validated native opaque order reuse, exact sleeping track/joint/simple-body reuse, and bounded mixed opaque component geometry batching (phase 2) with B work/draw/memory counters.
- [ ] Consider additional mixed-geometry categories and transparent-window/curtain batching separately after measuring phase 2; preserve independent circuits and transparent depth ordering.
- [x] Natural distance-synchronized human walking: stance/swing, knee lift, heel/toe support, arm swing and torso weight transfer, preserving existing rigs and animation LOD.
- [x] Independent visible-NPC pose sampling LOD with smooth interpolated root motion and live A/B counters.
- [x] Linear client NPC snapshot track membership and camera-conservative staggered offscreen root/gait interpolation; B hide-models and interpolation A/B controls, no server tick changes.
- [x] Default 60 Hz NPC/pet updates with host-only live 60/120 Hz selector (now G), independent measured frequencies, unchanged 120 Hz player/vehicle physics and ~30 Hz snapshots.
- [x] Event-driven passive sleeping/seated human routines and no-op idle gestures; independent G host A/B toggle and B skip counters; retain active work and movement cadence, needs, occupancy and all routine interruptions.
- [x] Separate proven stationary decision waits from full-rate NPC action/movement ticks; host G A/B toggle, stable 10 Hz non-urgent retry slots, sampled decision/action/gate costs and complete B text export.
- [x] Local 15 m NPC/pet contact-shadow culling, valid packed receiver normals, separate full-caster sun refresh without visible LOD flicker, altitude-scaled texel-aligned aerial coverage; B shadow diagnostics.
- [x] Independent NPC name-tag distance and gaze culling, lazy textures and live A/B counters.
- [x] Three residential slots per medium house (double plus single) with bedroom-specific navigation.
- [x] Compact Art Deco apartment tower, five two-person homes above a shared lobby.
- [x] Four more procedural small apartment designs, real residential bed slots (v92); building resident hovertext was later removed.
- [x] Four compact three-resident medium-house designs and roofline resident labels (v93).
- [x] Four lightly furnished compact two-resident small houses, including a two-storey design (v94).
- [x] Four restaurant variants, reusable round tables and dining chairs, and table-service work circuits (v95).
- [ ] Profile other NPC distance detail (geometry and skinning) independently if needed.
- [x] Reusable, staggered mid-shift lunch breaks with restaurant/pub visits, workplace coverage and basic hunger needs.
- [x] Temporary routine overrides, rotating hospital admissions and temporary status on resident name tags.
- [x] Hospital lobby waiting, reserved bench seats, capacity-gated ward transfers via the route worker (v86).
- [ ] General absence/relief staffing, prison sentences and other temporary routines.
- [x] Park lunch and free-time destinations and comfort need (v70).
- [x] Recreation category with Pocket Park and Deco Fitness gym, reusable workout stations and idle-only exercise visits; medium park removed (v99).
- [x] Art Deco 24/7 corner store, shared day/night cashier and stock clerk roles, split forecourt parking, and Restaurants capacity 50 (v102).
- [x] Recreation employees, janitors and reusable slow cleaning patrols with a low-poly broom pose (v101).
- [x] Stairwell window geometry audit for all apartment designs and seeded per-home/common/workplace curtain colours with 95% closed opacity (v100).
- [x] Dedicated reusable worker for dynamic park/hospital pathfinding, bounded queue and main-thread peak update metrics (v71).
- [x] Skip losing A* collision sweeps, share bounded static outdoor routes, stagger backpressure/failed-command retries, reserve urgent queue capacity, and profile route job kinds in B. Unhoused park visitors use real bench interactions.
- [x] Background world/city generation and initial routine planning; atomic revision swap and reuse of generation thread for runtime routes (v72).
- [x] City shape control with road-first irregular blocks, rounded turns, shorter streets and footprint-checked building placement on curves (v81; supersedes v80).
- [x] Remove spawn land reserve, aerial host spawn and requested/actual employment capacity (v84).
- [x] Unified city count and 1–10 size scale, replacing village tiers (v83).
- [x] Reconnect accidental road ends into loops and repair matching corner edge geometry (v88).
- [x] Post-placement road pruning, connected occupied frontage clusters, and removal of the road-to-buildings control (v87).
- [x] Whole-city tapered and shifted footprints, 0–10 cul-de-sacs per city, curved frontage priority and shape-aware terrain/scenery reservations (v82).
- [x] Conservative building interior/floor visibility and integrated two-column graphics/performance panel with independent A/B toggle (v73).
- [x] Independent screen-space building, streamed human and terrain geometry LOD experiments, shared distant NPC batch, unchanged light circuits/emitters, B tier/triangle and baseline diagnostics.
- [x] Client low-power quality presets, true AA Off/2×/4×/FXAA, fractional rendering scales, shorter view distance, low/off sunlight, local lighting/water/effects controls, FPS limit and remembered browser settings.
- [x] Shared preference-weighted free-time visits, three-nearest destination draws and full-venue redirection (v91).
- [x] Seeded laziness trait and probabilistic door/fridge closing after use or inspection; retain collision, security and fixture ownership rules.
- [x] Art Deco homeless shelter, non-residential bed reservations and basic unhoused routines (sleep, parks, walking and vacant jobs).
- [x] Collision-checked doorstep clearance bridges across all registered designs, personal temporary venue rejection memory, and bounded event-driven short walks after failed unhoused trips.
- [x] Forward exhausted walking recovery directly to the unhoused activity controller; one existing short walk and live-position destination reselection, independent of the cycling debug status. Fixed-route recovery remains unchanged.
- [ ] Additional needs, shelter food/shower behaviors, job-specific tasks and more executable activities.
- [x] Local inference integration (llama.cpp, configurable endpoint), first vertical slice: nearby chattiness-gated pair conversations (including post-command waiting), facing/seated gaze, speech bubbles, B inference and available hardware stats.
- [x] Ground pair dialogue at chat start in actual day/night/twilight, nearby visible residents/pets and counts, real leisure/retail venues and individual interests/next scheduled activity.
- [x] One-on-one player dialogue as the selected embodied resident with personality, actual local observations and bounded conversational history.
- [ ] Autonomous Big Boss with goals and validated action selection.
- [x] Right-click active human resident commands: Follow me / Stop following / Chat, safe routine interruption, random following distance and post-command wait, shared gyro passenger boarding and landing-only exit.
- [x] N opens a compact, searchable all-resident roster sorted by surname, colour-coded by gender; click a resident for Show path, Follow (one-time nearby teleport and automatic player-avatar walking until right-click), or expanded Show stats, independent of normal proximity streaming.
- [ ] Additional validated commands, general arbitrary destinations and expanded AI action integration.
- [x] Graceful dialogue inference timeouts/offline behavior, cancellation on world replacement and optional disabled state.

## v0.6+ — Living world

- [ ] Multiple AI characters, human/AI group interactions and persistent memories.
- [x] Sparse world-local social memory: recognition, introduced names, three recent recaps across 32 detailed contacts per resident, directional familiarity/affection/trust, N inspection and B counters.
- [x] Visitor identity across same-browser reconnects and shared NPC-to-player relationship/name/recap and recent transcript memory; right-click Chat within existing command reach. Disk persistence remains future work.
- [ ] Goal selection, family/household relationships, persistent world storage and bounded background activity.
- [ ] Optional spoken interaction (Whisper.cpp and Piper), subject to secure browser microphone access.
- [ ] Further map features only as needed.

Avoid combat, complex physics, infinite streaming, public hosting and mandatory external services unless later requirements explicitly justify them.


## Optional manual city design

- [x] Separate Design island workflow; keep normal procedural generation and defaults.
- [x] Server-prepared dry, flat development area with width slider and blended edges.
- [x] North-up editor with roads, curves, connected junctions, turnarounds,
  catalogue placement, individually placed streetlights and automatic access paths.
- [x] Placement validation, object edits, undo/redo, capacity estimates and portable JSON blueprints.
- [x] Reuse rural generation, world/navigation preparation, lighting and runtime
  simulation when starting a manual layout; no live-city editing.
- [x] Native geometry, generation, host-authorization and editor event-flow tests.
- [x] Actual-model front-facing catalogue thumbnails; cached CPU raster, no new WebGL renderer.
- [x] Visual, independently toggleable endpoint/junction/centre-line road magnet and snap feedback.
- [x] Shared asphalt and sidewalk corner miters and bounded bevel fills in the editor and simulation.
- [x] Contextual road/building/streetlight cards, collapsible building categories, right-click abort and drag-to-pan.
- [ ] Manual Colossus browser playtest, from a blank plan through a populated city.

## Autonomous traffic

- [x] Phase 1: right-hand lane graph from final procedural and manual road geometry, sampled asphalt-contained turns, one autonomous test hatchback, pedestrian yielding, B diagnostics and optional lane preview.
- [ ] Validate real browser driving through dense/wonky city layouts, pedestrian crossings and cul-de-sacs.
- [x] Phase 2: up to 1,000 autonomous test cars, continuous lane queues, following distances, exclusive junction reservations, local swept collision guards, compact pose packets, shared five-draw rendering and B fleet diagnostics.
- [x] Local pedestrian car avoidance with rectangular footprint bypasses, side refuges for occupied waypoints and matching recovery-worker clearance. Active cats and dogs share the local planner with species-adjusted refuge clearances and separate B stats.
- [x] Read-only B traffic inspector: longest waits, actual blockers and reservation/queue chains, selected-car locator in 3D and map; no watchdog.
- [x] Local car steering: bounded pavement-contained offsets, safe lane rejoin, preserved queues/reservations, B counters and cul-de-sac deadlock regression.
- [x] Physical one-car driveways and road frontage at all small/medium house models, including manual-city plots; compact residential frontage retains full parking length.
- [x] Generated sidewalk-aligned intersection-only marked crossings, bumper-clear junction approach margins and Scofflaw route preference; procedural and manual roads.
- [x] Replace crossing-specific admissions, gap checks, priority and bypass with experimental pedestrian-activated full intersection closures for outdoor Sims within 20 m of real junctions; reuse 10 Hz resident grid, normal reservations and collision avoidance; all approaching cars wait until the zone is empty, with clearance for physically entered cars only; B closure counters/timing, no watchdog.
- [x] Live host-only 0–50 m pedestrian stop radius in G (20 m default, 0 disables area closures), B radius and bounded local multi-car queue detours, forward rejoins, and earlier worker rejoin alternatives for blocked furniture waypoints.
- [x] Commit local pedestrian/pet car bypass legs until clear or physically blocked; prefer alternative headings upon obstruction and resume from the new approach origin (B direction-change count).
- [x] Turn-aware human/pet refuges: cached committed car sweep, sidewalk-biased bounded alternatives, relocation on a changed sweep and separate B diagnostics; live collision guards and junction rules unchanged.
- [x] Exclude secure prison yards from nearby-pedestrian closures; B identifies and locates one sampled triggering resident per node, including from wait chains.
- [x] Independent G graphics/settings and B statistics panels; side-by-side comparisons and opt-in profiling.
- [x] Shift+N opt-in global pink resident/pet beacons and 35–80 m streetlight surface fade with bright, fog-exempt static distant light points placed above the housing; normal streaming and non-street lighting preserved.
- [x] G Traffic section with independent live safe-turn queue bypass and crossing-priority options (default off); cached nonconflicting car/bus swept movement comparisons, rear-clear release and B counters.
- [x] Fixed-time traffic lights on generated or manually selected intersections; G enable/green duration, phased concurrent nonconflicting grants, stopped right-on-red and fixed-time all-red independent of occupancy, B counters and instanced signal heads.
- [x] Traffic signal poles use actual exterior sidewalk-corner geometry, including irregular chamfers; automatic density is shared across T and other intersections.
- [x] Human pedestrian signal compliance applies to actual curb entry, with personality-gated occasional violations, existing physical vehicle avoidance and B pedestrian signal counters.
- [x] Optional lightweight zero-motion vehicle controller with fresh live pedestrian/queue/junction bounds; G toggle, B counts and original movement/collision path intact. Measure on Colossus before further traffic optimizations.
- [x] B-only recent traffic CPU phase breakdown and stopped/moving driver costs, actual tick rate and candidate/probe workload; no driving changes.
- [x] Vehicle-only 8 m coarse index of existing resident buckets, preserving ordered exact live obstacle results and the fine pedestrian grid; compare B lifeform lookup cost.
- [ ] Stress-test the 1,000-car limit with full resident load on Colossus.
- [ ] Phase 3: persistent assigned cars, parking reservations, enter/exit, integrated resident trip choices that favour walking for short trips.
- [x] Public transport phase 1: Town Shuttle, two buses per actual stop, automatic closed loops and authored directed editor routes; single animated passenger door and visible cabin, mixed traffic and B diagnostics. Shortened and narrowed shuttle to 5.2 × 1.85 m for corner/oncoming clearance, with nine passenger slots (six side seats and a three-seat rear bench) and separate driver seat.
- [ ] Public transport phase 2: actual Sim/player boarding, seating, alighting and trip selection.
