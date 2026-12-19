# Adding NPCs

The server publishes the spawn lineup as `world.spawnNpcs`. Each browser draws that lineup and its name tags from the same island JSON. The current lineup has 20 humans, Dog1 and Cat1. Human home and job assignments live in `world.population`. One existing human can leave the preview for the Apartment 502 ↔ Pub demonstration; every other roster entry remains at spawn.

For scripted behaviour, reusable actions, randomized preferences and adding new activities, see [NPC actions and behaviours](BEHAVIOURS.md). All humans receive stable seeded activity preferences at generation.

## Add a character model

1. **Choose a stable, lowercase model key.** For another human variant, add an entry to `designs` in [residents.js](../client/assets/people/residents.js). It already supports shared proportions, clothes, hairstyles and accessories. Existing bespoke humans are Male1 in `explorer.js` and Female1 in `female1.js`. Start there if the model needs its own geometry and reuse `articulatedPerson` from `client/assets/people/rig.js` so it can stand, walk and sit.
2. **Reuse the quadruped rig for four-legged animals.** Use [Dog1](../client/assets/animals/dog1.js) or [Cat1](../client/assets/animals/cat1.js) as a template. `client/assets/animals/rig.js` takes joint positions, leg dimensions and tail lengths. Attach geometry to the correct joint and set paw heights for the standing pose. The animal constructor supplies the model's `root`, `pose` and contact `shadow` to the renderer.
3. **Register custom constructors in `createNpcModel` in [client/npcs.js](../client/npcs.js).** Human variants in `residents.js` already go through `resident(model)`. The module loader serves `.js` files under `client/assets/`. A model key describes appearance and can be reused by many NPCs.
4. **Check proportions, joints and cost.** The rigs face local −Z and stand with feet or paws at Y = 0. Put hats, hair and glasses under the head joint, and keep clothes on the body or limb that moves them. Use the helpers in `client/assets/rig-parts.js`. The test budget is 1,800 triangles per human and below 1,800 for each of the current animals. Count triangles after building the model and extend `test/avatar.test.js` to cover its proportions and poses. Keep runtime assets and references local and record the source and licence of imported material.

## Put a model in the island

1. Edit `lineup` in [world.js](../world.js) to add a record to the spawn preview. The two human lists currently use `drawNpcNames` for ten names per gender and derive model keys `female1`–`female10` and `male1`–`male10`. For a new human model, add its key to the lineup and draw the corresponding number of seeded names from [npc-names.js](../npc-names.js). Give an animal a display name, set `species` and use `gender:null` as in Dog1 and Cat1.
2. Keep `npcId` unique and stable within the island, alongside `model`, `name`, `species` and `gender`. Humans also have `firstName` and `lastName`. The current lineup derives `npcId` from the model because each model appears once. To spawn copies, give each instance a distinct deterministic ID and sample names separately. The name and model can change independently of the ID.
3. Set `x`, `y`, `z` and `yaw` from the generated site. Use `ground` to look up Y at the actual X/Z. The current row is spaced at 1.4 m. For a larger lineup, use another row or another reserved spot and check `gradeSpawnLineup` in `geography.js` so the positions stay on the dry spawn pad. Put new placements in the shared generator, using its seeded random stream for any variation.
4. Review [population.js](../population.js) if the new character changes assignments. It copies the lineup IDs into `population.npcs`, assigns humans a residence slot and fills jobs in the same village when possible. Ordinary jobs fill before Student and Patient slots, which use the job mechanism as non-employment activities for residents. The model and placement of an animal are sufficient for it to appear in the shared lineup.

## Render and validate

`spawnCharacters` in `client/npcs.js` poses each stationary rig once and bakes its opaque parts into one vertex-coloured mesh per NPC. Name tags are canvas sprites and contact shadows are separate. Keep this path for stationary previews. The selected moving resident is instead drawn by `roamingCharacter`, reusing the articulated rig and interpolated poses. His identity, route, door state and seat reservation are server-owned. See [the first NPC navigation handoff](HANDOFF.md#first-roaming-npc-and-readable-addresses) for the debug view and current limitations.

- Run `npm test`. Update the roster expectations in `test/session.test.js` when the lineup changes. Tests there check the shared model keys, names and IDs. Use `test/avatar.test.js` for rig poses and `test/population.test.js` for residence and job slots.
- Generate **Meadow** at **4 m** spacing. Turn around at spawn to inspect scale, feet or paws, clothing attachments and readable name tags. Open a guest tab and verify the same character and name at the same location.
- For a handful of new designs, use the existing body, shadow and tag paths. If a later task adds crowds of repeated stationary models, measure the draw calls around the lineup. Shared geometry per appearance and distance-limited name tags are the first candidates if those calls grow.
