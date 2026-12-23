# Interaction metadata

Interaction metadata describes **what** a human player, scripted NPC or AI boss could do
with an object, and **where** to do it. Executable actions include doors, light switches, seating, sleeping/lying, work, exercise, curtains and refrigerator doors. Scripted NPCs also reuse validated approaches for inspection and household tasks. Some declared actions are still metadata or cosmetic poses; see [NPC behaviours](BEHAVIOURS.md) for the current runner.

All 30 shared furniture factories provide it, and existing furniture placements inherit it
automatically. Existing doors (including apartment, sliding and prison doors) are exposed
through the same query API; their proximity interaction and multiplayer door IDs are unchanged; activate with left-click.
Generated residential beds expose stable sleeping slots; apartment beds also carry the unit number and residence ID.

## Object and slot format

An assembly has an `interactions` array alongside `parts`, `panes`, `walls` and `doors`.
An interaction object has a unique placement-local `id`, a `model` catalogue key,
an `initialState` dictionary of primitive default values, and one or more `slots`.
Slots have a unique ID within the object. Each seated or lying slot represents room for one
character; seated and lying slots are reserved by the authoritative session, including owned residential beds and temporary patient admissions. A booth has four seats (two per side), and
each standalone bench has one, two or three independent seats based on installed length (three from 2.1 m, two from 1.4 m). Standing usage slots describe a single work position, not a capacity
limit on who can stand nearby.

A chair's default local slot is approximately:

```js
{
  id:'seat',
  actions:['sit','standUp'],
  pose:'seated',
  anchor:[0,.45,0],
  facing:[0,0,-1],
  approaches:[[0,0,-.66],[-.66,0,0],[.66,0,0]]
}
```

- Units are metres, Y up, X/Z horizontal. The anchor is the physical contact/target point
  (seat top, mattress top, work surface or control), **not** the character's root or pelvis.
- `facing` is a horizontal unit vector. For a seated pose it points forward; for a lying
  pose it points toward the head. Standing actions can face the contact point from the selected
  approach, rather than relying on the default facing vector.
- `approaches` are candidate standing positions on the same floor. Geometry and interaction
  anchors use the same resizing, rotation and translation. Mounted equipment shifts the anchor
  vertically by `baseY`, but its approach stays on the floor. The furniture helper keeps a
  fixed clearance from scaled furniture edges.
- The resolver filters candidates with the current building's walking collision and a
  0.30 m character radius, then snaps their Y to the walking floor. An empty list means no
  authored clear endpoint in that placement. This is an endpoint check, **not** proof of a
  reachable path, room permissions, unobstructed line of sight, arm reach or pose clearance.
  Doors may have two sides; either side can be blocked.
- Bed slots specify an explicit `exit` at the foot, transformed and collision-checked like an approach. Sleeping is only enabled when this exit is clear; get-up rechecks it before moving the actor.
- `initialState` describes defaults only. The live door state still comes from the existing
  session `openDoors` set. Building lighting uses `offLights`; curtain and refrigerator state also drive visible changes. Other appliance declarations need an explicit executor.

The action vocabulary in `client/assets/buildings/interaction-kit.js` is:
`sit`, `standUp`, `lieDown`, `sleep`, `getUp`, `use`, `inspect`, `cook`,
`turnOn`, `turnOff`, `open`, `close`, `work`, `exercise`. These are stable identifiers, not UI labels.
Extend that list deliberately as new objects need additional actions.

## Place an existing object

No special code is needed for normal furniture placement. Use an explicit semantic ID
for objects whose identity should survive a layout edit.

```js
import { assembleModules } from '../client/assets/buildings/kit.js'
import { furniture } from '../client/assets/buildings/furniture.js'

const bedroom = assembleModules([
  {name:'domesticBed1',id:'main-bed',x:-2,z:-3,turn:1},
  {name:'chair',id:'reading-chair',x:2,z:1}
],furniture)
```

The same rules apply to `assembly.add(module,x,z,turn,id)`. Nested module names scope
the object ID. When an ID is omitted the module name, local coordinates and quarter turn
form an order-independent fallback. Moving a fallback placement changes its ID.
Changing a catalogue model also changes the model's leaf ID. Use explicit names and keep
them stable if eventual saved-world migrations need to preserve identity; generated site IDs
are stable within their island/revision, not across arbitrary regeneration. Duplicate
interaction IDs inside an assembly are rejected.

