import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { siteInteractions,doorId } from '../client/buildings.js'
import { workplaceStation,buildingEntry } from '../navigation.js'
import { shelterBeds,advanceUnhoused,interruptUnhoused } from '../npc-unhoused.js'
import { npcActions } from '../npc-actions.js'
import { jobCapacity } from '../workplace-shifts.js'
import { scheduleClock } from '../npc-schedule.js'

const config={spacing:4,cities:1,citySize:3,smallHouses:0,mediumHouses:0,smallApartments:0,
  schools:2,homelessShelters:1,recreation:2,population:30,lakes:0,coast:0}
test('mixed schools and shelter have real reachable slots, separately counted beds and exact jobs',()=>{
  const world=generate('Meadow',config)
  assert.equal(world.schools.length,1)
  assert.equal(world.highSchools.length,1)
  assert.equal(world.homelessShelters.length,1)
  assert.equal(world.population.residences.length,0)
  assert.ok(world.population.npcs.filter(n=>n.species==='human').every(n=>!n.home))
  const hs=world.highSchools[0],s=world.homelessShelters[0]
  assert.match(hs.address,/High School/)
  assert.notEqual(doorId(hs,0),doorId(world.schools[0],0))
  const jobs=world.population.jobs.filter(j=>j.building==='highSchool:'+hs.id)
  assert.deepEqual(jobCapacity(jobs),{jobs:3,students:10})
  for(const job of jobs)for(let i=0;i<job.capacity;i++)assert.ok(workplaceStation(hs,job.role,i),job.role+i)
  assert.equal(siteInteractions(hs).flatMap(o=>o.slots).filter(sl=>sl.actions.includes('sleep')).length,0)
  const beds=shelterBeds(world)
  assert.equal(beds.length,24)
  for(const b of beds) assert.ok(buildingEntry(s,b.point),b.target)
  assert.equal(world.population.jobs.filter(j=>j.building.startsWith('homelessShelter:')).length,0)
  assert.equal(world.population.npcs.filter(n=>n.job?.id.startsWith('highSchool:')).length,3)
})
test('unhoused residents spawn, reserve beds exclusively, actually sleep and release or interrupt their claims',t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{...config,schools:0,recreation:0,population:2})
  t.after(()=>island.pathfinding?.stop())
  assert.equal(island.npcActors.size,2)
  assert.equal(island.world.shelterBedCapacity,24)
  const [a,b]=island.npcActors.values(),bed=island.unhousedDestinations.beds[0]
  assert.equal(a.record.home,null)
  // Place both actors at a validated foot approach to exercise the
  // real interaction and reservation lifecycle without a long commute.
  Object.assign(a.p,bed.point);Object.assign(b.p,bed.point)
  assert.ok(island.reserveOverrideSlots(a,[bed]))
  assert.ok(!island.reserveOverrideSlots(b,[bed]))
  Object.assign(a.unhoused,{phase:'walking',kind:'bed',bed,route:[bed.point,bed.point],memory:{}})
  advanceUnhoused(island,a,npcActions)
  assert.equal(a.state,'Sleeping at shelter')
  assert.ok(a.p.lying?.sleeping)
  assert.equal(island.seatOccupied(bed.target,bed.slot,b),true)
  a.unhoused.wakeAt=scheduleClock(island.worldTime()).absolute
  advanceUnhoused(island,a,npcActions)
  assert.ok(!a.p.lying)
  assert.ok(island.reserveOverrideSlots(b,[bed]))
  b.unhoused.bed=bed
  interruptUnhoused(island,b)
  assert.ok(!island.seatOccupied(bed.target,bed.slot))
})

test('a real worker trip walks an unhoused resident from the street into a shelter bed',async t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{...config,schools:0,recreation:2,population:1})
  t.after(()=>island.pathfinding?.stop())
  const [a]=island.npcActors.values()
  a.unhoused.sleepAt=0;a.unhoused.next=0
  advanceUnhoused(island,a,npcActions)
  assert.equal(a.unhoused.kind,'bed')
  await island.pathfinding.idle()
  assert.ok(a.unhoused.job.result?.length>2,'worker has a collision-safe trip')
  const initial={...a.p}
  for(let i=0;i<120*180&&!a.p.lying;i++) {
    advanceUnhoused(island,a,npcActions)
    if(a.unhoused.job)await island.pathfinding.idle()
  }
  assert.equal(a.state,'Sleeping at shelter')
  assert.ok(a.p.lying?.sleeping)
  assert.ok(Math.hypot(a.p.x-initial.x,a.p.z-initial.z)>5)
})

test('unhoused park visitors walk to a genuinely vacant bench, rest, and release it before leaving',t=>{
  let now=0
  const island=new Island(()=>now*1000)
  island.worldTime=()=>now
  t.after(()=>island.close())
  island.build('Meadow',{...config,schools:0,recreation:2,population:2})
  island.worldTime=()=>now
  const [actor,holder]=island.npcActors.values(),park=island.unhousedDestinations.parks[0]
  assert.ok(park.seats.length>=8)
  actor.unhoused.station=null // isolate bench visits from a due work shift
  // Test every position individually, with all other seats occupied.
  // Entrance-to-seat movement uses real navigation and activation metadata.
  for(const free of park.seats) {
    assert.ok(island.reserveOverrideSlots(holder,park.seats.filter(s=>s.slot!==free.slot||s.target!==free.target)))
    Object.assign(actor.p,park.point,{grounded:true})
    Object.assign(actor.unhoused,{phase:'walking',kind:'park',park,route:[park.point,park.point],memory:{}})
    for(let i=0;i<120*22&&actor.unhoused.phase!=='resting';i++){
      now+=1/120
      advanceUnhoused(island,actor,npcActions)
    }
    assert.equal(actor.p.seated?.target,free.target,JSON.stringify(free))
    assert.equal(actor.p.seated?.slot,free.slot)
    assert.ok(island.seatOccupied(free.target,free.slot))
    now=actor.unhoused.next+.1
    advanceUnhoused(island,actor,npcActions)
    assert.equal(actor.unhoused.phase,'idle')
    assert.ok(!actor.p.seated)
    assert.ok(!island.seatOccupied(free.target,free.slot))
    island.releaseOverrideSlots(holder)
  }
  // A genuinely full park still permits a bounded standing break.
  assert.ok(island.reserveOverrideSlots(holder,park.seats))
  Object.assign(actor.p,park.point,{grounded:true})
  Object.assign(actor.unhoused,{phase:'walking',kind:'park',park,route:[park.point,park.point],memory:{}})
  for(let i=0;i<120*22&&actor.unhoused.phase!=='resting';i++){
    now+=1/120;advanceUnhoused(island,actor,npcActions)
  }
  assert.equal(actor.state,'Relaxing in park · Standing')
  assert.ok(!actor.p.seated)
})
