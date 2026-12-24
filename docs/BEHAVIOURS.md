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
cannot be chosen. The runnable activities include `visitPub`, `visitRestaurant`, `visitPark`, `visitChurch`, `visitGym`, `homeTask`, `inspectSurroundings`, `workShift`
(reserve and attend an assigned furniture work station; medical staff make rounds), `goForWalk` and
`sleepAtHome`. Scheduled outings follow their route until the scheduled end and return home; voluntary leisure uses a bounded trip, dwell and return budget. `stayHome` is a low-priority executable preference: relax
in an available private seat between scheduled obligations. Sleep is a
separate nightly obligation: follow the switch
route if available, turn off lights, sleep in the assigned bed until wake-up,
get up at the foot and turn lights back on.

## Individual walking speeds

Each human record stores `walkingSpeedPercent`, a stable seeded draw from
85.0% to 105.0% inclusive in 0.1 percentage-point increments. The shared
base speed is 1.8 m/s (range 1.53–1.89 m/s). The actor computes its speed
once at creation; it stays the same for commutes, stairs, work rounds,
seat detours, hospital stays, home relaxation and every other shared walk
action. Park, lunch and home-rest round-trip time budgets use that same
actor speed. Player-assisted jobs retain the previous base pace.
The navigation panel displays the selected resident's percentage from
their static record; no extra movement snapshot fields are needed.
Speed variation and avoidance are independent; random speed draws can repeat.

## Local pedestrian avoidance

Every shared NPC walk uses the existing `walkPoint` movement layer. The server
refreshes a two-metre spatial hash of active human residents every 12 simulation
ticks (10 Hz); proximity queries return live actor references on a similar
floor elevation (within 0.6 m). Only moving residents steer. Seated residents
are considered nearby obstacles, lying residents and vehicle passengers are
excluded, and manual player movement is unchanged.

Within roughly 1 m of a resident in the walking direction, try a local lateral
offset of up to 0.65 m, preferring the right side in head-on encounters and the
side away from an off-centre neighbour. Within 0.5 m reduce speed to 65%.
Brief local collision probes use the existing terrain, architecture and vehicle
checks and verify a return to the original line. If one side is obstructed,
try the other, then continue straight rather than deadlock. The actor gradually
returns to the original line. Door/stair edges, shift-takeover approaches and
the last 0.45 m of waypoints remain precise; stationary NPCs are never pushed.
This is soft spacing, not solid body collision or guaranteed separation: narrow
passages and occupied exact destinations can still overlap. No route search,
waypoint changes, worker requests or extra network fields are required.

The reusable `NearbyResidents.query(actor, range, vertical)` API in
`npc-nearby.js` is reused for social encounters. The separate conversation
controller checks combined chattiness, visibility, cooldown and availability.
Do not start conversations from the steering code. See Nearby resident
conversations below.

### Walking-route recovery

Ordinary human `walkRoute` legs and planned seat/point detours monitor
meaningful progress in canonical 120 Hz ticks, independent of the chosen
NPC cadence. At 0.5 s stalled, suspend local avoidance; at 0.75/5/10 s try
a local exact waypoint, nearby ordinary rejoin point and the farthest
ordinary anchor before an annotated edge respectively. Long segments
can rejoin along their centreline; longer outdoor searches use the existing
outdoor planner. Probe a swept 1–3 m fan in eight directions before
fine-grid search. A resident inside the outdoor planner's stricter
clearance margin may walk to a valid navigation anchor. If a full route
still fails, a bounded temporary escape step can move sideways or
backwards toward free space and then hold while replanning. Recent
positions are excluded and temporary escapes are limited to three per
cycle. They do not complete a waypoint or release a reservation.
The worker returns only a proposal: the same collision
executor must physically reach the rejoin point before the index advances
in either direction. Route bindings and interaction/reservation semantics
remain unchanged. Protected door, stair and elevator edges are never
bypassed. If the obstacle persists, the actor remains visibly blocked
and retries with backoff; no teleport or pretend completion. Existing
higher-level command/seat/unhoused fallbacks still apply on exhausted
attempts. B shows global active/pending recoveries, outcomes, fan/grid/outdoor/bridge rejoins, escape moves and worker cost.

## Daily timetables

`npc-schedule.js` supplies every human record with `schedule`:
`{wake,bed,work,lunch,walk}`. Times are civil minutes since midnight; each
outing window is `{depart,end}`, and `work` is null for people without jobs.
Stable salted draws vary wake, commute, end and bedtime without altering
identities, preferences or the world seed stream. Bartenders depart 13:30–14:30
and finish at 02:00 the next morning, with later sleep/wake windows; pub janitors
retain ordinary hours. Overnight ordinary jobs reuse the recurring civil-window controller.

`residentOpportunities(plan)` supplies the route and home-sleep opportunity
for the bounded active group. `chooseScheduledActivity` checks the shared
world clock when idle, chooses work and sleep regardless of preference weight,
and uses weighted selection for eligible voluntary activities. It binds an
absolute `untilMinute` deadline at selection. The outing is marked started
for that day so it cannot start twice; expired outings are not replayed.
A bedtime takes priority over a new outing, but an ongoing return trip is
allowed to finish. The game's day counter changes at dawn, so
`scheduleClock` treats 00:00–05:59 as the end of the previous dawn-based day.
This makes absolute minutes increase monotonically across both midnight and dawn.

Only the active actors (up to 1,000 total reachable housed residents, including all shift workers) execute their timetables. The other residents have the same schedule data but are
dormant for now. The island clock pauses when the last player leaves. Use
**N** to see every resident's current activity and select their remaining
movement route. Timetable and wait-deadline data remain server-side. Work routes are limited to the existing provider;
ordinary hospitality hours, workplace opening/closing and reusable role-specific rounds are implemented; general crowd navigation is not. A missing work route retains a valid home exit and permits voluntary leisure instead. All active residents can
choose registered leisure visits during gaps between obligations.

### Residential leisure

The generation worker calls `homeSeatRoutes` to discover the installed
`sit` slots in each residence, on the bed's storey, with collision-checked
routes from the home route origin. Apartment furniture must carry the
matching `residenceId`; unscoped lobby furniture is excluded. Houses can
supply ordinary private seats. The reusable `restAtSeat` action consumes
these precomputed routes without any runtime path search. It selects an
unoccupied slot, walks to the approach, sits and relieves comfort need,
stands up and follows the route backwards. If the seat is taken before
arrival, it returns rather than teleporting or wandering to a different unit.
No opportunity is supplied if there is no reachable seat.

After work, sleep and leisure checks, the scheduler fills free time with
up to 90 civil minutes of relaxation (up to 45 for unemployed residents), based on the resident's existing
`stayHome` preference. It shortens the session to allow a walk back before
the next scheduled commitment and leaves a brief idle interval between
sessions so temporary routine providers can admit residents at their home
route origin. A pending leisure route is allowed to finish before starting
home relaxation. Homes with no private seating keep the previous idle
fallback. The player and NPCs share the same seat occupancy and posing
rules.

## Available actions

The registered IDs are the vocabulary for trusted server-authored activities.