Manual upper-floor copies must also copy interaction records. Use
`placeInteractions(floor.interactions,{y:floorHeight,prefix:'floor-2'})` from the interaction kit
when using `atHeight(floor.parts,floorHeight)`; do not rely on part offsets alone.
The hospital and apartment code provide examples.

## Add a new catalogue furniture model

Create the geometry and collision using the existing furniture kit. Add a matching definition
in `furniture-interactions.js` keyed by the factory name. Use the authored default dimensions
for anchors and approach edges; the factory attaches the definition using actual validated size
and mount options. Choose actions that make sense for the object rather than adding every action.
Specify each independently usable seat or bed slot. If a new object is purely decorative, it
does not need an interaction definition; use an ordinary component module.

For a standing computer, prefer the screen/operator side and check approaches in the actual
desk layout. For a bed, author the head direction, side approaches and a clear foot approach/exit. For cabinetry or controls,
specify the accessible face of the fixture. If a module's supporting furniture, wall or other
objects obstruct all candidates, adjust the authored approaches or placement; never turn off
collision just to make a metadata test pass.

## Add another kind of object

The shared light switch in `client/assets/buildings/light-switch.js` uses the same metadata
without belonging to the furniture catalogue. Other objects can use the same pattern:

```js
import { assembly } from '../client/assets/buildings/kit.js'
import { interactionObject } from '../client/assets/buildings/interaction-kit.js'

const lightSwitch = assembly()
// Add the visible switch geometry here.
lightSwitch.interactions.push(interactionObject('switch','lightSwitch',[{
  id:'toggle', pose:'standing', actions:['turnOn','turnOff'],
  anchor:[0,1.2,0], facing:[0,0,1], approaches:[[0,0,.65]]
}],{powered:false}))
// Example: room.add(lightSwitch,2.5,-4,0,'hall-light')
```

For the working switch, `buildingSwitch(type)` provides the mounted geometry and interaction
slot, and `buildingCircuit(site)` provides a unique site-level circuit ID. The resolver attaches
that circuit ID to the switch. The session owns the off-circuit set, and the renderer maps that
ID to the building shell, glazing and emitter table. Never use a visual mesh name or
client-provided circuit ID as authority. Custom circuits and fixture-level switching are later work.

## Query the placed world

Both server and browser can import `siteInteractions(site)` and the lazy
`worldInteractions(world)` iterator from `client/buildings.js`. These resolve the
placement-local catalogue to world-space anchors, directions and candidate approaches using
the actual generated site's translation, elevation, quarter turn or arbitrary yaw.

```js
const objects = [...worldInteractions(world)]
const seats = objects.flatMap(object => object.slots
  .filter(slot => slot.actions.includes('sit') && slot.approaches.length)
  .map(slot => ({target:object.id,slot:slot.id,approaches:slot.approaches})))
```

## Working player actions and future NPC reuse

Aim at a mattress from a clear approach and click **Sleep** (or **Lie down**
for medical exam beds). The server validates aim and range, reserves that
lying slot and publishes `lying:{target,slot,height,yaw,approach,sleeping}`.
Double beds have two independent slots. Click or movement wakes the
actor and places them at the validated **foot** exit, never inside the
adjacent wall. A blocked exit is rechecked rather than bypassed. This uses
a simple shared supine pose, not a timed sleep simulation or clock skip.
NPC behaviour definitions can use `useObject` with `verb:'sleep'` or
`verb:'lieDown'`, followed by a wait and `getUp`, after routing to the
bed. Active residents now follow a clock-based bedtime schedule. Hospital ward beds offer Lie down rather than a job. A temporary routine can reserve
a real bed slot before travel, using the same shared occupancy authority; a
player cannot take a bed reserved for an incoming patient.


In first person, capture the pointer, approach a switch or seat and aim the crosshair at
it. The prompt shows **Click · Turn lights on/off** or **Click · Sit**. Left-click sends
a revision-scoped `{type:'action',action:'turnOff',target:object.id,slot:slot.id}` (or `turnOn` / `sit`).
The server independently checks the actor's aim and range, supported action, same-storey
approach and collision clearance. Turning on or off is idempotent. Click while seated or move to stand up; the server picks a collision-clear exit. Left-click also opens doors or boards
vehicles when standing. Occupied seats cannot be taken by another player; disconnect or
regeneration releases them. The authoritative occupancy query is
`Island.seatOccupied(targetId,slotId)`.

