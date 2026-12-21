import test from 'node:test'
import assert from 'node:assert/strict'
import { shiftedRole,dayShift,nightShift,workplaceRoles } from '../workplace-shifts.js'
import { residentSchedule,recurringWindow } from '../npc-schedule.js'
import { Island } from '../session.js'
import { npcActions } from '../npc-actions.js'
import { tick } from '../client/movement.js'
import { cycleSeconds } from '../client/day-cycle.js'

const teams=(role,stations)=>shiftedRole(role,[
  {...dayShift,stations},{...nightShift,stations}
],{handoverMinutes:120})

test('shift definitions are independent of building type and separate employment slots from physical stations',()=>{
  const job=teams('Officer',[0,1])
  assert.equal(job.capacity,4)
  assert.deepEqual(job.positions,[
    {station:0,shift:'day',sharedStation:true,reliefSlot:1,handoverMinutes:120},
    {station:0,shift:'night',sharedStation:true,reliefSlot:0,handoverMinutes:120},
    {station:1,shift:'day',sharedStation:true,reliefSlot:3,handoverMinutes:120},
    {station:1,shift:'night',sharedStation:true,reliefSlot:2,handoverMinutes:120}
  ])
  const custom={id:'early',wake:[-120,-110],depart:[0,5],end:[470,480],bed:[1140,1150],stations:[0]}
  const s=residentSchedule('Meadow','test','Officer',custom)
  assert.equal(s.shift,'early')
  assert.ok(s.wake>=-120&&s.wake<=-110)
  assert.ok(recurringWindow(s.work,1445).active)
  assert.throws(()=>shiftedRole('Guard',[{...dayShift,stations:[0,0]}]),RangeError)
  assert.throws(()=>shiftedRole('Guard',[{...dayShift,stations:[0],end:[30,35]}]),RangeError)
  assert.deepEqual(workplaceRoles.policeStation.find(j=>j.role==='Officer'),job)
  assert.deepEqual(workplaceRoles.policeStation.find(j=>j.role==='Receptionist'),teams('Receptionist',[0]))
  assert.deepEqual(workplaceRoles.prison.find(j=>j.role==='Guard'),teams('Guard',[0,1,2,3]))
})

test('default police and prison jobs staff all existing stations on recurring shifts without additional furniture',()=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:3,smallHouses:17,
    policeStations:1,prisons:1,prisonsPerVillage:true,population:34})
  island.join()
  const staff=[...island.npcActors.values()].filter(a=>a.record.job?.shift)
  assert.equal(staff.length,14)
  assert.equal(staff.filter(a=>a.record.job.shift==='day').length,7)
  assert.equal(staff.filter(a=>a.record.job.shift==='night').length,7)
  const stations=new Set(staff.map(a=>{
    const {station}=a.opportunities[0].bindings
    assert.ok(station.shared)
    assert.equal(station.index,a.record.job.station)
    return station.target+'/'+station.slot
  }))
  assert.equal(stations.size,7,'two teams use the same existing stations')
  const night=staff.filter(a=>a.record.job.shift==='night')
  assert.ok(night.every(a=>a.work&&a.action==='doWork'))
  const seen=new Set(),gaps=new Map(),worst=new Map(),slept=new Set(),waited=new Set()
  const end=cycleSeconds*1000
  while(now<end) {
    now+=tick*1000
    island.advance()
    const held=new Set()
    for(const a of staff) {
      if(a.p.lying&&a.activityId==='sleepAtHome') slept.add(a.id)
      if(a.action==='arriveWork'&&a.state==='Waiting for shift relief') {
        waited.add(a.id)
        const incumbent=a.actionState.incumbent
        if(incumbent?.work&&!incumbent.work.away&&Math.abs(a.p.y-incumbent.p.y)<.6) {
          const dx=a.p.x-incumbent.p.x,dz=a.p.z-incumbent.p.z,d=Math.hypot(dx,dz)
          assert.ok(d>=.75,'incoming worker waits away from occupied post')
          if(d<5)assert.ok(Math.abs(Math.sin(a.p.yaw)*dx/d+Math.cos(a.p.yaw)*dz/d-1)<.001,'faces colleague')
        }
      }
      if(!a.work) continue
      const slot=a.work.target+'/'+a.work.slot
      assert.ok(!held.has(slot),'no simultaneous reservation across shifts')
      held.add(slot)
      if(a.action==='doWork'&&a.actionState.phase) seen.add(a.id)
    }
    for(const station of stations) {
      const gap=held.has(station)?0:(gaps.get(station)??0)+1
      gaps.set(station,gap)
      worst.set(station,Math.max(gap,worst.get(station)??0))
    }
  }
  assert.equal(seen.size,14,'both shifts worked')
  assert.ok(waited.size>=7,'staff used nearby handover positions')
  assert.equal(slept.size,14,'both shifts slept')
  assert.ok([...worst.values()].every(ticks=>ticks<=240),'station handovers are within two real seconds: '+JSON.stringify([...worst]))
  assert.ok(night.every(a=>a.work&&a.action==='doWork'),'night workers returned')
})

