# Adding NPCs

The **Population** slider in Generate → Shared island requests 0–1,000 human residents
(Generate default 1,000; legacy settings fallback 20). Dog1 and Cat1 are separate from that count. The authoritative roster,
home/job assignments, preferences and individual appearances live in
`world.population.npcs`; the 22 human avatar models are just reusable mesh templates.
The requested population is not limited by housing: residents without an available
bed slot have `home:null` and do not spawn until we add a shelter. Jobs require
an assigned home in the matching district. Generate displays the requested
sleeping places as housing sliders change and the actual count after generation.

Each small house has two sleeping places (one double or two singles), each medium house has three (one double and one single or three singles),
and each apartment unit has one to three actual sleep slots according to the design. `population.residences[].beds`
contains the actual valid sleep slots, each with `target`, `slot`, and `shared`.
A resident's `home` holds the residence ID, its slot index, and the exact object
and slot in `home.bed`. No two residents own the same slot and a double bed can
be shared only by one male and one female. Unusable or nonresidential beds do
not contribute to capacity. Deterministic assignment uses the current world seed
and roster, not avatar model keys.

`residentHomes(world)` resolves every owned slot to its foot approach and lying
pose. The server starts up to 1,000 total active residents at their own bed feet, except an on-duty shift team starts at
work at initial dusk generation. The others are published as dormant
sleepers in `world.spawnNpcs`. Their slots remain occupied even when the client
does not render them. Dog1 and Cat1 start on reachable park lawns if available; maps without usable parks retain their safe dry-ground spawns near the centre. Active residents
are removed from this static list and their poses appear in shared snapshots;
`world.npcActive` identifies them; `world.petActive` independently identifies roaming pets, also conveyed in the NPC snapshots. There is no human lineup. Every human receives a seeded daily schedule, but
only active actors execute it. Each apartment is its own household; multiple
residents may be active in the same household. See [NPC actions and behaviours](BEHAVIOURS.md).

