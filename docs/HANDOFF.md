# AIworld handoff

Start with [AGENTS.md](../AGENTS.md) and the [README](../README.md). The current checkpoint uses generator v30 and runs on Node 22 with locally served Three.js and WebSocket assets.

## What works

- The host generates a seeded 1 km island. Late joiners load the same island and receive the current clock, open doors and vehicle state. The island lives in memory for the lifetime of the server.
- Small, medium and large villages use 6 m roads, mixed junction angles, sidewalks, and varied lots. Eight building designs share the modular kit. Players can enter buildings and open doors. Flight collision follows assembled geometry, including the open prison yard.
- The analog clock starts at dusk and runs a 50-minute day and 10-minute night. A map-wide light grid shades nearby surfaces around each fixture throughout the island. The Perf panel shows render submissions, geometry and GPU time when the browser exposes a timer query.
- Turn around at spawn to inspect 20 named humans, Dog1 and Cat1. Humans and quadrupeds have reusable joint rigs. The renderer bakes each stationary NPC's standing pose into one opaque mesh. The server assigns human names, residence slots and jobs during generation. NPCs currently stay in the lineup.
- Female1's procedural mesh uses the supplied [character reference](references/female1.png) as a design guide. The game serves procedural meshes. The PNG is kept with the design references.

## Where to look

| Area | Entry points |
| --- | --- |
| Shared generation | `world.js`, `geography.js`, `lots.js`, `villages.js`, `client/settings.js` |
| Server and multiplayer | `server.js`, `network.js`, `session.js`, `vehicles.js`, `client/shared.js` |
| Building plans and collision | [Building kit](BUILDINGS.md), `client/assets/buildings/`, `client/buildings.js`, `client/movement.js` |
| NPC records and names | `world.spawnNpcs` in the island JSON, `population.js`, `npc-names.js` |
| NPC meshes and poses | `client/npcs.js`, `client/assets/people/`, `client/assets/animals/` |
| Rendering and clock | `client/render.js`, `client/night-lighting.js`, `client/day-cycle.js`, `client/performance.js` |

Keep world data deterministic and JSON-serializable. Terrain collision must sample the rendered triangle diagonals. Doors use stable building and opening IDs. NPC records keep an ID, name, model and species separately. When generating multiple copies of a character model, give each copy its own stable NPC ID.

## Pick up the checkpoint

1. Run `npm ci` and `npm test` on Node 22. Start locally with `npm start` and open `http://127.0.0.1:8090` in a WebGL 2 browser.
2. Generate seed `Meadow` with 4 m terrain for a fast smoke test. Start with the default bungalow, then try House1, House2, Medium house 1, Apartments 1, a prison, Burger World, a school and a few villages.
3. Open a guest tab. Check that both clients see the same lineup names and time, then open a door with **F** and check it on both clients. Turn around at spawn to inspect the human and animal models.
4. Check dusk lighting and GPU time with **F3**. For landing tests, use a prison with villages disabled and bring the gyrocopter down inside the open yard. Use the [README](../README.md#flying-the-gyrocopter) for flight controls.

This checkpoint passed all 17 test suites on Node 22.22.1. A local Chromium smoke test confirmed all eight building types, 22 shared name tags, the dusk clock and independent host and guest map views. Measure frame times again on the target GPU for any performance milestone. Follow the README for private LAN testing on Colossus.

## Where the design discussion stopped

The last discussion proposed a few authored personality profiles with small seeded variations in sociability, curiosity, caution and preference for routine. One concrete preference, such as a favorite hangout, can make each NPC easier to recognize. Home and job can supply scheduled destinations. Personality can influence choices when an activity completes or a nearby event occurs.

Treat that as a proposal for the next requested slice. NPC schedules, pathfinding, conversations, clothing or hair palette randomization, and LLM integration are future work. Persistent saves and the interactive building editor are also future milestones.
