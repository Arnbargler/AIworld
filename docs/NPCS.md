# Adding NPCs

The **Population** slider in Generate → Shared island requests 0–1,000 human residents
(default 20). Dog1 and Cat1 are separate from that count. The authoritative roster,
home/job assignments, preferences and individual appearances live in
`world.population.npcs`; the 20 human avatar models are just reusable mesh templates.
The requested population is not limited by housing: residents without a free home
slot have `home:null`. Jobs still require an assigned home in the matching district.
Generate reports the human count and housing shortfall. Each small house has two single beds; each medium house has one double bed and capacity two. Every apartment unit has one single bed and capacity one. Bed sleep/get-up mechanics are available through the shared action executor; bed ownership and automatic NPC sleeping schedules are deferred.

The server publishes a bounded preview `world.spawnNpcs` drawn from the existing
roster: at most 40 humans plus the two animals, in two rows on the spawn pad.
These are not extra residents. The client displays the same roster IDs, names and
colours from the island JSON. Only the selected Apartment 502 ↔ Pub demo resident
currently moves; they may come from anywhere in the roster, even outside the
preview. Other residents outside the preview exist as data until their behaviours
and positions are activated.

For scripted behaviour, reusable actions, randomized preferences and adding new activities, see [NPC actions and behaviours](BEHAVIOURS.md). All humans receive stable seeded activity preferences at generation.

## Add a character model

1. **Choose a stable, lowercase model key.** For another human variant, add an entry to `designs` in [residents.js](../client/assets/people/residents.js). It already supports shared proportions, clothes, hairstyles and accessories. Existing bespoke humans are Male1 in `explorer.js` and Female1 in `female1.js`. Start there if the model needs its own geometry and reuse `articulatedPerson` from `client/assets/people/rig.js` so it can stand, walk and sit.
2. **Reuse the quadruped rig for four-legged animals.** Use [Dog1](../client/assets/animals/dog1.js) or [Cat1](../client/assets/animals/cat1.js) as a template. `client/assets/animals/rig.js` takes joint positions, leg dimensions and tail lengths. Attach geometry to the correct joint and set paw heights for the standing pose. The animal constructor supplies the model's `root`, `pose` and contact `shadow` to the renderer.
3. **Register custom constructors in `createNpcModel` in [client/npcs.js](../client/npcs.js).** Human variants in `residents.js` already go through `resident(model)`. The module loader serves `.js` files under `client/assets/`. A model key describes appearance and can be reused by many NPCs.
4. **Check proportions, joints and cost.** The rigs face local −Z and stand with feet or paws at Y = 0. Put hats, hair and glasses under the head joint, and keep clothes on the body or limb that moves them. Use the helpers in `client/assets/rig-parts.js`. The test budget is 1,800 triangles per human and below 1,800 for each of the current animals. Count triangles after building the model and extend `test/avatar.test.js` to cover its proportions and poses. Keep runtime assets and references local and record the source and licence of imported material.

## Register an avatar or resident

1. Add the human model key to the appropriate `avatarModels` list in
   [npc-roster.js](../npc-roster.js). This is the appearance catalogue; do not add a
   hard-coded resident for every model. A new human model can be selected by the
   roster generator and reused by any number of residents.
2. `residentRoster(seed,count)` generates the requested number of unique human
   records independently of the preview. Model selection cycles through the
   registered templates. The first use retains the original authored palette;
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
   residences and jobs to the complete roster, not to the displayed preview.
   Ordinary jobs fill before Student and Patient slots. Keep allocations based
   on resident IDs and building slots, not models or preview positions.
6. `previewLineup` in npc-roster.js samples actual residents and computes preview
   `x,y,z,yaw` on the dry graded spawn pad. Use `ground` for Y and keep the
   preview bounded so a large population does not imply a large graphics load.
   The roaming character is resolved from the authoritative population record,
   not from the preview. Future live spawn providers may activate residents at
   their homes, jobs and other destinations using the same records.

## Render and validate

`spawnCharacters` in `client/npcs.js` poses each stationary rig once and bakes its opaque parts into one vertex-coloured mesh per NPC. Name tags are canvas sprites and contact shadows are separate. Keep this path for stationary previews. The selected moving resident is instead drawn by `roamingCharacter`, reusing the articulated rig and interpolated poses. His identity, route, door state and seat reservation are server-owned. See [the first NPC navigation handoff](HANDOFF.md#first-roaming-npc-and-readable-addresses) for the debug view and current limitations.

- Run `npm test`. Update the roster expectations in `test/session.test.js` when the lineup changes. Tests there check the shared model keys, names and IDs. Use `test/npc-roster.test.js` for large rosters, palette determinism, preview limits and appearance consistency, `test/avatar.test.js` for rig poses and `test/population.test.js` for residence and job slots.
- Generate **Meadow** at **4 m** spacing with **Population 40** or higher. Turn around at spawn to inspect both rows, including recoloured copies of the same avatar, scale, feet or paws, and readable name tags. Open a guest tab and verify the same character and name at the same location.
- For a handful of new designs, use the existing body, shadow and tag paths. If a later task adds crowds of repeated stationary models, measure the draw calls around the lineup. Shared geometry per appearance and distance-limited name tags are the first candidates if those calls grow.
