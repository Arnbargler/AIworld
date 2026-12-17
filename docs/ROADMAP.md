# AIworld roadmap

Each milestone should result in a runnable, testable increment. No speculative frameworks.

## v0.1 — Browser terrain explorer

- [x] Initialize a small Node.js project with pinned Three.js dependency and lockfile.
- [x] Serve the client and required assets locally on a configurable LAN port.
- [x] Generate a deterministic 1 x 1 km heightmap on the server.
- [x] Render flat-shaded terrain, sky, lake, low-poly trees and irregular rocks.
- [x] First-person controls, ground collision, walkable slopes, finite bounds, jump/sprint.
- [x] Overhead map camera, seed selection/regeneration in prototype mode, FPS and coordinates HUD.
- [x] Native tests for same/different seeds, bounds, spawn, height interpolation and prop placement.
- [ ] Verify the browser client on Thinker over Wi-Fi/LAN; test rendering quality and FPS.
- [x] Document the development workflow and how to run the server without external internet services.

Acceptance: a user on the LAN opens a URL with a modern browser and can explore the entire finite 3D landscape, with no need to install a game or engine.

## v0.2 — Shared world

- [ ] WebSocket networking, server-authoritative fixed-step simulation.
- [ ] One shared seed/version, player join/leave, movement and state synchronization.
- [ ] Browser interpolation, reconnect, unique player identity and simple avatar representation.
- [ ] Test two concurrent clients without duplicated/reset world state.

## v0.3 — Chat and persistence

- [ ] Text chat, identity and basic session/permission handling.
- [ ] SQLite persistence for world definition, player state and durable changes.
- [ ] Restart recovery, backup strategy and deliberate chat retention policy.
- [ ] Stable IDs/versioned state and basic world time.
- [ ] Native service deployment on Colossus; Nginx if useful.

## v0.4 — Environments

- [ ] Terrain refinement and first curated low-poly asset collection.
- [ ] Semantic asset catalogue; consistent collision and scale.
- [ ] Roads, settlements and modern buildings with sensible placement.
- [ ] Navigation-friendly geometry and map inspection.

## v0.5 — First AI inhabitant

- [ ] Local inference integration (llama.cpp, configurable endpoint).
- [ ] One character, personality, context, reliable text conversation.
- [ ] Validated actions, navigation and simple routines.
- [ ] Graceful inference timeouts/offline behavior.

## v0.6+ — Living world

- [ ] Multiple AI characters, human/AI group interactions and persistent memories.
- [ ] Goal selection, relationships and bounded background activity.
- [ ] Optional spoken interaction (Whisper.cpp and Piper), subject to secure browser microphone access.
- [ ] Further map features only as needed.

Avoid combat, complex physics, infinite streaming, public hosting and mandatory external services unless later requirements explicitly justify them.
