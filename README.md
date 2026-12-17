# AIworld

A browser-first, procedurally generated 3D world, hosted on a private home server. Explore a modern low-poly environment, meet other human players and eventually interact with locally hosted AI inhabitants.

AIworld is a fresh project inspired by the initial Aworld Godot terrain experiment, not a replacement or modification of that repository.

## Agreed design

- Three.js for browser-side 3D rendering; vanilla JavaScript, HTML and CSS.
- Fixed, finite 1 × 1 km world, with a seeded heightmap rather than voxels.
- Low-poly visual style, with contemporary rural and urban environments.
- Node.js server on Colossus; browser clients on the local network.
- Server-authoritative multiplayer, persistent world state and text chat.
- Local llama.cpp inference for eventual interactive AI inhabitants.
- Minimal dependencies. Prefer modular, comprehensible code over frameworks and abstractions introduced before they are needed.

## Status

Project inception. Architecture and roadmap are established; no runnable application or deployment configuration is implemented yet.

## Start developing on Colossus

```sh
ssh arn@colossus.local
git clone https://github.com/Arnbargler/AIworld.git
cd AIworld
node --version
npm --version
git --version
```

Use a supported Node.js LTS release. Open Codex from the repository root when ready to implement the first milestone. The proposed first prototype will be served directly by Node.js for testing; Nginx and systemd deployment can follow after it works. An eventual local URL could be `http://colossus.local:8090` (port provisional, check availability).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Development guidance](AGENTS.md)

No Godot, browser extensions, external accounts or paid services are required for the planned players' experience. Do not add asset packs or expose the service outside the local network by default.
