import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { residentHomes } from '../resident-homes.js'
import { PathfindingQueue,queuedLeisurePlanner } from '../pathfinding.js'
import { homeExit,leisurePlanner,buildingEntry,outdoorRoute,outdoorRouteStats } from '../navigation.js'
import { wardBeds,admissionInterval } from '../npc-admissions.js'
import { overrideReady } from '../npc-overrides.js'
import { scheduleClock } from '../npc-schedule.js'
import { serverTiming } from '../server-timing.js'

const config={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:12,recreation:4,hospitals:1,population:24}

test('dedicated route worker preserves direct route geometry and limits queue; no main-thread result before yielding',async t=>{
  const world=generate('Meadow',config),residents=residentHomes(world)
  const queue=new PathfindingQueue(world,residents,{limit:2})
  t.after(()=>queue.stop())
  const park=leisurePlanner(world,residents)
  const r=residents.find(r=>park({residentId:r.record.id,activities:['visitPark']}))
  assert.ok(r)
  const expected=park({residentId:r.record.id,activities:['visitPark']})
  const parkJob=queue.request('leisureTrip',{activities:['visitPark'],residentId:r.record.id})
  const start=homeExit(r).at(-1),end=expected.route.find(p=>p.outdoor&&Math.hypot(start.x-p.x,start.z-p.z)>1)
  const outside=queue.request('outdoor',{start,end,sameVillage:true})
  assert.ok(parkJob&&outside)
  assert.equal(queue.request('leisureTrip',{activities:['visitPark'],residentId:r.record.id}),null)
  assert.equal(parkJob.state,'pending')
  await nextTurn()
  await queue.idle()
  assert.equal(parkJob.state,'ready')
  assert.deepEqual(parkJob.result,expected)
  assert.deepEqual(outside.result,outdoorRoute(world,start,end,true)??null)
  const site=world.hospitals[0],bed=wardBeds(site)[0],entry=buildingEntry(site,bed.point)
  const exit=homeExit(r),same=r.site.village!==undefined&&r.site.village===site.village
  const commute=outdoorRoute(world,exit.at(-1),entry[0],same)
  const hospital=queue.request('residentTrip',{residentId:r.record.id,building:site.type+':'+site.id,point:bed.point})
  await hospital.done
  assert.deepEqual(hospital.result,commute?{route:[...exit,...commute.slice(1),...entry.slice(1)]}:null)
  const bad=queue.request('missing',{})
  await bad.done
  assert.equal(bad.state,'failed')
  const good=queue.request('leisureTrip',{activities:['visitPark'],residentId:r.record.id})
  await good.done
  assert.deepEqual(good.result,expected,'error does not kill the worker')
  assert.equal(queue.stats().failed,1)
  assert.equal(queue.stats().rejected,1)
  assert.ok(queue.stats().peakMs>0)
})

test('regeneration cancels outstanding tickets; new world owns an independent worker',async t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const old=island.pathfinding,id=[...island.npcActors.keys()][0]
  const ticket=old.request('leisureTrip',{activities:['visitPark'],residentId:id})
  assert.equal(ticket.state,'pending')
  island.build('Meadow',{...config,recreation:2})
  assert.notEqual(island.pathfinding,old)
  assert.equal(old.closed,true)
  assert.equal(ticket.state,'cancelled')
  assert.equal(old.request('leisureTrip',{activities:['visitPark'],residentId:id}),null)
  const next=island.pathfinding.request('leisureTrip',{activities:['visitPark'],residentId:[...island.npcActors.keys()][0]})
  await next.done
  assert.equal(next.state,'ready')
  assert.equal(island.overrideReservations.size,0)
})

test('admission cannot use a route after its candidate has left home',async t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const minute=scheduleClock(island.worldTime()).absolute
  island.admissions.advance(island,minute)
  assert.ok(island.pathfinding.stats().queued+island.pathfinding.stats().running)
  const candidates=[...island.npcActors.values()].filter(a=>overrideReady(a))
  for(const a of candidates) a.p.x+=10
  await island.pathfinding.idle()
  island.admissions.advance(island,minute)
  assert.equal(island.overrideReservations.size,0)
  assert.ok(!candidates.some(a=>a.override))
  for(const a of candidates) a.p.x-=10
  island.admissions.advance(island,minute+admissionInterval)
  await island.pathfinding.idle()
  island.admissions.advance(island,minute+admissionInterval)
  assert.equal(island.overrideReservations.size,1)
})

