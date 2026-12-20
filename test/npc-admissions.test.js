import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { hospitalStayMinutes,wardBeds,hospitalAdmissions,admissionInterval } from '../npc-admissions.js'
import { overrideReady,requestRoutineOverride } from '../npc-overrides.js'
import { advanceNpc,npcSnapshots } from '../npc-controller.js'
import { scheduleClock,secondsAtMinute } from '../npc-schedule.js'
import { buildingEntry,homeExit,outdoorRoute } from '../navigation.js'
import { residentHomes } from '../resident-homes.js'
import { npcInterest,npcSnapshotContext } from '../npc-interest.js'
import { npcDeltaEncoder } from '../npc-delta.js'
import { npcDeltaDecoder } from '../client/npc-delta.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { tick } from '../client/movement.js'

const cfg={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:12,hospitals:1,schools:1,population:24,bungalows:0}
test('weighted durations span six hours to seven days, not running seconds',()=>{
  for(const [draw,min,max] of [[0,360,720],[.3499,360,720],[.35,720,1440],[.6499,720,1440],
    [.65,1440,4320],[.8999,1440,4320],[.9,4320,10080],[.99999,4320,10080]]) {
    const n=hospitalStayMinutes(draw)
    assert.ok(n>=min&&n<=max,n)
  }
})

test('admission reserves a real ward bed, walks both ways, feeds hunger, releases bed, keeps job and home',()=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',cfg)
  const playerId=joinGround(island),player=island.members.get(playerId)
  const [hospital]=island.world.hospitals,beds=wardBeds(hospital)
  assert.equal(beds.length,6)
  assert.equal(island.admissions.capacity,6)
  assert.ok(beds.every(b=>buildingEntry(hospital,b.point)?.length>1))
  assert.ok(!island.world.population.jobs.some(j=>j.role==='Patient'))
  const residents=residentHomes(island.world)
  // Use a normal employed student, explicitly select a top-floor ward.
  const actor=[...island.npcActors.values()].find(a=>a.record.job&&!a.record.job.shift&&overrideReady(a))
  assert.ok(actor)
  const record=structuredClone(actor.record)
  const resident=residents.find(r=>r.record.id===actor.id),bed=beds.at(-1)
  const exit=homeExit(resident),entry=buildingEntry(hospital,bed.point)
  const outside=outdoorRoute(island.world,exit.at(-1),entry[0],true)
  const trip=[...exit,...outside.slice(1),...entry.slice(1)]
  const request={kind:'hospital',status:'Patient',destination:hospital.address,
    activity:'hospitalStay',bindings:{trip,bed,durationMinutes:360},reservations:[bed],cooldownMinutes:2880}
  assert.equal(requestRoutineOverride(island,actor,{...request,activity:'missing'}),false)
  assert.equal(island.overrideReservations.size,0)
  assert.equal(requestRoutineOverride(island,actor,request),true)
  assert.equal(requestRoutineOverride(island,actor,request),false)
  assert.equal(island.seatOccupied(bed.target,bed.slot),true)
  assert.equal(island.seatOccupied(bed.target,bed.slot,actor),false)
  Object.assign(player.p,bed.point,{grounded:true})
  assert.equal(island.performAction(playerId,'lieDown',bed.target,bed.slot),false)
  assert.deepEqual(island.snapshot().npcReservedOverrides,[bed.target+'/'+bed.slot])
  const moveUntil=condition=>{
    for(let i=0;i<35000;i++) {
      const previous={...actor.p}
      advanceNpc(island,actor)
      if(condition()) return
      if(!actor.p.lying&&!previous.lying) assert.ok(Math.hypot(actor.p.x-previous.x,actor.p.z-previous.z)<=walkingSpeedFor(actor)*tick+.0001)
    }
    assert.fail('Routine stuck: '+actor.state+' at waypoint '+actor.index)
  }
  moveUntil(()=>actor.override?.untilMinute!==undefined)
  assert.equal(actor.p.lying.target,bed.target)
  assert.equal(actor.override.phase,'admitted')
  assert.equal(actor.override.untilMinute,scheduleClock(island.worldTime()).absolute+360)
  const snapshot=npcSnapshots(new Map([[actor.id,actor]]))[0]
  assert.equal(snapshot.override.status,'Patient')
  assert.equal(snapshot.override.destination,hospital.address)
  assert.ok(!Object.hasOwn(snapshot.override,'bindings'))
  actor.needs.hunger=90
  advanceNpc(island,actor);assert.ok(actor.needs.hunger<70)
  const until=actor.override.untilMinute
  now=(secondsAtMinute(until)-island.worldTime())*1000+now+1
  moveUntil(()=>actor.override?.phase==='returning')
  assert.equal(island.seatOccupied(bed.target,bed.slot),false,'bed freed at discharge, not after the return commute')
  moveUntil(()=>!actor.override)
  assert.deepEqual(actor.record,record)
  assert.ok(overrideReady(actor))
  assert.equal(island.seatOccupied(bed.target,bed.slot),false)
  assert.equal(island.overrideReservations.size,0)
  assert.equal(island.performAction(playerId,'lieDown',bed.target,bed.slot),true)
  assert.equal(island.performAction(playerId,'getUp'),true)
  assert.equal(requestRoutineOverride(island,actor,request),false,'cooldown')
  assert.equal(actor.overrideHistory.get('hospital').count,1)
  assert.equal(npcSnapshots(new Map([[actor.id,actor]]))[0].override,undefined)
})