`Island.performAction(id,action,targetId,slotId)` is the authoritative action path used by the
player command handler after aiming validation. It resolves the target through
`nearbyInteraction` in `interaction-runtime.js`, checks proximity and walkable approach, and
updates only server-owned state. NPC controllers route an actor to the same
approach and invoke this validation/execution path (currently actor lookup is the player member
map plus the server-owned active NPC map). Do not accept arbitrary instructions or
positions from an LLM. See [NPC actions and behaviours](BEHAVIOURS.md) for the shared runner and mechanic authoring contract.

For nearby seat fallback, `planNearbySeat(world,p,openDoors,occupied,range,verb,order)` in
`navigation.js` takes the actor's standing pose and an occupancy callback, with an
8 m default search radius. Candidates use the same building and floor; nearest
distance is the default ordering, while a venue seat list supplies a seeded
per-attempt preference order and a venue-wide (or bounded indoor) radius.
Each candidate must have a collision-clear route to an executable approach
under the current door state. The return value includes
the target/slot IDs, walking waypoints and starting route index. The shared `sit` action rechecks occupancy twice per running-world second while approaching, retries at one-second intervals
when no seat is free, executes `performAction` only on arrival. The shared leisure runner returns from the seat exit to the main route and can request a worker-planned redirect when a venue is full or closed. No reservations are made until someone sits;
two actors arriving at the same slot cannot both claim it. This local planner
does not implement whole-world replanning; soft NPC avoidance is applied separately by the movement layer.

The common articulated rig consumes a timed `point:{target,weight}` gesture and a
`seated:{target,slot,height,yaw,approach}` pose from snapshots; the left shoulder aims toward
the target and blends back to the normal pose. The seated root is snapped to the authored
seat and the camera lowers. This is a reusable simple pose, not inverse kinematics or a
continuous sit/stand transition. Other models using the same rig can consume these fields
as active NPCs do today.

One front-entry master switch controls all lamps, signs and window glow on each house
(including Medium Houses), Pub and Burger World. Apartments 1 instead has ten independent
unit switches, two per floor, mounted inside their respective entry doors. Each controls
its living-room, kitchen and bathroom fixtures as well as its window and patio-door glow.
Shared lobby, stairwell and entrance lighting remains on; the former building-wide
switch is removed. Switchable fixtures start on, including daytime; window glow still
fades with dusk. Hospital and police fixtures remain powered at all times. Street lighting follows dusk. Ordinary dining restaurants, pubs, schools and furniture stores use first/last employee occupancy to switch lights and entrance lock/sign state; round-the-clock facilities use shift staffing rather than this closing policy. Active residents operate home lights at bedtime/wake-up and on first arrival/final departure. Private house porch lights have an 80% chance to follow actual master-circuit transitions. The first player to act does not gain ownership
or special permissions; those rules belong to a future simulation.

Apartment switch objects carry `unit` (101–502) and `residenceId` (for example,
`apartments1:3:201`), which matches the existing population residence ID. The circuit
is `apartments1/3/unit-201` for this example. An NPC can find its switch by
matching its home to `residenceId` and then execute `turnOff` or `turnOn` through the
same action interface. The shared unit definitions in `apartments.js` drive the unit
numbers, signage and population assignments. Circuit index zero means always-powered
common space; indices 1–10 select the corresponding unit for fixtures and glazing.
Keep those mappings aligned if changing the floor plan. The light grid tests
architectural blockers (including opaque doors in their current pose) before adding
direct lamp light, so closed-off units are isolated from neighboring fixtures. Ambient
light and light through genuine openings can still illuminate a switched-off room.

Objects are derived on demand from the same world/site definitions and modules. The interaction catalogue does not duplicate objects in the island JSON. The working
switch adds three box parts per circuit; snapshots carry off-circuit IDs and other compact shared state, including door/curtain/fridge changes, active seats, reserved work slots and short-lived gestures, not the full catalogue. A door object exposes its established `legacyDoorId`, so the shared executor uses existing door state instead of creating parallel door state.