test('server peak metrics retain one-off spikes, expire recent peaks, reset on new map',()=>{
  const timing=serverTiming()
  timing.record(1000,{step:80,update:100,gap:34})
  timing.record(1033,{step:1,update:4,gap:130})
  timing.record(2000,{step:2,update:5,gap:34})
  assert.deepEqual(timing.snapshot(2000),{stepPeakMs:80,updatePeakMs:100,gapPeakMs:130,mapPeakMs:100})
  timing.record(11000,{step:1,update:3,gap:33})
  assert.deepEqual(timing.snapshot(12000),{stepPeakMs:1,updatePeakMs:3,gapPeakMs:33,mapPeakMs:100})
  timing.reset()
  assert.deepEqual(timing.snapshot(12000),{stepPeakMs:0,updatePeakMs:0,gapPeakMs:0,mapPeakMs:0})
})

test('static outdoor cache is exact, option-aware, revision-local, and remembers unreachable endpoints',()=>{
  const world=generate('Meadow',config),residents=residentHomes(world),r=residents[0]
  const park=leisurePlanner(world,residents)({residentId:r.record.id,activities:['visitPark']})
  assert.ok(park)
  const start=homeExit(r).at(-1),end=park.route[park.entryIndex]
  const before=outdoorRouteStats(world)
  const first=outdoorRoute(world,start,end,true)
  assert.ok(first)
  const afterFirst=outdoorRouteStats(world)
  assert.deepEqual(outdoorRoute(world,start,end,true),first)
  assert.equal(outdoorRouteStats(world).hits,afterFirst.hits+1)
  outdoorRoute(world,start,end,true,{smooth:false})
  const invalid={x:10000,y:0,z:10000}
  assert.equal(outdoorRoute(world,start,invalid,true),undefined)
  assert.equal(outdoorRoute(world,start,invalid,true),undefined)
  assert.equal(outdoorRouteStats(world).noRouteHits,before.noRouteHits+1)
  assert.deepEqual(outdoorRouteStats(structuredClone(world)),{entries:0,hits:0,misses:0,noRouteHits:0})
})

test('ordinary requests cannot fill urgent reserve and per-kind counters include rejected, cancelled and completed work',async t=>{
  const world=generate('Meadow',config),residents=residentHomes(world)
  const queue=new PathfindingQueue(world,residents,{limit:16})
  t.after(()=>queue.stop())
  const invalid={residentId:'missing',activities:['visitPark']}
  const tickets=Array.from({length:15},()=>queue.request('leisureTrip',invalid))
  assert.ok(tickets.every(Boolean))
  assert.equal(queue.request('leisureTrip',invalid),null)
  const urgent=queue.request('residentTrip',{residentId:'missing'},{priority:true})
  assert.ok(urgent)
  assert.equal(queue.request('residentTrip',{residentId:'missing'},{priority:true}),null)
  queue.cancel(tickets.at(-1))
  await queue.idle()
  const stats=queue.stats(true)
  assert.equal(stats.kinds.leisureTrip.requests,16)
  assert.equal(stats.kinds.leisureTrip.rejected,1)
  assert.equal(stats.kinds.leisureTrip.cancelled,1)
  assert.equal(stats.kinds.leisureTrip.searches,14)
  assert.equal(stats.kinds.leisureTrip.noRoute,14)
  assert.equal(stats.kinds.residentTrip.searches,1)
  assert.equal(stats.cancelled,1)
})

test('rejected optional leisure jobs retry at staggered intervals rather than repeatedly submitting',()=>{
  const world={pocketParks:[{}]},actor={id:'npc-test',seed:'Meadow'}
  const requests=[],pathfinding={request(kind,data){requests.push({kind,data});return null}}
  const plan=queuedLeisurePlanner(pathfinding,world),request={activities:['visitPark']}
  for(let now=0;now<3;now+=.25)assert.equal(plan(actor,request,now),undefined)
  assert.equal(requests.length,1)
  assert.equal(plan(actor,request,9),undefined)
  assert.equal(requests.length,2)
  plan.cancel(actor)
  plan(actor,request,9)
  assert.equal(requests.length,3)
})
