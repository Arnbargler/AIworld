import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { hospitalStayMinutes,hospitalWaitMinutes,lobbySeats,wardBeds,hospitalAdmissions,admissionInterval } from '../npc-admissions.js'
import { overrideReady,requestRoutineOverride } from '../npc-overrides.js'
import { advanceNpc,npcSnapshots } from '../npc-controller.js'
import { scheduleClock,secondsAtMinute } from '../npc-schedule.js'
import { buildingEntry,homeExit,outdoorRoute,workplaceRoute } from '../navigation.js'
import { residentHomes } from '../resident-homes.js'
import { npcInterest,npcSnapshotContext } from '../npc-interest.js'
import { npcDeltaEncoder } from '../npc-delta.js'
import { npcDeltaDecoder } from '../client/npc-delta.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { tick } from '../client/movement.js'

const cfg={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:12,hospitals:1,schools:1,population:24,bungalows:0}
test('weighted durations span six hours to seven days, not running seconds',()=>{
  assert.equal(hospitalWaitMinutes(0),60)
  assert.equal(hospitalWaitMinutes(.99999),720)
  for(const [draw,min,max] of [[0,360,720],[.3499,360,720],[.35,720,1440],[.6499,720,1440],
    [.65,1440,4320],[.8999,1440,4320],[.9,4320,10080],[.99999,4320,10080]]) {
    const n=hospitalStayMinutes(draw)
    assert.ok(n>=min&&n<=max,n)
  }
})