test('periodic provider selects eligible residents, never creates new jobs or overbooks beds; network deltas remove reservations and status',async t=>{
  const island=new Island(()=>0)
  island.build('Meadow',cfg)
  const id=joinGround(island),minute=scheduleClock(island.worldTime()).absolute
  const provider=hospitalAdmissions(island.world,residentHomes(island.world))
  t.after(()=>island.close())
  const size=island.npcActors.size
  const resolve=async when=>{
    // A finished route is applied only on a subsequent authoritative tick.
    provider.advance(island,when)
    for(let attempt=0;attempt<5;attempt++) {
      await island.pathfinding.idle()
      provider.advance(island,when)
    }
  }
  provider.advance(island,minute)
  assert.equal(island.overrideReservations.size,0,'no bed reservation before route completion')
  await resolve(minute)
  assert.equal(island.overrideReservations.size,1)
  provider.advance(island,minute)
  assert.equal(island.overrideReservations.size,1,'no per-tick admission')
  for(let i=1;i<12;i++) await resolve(minute+i*admissionInterval)
  assert.ok(island.overrideReservations.size>=2&&island.overrideReservations.size<=5)
  assert.equal(island.npcActors.size,size)
  const patients=[...island.npcActors.values()].filter(a=>a.override)
  assert.equal(patients.length,island.overrideReservations.size)
  assert.ok(patients.every(a=>!a.record.job?.shift))
  const stream=npcInterest(id),encoder=npcDeltaEncoder(),decoder=npcDeltaDecoder()
  stream.setEnabled(false);encoder.setEnabled(true)
  const packet=()=>{
    const snapshot=island.snapshot()
    return decoder.decode(encoder.snapshot(stream.snapshot(snapshot,npcSnapshotContext(snapshot,island.world))))
  }
  // Reservation list is independent of actor proximity.
  const snapshot=island.snapshot()
  const p=stream.snapshot(snapshot,npcSnapshotContext(snapshot,island.world))
  assert.equal(p.npcSummary.patients,patients.length)
  assert.deepEqual(p.npcReservedOverrides,[...island.overrideReservations.keys()])
  const before=packet()
  assert.equal(before.npcs.filter(n=>n.override).length,patients.length)
  const actor=patients[0]
  island.releaseOverrideSlots(actor)
  actor.override=null
  const after=packet()
  assert.equal(after.npcs.find(n=>n.id===actor.id).override,undefined)
  assert.equal(after.npcReservedOverrides.length,patients.length-1)
})