For scripted behaviour, reusable actions, randomized preferences and adding new activities, see [NPC actions and behaviours](BEHAVIOURS.md). All humans receive stable seeded activity preferences at generation. All humans also receive fourteen independently seeded traits and a permanent walking-speed percentage. Active humans have authoritative hunger and comfort needs, with a reusable mid-shift lunch break, real dining-seat interactions and staggered workplace coverage. See [Lunch breaks and needs](BEHAVIOURS.md#lunch-breaks-and-needs-v68).

## Add a character model

1. **Choose a stable, lowercase model key.** For another human variant, add an entry to `designs` in [residents.js](../client/assets/people/residents.js). It already supports shared proportions, clothes, hairstyles and accessories. Existing bespoke humans are Male1 in `explorer.js` and Female1 in `female1.js`. Start there if the model needs its own geometry and reuse `articulatedPerson` from `client/assets/people/rig.js` so it can stand, walk and sit.
2. **Reuse the quadruped rig for four-legged animals.** Use [Dog1](../client/assets/animals/dog1.js) or [Cat1](../client/assets/animals/cat1.js) as a template. `client/assets/animals/rig.js` takes joint positions, leg dimensions and tail lengths. Attach geometry to the correct joint and set paw heights for the standing pose. The animal constructor supplies the model's `root`, `pose` and contact `shadow` to the renderer.
3. **Register custom constructors in `createNpcModel` in [client/npcs.js](../client/npcs.js).** Human variants in `residents.js` already go through `resident(model)`. The module loader serves `.js` files under `client/assets/`. A model key describes appearance and can be reused by many NPCs.
4. **Check proportions, joints and cost.** The rigs face local −Z and stand with feet or paws at Y = 0. Put hats, hair and glasses under the head joint, and keep clothes on the body or limb that moves them. Use the helpers in `client/assets/rig-parts.js`. The legacy and simplified human test budget is 1,800 triangles per resident; the optional detailed male template targets 4,500–5,500 triangles; the revised professional female template targets 2,000–4,000 triangles including the contact shadow. Female11 has 3,575 triangles (2,543 in its head/hair), with exactly the same body geometry as its simplified fallback. Its integrated facial surface and clipped geometric features are in `client/assets/people/professional-head.js`. Each current animal is below 1,800 triangles. Count triangles after building the model and extend `test/avatar.test.js` to cover its proportions and poses. Keep runtime assets and references local and record the source and licence of imported material.

## Register an avatar or resident

1. Add the human model key to the appropriate `avatarModels` list in
   [npc-roster.js](../npc-roster.js). This is the appearance catalogue; do not add a
   hard-coded resident for every model. A new human model can be selected by the
   roster generator and reused by any number of residents.
2. `residentRoster(seed,count)` generates the requested number of unique human
   records independently of housing. Model selection shuffles each full gender-specific cycle of 11
   registered templates with a seeded order; partial cycles draw from that
   same order and give every model the same opportunity to appear. The first use retains the original authored palette;
   reused models have coordinated seeded `appearance` overrides:
   `{hair,top,trim,pants,shoes}` (hex RGB integers). Skin, body proportions, joints
   and clothing geometry stay unchanged. Both `createNpcModel(model,appearance)`
   and the special Male1/Female1 constructors accept these overrides without
   changing the base design. Add any model-specific colour details using the
   appropriate palette role, not a global material mutation.
3. Resident IDs such as `npc:resident:0042` identify people, separate from
   `model:'male1'` or any other template. The seed and ID define reproducible
   preferences, names and appearance; increasing the population keeps the
   existing IDs, names and appearance, although their home/job allocations may
   change. The old model-derived IDs are no longer used. Human name combinations
   are sampled without replacement within their name list.
4. Add animals separately to the roster with a stable ID, model, name, species
   and `gender:null` as in Dog1 and Cat1. They do not count toward the human
   population setting.
5. `populationFor(world,roster)` in [population.js](../population.js) assigns
   actual residential bed slots and jobs to the complete roster. Gender-constrained jobs fill first, then unrestricted employment, then Student slots. Keep allocations based on resident IDs
   and furniture/interaction IDs, not models.
6. `resident-homes.js` resolves the home placement, using the authored foot exit
   for standing and the bed anchor for sleeping. Add residential designs to the
   population catalogue and make sure their sleep slots have valid exits. Extend
   the residential route provider in `navigation.js` for routine activation.
   `animalSpawns` in npc-roster.js supplies the fallback dry-ground animal spawns. Initial park nap positions are selected by `petParkPlans` in pet-routes.js.

## Render and validate

`spawnCharacters` bakes fallback stationary animals into one opaque mesh each.
Active pets are independently owned by `Island.petActors` and updated when the
world clock runs; they share `walkPoint`, the existing route worker (`petTrip`)
and the NPC snapshot/filter/delta/interpolation path. They use no home/job,
furniture reservation, human need, admission, gesture or shift system.
Park destinations and nap durations are independently seeded. The dog walks
at about 1.55 m/s and sleeps 25–60 running seconds, the cat about 1.05 m/s
and 40–90 seconds; their first naps last 5–20 seconds.
Two authored species-separated lawn spots per park allow a single-park
stroll. Failed routes try other parks or another lawn spot after a bounded
delay; dynamically blocked paths wait and retry the waypoint. The animals
do not teleport. Human/pet ownership, following their eventual owners and
general animal behavior are future work.
`homeCharacters` lazily bakes nearby dormant sleeping rigs, up to
48 within 32 m and roughly the same floor (5 m vertical range). It disposes
meshes as the player moves away. `roamingCharacter` animates each active actor
using the appropriate human or quadruped rig and interpolated server snapshots. The active
group contains up to 1,000 total reachable housed human residents, including all workplace shift teams, plus the two independent park pets.
The independent **NPC proximity streaming** Perf checkbox filters live actor
snapshots per connected player on the server. The entry radius is 120 m on foot
or 180 m aboard an aircraft (horizontal distance); exit is 20 m farther out.
`streamedCharacters` creates and disposes client rigs with that membership.
The full roster, global active and shift-worker counts, and remote reserved
job/temporary-routine slots remain available. **N** displays every resident
(including dormant/unhoused residents and pets) in a searchable surname-sorted
grid, independent of actor streaming. Selecting a row shows the actor’s actual
remaining route in the current camera view; M remains a manual map toggle. The revision-checked read-only /npc-monitor
endpoint sends only activity strings (while open) and the selected route
(while enabled). Movement actions trace their existing route references; no
additional pathfinding or full-roster poses are requested. Human name tags use the roster
job title, shift and workplace address plus live temporary status/destination
and current action from the existing snapshot, with one lazy texture per visible label.
Dormant resident tags show Sleeping. Active animal tags identify their current walk, nap or route wait. Actor routines, beds, job ownership,
and all other shared state continue unchanged regardless of distance.

By default, [batchNpcBody](../client/assets/people/batch.js) converts each active
human's opaque, flat-shaded body parts into one indexed vertex-coloured
SkinnedMesh at construction. Each vertex has one rigid bone weight. The
13 animated pivots from articulatedPerson retain all original transforms and
drive that skeleton; fixed accessories are baked into their closest moving
pivot. The existing lighting, shadow, name tag, timing and server data are
unchanged. A conservative bounding sphere follows the hip pivot, covering
standing, sitting, sleeping, and pointing poses without per-frame vertex
recomputation. The original rig still serves players and authoring; static
animals and dormant sleeper batches remain unchanged.

New human parts should use the existing opaque flat-shaded piece helper,
under one of the articulated pivots. If a future model needs transparent or
textured materials or separately moving attachments, extend the batching
contract/tests before using those materials or pivots. For A/B profiling, use
**Perf (F3) → NPC mesh batching** (on by default). Changing it replaces only
the render rigs, not the actors, labels, schedule or shared world; wait for
shader compilation to settle before comparing frame times.

**Perf (F3) → NPC detailed avatars** defaults on. Female11 and Male11 use
optional original procedural detail geometry in [professional-head.js](../client/assets/people/professional-head.js) and [detail-residents.js](../client/assets/people/detail-residents.js),
with 3,575 and 4,692 triangles respectively including contact shadows.
Their simplified variants use 1,558 and 1,504 triangles, with the same palette,
proportions, common 13-joint rig and individual identity. No geometry changes
for the original twenty models. Switching detail disposes and replaces only
affected streamed and nearby dormant bodies, with separate visibility envelopes
per geometry variant. It does not modify the server, paths, or online residents.
The setting is client-local and independent of animation LOD and mesh batching.

NPC visibility culling is a separate, on-by-default Perf checkbox. The
[visibility module](../client/npc-visibility.js) uses the actual camera frustum
and an indexed hierarchy of authored opaque wall, slab and solid-door boxes.
It proves full occlusion of a conservative body envelope by a single
blocker; uncertainty, near-plane clips and partial occlusion remain visible.
Sleeping bounds use the exact authored lying pose. Name tags have their own
visibility test, so a label can remain visible over a concealed body.
Hidden body rigs temporarily detach from the scene graph and skip pose
updates; their current interpolated state is reapplied immediately on reveal.
Visibility culling itself does not remove residents from the server simulation or snapshot stream. Exact
visibility results may be reused while camera, pose and doors remain unchanged,
and previous blockers are revalidated whenever those inputs change. Detached
rigs retain their buffers and are disposed on regeneration, or upon switching
the mesh batching or applicable detail option. Dormant sleepers, animals and player/visitor rigs
retain their original body visibility policies.

Independent **NPC name-tag distance culling** defaults on in Perf. The actual
rendered camera eye and gaze determine eligibility: all names within 15 m,
only names within an 8° crosshair cone at 15–30 m, none beyond 30 m. This
applies to active residents, dormant sleepers and animals. Active NPC tags
still pass the independent visibility test when enabled; hidden-distance tags
skip that test. Textures are lazy, retained through short glances away, and
disposed beyond 35 m or when the NPC is removed. The Perf tag counts track
visible sprite flags and allocated textures. Turning the option off restores
the prior distance-unlimited tags, subject to visibility culling. Furniture
and debug labels are not affected.

- Run `npm test`; `test/resident-homes.test.js` checks the live capacity formula,
  unique owned beds, mixed-gender double beds, static reservations and complete
  world-clock routine cycles with overnight sleep, switches, staggered wake-up
  times and valid wake-up points.
- Generate **Meadow** on a **4 m** grid with several residential buildings and a pub.
  Inspect homes, verify **N** shows all residents and selecting a name shows
  their current route in 3D without forcing the map, then join from another tab and check the same names, poses and doors.
- Profile baked and animated resident draw calls in the Perf panel before
  increasing the active cap. Check sleep poses in the live browser.

### Unhoused residents and shelter routines

When a shelter is placed, residents without permanent beds spawn safely on
dry ground around available shelters rather than remaining inactive in the
roster. The household allocator never assigns shelter beds as homes. Housed
workers have first claim on jobs; nearby unfilled jobs may be assigned to
unhoused residents without creating a fake residence. The standalone
`npc-unhoused.js` routine uses the same seeded selection, bounded background
route queue, collision-tested walking, sleep poses and exclusive slot
reservations as other residents. Sleep is driven by staggered flexible rest
windows rather than home bedtime; after waking, residents release their bed
and wander or visit parks. Full or inaccessible shelters cause outdoor
fallback and delayed retries; a Follow command cancels the trip and frees
the claim before resuming from the current location. Failed routes never
teleport the resident. Unhoused workers use their assigned station and shift
window where reachable; shared shift posts are reserved only when vacant.
No shelter placed retains the legacy inactive-unhoused behavior. Shelter
food service, shower use and long-term housing transitions are not implemented.
