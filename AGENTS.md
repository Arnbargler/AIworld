# AIworld development guidance

Read README.md, docs/ARCHITECTURE.md and docs/ROADMAP.md before implementing a milestone.
Start a content handoff in [docs/HANDOFF.md](docs/HANDOFF.md). Use the [building registration checklist](docs/BUILDINGS.md#adding-a-building-type) for new building types and the [NPC authoring guide](docs/NPCS.md) for new characters.

- Preserve the browser-first, finite, low-poly, modern world direction.
- Use vanilla JavaScript ES modules, Three.js and Node.js. Prefer built-in APIs; add dependencies only with a specific justification. No frameworks for the sake of frameworks.
- Keep world generation, authoritative simulation, transport, rendering and UI separate. Keep generator data serializable and deterministic.
- One unit = one metre, Y up. Test ground sampling against rendered triangle geometry.
- Keep the project runnable on Colossus via SSH and testable in an ordinary LAN browser. Keep services and secrets configurable. Never expose the service publicly or modify existing Colossus services without explicit instruction.
- Use a lockfile and locally served assets; track third-party asset provenance/licences. Do not commit node_modules, generated output, secrets, local saves, or logs.
- Run automated tests before committing. Report any untested visual, interactive or deployment behavior honestly.
- Prefer small vertical slices. Do not implement future roadmap items until their milestone is requested.
