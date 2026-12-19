# Modular buildings

The first plan is a 16 × 12 m bungalow with a 3.25 m ceiling and 1.6 m openings. The front faces local +Z. An open living and kitchen area connects the entry to two rear bedrooms and a central bathroom. Rooms are unfurnished.

## Authoring a plan

Start with `bungalowPlan` in `client/assets/buildings/bungalow.js`. The exported plan is JSON-compatible. Lengths are metres, the origin is the centre of the slab at ground level and Y is up. Edit the plan data to change the building. Meshes and collision rectangles are derived outputs.

- Set the footprint, ceiling height, palette, gable roof rise and overhang. The chimney and covered porch are optional.
- Describe straight wall runs in increasing coordinate order. An X run fixes Z at `at`. A Z run fixes X. Set `exterior` for thicker walls with exterior trim.
- Add openings in increasing order along each run. Each has a kind, centre coordinate (`center`) and clear width. A `window` adds glazing and keeps a solid barrier. A `passage` stays clear. A `door` hinges at the low coordinate along either axis. A `sliding` door travels toward the high coordinate. Leave one leaf width plus 6 cm clear beside it.
- Run `compilePlan` in `client/assets/buildings/kit.js`. It returns parts, panes, collision rectangles and hinge definitions. The current runtime supports one hinged front door on an X wall per bungalow. Interior connections use passages.

## Components and finishes

Import `components` from `client/assets/buildings/components.js` and `assembleModules` from `kit.js`. Combine the factory catalogue with already compiled modules such as `yardModules.guardPost`. Store the placements as JSON and rebuild the assembly locally.

```js
const placements = [
  {name:'column', x:-2, options:{finish:'buff-brick'}},
  {name:'column', x:2, options:{finish:'buff-brick'}},
  {name:'beam', options:{width:4.3, finish:'cedar'}},
  {name:'sidewalk', z:1, options:{width:4}},
  {name:'chainLink', x:3, z:1.5, turn:1}
]
const entry = assembleModules(placements, components)
```

- Use `turn` from 0 to 3. One turn maps local +Z to +X. Geometry, walls, doors, camera tests and walking heights rotate together.
- Structural parts include column, beam, foundation and retainingWall. Site parts include sidewalk, pavement, curb, marking, chainLink, barrier and streetlight. Level slabs have their top at Y = 0. Markings have no flight collision.
- Ramp, balcony and awning start at Z = 0 and extend toward +Z. A ramp climbs to its specified height. Connect its assembly elevation to the site's walking logic. Balconies sit at the current floor height. See the upper floors in `apartments.js` for deck boundaries and railing collision.
- The ceilingLight, streetlight and awning contribute light at night. Lamp positions follow the visible fixtures. A map-wide grid finds the fixtures near each shaded surface, so the lamps stay lit as players approach and leave.
- The factories list supported dimensions and finishes in their defaults. See `finishes.js` for named presets. Hex integers remain available for flat colours. Wall runs accept `finish` and `interior`. For exterior runs the inward face points toward the plan origin. Individual boxes can override one local face with `face: {normal:[0,-1,0],finish:'plaster'}`.
- Brick joints, siding courses, boards and tiles use distance-filtered shader patterns in local metres. They add no geometry or per-finish draw calls.

## House1 and House2

The 8 × 8 m House1 in `client/assets/buildings/house.js` combines a compiled shell, entrance awning and ceiling fixtures. The main room connects to a partially open kitchen on the right, a bedroom at the back left and a bathroom at the back right. Interior passages stay open. Each front door uses a shared session ID of the form `h0:0`.

House2 is 7.4 × 7 m with a flat roof, buff brick and an offset cedar entry. Its combined living room and kitchen opens into a bedroom and bathroom. Its front doors have IDs of the form `h2/0:0`. Village paths line up with each design's entrance.

The server grades each compact pad before placing scenery. The renderer shares three instance batches per compact house design. Walking, camera and aircraft queries use a spatial index built once per island.

## Medium house 1

The 8.4 × 7.8 m two-storey house uses the shared switchback stairs, roof, awning and lighting. An upstairs slab fits around the stair opening. Rendering and movement share the same tread elevations, and upper doors use an explicit height in metres.

Set `style:'double-hung'` on any `kind:'window'` opening to reuse the tall window style. It has a substantial meeting rail, a divided upper sash and a clear lower pane. It supports both wall axes and remains part of the shared glazing batch.

## Burger World

The 14 × 12 m restaurant in `client/assets/buildings/burger-world.js` uses the shared wall, window, awning, slab and lighting modules. The new components in `restaurant-kit.js` provide booths, service counters and geometric sign lettering. The open kitchen is accessible around the right end of the counter. A double-sided pole sign marks the site.

The shell, fixtures and sign share one opaque instance batch. Windows and working front doors use separate batches. The counter, booths and signpost are solid during walking, and aircraft clearance includes the sign.

## School

The single-storey school uses a shared shell, awning, ceiling lights and geometric sign lettering. A front lobby opens into two classrooms, each with five student desks and a teacher desk. The desks have walking collision. The front door uses shared session state.

## Apartments 1