| Action | Arguments in step | Behaviour |
| --- | --- | --- |
| `walkRoute` | `route` binding, `direction:1` or `-1` | Walk a validated waypoint path forwards/backwards, using annotated door edges and collision |
| `walkTo` | `point` binding | Walk to a nearby point in the same building and storey, accounting for the current doors and obstacles |
| `sit` | `seat` binding, optional `seats` list and `until` deadline | With a venue seat list, generate an independent seeded preference order and try reachable available places; without a list, try the specified slot then nearest within 8 m. Shared reservations and bounded retries apply. |
| `claimWork` | `station`, `until` bindings | Reserve a dedicated job station before commuting; defer claim to arrival for shared shift stations |
| `arriveWork` | `station`, `until`, prepared handover approach | Wait nearby for an occupied shared post to clear, reserve it and walk to it; ordinary dedicated jobs skip this step |
| `doWork` | `station`, optional `until` | Adopt the station pose or repeat its door-aware rounds, release at end |
| `waitUntil` | `until` binding (absolute world minute) | Wait for a shared clock deadline; pauses with the island clock |
| `wait` | `seconds` (real simulation seconds), optional `countdown:true` | Wait for the requested duration in simulation ticks |
| `getUp` | none | Wake or rise from a bed through the shared validated foot exit |
| `restAtSeat` | `seats`, `until` bindings | Follow a prepared private-seat route, use the shared sit/relax/stand actions, then reverse the route; retry only at the next idle opportunity |
| `standUp` | none | Release the seat via the session's validated standing exit; wait if blocked |
| `useObject` | `target` binding, `verb:'turnOn'`, `'turnOff'`, `'sleep'` or `'lieDown'` | Use a reachable switch or reserve a reachable bed slot via the shared executor |
| `homeLight` | `verb: 'turnOn'` or `'turnOff'`, optional light binding plus homePoint | Follow the validated round trip to the home switch, operate it, and return to the bed foot; bedtime does not switch off while another active housemate is awake; no-op when unavailable |
| `setDoor` | `door` binding, `open:true` or `false` | Set a nearby door's requested state using the session's door swing/actor checks |

For `walkRoute`, waypoints are objects with `x,y,z` in world metres, optionally
`door` for an outbound door-edge ID. The actor must initially be at the route's
first (forward) or last (reverse) point; the action does not teleport. General
cross-building routing beyond the worker-planned routes between homes, leisure destinations and job stations has not been added. `walkTo` uses the
local same-storey grid, not a route through arbitrary buildings or stairs.
A seat or switch binding is `{target:object.id,slot:slot.id}`. A door binding
is its established `legacyDoorId` (some older ones are numeric).

A private house's existing switch also gives its porch an 80% chance to
follow each actual master-circuit transition, in either direction, when the
porch is in the opposite state. The shared server action handles this for NPCs
and players; blocked or redundant home-light actions do not reroll. No
separate NPC task or route is required.

Physical home and workplace occupancy is independent of activity selection.
`lighting-occupancy.js` tracks each resident's private home and assigned
ordinary workplace, including lunch and temporary-override travel. No route
detours, new behaviour steps or global per-tick building search are needed.
Empty-home and first/last worker transitions use the same power executor as
the manual switch. Sleep still uses the existing validated bed/switch routine.

## Add a new activity

1. Add a new, stable key and label to `npcActivities` in **npc-activities.js**.
2. Define a `steps` array of registered actions. Step `label` values are optional
   debug messages. A completion label and cooldown are optional. A definition
   without steps remains a future interest, not executable.
3. Provide an **opportunity** at runtime only when the actor has the actual
   destination, path and target bindings required by that activity. The
   definition itself stays independent of the resident and world instance.
   `routineOpportunity(plan)` binds the generated trip, bed, home point, optional switch and optional job station.
   For a scheduled outing, register its window in `scheduleWindow` and set
   `scheduled:true` on the supplied opportunity; use `waitUntil` or a deadline-aware action such as `doWork` for the deadline.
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

Up to 1,000 total selected residents have active actors. Every role and shift counts toward this same limit.
Other housed residents occupy their beds as dormant static sleepers (the client
renders them nearby); residents without an assigned bed remain roster records.
Expanding toward a fully active town requires additional opportunity providers,
scheduling and crowd handling, not a second activity interpreter.

The debug HUD (N) displays the current activity and action ID. Static interests
and route data are sent with the world, not repeated in each simulation snapshot.
The snapshot sends the live movement/pose, action status, activity, countdown and
next waypoint as relevant. `cycles` counts finished activities, including outings, home routines and sleep/wake sequences.

## Route simplification

Outdoor routes in `navigation.js` still use weighted A* to favour generated
sidewalks, connecting paths and rural dirt paths. `route-smoothing.js` runs
once after the grid search. It removes collinear intermediate points and tries
bounded lookahead shortcuts within the original route corridor. A shortcut
must not increase sampled distance off preferred paths or on ordinary
ground, using the physical strip widths rather than A*'s grid-weight
padding. The original swept collision, prop clearance, dry-ground and
height checks validate the full segment. If a shortcut fails, retain the
original safe route edge. Inside buildings the existing same-storey
connector smoothing is unchanged; door edges, authored staircase waypoints
and exact approach/exit positions are not passed to the outdoor simplifier.

The actor reuses the resulting path for its daily routine and reverse
journey; no per-tick route simplification is necessary. This improves
appearance and reduces turns and stored points. It does not implement
runtime rerouting or curved turns; the separate movement layer handles soft pedestrian spacing. The route is sent with
the world payload, not every snapshot, so packet-rate savings are limited.

## Verification

Run `npm test`. `test/npc-controller.test.js` demonstrates deterministic
preferences, weighted selection, two actors executing the same behaviour,
light-switch and door actions, and adding a new test mechanic without editing
the controller. `test/npc-navigation.test.js` covers the complete pub trip,
occupied/stolen seats, late joining, waiting and regeneration.
`test/route-smoothing.test.js` exercises angled sidewalks, path/road/ground
constraints, actual prop/water/slope clearance, endpoint and staircase
preservation and forward/reverse movement on simplified routes.


## Job stations and reusable work routines