## Job stations

Use the existing interaction **slot** as the workstation. Work metadata belongs
to the installed building object, not every copy of its furniture model. Add
placements in `client/assets/buildings/job-stations.js` via `attachJobStations`,
which runs before the local-to-world transform. Each role and zero-based
`jobIndex` must match an authored physical station in client/workplace-shifts.js; multiple shift jobs may share the same station. Add the
`work` action and `jobRole` / `jobIndex` to an existing seated or lying slot
when appropriate. For standing jobs add a distinct slot with an aimable
`anchor`, collision-clear `approaches`, normalized `facing` and
`pose:'standing'`. Coordinates are local metres; the anchor is what the player
aims at, the approach is where the actor stands. For beds use the foot exit.
An optional `roundTo` is an ordered array of installed-object local IDs (or
a single ID for a one-stop route). Navigation resolves clear approaches and
plans each leg plus a return to the base. The hospital circuits visit all six cart/bed pairs on three ward floors; ground-floor exam beds are separate. Nurses always use carts; doctors use a validated bedside detour when a patient is present, otherwise the cart. Day/night team bases are distinct to
permit overlapping shifts. For new building types add any portal/stair connectors
required by `workplaceRoute` and verify the commute in both directions.

NPCs reserve dedicated slots before walking to them (shared shift stations are claimed on arrival); players can aim at a free slot and
left-click **Work as [role]**. Both use the same authoritative reservation and
work routine. A seat/bed used for work is also unavailable to ordinary sit/lie
actions. Click, movement or disconnection releases player work; NPC release
happens at shift end. A player taking a reserved NPC's job is rejected. Do not
put work metadata on showroom copies of furniture or invent new furniture mesh
parts solely for station logic. Test both aim and the complete route, including
door and stair transitions, work pose, release and return.

## Validation

Run `npm test`. The interaction tests cover all 30 factories, repeat/nested assembly,
resize and mount options, arbitrary site yaw, explicit identity, duplicate IDs, all existing
building types, clear approach endpoints, ward floor elevation, apartment door IDs and a
custom future switch. Action tests also cover all switch placements, aim selection of
existing seats, live session state, reservation/exit, fixture-table isolation and shared rig
pointing. Apartment-specific tests exercise ten private circuits, rotated approaches,
residence IDs, multiple buildings, common-area lighting and the per-unit render attributes.
The browser asset smoke test covers the new module imports. When
adding objects to a layout, test the actual placed building and inspect it in a browser;
endpoint tests cannot validate a future animation or NPC route.

## Residential curtains (v98)

All authored wall-window panes (residential and nonresidential) have a stable `curtain-N` object and
open/close/inspect slot. The built-in window glass is still the same
instanced geometry: open glass retains 28% opacity and closed glass uses
95% opacity as of v100, with a muted seeded curtain colour and reduced
window glow. Open glazing and closed curtains use two masked rendering passes over the
same instanced geometry and attributes, not per-home meshes. Closed curtains
write depth before transparent glass and NPC name tags; open glazing does not
write depth. Foreground tags remain readable while tags behind closed curtains
are occluded. This adds one shared draw batch per curtain-capable design (or
spatial chunk). The shader uses a four-word exact 24-bit instance mask and
a per-pane vertex selector (capacity 96 windows per design); spatial batches
copy the same attribute. Private windows start with a deterministic seeded
50/50 state, while lobby/stairwell/common windows start open. A resident prefers curtains closed at privacy >= 50, independent of each pane's initial state.
Nonresidential windows start open. Each building gets one colour; apartments
use independent colours per private unit and one shared colour for common areas.
A shared 16-colour palette and two 24-bit packed instance words encode up to
12 colour groups; no colour state travels over the network.

Aim at a reachable wall window and click to toggle it. The player and
NPC use the same validated standing approach and state executor. All six
apartment stairwell designs have verified visible approaches; opaque walls
still block interaction. Moving glazed patio **doors** and decorative roof
clerestory glazing are not operable wall windows and retain their
original glazing. Changed state is server-authoritative; each peer gets
only changed building masks and late joiners receive the current overrides.
No default window records are sent repeatedly.
