# NPC actions and behaviours

The NPC system is deliberately a small server-owned action runner, not a script
written separately for each resident. A behaviour (called an **activity** in
the code) is a sequence of mechanics. The controller chooses an available
activity using the resident's preferences and walks through its steps at the
simulation tick rate. No LLM is required.

## Four layers

| Module | Responsibility |
| --- | --- |
| [npc-actions.js](../npc-actions.js) | Executable mechanics: validate action arguments and advance the action |
| [npc-activities.js](../npc-activities.js) | Data-only catalogue of named, composable behaviours; opportunity bindings |
| [npc-personality.js](../npc-personality.js) | Stable seeded preferences and deterministic selection randomness |
| [npc-controller.js](../npc-controller.js) | Generic actor state, eligible weighted choice, action sequencing, completion, retry and snapshots |

The population generator assigns each human a `preferences` object with a weight
from 1–100 for every catalogue interest. The values depend on world seed,
resident ID and activity ID, not order in the roster or catalogue. Adding a new
interest does not change existing ones, nor does it consume the world generator's
random stream. A high weight makes a resident more likely to choose that activity
when it is available; it does not mean a percent chance or a strict obligation.
A weight of zero (or absence) excludes an activity from voluntary selection.
Profiles are regenerated deterministically for an identical seed and ID, not
yet saved to a database. Animals do not have human preferences.

A resident may have interests without working mechanics; entries with no steps
cannot be chosen. The runnable home-based activities are `visitPub`, `workShift`
(a brief visit to an assigned workplace lobby, not actual work), and
`goForWalk`. Each uses the same reusable home-rest sequence: follow the switch
route if available, turn off lights, sleep in the assigned bed for 20 real
seconds, get up at its foot, switch lights back on, and wait five seconds before
the next loop. Routes and bed/switch bindings come from `planResidentRoutines`
and `routineOpportunity`. Up to six active actors, one per building, get a
validated opportunity. These accelerated loops do not follow the simulation clock
yet; true needs, shift schedules and more opportunity choices come later.

## Available actions

The registered IDs are the vocabulary for trusted server-authored activities.

| Action | Arguments in step | Behaviour |
| --- | --- | --- |
| `walkRoute` | `route` binding, `direction:1` or `-1` | Walk a validated waypoint path forwards/backwards, using annotated door edges and collision |
| `walkTo` | `point` binding | Walk to a nearby point in the same building and storey, accounting for the current doors and obstacles |
| `sit` | `seat` binding | Try the preferred slot, then the closest reachable available seat within 8 m; use shared reservations; retry when full |
| `wait` | `seconds` (real simulation seconds), optional `countdown:true` | Wait for the requested duration in simulation ticks |
| `getUp` | none | Wake or rise from a bed through the shared validated foot exit |
| `standUp` | none | Release the seat via the session's validated standing exit; wait if blocked |
| `useObject` | `target` binding, `verb:'turnOn'`, `'turnOff'`, `'sleep'` or `'lieDown'` | Use a reachable switch or reserve a reachable bed slot via the shared executor |
| `homeLight` | `verb: 'turnOn'` or `'turnOff'`, optional light binding plus homePoint | Follow the validated round trip to the home switch, operate it, and return to the bed foot; no-op when unavailable |
| `setDoor` | `door` binding, `open:true` or `false` | Set a nearby door's requested state using the session's door swing/actor checks |

For `walkRoute`, waypoints are objects with `x,y,z` in world metres, optionally
`door` for an outbound door-edge ID. The actor must initially be at the route's
first (forward) or last (reverse) point; the action does not teleport. General
cross-building routing beyond these authored home and destination entrances has not been added. `walkTo` uses the
local same-storey grid, not a route through arbitrary buildings or stairs.
A seat or switch binding is `{target:object.id,slot:slot.id}`. A door binding
is its established `legacyDoorId` (some older ones are numeric).

## Add a new activity

1. Add a new, stable key and label to `npcActivities` in **npc-activities.js**.
2. Define a `steps` array of registered actions. Step `label` values are optional
   debug messages. A completion label and cooldown are optional. A definition
   without steps remains a future interest, not executable.
3. Provide an **opportunity** at runtime only when the actor has the actual
   destination, path and target bindings required by that activity. The
   definition itself stays independent of the resident and world instance.
   `routineOpportunity(plan)` binds the generated trip, bed, home point and optional switch.
4. Test the sequence with at least two actors when it uses shared resources;
   verify completion, blocked/failed paths and regeneration. Do not introduce
   per-character branches in the controller.

For example, add a short break activity:

```js
takeBreak: {
  label:'Take a break',
  completionLabel:'Rested',
  cooldownSeconds:5,
  steps:[
    {action:'walkTo',point:'approach',label:'Walking to seat'},
    {action:'sit',seat:'chair',label:'Finding seat'},
    {action:'wait',seconds:20,label:'Taking a break',countdown:true},
    {action:'standUp',label:'Leaving seat'}
  ]
}
```

An opportunity provider resolves an installed seat and clear approach through
the building interaction API. For an actor already on that building's storey:

```js
const [x,y,z] = slot.approaches[0]
const breakOpportunity = {
  activity:'takeBreak',
  bindings:{
    approach:{x,y,z},
    chair:{target:object.id,slot:slot.id}
  }
}
// At spawn, supply opportunities in createNpcActor's third argument;
// later providers can refresh an actor's available choices between activities.
actor.opportunities.push(breakOpportunity)
```

Do not offer an arbitrary distant seat as a local walk. The provider should
resolve prerequisites (locations, opening hours, eligible jobs, route/approach)
before offering an opportunity. The action still checks collision/occupancy at
execution because a resource can become unavailable after it was selected.

When the activity is in the catalogue, new human records automatically receive
its preference weight. The selector considers only catalogue entries with
nonempty, recognized steps, valid bindings and positive weights. It draws
proportionally to the weights, using one weight per activity regardless of how
many destinations exist; it then selects one of that activity's ready
opportunities. The choice counter and seed make the sequence reproducible for
the same opportunities and history. No dynamic choice runs every render frame.

## Add a new mechanic

Add a new registered action in **npc-actions.js**. Use this contract:

```js
// Illustrative new action: pause for a requested number of simulation ticks.
// The existing wait action already covers this — no need to register it!
pauseTicks: {
  ready: step => Number.isInteger(step.ticks) && step.ticks >= 0,
  run({island,actor,step,bindings,memory}) {
    memory.remaining ??= step.ticks
    if (memory.remaining > 0) memory.remaining--
    return memory.remaining === 0 ? 'done' : 'running'
  }
}
```

- `ready(step,bindings)` verifies that the action is executable in principle
  and that its required binding/configuration values exist. It is called at
  selection, must be side-effect free, and should reject invalid values.
- `run({island,actor,step,bindings,memory})` executes at most one simulation
  tick. Return `'running'` to continue on a later tick (including waiting for
  a blocked resource), `'done'` to advance, or `'failed'` to end this activity
  without running its later steps. The controller waits before selecting
  again after failure or when no activity is available.
- `memory` is fresh for each step of each actor. Do not mutate the definition,
  binding data or generated resident record. Store transient route indices,
  timers and retries in memory.
- Use `actor.state` for debug status and `actor.next` for a live next waypoint.
  The controller advances at most one action per tick so successive movement
  actions cannot move an actor twice in one tick.
- Put actual shared-world mechanics in the validated session/interaction
  APIs. For example, extend `Island.performAction` and the common pose rig to
  support lying down before registering a new lie-down action. Keep the
  reusable mechanics separate from preferences and activity recipes.
- An action should leave shared resources in a valid state. Use normal
  stand-up/release operations to clean up a seat or other resource before
  returning failure; never bypass reservation rules. Transient blockers
  should use bounded retry intervals where pathfinding is expensive.

The `Island.npcActors` map is keyed by NPC ID, independently of connected
players. The same slot, door and gesture executor handles both. The server
advances active actors only while a player is connected, with isolated
per-actor action state. Regeneration replaces the map and clears reservations;
joining a client does not restart an active NPC's routine.

Up to six selected residents have active actors, with one per residential building.
Other housed residents occupy their beds as dormant static sleepers (the client
renders them nearby); residents without an assigned bed remain roster records.
Expanding toward a fully active town requires additional opportunity providers,
scheduling and crowd handling, not a second activity interpreter.

The debug HUD (N) displays the current activity and action ID. Static interests
and route data are sent with the world, not repeated in each simulation snapshot.
The snapshot sends the live movement/pose, action status, activity, countdown and
next waypoint as relevant. `cycles` counts finished activities; in the demo the
completed activity includes an outing and the return-home sleep/wake sequence.

## Verification

Run `npm test`. `test/npc-controller.test.js` demonstrates deterministic
preferences, weighted selection, two actors executing the same behaviour,
light-switch and door actions, and adding a new test mechanic without editing
the controller. `test/npc-navigation.test.js` covers the complete pub trip,
occupied/stolen seats, late joining, waiting and regeneration.