test('shared station wait ends at the deadline and a missing successor does not extend duty',()=>{
  const island=new Island(()=>0)
  const station={shared:true,target:'desk',slot:'work',point:{x:0,y:0,z:0},role:'Guard'}
  const actor={id:'test',record:{job:{id:'prison:0:Guard',slot:0,station:0,shift:'day',reliefSlot:1,handoverMinutes:120}},p:{},opportunities:[]}
  assert.equal(island.waitForShiftRelief(actor,10,10),false)
  assert.equal(npcActions.doWork.run({island,actor,step:{station:'station',until:'until'},bindings:{station,until:0},memory:{}}),'done')
  const relief={id:'relief',record:{job:{id:actor.record.job.id,slot:1,station:0}},action:'walkRoute',opportunities:[{activity:'workShift'}]}
  actor.record.job.sharedStation=true
  island.npcActors.set(relief.id,relief)
  assert.equal(island.waitForShiftRelief(actor,10,10),true)
  assert.equal(island.waitForShiftRelief(actor,130,10),false)
  relief.action='doWork'
  assert.equal(island.waitForShiftRelief(actor,10,10),false)
})


test('incoming employee waits facing their colleague and enters only after the released post is physically clear',()=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:3,smallHouses:17,
    policeStations:1,prisons:1,prisonsPerVillage:true,population:34})
  const a=[...island.npcActors.values()].find(a=>a.record.job?.id.startsWith('prison:')&&
    a.record.job.station===1&&a.record.job.shift==='day')
  const b=[...island.npcActors.values()].find(b=>b.record.job?.id===a.record.job.id&&
    b.record.job.slot===a.record.job.reliefSlot)
  const bindings={...a.opportunities[0].bindings,untilMinute:3000},station=bindings.station
  const destination=station.point,waiting=bindings.workArrival.at(-1)
  assert.ok(bindings.handover?.length>=2)
  const distance=Math.hypot(waiting.x-destination.x,waiting.z-destination.z)
  assert.ok(distance>=1&&distance<=1.5,'seeded nearby standing position')
  Object.assign(a.p,waiting);Object.assign(b.p,destination)
  // Clear unrelated generated activity, retaining authentic employee records.
  island.npcActors=new Map([[a.id,a],[b.id,b]])
  a.work=null;b.work=null
  assert.ok(island.reserveWork(b,station))
  const memory={},step={station:'station',until:'untilMinute'}
  const run=()=>npcActions.arriveWork.run({island,actor:a,step,bindings,memory})
  assert.equal(run(),'running')
  assert.equal(a.state,'Waiting for shift relief')
  assert.ok(memory.handoverReady&&!a.work)
  assert.equal(a.p.yaw,Math.atan2(a.p.x-b.p.x,a.p.z-b.p.z))
  assert.ok(island.releaseWork(b))
  for(let n=0;n<30;n++) {assert.equal(run(),'running');assert.ok(!a.work)}
  assert.equal(a.p.x,waiting.x);assert.equal(a.p.z,waiting.z)
  const exit=station.entry[1]
  Object.assign(b.p,exit)
  let result
  for(let n=0;n<300;n++) {
    const old={...a.p};result=run()
    assert.ok(Math.hypot(a.p.x-old.x,a.p.z-old.z)<.02,'no teleport')
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.ok(a.work)
  assert.ok(Math.hypot(a.p.x-destination.x,a.p.z-destination.z)<.001)
})

test('a handover whose shift expires before the post clears returns from its waiting point',()=>{
  const island=new Island(()=>0),actor={p:{},work:null}
  const arrival=[{x:0,y:0,z:0},{x:1,y:0,z:0}],trip=[arrival[0],{x:2,y:0,z:0}]
  const bindings={workArrival:arrival,trip,handover:[arrival[1],trip[1]],station:{shared:true,target:'desk',slot:'work'},untilMinute:0}
  assert.equal(npcActions.arriveWork.run({island,actor,step:{station:'station',until:'untilMinute'},bindings,memory:{}}),'done')
  assert.equal(bindings.trip,arrival)
  assert.equal(actor.work,null)
})