`workShift` composes `claimWork → walkRoute → doWork → walkRoute (reverse)`.
The provider binds the exact station for the resident's assigned job role and
zero-based physical station index (not just the building entrance). See [interaction authoring](INTERACTIONS.md#job-stations)
for station metadata. `workplaceStation` in navigation.js resolves a collision-
checked entry, work pose, and optional round trip using links between real door
approaches and authored hospital stair flights. Work stops at the clock deadline
(or completes the current round and returns to its base first). The actor then
releases the station and walks home. If occupied, it retries the claim at home
once per second for a dedicated station; shared shift stations defer the
claim to the work step at the validated approach so relief can arrive while
the incumbent works. A waiting shared-station employee returns home normally
when the shift expires.

The player uses the same `doWork` action and reservation; omitting the deadline
lets a player role-play until cancelling. A work state includes target, slot, role
and current status. No special actor-specific AI or job animations are required.
Keep actual medical treatment, payroll, general crowd navigation and unhoused-resident
routines out of this slice.


### Reusable workplace shifts and multi-stop rounds

All role definitions live in [client/workplace-shifts.js](../client/workplace-shifts.js), re-exported by the server-facing workplace-shifts.js.
A simple `{role:'Teacher',capacity:2}` keeps the usual seeded daytime schedule
(two distinct physical stations; bartenders retain their later schedule).
For explicit shifts use `shiftedRole(role, shifts, {handoverMinutes})`.
For example, the `sharedDayNight` helper defines the same station indices for both teams. The current police Officer definition is equivalent to:

```js
shiftedRole('Officer', [
  {...dayShift, stations:[0,1]},
  {...nightShift, stations:[0,1]}
], {handoverMinutes:120})
```

This creates four employment slots for two physical desks, **not** four new
residents or desks. Both teams count toward the same population and 1,000-active
limits. The police Receptionist uses station 0 in both shifts, and the four existing prison guard positions use
`stations:[0,1,2,3]` for each team. These are the default 24-hour staffing
definitions as of v60; all three roles use the same 120-minute relief grace.
As of v61, prison station 0 is the office chair paired with the new checkpoint
desk and terminal; the other three stations retain their standing yard poses.

Each ordered shift has a unique `id`, inclusive integer range pairs
`wake`, `depart`, `end`, `bed` in civil minutes, and `stations` (zero-based
authored physical station indices for the corresponding posts). Times may
extend beyond midnight, or wake before midnight of the departure day.
Ranges must be ordered with work entirely between waking and bedtime and
sleep before the following wake. The scheduler uses salted per-resident
draws and `recurringWindow` for work and sleep, including midnight and dawn.
Any number of shifts and different station counts are supported; put the
shift definitions in chronological relief order. `handoverMinutes` defaults
to zero; enable it for consecutive overlapping teams. The same position
within the next shift's stations array is that post's successor (a missing
position has no relief link).

The generated job definition has `capacity` equal to the total employment
slots, plus its `shifts` and `positions`. A resident's assignment has unique
`id` + `slot`, and for explicit shifts also `station`, `shift`, and any
`sharedStation`, `reliefSlot`, `handoverMinutes` fields. Dedicated station
claims occur before departure; shared desks are claimed only on arrival,
so a successor can commute while the outgoing worker still owns the desk.
At the scheduled end `waitForShiftRelief` permits bounded overtime until
the active successor is working at a distinct station, or arrives at the
shared post's waiting position. A seeded 1.05–1.40 m standing offset is
planned during generation, preferably beside rather than on the departure
route. Narrow layouts can fall back to a validated approach farther away.
The waiting employee faces the incumbent and displays Waiting for shift
relief; they do not claim the work slot until the incumbent releases it and
physically clears the approach. If their own shift expires while waiting,
they reverse the arrival route home. A missing/unreachable/inactive
successor does not extend duty beyond the existing grace period. A player
occupying a station does not automatically leave for a shift change.
Hospital employees with separate posts keep their existing overlapping shifts.
This is not general crowd avoidance; transient overlaps in narrow aisles
remain possible. The handover uses standing positions, not additional seats.

Prison gate and door opening is enforced by the server for NPCs, including
command-driven routes and rollback requests. Only a resident employed at
that particular prison may open its doors, on or off shift; civilians,
staff of other workplaces and staff of other prisons cannot. Human players
retain manual access; an already-open door is not an NPC-proof barrier.

Hospital definitions retain separate day/night physical carts and counters
(one doctor, two nurses and one receptionist per shift) and 120-minute
handover grace. At world generation an on-duty shift worker initializes at
an available station regardless of building type; all later commutes are
walked. The Doctor role has a reusable `requiredGender: "male"` constraint;
Nurse has `requiredGender: "female"`. Fill gender-constrained jobs before
unrestricted jobs from the same local roster, leaving impossible slots
vacant. No cap exemption applies.

The station provider can supply `rounds`, a sequence of legs, each with a
collision-validated `route`, facing `anchor` and (between stops) a validated
`back` route to the base. One final leg has `base:true`. `doWork` visits each
stop, pauses, and loops. At a shift deadline it completes the current leg then
uses that stop's return route instead of finishing the entire circuit. Keep
movement and door actions in the shared walker, never teleport between floors.

Clinical rounds use the same station and leg structure with optional
`clinical` metadata identifying the crash cart and its paired ward bed.
Nurses always check the cart with the existing computer pose; doctors
use a prevalidated bedside route when an actor is actually lying in that
bed, not merely holding a reservation. They perform a short examination
pose, then retrace the bedside route to the cart waypoint before continuing
rounds or leaving for a shift/break. If a patient leaves before the doctor
reaches the bed, the doctor returns to check the cart. No live path search,
new NPCs, per-tick occupancy scan or new network field is needed.
Ground-floor exam rooms remain available as examination furniture but do
not participate in the six-cart clinical circuit.


## Lunch breaks and needs (v68)

Every resident with a work window (including school roles) has
a seeded `schedule.lunch:{depart,end,seconds}`. The start is the work
window midpoint with up to 45 civil minutes of individual variation, bounded
inside the shift; the start window extends up to 180 civil minutes past the
midpoint. The meal lasts 60–90 **running-world seconds** (the world clock
advances faster at night). `lunchWindow(schedule,until)` anchors it to the
actual work occurrence, even when civil minutes extend across midnight.
Missed lunch windows are not replayed; a requested but queued lunch can
fallback to an on-site meal. Breaks are not started with under 20 real
seconds left in the shift. Hospital patients now receive abstract meals through their temporary stay instead.

[`npc-lunch.js`](../npc-lunch.js) interrupts the generic `doWork` action
once per occurrence, returning roaming staff to their base before the lunch
trip and reinstating their previous station pose/rounds afterwards. The
station reservation remains held throughout. Manual player work does not
have a schedule and does not automatically take lunch. The separate
`eat` action supports `{action:'eat',seconds:60}` and optional
`deadline` binding (absolute running-world seconds). It satisfies hunger
once when the meal completes, proportionally if truncated.

**Destinations:** `mealDestinationProviders` in navigation.js registers
a world array key, meal kind, preference key and entry resolver
`entry(site) -> {route,seat,seats?}`. The route starts outside the venue
and ends at the validated arrival approach; `seat` identifies that anchor's
`{target,slot}` binding and `seats` lists the allowable venue seats.
On arrival, a fresh seeded preference order chooses the actual seat.
A destination with no seat can supply a validated standing approach. Burger
World and Pub use existing dining-booth interactions. Public parks use their
bench approaches and visitPark preference. The provider caches up to three
nearby destinations of each kind within 100 m of the workplace, with
connections cached by entrance. Each station independently filters full
routes over 150 m. Same-workplace dining uses an indoor route. The worker's
preference selects a kind and a separate uniform draw selects a feasible
venue of that kind. Occupancy is checked after arrival, and the worker
may try another registered seat for ten seconds. A standing lunch is the
fallback if seats remain occupied, preserving the return and staffing
deadline. If no reachable venue fits the break, eat at the station.
Free-time visits use the separate full-venue redirection policy.

**Coverage:** every explicitly scheduled shift team, irrespective of
building type or job title, is grouped by actual workplace instance.
`Island.lunchCoverage` admits at most one off-site break per workplace,
only if another active coworker is on duty with a shift deadline beyond
the estimated return. A queued worker retries once per running second;
if the start window expires or coverage is unavailable they eat at the
workplace, considered on-call. This maintains building-level staffing, not
guaranteed uninterrupted coverage of each individual specialty or desk
(e.g. the sole doctor may be away while nurses remain). A genuinely
unfilled workplace has no artificial extra employees. Off-site workers
retain their reserved job slot but are excluded from on-duty counts.
Handover still follows the established bounded relief mechanism.
As with existing walks, moving doors or vehicles can temporarily obstruct
a validated route; general dynamic replanning remains future work.

**Needs:** [`npc-needs.js`](../npc-needs.js) defines a registry with
seeded initial ranges, awake/asleep accumulation rates and relief amounts.
Hunger is the first need, starting at 25–45, increasing eight points per
awake civil hour or three asleep, and decreasing by up to 70 per meal.
Values clamp to 0–100 (higher means greater need); this is an abstract
game mechanic, not a medical or nutritional model. `advanceNeeds` runs
once per changed civil minute for active human actors, pauses with the
island and accounts for elapsed minutes. An idle awake resident at home
with hunger at least 70 has an abstract home meal, so nonworkers also
manage hunger while we postpone kitchens/food inventory. Add other needs
with a definition and extend the relevant satisfying action. No needs
simulation for dormant/unhoused residents, persistence or real food yet.
Hunger is transmitted in five-point bins via existing snapshot deltas.
The N HUD displays hunger and lists streamed lunching actors first.

## Temporary routine overrides and hospital admissions (v69)

A temporary event is not a preference or a permanent job. The resident keeps
their ID, home/bed, workplace, timetable, and preferences. The authority in
[`npc-overrides.js`](../npc-overrides.js) accepts an override only at a safe
routine boundary: the active resident is idle, standing at their own validated
home route origin, not already executing an override, and past the cooldown for
that kind. It does not cancel a commute, sleep or shift halfway through.
Overrides take priority over the normal clock scheduler until completed; missed
normal schedule windows are not replayed. Returning within a still-valid work
window can resume that obligation. No new actors are created.

### Author a temporary event

1. In [`npc-activities.js`](../npc-activities.js), add a catalogue definition marked
   `temporary:true`, with an executable sequence of existing actions. Temporary
   definitions are excluded from seeded preferences and weighted leisure selection.
   Route out and back to the same home origin; tag steps with optional `phase`
   names. A step with `releaseReservations:true` releases the override's resource
   slots on successful completion; releaseSlot names a single binding to release
   instead. Otherwise they remain reserved until finish.
2. Implement the event provider on the server. Resolve actual installed slots,
   check capacity and eligibility, validate a collision-safe route using existing
   route helpers, and pass the bindings. For example the hospital provider uses:

   ```js
   requestRoutineOverride(island, actor, {
     kind: 'hospital',
     status: 'Patient',
     destination: hospital.address,
     activity: 'hospitalStay',
     bindings: {trip, lobbySeat, waitMinutes, placement: {}, durationMinutes},
     reservations: [lobbySeat],
     cooldownMinutes: 2880
   })
   ```

   A future Prisoner override can supply a different status, cell/bed resources,
   sentence duration and activity, but should call this same entry point. The
   provider decides *why* the event occurs. Register a world-scoped provider in
   `Island.build` and run its inexpensive clock gate in `Island.advance`. Do not
   write new autonomous character loops or alter the roster's permanent job.
3. Reservation acquisition is atomic. Other actors and player interactions
   share `seatOccupied`; only the owner bypasses its own reservation. The
   controller selects the validated definition, runs the normal actions, and
   releases reservations on completion or action failure, recording a per-kind
   cooldown/history. Current blocked routes use the ordinary wait/retry logic;
   no forced teleport, mid-activity preemption, or general stuck-route recovery
   is provided. Regenerating the island clears all runtime events/history.
4. For timed stays, use
   `{action:'stayForMinutes',duration:'durationMinutes',phase:'admitted'}`.
   This measures absolute civil minutes starting when the action begins (after
   arrival), including midnight, dawn, and the accelerated night. Optional
   `satisfyHunger:true` abstracts periodic meals during a long stay.
5. The live `override` snapshot carries only `kind,status,destination,phase` and
   optional `untilMinute`; route bindings/history remain server-side. The global
   `npcReservedOverrides` keys travel independently of actor proximity and
   delta only when changed. The existing single-sprite name tag displays the
   status/destination below the permanent job/workplace. No new client NPC
   behaviour, geometry, asset or model is required.

### Hospital provider

[`npc-admissions.js`](../npc-admissions.js) finds actual installed ward beds
(`bed` model with valid lying slot and exit, not ground-floor exam beds). There
are six in the existing hospital. Generation reports their actual count;
Patient is no longer an employment role or a work activation point.

Each hospital checks once per 30 civil minutes, with at most one facility
search per changed world minute across the island. A seeded day-dependent
target rounds 40–80% of ward capacity (2–5) for the occupied/reserved lobby
seats; each hospital has five benches with 15 independent slots. The provider
attempts at most one arrival and four candidate commutes per check, defers
when there is no valid candidate/seat, and does not backfill missed intervals.
Until a worker route completes the resident keeps their usual schedule and
the seat stays available. The main simulation revalidates home eligibility,
cooldown and seat availability before committing. A pending arrival
interval expires after 30 civil minutes. Prefer residents of the same settlement, otherwise permit nearby
residents within 160 m; favour those with fewer previous admissions and use a
seeded random order within that group. Only active, housed, reachable,
idle-at-home residents are eligible. For now **any explicitly assigned shift
team** is excluded to protect continuous coverage while general sick leave /
relief staffing is not implemented; ordinary employees, students and the
unemployed can be admitted. No hospital population exemption or extra NPCs.

After reaching their reserved bench, patients sit for a seeded uniform 60–720
civil minutes. The generic awaitAssignment action then waits for the provider
to fill a mutable assignment containing a reserved slot and worker-validated
route. The earliest ready waiters take available ward beds; if all beds are
occupied, patients remain seated indefinitely. One transfer search per hospital
is outstanding. The generic walkAssignedRoute and useAssignedSlot actions
execute the assigned route and interaction, using the same door/stair navigation
and pose validation as other activities. The lobby slot is freed only after
standing. The ward stay begins only after lying down. Distribution of seeded
stay lengths:

| Chance | Civil duration |
| --- | --- |
| 35% | 6–12 hours |
| 30% | 12–24 hours |
| 25% | 1–3 days |
| 10% | 3–7 days |

The NPC lies down, receives abstract bedside meals as needed, gets up at the
authored foot exit at discharge (releasing the slot), walks via the lobby back home, then
resumes their own routine. Following the return, a seeded 2–4 day cooldown
prevents immediate repeat admissions. These are simulation events, not a
disease/diagnosis, treatment, cost or ambulance system. N debug retains
global patients and in-bed counts, prioritizes temporary statuses, and hides
the ordinary cyan route if its selected actor is on an override (the live
next waypoint still appears).


## Public parks and comfort (v70)

The outdoor park models in `client/assets/buildings/parks.js` publish
`plan.outdoor: true` and non-overlapping local path rectangles
`[centerX,centerZ,width,depth]` reaching the front entrance. Place ordinary
furniture benches beside these paths facing inward. Their two approaches
per slot must meet the paved surface and clear collision. `parkEntry(site,
index)` resolves the chosen seat and all venue seats and routes from the
exterior approach along the paved network; same-park seat detours use the
same path surface. Design-local paths are cached across copies. Register
new park designs in the appropriate existing Generate category using the
building checklist, the low-rise registries and the world list. Navigation
discovers outdoor park plans automatically; no new activity or shift policy
per design. Park paths are static geometry, not additional simulations.

## Reusable free-time visits (v91)

The original Unit 502 pub route and fixed pub evening slot have been removed.
`world.npcFocus` is only an ordinary resident's debug route. It has no
effect on activity selection.

Add a leisure activity using the shared `leisure(label,seatRequired,effect,verb)`
recipe in npc-activities.js. The effect is wait, eat, relax, exercise or wander. Register
its venue in `leisureDestinationProviders` with the world array key, preference
ID, kind and validated entry resolver. Only lunch-eligible providers belong
in `mealDestinationProviders` (automatically included in leisure). The same worker planner and
controller handle any registered venue, including off-duty shift workers.
No per-character or per-building activity scripts are needed.

`leisurePlanner(world,residents)` selects from a preference-weighted order
of activity types. For each type it draws from the three nearest
destinations to the current origin, excluding venues already rejected on
this outing. The last successfully visited venue of that kind receives a familiarity weight interpolated from 4 to 0.35 by adventurousness; other candidates have weight 1 and all three remain eligible. If the drawn route is impossible or exceeds the round-trip
walking budget, it tries the remaining candidates. Outdoor connections
and failed paths are cached by entrance pair in the existing worker.
No seat occupancy or entrance lock query occurs before departure. The server
checks actual seat availability on arrival. The shared `npc-seats.js` helper
assigns each seating attempt a distinct, seeded slot order; it also randomizes
private home seating and free hospital lobby reservations. Same-storey
geometry, allowed slots and exclusive claims remain authoritative. Waiting
for a seat is bounded to ten running-world seconds; a feasible detour already
in progress may finish within the return deadline. Indoor venues require a
seat. If full or closed, the resident requests a direct route from the rejected
venue (its exterior entrance when closed) to another leisure destination,
including a validated route from there back home.
At most two redirects are allowed in a single outing. If a replacement
cannot be planned within five running-world seconds or fits no remaining
free-time budget, the resident walks home normally.

Initial checks are staggered across a sociability-dependent window (employed 60–180, unemployed 20–65 civil minutes); pending requests are polled at civil-minute intervals, and visits are followed by a sociability-adjusted cooldown (base 30–90 employed, 12–40 unemployed civil minutes). Hunger increases meal interest and comfort deprivation increases relaxing interests. Work, sleep and temporary overrides retain precedence. No scheduled fixed walks remain: `goForWalk` is a weighted free-time choice using up to three fresh collision-checked outdoor candidates 30–150 m away, preferably on sidewalks, with a brief scenery pause and a physically walked return. No feasible trip is an ordinary outcome; inactivity does not trigger a watchdog. Visits use real walking speeds, a restlessness-adjusted base 45–75 seconds
of venue dwell and conservative round-trip time budgets. Parks permit standing
relaxation and restaurant visits use the shared hunger relief effect.


### Exercise stations (v99)

`visitGym` is a seeded personal interest and ordinary idle leisure visit.
It uses the same worker, three-nearest-destinations choice, time budget,
arrival-only reservation, ten-second full-venue wait, redirection and
return-home logic. It never interrupts a job, sleep or temporary override
and is not a lunch destination. No independent fitness need is added yet.

A gym entry returns the same route and slot list used by dining venues;
the leisure recipe sets `verb: 'exercise'`. The shared slot reservation
and release action handles equipment exactly like seating. The reserved
pose carries an exercise ID and stance through the existing snapshot and
delta channels; standing/seated workout animations reuse the articulated
rig and distance-based animation LOD. Players can use the same slot by
clicking it and release it by moving or clicking again. Equipment motion
is visual joint animation only, not a physics simulation.

Comfort is a deprivation measure, 0 satisfied and 100 urgent. Seeded
initial values are 15–45, awake increase is 5 per civil hour, sleeping
decrease is 6 per hour. A 30-second rest or longer removes up to 45
seated or 25 standing. Park lunch also satisfies hunger using the existing
meal action. Comfort >=65 doubles the preference weight of park leisure.
This applies to all active housed residents, including off-duty shift
workers. Unhoused and dormant residents are not simulated. General dynamic
replanning of obstructed in-progress walks remains future work.

## Background pathfinding (v71)

Use the island's **one reusable route queue** for expensive runtime
navigation. Do not call outdoor A* or build multi-floor trips synchronously
from a behaviour, and do not use an async function or Promise as a substitute
for a worker thread. Since v72 the initial routine/meal planning also runs
in the generation worker; short local collision/interaction detours remain
synchronous on the server for now.

`island.pathfinding.request(kind, data, {priority:false})` returns a ticket
or `null` if the queue is full/unavailable. Payloads are small serializable
values (immutable world geometry and resident home data are retained by the
worker that generated the island). Current jobs in [route-jobs.js](../route-jobs.js):

| Kind | Data | Ready result |
| --- | --- | --- |
| `leisureTrip` | `{residentId,activities,draw,from?,fromEntrance?,exclude?,maxDistance?}` | Venue, outbound and home routes, exterior entrance indices, lengths and seats or null |
| `residentTrip` | `{residentId,building,point}` | `{route}`, null, or `{route:null,reason:"entry"}` |
| `buildingTransfer` | `{building,start,end}` | Indoor route between interaction approaches, including doors/stairs, or null |
| `commandTrip` / `unhousedTrip` | `{residentId,start,end,openDoors}` | Validated route between live poses or null (same planner, separate diagnostic categories) |
| `unhousedWander` | `{residentId,start,angle,reach,openDoors}` | Outdoor wandering route or null |
| `outdoor` | `{start,end,sameVillage}` | Smoothed route or null |
| `local` | `{start,end,openDoors:[...ids]}` | Local path or null |

`building` is the instance key (e.g. `hospital:0`); points are world-space
`{x,y,z}`. The main thread must capture the current door state for local
searches and revalidate changes. Add a new pure data-in/data-out handler to
`routeJobs` if a new destination needs a different connector. Keep geometry
validation, path smoothing and static route caching inside those handlers.
One search runs at a time; total accepted work is bounded at 64 pending/running
tickets. Priority requests (such as admissions and direct commands) precede queued optional trips, and four of 64 slots are reserved for priority. Stagger retries after backpressure. Use exact current endpoints and current door poses for dynamic jobs; only static outdoor paths are shared in the bounded revision-local cache.
Do not expose this internal job interface directly to WebSocket clients or
untrusted AI output.

Example for a future scheduled behaviour at a validated home boundary:

```js
// memory belongs to one live opportunity, not an NPC catalogue definition.
if (!memory.ticket) {
  memory.ticket = island.pathfinding?.request('residentTrip', {
    residentId: actor.id, building: destination.building, point: destination.approach
  })
  return // no ticket means defer/retry; never fall back to synchronous A*
}
if (memory.ticket.state === 'pending') return
const ticket = memory.ticket
memory.ticket = null
if (ticket.state !== 'ready' || !ticket.result?.route) return
// Recheck actor identity, home position, schedule/deadline, destination
// and slot availability here. Only then start a validated activity.
const trip = ticket.result.route
```

A ready ticket is a path proposal, not authority to move or reserve a slot.
Never await inside `Island.advance` or mutate actor state from a worker
message callback. Pending optional activities do not block mandatory routines.
Use `island.pathfinding.cancel(ticket)` for obsolete requests (running work
may finish but its result is ignored). Failed/cancelled jobs settle normally;
unavailable workers defer optional trips rather than freezing simulation.
Keep retries clock-gated; a result of null is a completed unreachable route,
not a pending job. Regeneration terminates the old worker, cancels its tickets
and clears all worker caches. A worker failure is visible in B as offline
until regeneration. No worker-owned reservations, teleports or live AI.

## Idle inspection (v98)

The ordinary free-time scheduler can select `inspectSurroundings` only when
the resident is idle, standing at their home-route origin, not under a
temporary override, and has sufficient time before another obligation.
Each human has an independent seeded 60–180 **civil-minute** cooldown from
generation and from the end of each inspection attempt; no per-tick random
roll or changing personality is needed. Mandatory shifts and sleep and
already-running leisure routines are never interrupted. The tour lasts at
most about 120 running-world seconds (including travel and return), less if
there are few accessible objects or a deadline is approaching.

The reusable `inspectionTour` worker job accepts a resident, origin, speed,
time budget and door states. It chooses up to 20 nearby physical objects
within 12 m on the current storey, using their existing approach metadata
and the resident's own annotated home exit for reachable adjacent rooms.
Multi-slot objects are examined once. Other private apartment units are
excluded. Ordinary local connectors avoid changed door poses; the same
authoritative route executor handles walking and doors. The actor faces each
object for three seconds and then returns to the exact routine origin. A
full route queue or insufficient time safely postpones the tour.

An object can supply a specific inspection effect without creating another
schedule or pathfinder: curtains use the resident's seeded
`record.curtainsClosed` preference and call the existing validated
`performAction` with open/close. Other activation objects are observed
without changing their states. Add future inspection effects here rather
than duplicating the tour activity, and keep effects idempotent.


## Mobile work rounds (v101)

Mobile jobs use the existing workstation reservation and `doWork` action.
Declare ordinary capacity in `client/workplace-shifts.js`, then create
a logical standing work post in `job-stations.js` with a base approach
and local `roundPoints` (floor coordinates). These transform with the lot
and are validated by the same route planner as object-targeted rounds.
Outdoor sites use their paved path rectangles rather than an indoor grid;
hospital routes use the existing doors and stair flights. Each leg also
has a validated return-to-base route for lunch or shift end.

Optional `roundLabels` describe the base, walk, and stop states;
`roundSpeed` multiplies the resident's personal walking speed only during
work rounds. `workPose: 'sweep'` turns on the broom animation during work,
including the short checkpoint pauses. The pose is omitted on ordinary
commutes, lunch and release. The existing snapshots/deltas carry pose
transitions; the renderer updates the same humanoid joints and lazily
adds one tiny 36-triangle broom mesh for the character, hidden outside
that pose. Existing visibility and pose LOD still apply. There is no
simulated dirt inventory, new per-tick search or additional NPC population.

Gym trainers use ordinary-speed rounds with no claimed customer workout
slots. All cleaning roles use ordinary schedules, shared lunch policy
and the resident cap; hospital medical teams retain both existing shifts.


## Shared small actions (v104)

Household activities use the same bounded inspection route request; see
`npc-home-tasks.js`, `inspection-routes.js` and `npc-inspection.js`.
The duration is a randomized civil-minute count. To add a task, describe
its duration and target model, add its action at arrival/cleanup, and
reuse the worker's walk/return routes and next-obligation budget.
The short fridge interaction reserves the real slot until the door closes,
reduces hunger, and does not create food stock. Windows open for a look;
a resident preferring closed curtains closes them again afterwards.
Sweeping uses the shared broom rig. A missing fixture or infeasible route
skips the task rather than teleporting. Home tasks are currently chosen
from a resident's own residence while free, not while on a shift.

`npc-idle-gestures.js` owns small cosmetic overlays. Every idle civil hour
has base 15% watch, 10% phone and (standing only) 5% stretch rolls. A phone
pose lasts six elapsed world seconds versus two for a watch. Encounters
use a lazily indexed local actor grid, with staggered two-second probes
and a 5 m line-of-sight radius. Friendliness 0–100 scales an encounter
wave roll from 0 to 20%; all senders share the receiver's 12-hour timer.
The rig, pose LOD and delta encoder share the gesture state. No movement
routing or new NPC instances are required.

For a workplace, add optional `roundExtras` entries
`{id,pose,label}` to an existing mobile station in
`client/assets/buildings/job-stations.js`. The route planner only adds
reachable fixture approaches, and the work executor performs the pose
during its ordinary stop (five seconds at neutral personality). New pose names belong to the shared
rig; the station's `workPose` remains the default between stops. Cosmetic
restocking and straightening do not mutate stock or move solid furniture.
A rejected voluntary trip unwinds its already-traversed route; only that actor
may retrace a door that closed after it crossed, without reopening the business.
Entrance locks and OPEN/CLOSED signs derive from occupancy transitions
rather than a second schedule (`lighting-occupancy.js`, `session.js`).
For ordinary venue-specific working hours, add an optional `hours`
definition (`depart` and `end` civil-minute ranges, optional `wake` and `bed` ranges) to catalogue role
entries in `client/workplace-shifts.js`. Restaurant roles share
`diningHours` (06:00–06:30 wake, 06:45–07:15 depart, 20:45–21:30 end). This changes neither
job capacity nor fixed stations; relief teams still use
`shiftedRole`. The normal seeded work and lunch scheduling path is reused.

## Permanent personality traits (v105)

Every generated human, including residents without a home or an active
actor, has a `record.traits` object with 16 named integer scores (0–100 except chattiness, 10–90).
`npcTraits(seed,id)` salts each trait independently; growing the roster or
adding later traits does not change an existing score. The old standalone
friendliness and curtainsClosed fields are replaced by the canonical
friendliness and privacy scores; old records still work through the accessor.
Names, appearance, preferences, home and job allocation retain their separate
seeded streams. Privacy 50 or above prefers closed curtains; initial window
state and colour remain independently seeded by the building.

| Trait | Existing control (0 → 100) |
| --- | --- |
| cleanliness | Cleaning occupies 5% → 45% of non-hungry household task choices, split evenly between sweeping and straightening; 2 → 8 s cosmetic wiping/straightening stops at work. |
| sociability | Pub/restaurant weight 0.4 → 1.6, park 0.6 → 1.4, home rest 1.5 → 0.5; first leisure check window 180 → 60 civil minutes and shorter gaps between completed visits. |
| friendliness | Wave probability 0 → 20% per eligible encounter; recipient cooldown still 12 civil hours. Dialogue tone is grumpy to warm, optional uncensored profanity below 10. |
| chattiness | Both residents must total more than 98 to chat; each independently seeded from 10–90 inclusive. |
| curiosity | Inspection cooldown draws from 60–180 → 60–100 civil minutes; shelf inspection dwell 2 → 8 s. |
| athleticism | Gym weight 0.1 → 1.9, walking activity weight 0.5 → 1.5. |
| industriousness | Home task cooldown 60–180 → 60–100 civil minutes; home relaxation weight 1.4 → 0.6; shelf-restocking dwell 2 → 8 s. |
| punctuality | Work departure blends the original seeded draw and 1 − punctuality/100 equally inside the authored window; hourly watch probability 7.5% → 22.5%. |
| privacy | Open vs closed curtain preference; inspection applies it, and window-looking restores it. |
| restlessness | Home rest durations scale 1.33 → 0.67 (20–90 civil minutes, before deadline); leisure dwell scales 1.25 → 0.75; stretch chance 2.5% → 7.5%. |
| techAffinity | Hourly idle phone probability 2.5% → 17.5%; required computer duties are unchanged. |
| adventurousness | Last successfully visited venue of each kind receives relative weight 4 → 0.35, within the original three nearest candidates; all three remain possible. |
| frugality | Pub/restaurant weight 1.6 → 0.4, park/home weight 0.5 → 1.5. Economic cost/payment is not simulated yet. |
| religious | Church leisure preference weight 0 → 2, with a comfort-need multiplier just like parks. A zero score excludes voluntary church visits; a 100 score doubles the base preference. |
| laziness | Above 90: 10% chance to leave an ordinary door or refrigerator the resident opened open after use. Below 50: 50% chance to close already-open doors on passage or inspection and refrigerators on use or inspection. Scores 50–90 close what they open and leave pre-opened fixtures alone. |
| scofflaw | Seeded 0–100 rule-disregard score. A personal outdoor trip rolls a shortcut policy with probability 0.5% + 30% × (score/100)³; the ordinary route prefers crosswalks, the shortcut can still choose one if convenient. Unmarked gap checking is slightly less conservative at higher scores. No permissions or safety collision rules are bypassed. |

Door habits use a separate seeded per-actor event counter, not a per-tick
probability. They reuse authoritative collision-tested door closure and the
existing refrigerator state/lamp and reservation mechanisms. Inspections use
actual reachable door and refrigerator targets from the existing worker tour.
No sweeping scan, extra path search, timer or watchdog. Elevator doors, prison
security, locked workplace entrances and explicit player commands are unchanged.
Interrupting an unfinished fridge task releases the reservation and closes only
what that actor opened; an already-open fridge is left as found.

Straightening furniture at home is a 3–5 civil-minute cosmetic task using
the same safe approach/return route worker and existing straighten pose;
no furniture is moved. Hunger still favours the refrigerator (60% of
household choices when hunger is at least 55); cleaning applies only to the
remaining opportunities. Inspection and household cooldowns never go below
one civil hour. Existing work roles, return deadlines, lunch coverage,
sleep and temporary routine overrides are not optional weighted choices.

### Extending behaviours and future Big Boss access

Use `traitValue(record,name)` for a 0–100 score and
`traitRange(record,name,low,high)` to interpolate a probability, interval
or scalar. Missing traits default to 50. For weighted optional activities,
declare `traitWeights: { curiosity: [0.5, 1.5] }` (for example) on the
activity definition in `npc-activities.js`. `activityWeight` multiplies
the resident's existing preference by the provided trait factors; a zero
preference remains zero. Use the same helper in new selectors. Mandatory
activities should not use it. This is sampled only when making decisions,
not continuously on a new timer or at render rate.

The future server-side AI controller can read a resident by stable ID
from `world.population.npcs` (including dormant and unhoused residents),
or `island.npcActors.get(id).record` for active residents. Pass
`personalityProfile(record)` from `npc-personality.js` for a detached,
normalized JSON-safe object suitable for a prompt or tool response. The
profile describes preferences, not authorization to mutate world state;
commands should still use the authoritative action/override system.
No LLM calls or Big Boss controller are added here. Trait values are
static initial world data, not part of the recurring NPC snapshot/delta.


## Human-issued resident commands

`npc-commands.js` is an authoritative priority layer checked before ordinary
NPC activity selection. The browser's separate right-click command menu
sends a bounded `npcCommand` message with an actor ID and action; the server
checks live actor identity, proximity and sight, and reports acceptance or
rejection to the issuer. The existing inspector remains read-only.
The shared `issueNpcCommand(island, issuer, actor, kind)` entry point also
accepts an authoritative NPC issuer for later Big Boss integration.

- **Follow me** interrupts work, rest, sleep, lunch, chores, leisure and even
  hospital overrides. It uses the existing safe furniture exit, releases
  workplace and override claims, cancels pending leisure work and retains
  the immutable resident and timetable. A new accepted order supersedes
  the old one. The follow distance is seeded per order (1.5–3.5 m); bounded
  catch-up speed avoids leaving an NPC perpetually behind a walking player.
- **Stop following** cancels the follow path. A boarded follower exits only
  after a safe landing and valid ground exit, then waits 30–90 running-world
  seconds. It returns to the original home-route origin before reselecting
  the current timetable. This is intentional: existing scheduled activities
  start at home rather than at an arbitrary position. Do not force a
  teleport or claim a commute completed. An interrupted shift can restart
  if its current window is still active.
- `commandTrip` in the route worker first tries a bounded same-level
  fine-grid detour (up to 18 m separation) with the normal 30 cm walking
  clearance, current door poses, terrain, and prop collision. Unlike seated
  interaction detours it permits traversable park lawns and tight legal
  positions beside door jambs and benches. Ordinary routine route grids and
  clearance are unchanged. Before waiting within the chosen follow distance,
  the follower checks a cached collision-sampled walking connection, not
  just eye-height sight. Short in-progress detours are kept while the leader
  moves ahead; longer trips refresh. Existing outdoor and authored entry/exit
  routes remain the fallback, and door permissions are unchanged. It is not a general
  cross-floor apartment navigation system; blocked or no-route states retry
  with backoff and remain visible. No paths are computed synchronously as
  a fallback. A cancelled worker result cannot change a new command.
- The gyro passenger slot accepts a real authoritative NPC ID as well as
  a player ID. Never evict a passenger for another follower; never let a
  follower become the pilot. Server snapshots carry the command phase and
  vehicle ID, and the client uses the existing seated avatar rig attached
  to the actual passenger seat.
- No dormant actor activation, AI-issued commands, relationship-based rejection,
  arrest command, additional vehicles or full crowd simulation yet.

## Nearby resident conversations

The optional server conversation controller uses the 10 Hz encounter grid,
not route planning. An awake human pair must have combined chattiness
greater than 98, be within 2.2 m, within 0.6 m vertically, have architectural
line of sight, and be near an observing player (24 m). Working, medically
admitted, actively commanded, sleeping, exercising and elevator/vehicle residents
are excluded. Both participants must be off the roadway, including marked
crosswalks and paved corner joins; a sidewalk or other off-road location
remains eligible. Ordinary pair eligibility checks interrupt a conversation
if either participant ends up on the road. Player-to-resident chat is not
subject to this restriction. Released followers in the timed Waiting after command phase
may chat without extending their existing wait: its expiry or a new order
ends the encounter immediately. Seated participants retain their reservation and body/seat
yaw, with a head turn toward a partner within reach. Standing participants
turn in place at a bounded rate. Both are paused before speech, each line
is held for reading, and the exact original routine resumes. Needs and the
world clock continue advancing. Mandatory interruptions take precedence.
One bounded asynchronous inference slot creates both sides of the dialogue
from traits, needs, occupation, current activity and place/time. At request time
npc-chat-context.js uses the same dayClock/dayLight functions as the renderer
to describe actual night/day/twilight. It queries both speakers’ 12 m encounter
neighbourhoods, checks same-level sight against architectural geometry, and
deduplicates awake grounded resident bystanders. The prompt includes counts, up
to five closest resident activities (names only when known by both), unnamed nearby people, and nearby
pets. Up to two actual sites per leisure or shop kind within 85 m are listed
with approximate horizontal distances. These are known places, not promises
of accessibility, available seats or opening hours. The prompt also includes
posture, the two strongest relevant interests (if at least 65) and the next
known scheduled activity. Model text must respect the supplied lighting and
local facts; compliance remains model-dependent. No extra pathfinding or
per-frame perception. Seeded random
2–6 alternating lines are requested; replies within that range are accepted.

SocialMemory maintains world-local directional contacts by stable ID. No name
knowledge from proximity or a model claim: an actual self-introduction in a
completed chat teaches the listener. Unknown-name vocatives are corrected
before speech and stranger names hidden from shared bystander context. Optional
recap (180 characters) and directional impression enums accompany the normal
reply, with a spoken-text fallback for missing/invalid/corrected recaps. Only
completed exchanges commit a contact, increment familiarity by 10, and adjust
affection/trust by ±6/±4 for each positive or negative impression, clamped to
0–100 from neutral 50. Three meetings and affection ≥65/trust ≥60 qualify
a directional friendship. Housemates, same-building neighbours and coworkers
are descriptive associations, not inferred family. Each person retains 32
recent detailed contacts × three recaps; compact recognition and feelings
survive eviction. Recalled shared entries are deduplicated and labeled by
remembering speaker. The graph is ephemeral to this generated world; no
extra AI call/routing/tick, no database yet. B reports known pairs/name
knowledge/recap references and repeat/recall requests. The expanded inspector
reads only selected recent memories, independent of streaming.

A shared outing proposal is an enum (restaurant, church, park, pub, gym, null),
never free-form commands. Both hunger ≥55 offers a restaurant; both comfort
≥55 offers church/park; mutual sociability ≥65 offers a pub, athleticism ≥65
and nonurgent needs offer a gym, mutual park preference ≥65 offers a park.
Only real sites within 85 m are offered; time budgets and the worker's
measured route length further constrain departures. Eligible seated residents
stand via their real exits after both routes are ready. The worker searches up
to three nearby venues and three approaches per person per venue, choosing
distinct nearby slots; occupancy and permissions are checked live, and no
seats are reserved during travel. Both walk at the slower partner’s pace and arrive before a seeded
25–45 second visit starts; standard hunger/comfort relief and real gym poses
apply. They walk back and restore prior state and old seat if available.
Commands interrupt the recipient and cancel the partner's outing into a
return trip. A blocked/partial return uses the established asynchronous
route recovery with retry backoff. Failed plans release both participants.
At most three outings run at once; they continue outside the player's
vicinity. No outing during post-command waits, work, sleep, medical admission
or unsafe transient routines. B tracks active, completed and cancelled outings. Failure cancels the encounter and backs off rather than replaying
or stopping the simulation. See README's local service configuration.

### Direct player-to-resident chat

The Nearby chat window listens to actual spoken events within 8 m on the
same level with the existing architectural sight test. T releases the
mouse; the server supplies available residents within the 5 m command reach.
Right-click a resident and choose Chat, or select a resident and Talk in the
panel to reserve their attention, irrespective of chattiness
or ambient cooldown. Existing unavailable states (sleep, work, active
commands, exercise, treatment, elevator/vehicle and shared outings)
still apply. A resident already in an ambient chat can be interrupted,
but only one player may engage a resident. The two avatars face each
other, pause their original activity/controls, and talk one turn at a
time. The AI speaks as the resident, never as a narrator or assistant.
It receives refreshed actual game-world context, traits, needs, known
social contacts and the recent completed direct transcript. No generated
text grants an action or changes the world. End chat/Esc, interrupted
availability, disconnect, regeneration or 120 seconds of inactivity
releases attention. The previous resident route/seat stays intact;
a waiting-after-command timeout still takes priority. No prewritten
responses on inference failure. Nearby people can overhear speech,
including player messages; only the engaged NPC replies.

Direct conversations use the same relationship memory as ambient ones.
Every completed turn refreshes the ongoing encounter's recap, last speech
and resident impression; actual introductions teach the visitor's name.
The entire chat counts as a single meeting. Recognition, feelings, recaps and
bounded direct history follow the visitor's anonymous browser identity across
reconnects, but Generate or Node restart clears the world memory graph.
The visible listening log is still connection-local. The resident's normal
contact-memory limits apply equally to player and NPC contacts.


### Event-driven household and social habits

* A seeded 50% of individual residences own televisions. Each has one
  kitchen bin, regardless of TV ownership. TV use is a bounded home task
  routed to the actual private interaction slot; it changes shared power
  state and comfort. Owners with high laziness are more likely to watch,
  and very lazy residents sometimes leave the screen on.
* Meals, fridge use and recreational stops produce carried waste; lower
  cleanliness can cause littering. Waste is disposed of near reachable
  bins. The server owns a bounded spatially indexed litter collection;
  pickups remove actual rendered objects. Cleaners on duty inspect nearby
  litter at patrol waypoints and make a short collision-checked detour at
  a stop, returning to the round. Tidy residents may collect reachable litter.
  Litter is not aged away or automatically deleted by a watchdog.
* Existing staggered encounter checks may turn a curious resident's head
  toward a nearby person or airborne vehicle, without altering the body
  heading. Existing relationship memory biases leisure and home seating
  toward a known friend; occupancy and path validation still win.
