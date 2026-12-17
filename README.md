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

## v0.1 terrain explorer

Open the server URL in a desktop WebGL 2 browser. Click the landscape to capture the mouse. Look with the mouse, move with WASD, hold Shift to sprint and press Space to jump. Esc releases the mouse and pauses movement. M toggles a north-up map with a red position and heading marker. Click the landscape again to resume.

Enter a seed and press Generate to restart at spawn, or choose Random for a new world. Each request is independent. Refreshing returns to Meadow. Coordinates are in metres at the player's feet. Lakes are shallow enough to wade through. Trees and rocks use solid horizontal collision circles, so jumping cannot clear them. Shadows cover the area around the player.

## Run on Colossus

Use Node.js 22 LTS (tested on 22.22.1) with npm. From the repository root run

```sh
npm ci
npm test
npm start
```

The default URL is http://127.0.0.1:8090. Installation needs registry access or a populated npm cache. Once installed, the server and browser need no internet connection. The only dependency is [Three.js](https://github.com/mrdoob/three.js/tree/r180) 0.180.0 (MIT, see node_modules/three/LICENSE). All meshes and colours are generated locally.

For LAN testing stop the foreground server with Ctrl+C. Check the interface and port, then enter the private IPv4 address of Colossus when prompted. Choose another free port if needed.

```sh
ip -4 addr
ss -ltn
read -r -p "LAN IPv4 address " LAN_IP
tmux new-session -d -s aiworld-v01 "HOST=$LAN_IP PORT=8090 node server.js"
curl -fsS "http://$LAN_IP:8090/" | head
```

Open the same URL on Thinker. Check mouse capture and release, sprint and jump near a tree, cross a shoreline, toggle M, and compare FPS in both views. The server has no authentication. Keep it on a trusted LAN without port forwarding. The tmux session survives SSH disconnects but does not start on reboot. Stop it with `tmux kill-session -t aiworld-v01`. Restart after edits because the server reads its asset list at startup.

## Implementation

Node serves an explicit file list and generates JSON at `/world?seed=Meadow` using world.js. The 251 × 251 grid and prop descriptions are plain data. client/ground.js defines the mesh split and sampling math. client/movement.js runs fixed 120 Hz local steps. client/render.js builds Three.js views and instanced scenery. client/main.js connects input, loading and the HUD. There is no shared state, persistence or AI in this prototype.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Development guidance](AGENTS.md)

No Godot, browser extensions, external accounts or paid services are required for the planned players' experience. Do not add asset packs or expose the service outside the local network by default.