The 20 × 16 m apartment plan in `client/assets/buildings/apartments.js` repeats five storeys at 3.5 m intervals. Each lobby serves two mirrored units. Kitchen and bathroom floors use separate finishes. IDs 0–10 identify the entrance and ten unit doors. IDs 11–18 identify sliding doors to the upper balconies. Frames and glass share transforms in two extra instance batches across all copies. Interior passages stay open.

`storeyPlan` uses the shared compiler without the bungalow roof or default slabs. `atHeight` places each module. The slabs leave a central opening for the switchback stairs. The stair module generates both visible treads and walking heights from a common rise, run and step count. The third-person camera switches to first person in the stairwell.

## Prison and reusable modules

The 32 × 24 m enclosure in `client/assets/buildings/prison.js` has a 5 m sliding gate and a 6 × 6 m checkpoint. The checkpoint forms the ground floor of the tower beside the gate. Its street door and yard-side opening lead into the same room. At the rear, the Apartments 1 stair system uses three pairs of shorter flights to reach a 10.5 m observation deck. The centre of the yard is clear.

`prisonPlan` is a JSON-compatible list of named placements. `assembleModules` looks up each name in a supplied library and translates geometry, windows, wall bounds, door anchors, walking heights and camera constraints together. Add modules from other designs to the same library. For example, a bungalow and a separate checkpoint can share one assembly.

```js
const layout = assembleModules([
  {name:'bungalow'},
  {name:'checkpoint',x:14,z:4},
  {name:'floodlight',x:10,z:9}
], {...yardModules,bungalow})
```

Use `yard-kit.js` for perimeter runs, railings, sliding gates, checkpoint rooms and towers. The `guardPost` module combines the checkpoint and tower in one placement using `watchtower(colors,{withCheckpoint:true})`. Both remain available as standalone modules. Placements support X and Z offsets and quarter turns. Whole lots also support quarter turns. The renderer groups moving leaves by motion type, with a shared mesh for each type in a design. New combinations still need a suitable world footprint and matching door meshes.

## Village plans

With villages enabled, `lots.js` reserves the island-wide prison sites first. Buildings with Per village enabled reserve lots in each village before shared counts are distributed. `villages.js` distributes the residential inventory and lays out one street in small villages, two to five in medium villages and six to ten in large villages. Large villages use a pair of connecting roads. Each residential street gets a junction angle of 30°, 45°, 60°, 75° or 90° from the seed. Neighbouring streets use different angles. Large villages use 60°, 75° or 90° to keep the blocks closer together. Connectors stop at the outer crossing centrelines. The plan reserves clearance for the road and sidewalks before laying out the lots. The whole village rotates by a seeded angle. The generator checks every terrain sample under the proposed pad and its 12 m margin for water before grading. It reserves the spawn clearing and separates village cores. Locations are deterministic for a given seed and configuration.

The cached island contains `villages` with bounds, street centre lines with headings, paths, lamps and candidate trees. Each residential site keeps its normal ID, orientation and a village index. The building batches and door IDs work the same in either placement mode. `client/assets/roads.js` draws a single indexed mesh for the pavement, paint and paths on level ground. The constant `roadWidth` in `client/settings.js` measures the asphalt only. Sidewalks are 1.5 m wide and run along both asphalt edges. Entrance paths meet the outer sidewalk edge.

The Road to houses setting budgets extra road length for gaps between lots and extensions at road ends. Only roads with houses beyond their last junction can extend in that direction. A single street can extend in either direction. The generator tries shorter extensions and gaps before reducing building counts when a plan exceeds the available dry land. Each village records the ratio it achieved.

Cars use scattered placements outside village bounds. Villages have local streets only. The NPC lineup stands in the spawn clearing.

## Runtime

The server grades dry lots before placing vegetation and records each site's ID, position and orientation in the cached world. Door IDs in the session snapshot identify open doors and gates. Closing a door onto an occupant is blocked. The client renders shared batches for shells, glazing and doors, and the server checks movement in local coordinates. Flight collision follows the assembled parts, including lot rotation, the sliding gate position and the height of overhangs.

## Aircraft clearance

The server derives local collision boxes from each design once on first use. Ordinary parts and glazing block flight. Use `assembly().landing(...)` for level pavement that supports skids and `paint(...)` for markings that should have no collision. Both take the same arguments as `box(...)`. These properties travel with the part when a module is placed. The prison court and its apron are examples.

The gyrocopter uses a 1.6 m body radius and a 3.6 m main rotor radius. Angled pieces use enclosing boxes. Tail and rotor tilt are approximate. Doorways and wall openings still require enough clearance for the rotor. Player exits use the walking surface and wall checks. Run `node --test test/flight.test.js` to exercise the two-seat landing and clearance checks.

The eight designs share a kit. No interactive editor is included. For a different footprint, review the fixed pad margins in `lots.js`, placement clearances in `world.js` and the site lookup in `client/buildings.js`. Run `node --test test/components.test.js test/house.test.js test/medium-house.test.js test/burger-world.test.js test/buildings.test.js test/apartments.test.js test/prison.test.js` after editing the kit.