test('admission waits in a reserved lobby seat, then walks to ward and home, retaining job and home',t=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',cfg)
  t.after(()=>island.close())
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
  const seats=lobbySeats(hospital),lobbySeat=seats[0],placement={}
  assert.equal(seats.length,15)
  assert.ok(seats.every(s=>buildingEntry(hospital,s.point)?.length>1))
  const exit=homeExit(resident),entry=buildingEntry(hospital,lobbySeat.point)
  const outside=outdoorRoute(island.world,exit.at(-1),entry[0],true)
  const trip=[...exit,...outside.slice(1),...entry.slice(1)]
  const request={kind:'hospital',status:'Patient',destination:hospital.address,
    activity:'hospitalStay',bindings:{trip,lobbySeat,placement,waitMinutes:60,durationMinutes:360},reservations:[lobbySeat],cooldownMinutes:2880}
  assert.equal(requestRoutineOverride(island,actor,{...request,activity:'missing'}),false)
  assert.equal(island.overrideReservations.size,0)
  assert.equal(requestRoutineOverride(island,actor,request),true)
  assert.equal(requestRoutineOverride(island,actor,request),false)
  assert.equal(island.seatOccupied(lobbySeat.target,lobbySeat.slot),true)
  assert.equal(island.seatOccupied(lobbySeat.target,lobbySeat.slot,actor),false)
  assert.equal(island.seatOccupied(bed.target,bed.slot),false)
  Object.assign(player.p,lobbySeat.point,{grounded:true})
  assert.equal(island.performAction(playerId,'sit',lobbySeat.target,lobbySeat.slot),false)
  assert.deepEqual(island.snapshot().npcReservedOverrides,[lobbySeat.target+'/'+lobbySeat.slot])
  const moveUntil=condition=>{
    for(let i=0;i<35000;i++) {
      const previous={...actor.p}
      advanceNpc(island,actor)
      if(condition()) return
      if(!actor.p.lying&&!previous.lying&&!actor.p.seated&&!previous.seated) assert.ok(Math.hypot(actor.p.x-previous.x,actor.p.z-previous.z)<=walkingSpeedFor(actor)*tick+.0001)
    }
    assert.fail('Routine stuck: '+actor.state+' at waypoint '+actor.index)
  }
  moveUntil(()=>actor.override?.untilMinute!==undefined)
  assert.equal(actor.p.seated.target,lobbySeat.target)
  assert.equal(actor.override.phase,'waiting')
  assert.equal(actor.override.untilMinute,scheduleClock(island.worldTime()).absolute+60)
  const advanceTo=minute=>{now+=(secondsAtMinute(minute)-island.worldTime())*1000+1}
  advanceTo(actor.override.untilMinute-1)
  advanceNpc(island,actor)
  assert.equal(actor.override.phase,'waiting')
  advanceTo(actor.override.untilMinute)
  moveUntil(()=>actor.override.phase==='waitingForBed')
  for(let i=0;i<100;i++) advanceNpc(island,actor)
  assert.ok(actor.p.seated)
  assert.equal(actor.override.untilMinute,undefined)
  assert.equal(island.seatOccupied(bed.target,bed.slot),false)
  assert.ok(island.reserveOverrideSlots(actor,[bed]))
  Object.assign(placement,{slot:bed,route:workplaceRoute(hospital,lobbySeat.point,bed.point)})
  Object.assign(player.p,bed.point,{grounded:true})
  assert.equal(island.performAction(playerId,'lieDown',bed.target,bed.slot),false)
  moveUntil(()=>actor.override.phase==='admitted'&&actor.override.untilMinute!==undefined)
  assert.equal(island.seatOccupied(lobbySeat.target,lobbySeat.slot),false)
  assert.equal(actor.p.lying.target,bed.target)
  assert.equal(actor.override.phase,'admitted')
  assert.equal(actor.override.untilMinute,scheduleClock(island.worldTime()).absolute+360)
  const snapshot=npcSnapshots(new Map([[actor.id,actor]]))[0]
  assert.equal(snapshot.override.status,'Patient')
  assert.equal(snapshot.override.destination,hospital.address)
  assert.ok(!Object.hasOwn(snapshot.override,'bindings'))
  actor.needs.hunger=90
  advanceNpc(island,actor);assert.ok(actor.needs.hunger<70)
  advanceTo(actor.override.untilMinute)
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
  assert.equal(island.overrideReservations.size,0,'no seat reservation before route completion')
  await resolve(minute)
  assert.equal(island.overrideReservations.size,1)
  assert.ok(lobbySeats(island.world.hospitals[0]).some(s=>island.seatOccupied(s.target,s.slot)))
  assert.ok(wardBeds(island.world.hospitals[0]).every(s=>!island.seatOccupied(s.target,s.slot)))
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

test('full wards retain seated patients; a freed bed triggers a worker-planned transfer',async t=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',cfg)
  t.after(()=>island.close())
  joinGround(island)
  const provider=island.admissions,beds=wardBeds(island.world.hospitals[0])
  const occupant={id:'occupied-wards'}
  assert.ok(island.reserveOverrideSlots(occupant,beds))
  const minute=()=>scheduleClock(island.worldTime()).absolute
  const resolve=async()=>{
    for(let i=0;i<5;i++) {
      provider.advance(island,minute())
      await island.pathfinding.idle()
    }
    provider.advance(island,minute())
  }
  await resolve()
  const actor=[...island.npcActors.values()].find(a=>a.override?.kind==='hospital')
  assert.ok(actor,'full wards must not stop admission to the waiting area')
  const moveUntil=condition=>{
    for(let i=0;i<35000;i++) {
      advanceNpc(island,actor)
      if(condition()) return
    }
    assert.fail(actor.state)
  }
  moveUntil(()=>actor.override.untilMinute!==undefined)
  const {lobbySeat,placement,waitMinutes}=actor.override.bindings
  assert.ok(waitMinutes>=60&&waitMinutes<=720)
  now+=(secondsAtMinute(actor.override.untilMinute)-island.worldTime())*1000+1
  moveUntil(()=>actor.override.phase==='waitingForBed')
  await resolve()
  assert.deepEqual(placement,{})
  assert.equal(actor.p.seated.slot,lobbySeat.slot)
  // Wait well past the minimum with no bed. No teleport or standing queue.
  now+=(secondsAtMinute(minute()+60)-island.worldTime())*1000+1
  await resolve()
  advanceNpc(island,actor)
  assert.equal(actor.override.phase,'waitingForBed')
  assert.ok(actor.p.seated)
  assert.ok(island.seatOccupied(lobbySeat.target,lobbySeat.slot))
  const bed=beds.at(-1)
  island.releaseOverrideSlot(occupant,bed)
  now+=(secondsAtMinute(minute()+1)-island.worldTime())*1000+1
  await resolve()
  assert.deepEqual(placement.slot,bed)
  assert.ok(placement.route.some(p=>p.stair))
  assert.ok(island.seatOccupied(bed.target,bed.slot))
  moveUntil(()=>actor.p.lying)
  assert.equal(actor.p.lying.target,bed.target)
  assert.equal(island.seatOccupied(lobbySeat.target,lobbySeat.slot),false)
})
