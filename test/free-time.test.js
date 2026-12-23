import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { residentHomes } from '../resident-homes.js'
import { homeExit,leisurePlanner,planResidentRoutines } from '../navigation.js'
import { Island } from '../session.js'
import { advanceUnhoused,unhousedDestinations } from '../npc-unhoused.js'
import { npcActions } from '../npc-actions.js'
import { leisureRequest,leisureRestMinutes,runLeisure } from '../npc-leisure.js'
import { leisureDiagnostics } from '../npc-leisure-stats.js'

const config={spacing:4,lakes:0,cities:1,citySize:5,smallHouses:6,smallApartments:0,mediumHouses:0,
  recreation:4,restaurants:7,churches:2,homelessShelters:1,population:12}
test('free-time walks are fresh reachable round trips, not a recurring wait at a fixed waypoint',()=>{
  const world=generate('Meadow',config),people=residentHomes(world)
  const person=people[0],exit=homeExit(person)
  const planner=leisurePlanner(world,people),trips=[]
  for(const draw of [.2,.4,.6,.8]) {
    const trip=planner({residentId:person.record.id,activities:['goForWalk'],draw,maxDistance:600})
    if(!trip)continue
    assert.deepEqual(trip.route.slice(0,exit.length),exit)
    assert.deepEqual(trip.homeRoute,trip.route)
    const end=trip.route.at(-1),start=exit.at(-1)
    const d=Math.hypot(end.x-start.x,end.z-start.z)
    assert.ok(d>=30&&d<=150.001,d)
    trips.push(trip)
  }
  assert.ok(trips.length>=2)
  assert.ok(new Set(trips.map(t=>JSON.stringify(t.route.at(-1)))).size>1)
  assert.equal(planner({residentId:person.record.id,activities:['goForWalk'],draw:.5,maxDistance:20}),null)
  const plan=planResidentRoutines(world,people).find(p=>p.activity==='goForWalk')
  if(plan)assert.deepEqual(plan.route,homeExit(people.find(r=>r.record.id===plan.id)))
  const trip=trips[0],actor={record:person.record,p:trip.route.at(-1),walkingSpeed:1.8},memory={}
  let now=0
  const context={actor,island:{worldTime:()=>now},bindings:{visit:trip,deadline:600},memory}
  const directions=[]
  const actions={walkRoute:{run:({step})=>{directions.push(step.direction);return 'done'}}}
  assert.equal(runLeisure(context,actions),'running')
  assert.equal(memory.phase,'scenery')
  assert.ok(memory.until<=15)
  now=memory.until
  assert.equal(runLeisure(context,actions),'running')
  assert.equal(runLeisure(context,actions),'done')
  assert.deepEqual(directions,[1,-1])
})
test('unemployed free time is more frequent, respects zero interests, and can choose every installed venue',()=>{
  const world=generate('Meadow',config),catalog=unhousedDestinations(world)
  const types=new Set(catalog.venues.map(v=>v.activity))
  for(const type of ['visitPark','visitGym','visitChurch','visitPub','visitRestaurant'])assert.ok(types.has(type),type)
  const actor={id:'tester',seed:world.seed,record:{preferences:{visitChurch:100},traits:{religious:100,sociability:50}}}
  assert.deepEqual(leisureRequest(actor,{available:[...types,'goForWalk']}).activities,['visitChurch'])
  const rest=leisureRestMinutes(actor)
  actor.record.job={id:'test'}
  assert.ok(leisureRestMinutes(actor)>rest)
})
test('unhoused resident chooses a real church, travels and uses a seat, then releases it without a permanent home',async t=>{
  let now=0
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{...config,smallHouses:0,population:1})
  island.worldTime=()=>now
  const [a]=island.npcActors.values()
  assert.ok(a.unhoused)
  a.record.preferences={visitChurch:100}
  a.record.traits={religious:100}
  a.unhoused.station=null;a.unhoused.sleepAt=Infinity;a.unhoused.next=0
  a.needs.comfort=0
  advanceUnhoused(island,a,npcActions)
  assert.equal(a.unhoused.kind,'venue')
  assert.equal(a.unhoused.venue.activity,'visitChurch')
  await island.pathfinding.idle()
  assert.ok(a.unhoused.job.result?.length)
  const initial={...a.p}
  for(let i=0;i<120*240&&a.unhoused.phase!=='resting';i++){
    now+=1/120
    advanceUnhoused(island,a,npcActions)
    if(a.unhoused.job)await island.pathfinding.idle()
  }
  assert.equal(a.unhoused.phase,'resting',a.state)
  assert.ok(a.p.seated)
  assert.match(a.state,/Attending /)
  assert.ok(Math.hypot(a.p.x-initial.x,a.p.z-initial.z)>5)
  const seat={...a.p.seated}
  now=a.unhoused.next+.1
  advanceUnhoused(island,a,npcActions)
  assert.ok(!a.p.seated)
  assert.ok(!island.seatOccupied(seat.target,seat.slot,a))
  assert.equal(a.record.home,null)
})
test('F3 observations count stationary outdoor residents but never alter their routines',()=>{
  const world=generate('Meadow',{...config,population:0}),a={id:'idle',record:{},p:{x:0,y:0,z:500,grounded:true},state:'Outside',leisureNoTrips:3,leisureOutcome:'noTrip'}
  const island={world,npcActors:new Map([[a.id,a]])}
  const original=structuredClone(a),stats=leisureDiagnostics()
  assert.equal(stats.sample(island,0).idleOutside,1)
  const second=stats.sample(island,120)
  assert.equal(second.longestOutside,120)
  assert.equal(second.failedChoices,3)
  assert.equal(second.noTrip,1)
  assert.deepEqual(a,original)
  a.p.x+=1
  assert.equal(stats.sample(island,121).longestOutside,0)
  stats.reset()
  assert.equal(stats.sample(island,240).longestOutside,0)
})
