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
  assert.equal(workplaceRoles.policeStation.find(j=>j.role==='Officer').capacity,2)
  assert.equal(workplaceRoles.prison.find(j=>j.role==='Guard').capacity,4)
})

test('real police and prison jobs can use shared stations on recurring shifts without additional furniture',()=>{
  let now=0
  const roles={...workplaceRoles,
    policeStation:[teams('Receptionist',[0]),teams('Officer',[0,1])],
    prison:[teams('Guard',[0,1,2,3])]}
  const island=new Island(()=>now,roles)
  island.build('Meadow',{spacing:4,lakes:0,largeVillages:1,smallHouses:17,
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
  const seen=new Set(),gaps=new Map(),worst=new Map(),slept=new Set()
  const end=cycleSeconds*1000
  while(now<end) {
    now+=tick*1000
    island.advance()
    const held=new Set()
    for(const a of staff) {
      if(a.p.lying&&a.activityId==='sleepAtHome') slept.add(a.id)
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
