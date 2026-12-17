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

Node serves an explicit file list and generates JSON at `/world?seed=Meadow` using world.js. The 251 × 251 or 501 × 501 grid and prop descriptions are plain data. client/ground.js defines the mesh split and sampling math. client/movement.js runs fixed 120 Hz local steps. client/render.js builds Three.js views and instanced scenery. client/main.js connects input, loading and the HUD. There is no shared state, persistence or AI in this prototype.

## Camera and graphics

Press Esc and open **Graphics**. Settings apply immediately and last until reload. Reset graphics restores the defaults without moving the player. The default camera interpolates between the last two 120 Hz simulation positions, adding up to one simulation tick of delay. Mouse look is immediate unless you choose 15 or 30 ms smoothing. You can also change sensitivity and vertical field of view.

- Press **G** for the last 120 browser frame intervals. The white line is 16.7 ms, orange bars exceed 25 ms and bars stop at 50 ms. Mean and maximum are calculated over roughly half a second. These timings describe browser animation callbacks and cannot detect tearing during display scanout.
- Strafe around a streetlight while pressing **I** to compare interpolated and direct positioning. The graph shows the current mode. Test mouse smoothing separately with a fixed render scale.
- Native scale follows the browser device pixel ratio. Higher scales supersample the scene. At 150% the renderer shades 2.25 times as many pixels. MSAA requests browser multisampling. FXAA uses the bundled Three.js FXAAShader on a separate render target. Shadow quality and first-person view distance are adjustable. The overhead map keeps the whole island visible.

## Island settings

Release the mouse with Esc and open **Terrain**. Adjust the sliders and choose **Generate** to reuse the seed, or **Random** to apply the same settings to a fresh seed. Defaults resets the sliders. Reloading resets the seed and controls.

Generator v4 uses a 1 km square. The default 2 m grid has 501 × 501 samples and 500,000 terrain triangles. Select 4 m for 125,000 triangles and a smaller download. The server validates the query parameters defined in `client/settings.js`. For example, `/world?seed=Meadow&spacing=2&rivers=4&lakes=2` returns JSON.

- Peak height controls added relief. Roughness varies fine detail. Island radius sets the base coastline and coast variation adjusts the size of coves and headlands.
- Lake basins includes the central lake. Outer basins can open into bays. Waterways adds up to four winding channels, alternating wider rivers and narrower streams. Their beds and descending water profiles are generated together. The shader animates downstream flow without simulating fluid dynamics.
- Forest density changes tree placement. Elevation, slope, water depth and seeded moisture patterns determine the ground palette and where trees, rock, grass and reeds grow.
- The ocean extends beyond the playable grid. The deep-water boundary is 1.15 m below sea level. Rivers and lakes can be crossed on foot.

`geography.js` builds the relief, channels and habitats. `world.js` adds scenery and spawn. The shader in `client/water.js` uses the same grid diagonals as the terrain for shorelines and sloping water.

## Adding scenery

At spawn, two short fences and daytime streetlight models frame the lake. Their lamps do not emit light. Walk through grass, reeds, flowers and bushes. Fence rails block movement along their full length.

1. Add a plain JavaScript model under `client/assets/trees`, `rocks`, `vegetation` or `structures`. Use `shapes.js` to describe coloured parts relative to a ground-level origin. The catalogue size range scales the whole model. A positive radius defines a solid circle at unit scale. Only X-aligned fence sections use a half-length.
2. Register the model in `client/assets/catalogue.js`. Keep definitions serializable and independent of Three.js. The server picks up nested asset modules on restart.
3. Add seeded placement rules in `world.js`. Check the spawn clearing, shore height and spacing. If introducing a primitive shape, implement it in `client/assets/models.js`, which batches coloured parts into one instanced mesh per type and variant.
4. Run `npm test` and inspect the default seed in a browser after restarting.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Development guidance](AGENTS.md)

No Godot, browser extensions, external accounts or paid services are required for the planned players' experience. Do not add asset packs or expose the service outside the local network by default.
