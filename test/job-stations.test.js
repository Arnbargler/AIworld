import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { activeResidentLimit,workplaceStation } from '../navigation.js'
import { siteInteractions } from '../client/buildings.js'
import { aimedInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { npcActions } from '../npc-actions.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { createNpcActor } from '../npc-controller.js'
import { tick } from '../client/movement.js'
import { npcDeltaEncoder } from '../npc-delta.js'
import { npcDeltaDecoder } from '../client/npc-delta.js'
import { npcInterest,npcSnapshotContext } from '../npc-interest.js'
import { daySeconds,cycleSeconds } from '../client/day-cycle.js'

const config={spacing:4,lakes:0,bungalows:0,population:0,hospitals:1,policeStations:1,
  schools:1,pubs:1,burgerWorlds:1,prisons:1,furnitureStores:1}
function at(slot,point=slot.approaches[0]) {
  const [x,y,z]=point,[ax,ay,az]=slot.anchor
  const p={x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true}
  for(let i=0;i<10;i++) p.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-p.pitch)))
  return p
}
function walk(island,actor,route,direction) {
  const memory={}
  for(let n=0;n<120*200;n++) {
    const old={...actor.p}
    const result=npcActions.walkRoute.run({island,actor,step:{route:'trip',direction,label:'Walking'},bindings:{trip:route},memory})
    assert.ok(Math.hypot(actor.p.x-old.x,actor.p.z-old.z)<=walkingSpeedFor(actor)*tick+.0001,'no teleport')
    if(result==='done') return
    assert.notEqual(result,'failed')
  }
  assert.fail('Route did not finish: '+actor.state+' '+memory.index)
}

test('every job capacity has a unique clickable station and a collision-tested out-and-back route',()=>{
  const island=new Island();island.build('Meadow',config);joinGround(island)
  const groups=[island.world.hospitals,island.world.policeStations,island.world.schools,
    island.world.pubs,island.world.burgerWorlds,island.world.prisons,island.world.furnitureStores]
  let total=0,rounds=0
  for(const list of groups) {
    assert.equal(list.length,1)
    const site=list[0],stationKeys=new Set()
    for(const object of siteInteractions(site)) for(const slot of object.slots) {
      if(!slot.jobRole) continue
      total++
      const key=slot.jobRole+':'+slot.jobIndex
      assert.ok(!stationKeys.has(key));stationKeys.add(key)
      assert.ok(slot.actions.includes('work'))
      assert.ok(slot.approaches.some(point=>{
        const hit=aimedInteraction(island.world,at(slot,point),island.openDoors)
        return hit?.object.id===object.id&&hit.slot.id===slot.id
      }),object.id+'/'+slot.id+' clickable')
      const station=workplaceStation(site,slot.jobRole,slot.jobIndex)
      assert.ok(station,key)
      assert.equal(station.target,object.id);assert.equal(station.slot,slot.id)
      const a=createNpcActor({id:'test',preferences:{},job:{id:site.type+':'+site.id+':'+slot.jobRole}},station.entry[0],[],'Meadow')
      island.npcActors.set(a.id,a);island.openDoors.clear()
      assert.ok(island.reserveWork(a,station))
      walk(island,a,station.entry,1)
      const memory={},bindings={station,until:Infinity}
      const work=()=>npcActions.doWork.run({island,actor:a,step:{station:'station',until:'until'},bindings,memory})
      assert.equal(work(),'running')
      assert.equal(a.work.state,station.clinical?'Checking crash cart':station.roundLabels?.base??'At assigned workplace')
      if(station.pose==='seated') assert.equal(a.p.seated?.slot,station.slot)
      if(station.pose==='lying') assert.equal(a.p.lying?.slot,station.slot)
      bindings.until=0
      assert.equal(work(),'done')
      assert.ok(!a.work&&!a.p.seated&&!a.p.lying)
      if(station.rounds&&!station.workPose) {
        rounds++
        assert.ok(station.entry.some(p=>p.stair))
        const floors=new Set()
        const stops=[station.clinical,...station.rounds.flatMap(l=>l.clinical?[l.clinical]:[])]
        assert.equal(new Set(stops.map(s=>s.bed)).size,6)
        assert.ok(stops.every(s=>Boolean(s.patientRoute)===(station.role==='Doctor')))
        if(station.clinical.patientRoute) {
          walk(island,a,station.clinical.patientRoute,1)
          walk(island,a,station.clinical.patientRoute,-1)
        }
        assert.equal(station.rounds.length,6)
        for(const leg of station.rounds) {
          walk(island,a,leg.route,1)
          floors.add(Math.round((a.p.y-site.y-.0625)/3.4))
          if(leg.clinical?.patientRoute) {
            walk(island,a,leg.clinical.patientRoute,1)
            walk(island,a,leg.clinical.patientRoute,-1)
          }
          if(leg.back) {walk(island,a,leg.back,1);walk(island,a,leg.back,-1)}
        }
        assert.deepEqual([...floors].sort(),[1,2,3])
      }
      walk(island,a,station.entry,-1)
      island.npcActors.delete(a.id)
    }
    for(const job of island.world.population.jobs.filter(j=>j.building===site.type+':'+site.id)) {
      const indices=new Set(job.positions?.map(p=>p.station)??Array.from({length:job.capacity},(_,i)=>i))
      for(const i of indices) assert.ok(stationKeys.delete(job.role+':'+i),job.role+' '+i)
    }
    assert.equal(stationKeys.size,0)
  }
  assert.equal(total,36);assert.equal(rounds,6)
})

test('players and NPCs share reservations, job poses and hospital rounds; cancellation and disconnect free them',()=>{
  const island=new Island();island.build('Meadow',config)
  const a=joinGround(island),b=joinGround(island),member=island.members.get(a),other=island.members.get(b)
  const hospital=island.world.hospitals[0]
  const target=(site,role,index=0)=>{
    const object=siteInteractions(site).find(o=>o.slots.some(s=>s.jobRole===role&&s.jobIndex===index))
    const slot=object.slots.find(s=>s.jobRole===role&&s.jobIndex===index)
    return {object,slot,station:workplaceStation(site,role,index)}
  }
  const click=(id,{object,slot})=>island.command(id,{type:'action',revision:island.revision,action:'work',target:object.id,slot:slot.id})
  const doctor=target(hospital,'Doctor')
  Object.assign(member.p,at(doctor.slot));Object.assign(other.p,at(doctor.slot))
  click(a,doctor);assert.ok(member.work)
  click(b,doctor);assert.ok(!other.work)
  const npc=createNpcActor({id:'worker',preferences:{}},doctor.station.entry[0],[],'Meadow')
  island.npcActors.set(npc.id,npc)
  assert.equal(island.reserveWork(npc,doctor.station),false)
  let reachedWard=false,returned=false
  const floors=new Set()
  for(let n=0;n<120*360;n++) {
    island.advance()
    const state=island.snapshot().players.find(p=>p.id===a).work
    assert.equal(state.role,'Doctor')
    if(state.state==='Checking crash cart') {reachedWard=true;floors.add(Math.round((member.p.y-hospital.y-.0625)/3.4))}
    if(reachedWard&&floors.size===3&&member.p.x===doctor.station.point.x&&member.p.z===doctor.station.point.z) {returned=true;break}
  }
  assert.ok(reachedWard&&returned,member.work.state)
  assert.deepEqual([...floors].sort(),[1,2,3])
  island.command(a,{type:'action',revision:island.revision,action:'stopWork'})
  assert.ok(!member.work)
  assert.ok(island.reserveWork(npc,doctor.station))
  island.releaseWork(npc);island.npcActors.delete(npc.id)
  const police=island.world.policeStations[0],officer=target(police,'Officer')
  Object.assign(member.p,at(officer.slot));click(a,officer)
  for(let i=0;i<120;i++) island.advance()
  assert.equal(member.p.seated?.slot,officer.slot.id)
  assert.ok(island.seatOccupied(officer.object.id,officer.slot.id))
  island.command(a,{type:'input',revision:island.revision,keys:['KeyW'],yaw:member.p.yaw,pitch:0})
  assert.ok(!member.work&&!member.p.seated)
  for(const [site,role] of [[island.world.burgerWorlds[0],'Cook'],[island.world.furnitureStores[0],'Salesman']]) {
    const job=target(site,role)
    Object.assign(member.p,at(job.slot));click(a,job)
    for(let i=0;i<120;i++) island.advance()
    assert.equal(member.work?.role,role)
    assert.equal(member.work.state,'At assigned workplace')
    island.command(a,{type:'action',revision:island.revision,action:'stopWork'})
    assert.ok(!member.work)
  }
  const guard=target(island.world.prisons[0],'Guard')
  assert.equal(guard.object.model,'officeChair')
  assert.ok(guard.object.id.includes('/guard-post/checkpoint/guard-chair/'))
  assert.equal(guard.slot.pose,'seated')
  Object.assign(member.p,at(guard.slot));click(a,guard)
  for(let i=0;i<120;i++) island.advance()
  assert.equal(member.work?.role,'Guard')
  assert.equal(member.p.seated?.slot,guard.slot.id)
  island.command(a,{type:'action',revision:island.revision,action:'stopWork'})
  assert.ok(!member.work&&!member.p.seated)
  const object=siteInteractions(hospital).find(o=>o.model==='bed')
  const patient={object,slot:object.slots[0]}
  assert.ok(!patient.slot.jobRole&&!patient.slot.actions.includes('work'))
  Object.assign(member.p,at(patient.slot,patient.slot.exit))
  island.command(a,{type:'action',revision:island.revision,action:'lieDown',target:object.id,slot:patient.slot.id})
  for(let i=0;i<120;i++) island.advance()
  assert.equal(member.p.lying?.slot,patient.slot.id)
  island.leave(a)
  assert.ok(!island.seatOccupied(patient.object.id,patient.slot.id))
})

test('hospital shift teams cover midnight, dawn and evening relief inside the common cap',()=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:12,hospitals:1,population:24})
  joinGround(island)
  const staff=[...island.npcActors.values()].filter(a=>a.record.job?.shift)
  assert.equal(staff.length,8)
  assert.equal(island.npcActors.size,island.world.population.npcs.filter(n=>n.home).length)
  const day=staff.filter(a=>a.record.job.shift==='day'),night=staff.filter(a=>a.record.job.shift==='night')
  assert.equal(day.length,4);assert.equal(night.length,4)
  const working=a=>a.action==='doWork'&&a.work
  const coverage=()=>{
    const roles=staff.filter(working).map(a=>a.opportunities[0].bindings.station.role)
    assert.ok(roles.includes('Doctor')&&roles.filter(r=>r==='Nurse').length>=2&&roles.includes('Receptionist'),
      staff.map(a=>a.record.job.shift+':'+a.record.job.id+':'+a.state).join(', '))
    assert.equal(new Set(staff.filter(a=>a.work).map(a=>a.work.target+'/'+a.work.slot)).size,staff.filter(a=>a.work).length)
  }
  assert.ok(night.every(working));coverage()
  const visited=new Map(staff.filter(a=>a.opportunities[0].bindings.station.rounds).map(a=>[a.id,new Set()]))
  const slept=new Set()
  const step=()=>{
    now+=tick*1000;island.advance();coverage()
    for(const a of staff) {
      if(a.action==='doWork'&&['Checking crash cart','Examining patient'].includes(a.state)&&visited.has(a.id))
        visited.get(a.id).add(Math.round((a.p.y-island.world.hospitals[0].y-.0625)/3.4))
      if(a.p.lying&&a.activityId==='sleepAtHome') slept.add(a.id)
    }
  }
  // Simulate an entire real-time world-clock cycle, starting at dusk, not
  // skipping a single commute, ward round, sleep, or shift change.
  while(now<cycleSeconds*1000) step()
  assert.ok(night.every(working),'night team returned')
  assert.ok(day.every(a=>!a.work),'day team handed over')
  for(const [id,floors] of visited) assert.deepEqual([...floors].sort(),[1,2,3],id+' visited all floors')
  assert.equal(slept.size,staff.length)
  assert.ok(staff.every(a=>a.record.schedule.work.depart<a.record.schedule.work.end))
})


test('busy island reaches exactly 1000 total including hospital, police and prison shift teams',async t=>{
  let now=0
  const island=new Island(()=>now)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:4,citySize:3,smallHouses:50,
    smallApartments:20,restaurants:8,hospitals:1,hospitalsPerVillage:true,policeStations:4,smallHousesRural:300,smallApartmentsRural:20,prisons:1,prisonsPerVillage:true,population:1000})
  const actors=[...island.npcActors.values()]
  const staff=actors.filter(a=>a.record.job?.shift)
  assert.equal(island.world.hospitals.length,4)
  assert.equal(island.world.policeStations.length,4)
  assert.equal(island.world.prisons.length,4)
  assert.equal(staff.filter(a=>a.record.job.id.startsWith('hospital:')).length,32)
  assert.equal(staff.filter(a=>a.record.job.id.startsWith('policeStation:')).length,24)
  assert.equal(staff.filter(a=>a.record.job.id.startsWith('prison:')).length,32)
  const storeStaff=4*island.world.convenienceStore.length
  assert.equal(staff.filter(a=>a.record.job.id.startsWith('convenienceStore:')).length,storeStaff)
  assert.equal(staff.length,88+storeStaff)
  assert.equal(staff.filter(a=>a.record.job.shift==='day').length,44+storeStaff/2)
  assert.equal(staff.filter(a=>a.record.job.shift==='night').length,44+storeStaff/2)
  assert.equal(actors.length,activeResidentLimit)
  assert.equal(activeResidentLimit,1000)
  const sleepers=island.world.spawnNpcs.filter(n=>n.lying)
  const records=island.world.population.npcs.filter(n=>n.home)
  assert.equal(records.length,1000)
  assert.equal(sleepers.length,0)
  assert.equal(actors.length+sleepers.length,records.length)
  assert.equal(new Set([...actors.map(a=>a.id),...sleepers.map(n=>n.npcId)]).size,records.length)
  assert.equal(new Set(actors.map(a=>a.record.home.bed.target+'/'+a.record.home.bed.slot)).size,actors.length)
  const residences=new Map(island.world.population.residences.map(r=>[r.id,r]))
  const buildings=actors.map(a=>residences.get(a.record.home.id).building)
  assert.ok(new Set(buildings).size<actors.length,'multiple residents in the same buildings')
  const player=joinGround(island)
  // Each facility gets its scheduled first minute; consume route results
  // only after the worker responds, not inside a synchronous fake-tick loop.
  for(let second=0;second<4;second++) {
    now=second*1000
    island.advance()
    for(let attempt=0;attempt<5;attempt++) {
      await island.pathfinding.idle()
      island.advance()
    }
  }
  for(let i=0;i<120;i++) island.advance()
  const snapshot=JSON.parse(JSON.stringify(island.snapshot()))
  assert.equal(snapshot.npcs.length,1000)
  assert.equal(new Set(snapshot.npcs.map(n=>n.id)).size,1000)
  const interest=npcInterest(player), context=npcSnapshotContext(snapshot,island.world)
  const near=interest.snapshot(snapshot,context)
  assert.deepEqual(near.npcSummary,{total:1000,staff:88+storeStaff,onDuty:44+storeStaff/2,lunching:0,awayAtLunch:0,
    patients:snapshot.npcs.filter(n=>n.override?.kind==='hospital').length,admitted:0})
  assert.ok(near.npcSummary.patients>=1&&near.npcSummary.patients<=4)
  assert.ok(near.npcs.length<1000,'proximity streaming excludes distant active NPCs')
  assert.equal(near.npcs.length,snapshot.npcs.filter(n=>Math.hypot(n.x-snapshot.players[0].x,n.z-snapshot.players[0].z)<=near.npcStream.radius).length)
  interest.setEnabled(false)
  assert.equal(interest.snapshot(snapshot,context).npcs.length,1000)
  // Actual actor records, all streamed: compare a second of real simulation
  // snapshots, including full player/vehicle/door state and work reservations.
  const encoder=npcDeltaEncoder(),decoder=npcDeltaDecoder()
  encoder.setEnabled(true)
  const baseline=encoder.snapshot(interest.snapshot(snapshot,context))
  decoder.decode(JSON.parse(JSON.stringify(baseline)))
  let fullBytes=0,deltaBytes=0
  for(let frame=0;frame<30;frame++) {
    for(let step=0;step<4;step++) island.advance()
    const state=island.snapshot(),projected=interest.snapshot(state,npcSnapshotContext(state,island.world))
    const full=JSON.stringify(projected),delta=JSON.stringify(encoder.snapshot(projected))
    const {npcWire,...decoded}=decoder.decode(JSON.parse(delta))
    assert.deepEqual(decoded,JSON.parse(full))
    fullBytes+=Buffer.byteLength(full)
    deltaBytes+=Buffer.byteLength(delta)
  }
  assert.ok(deltaBytes<fullBytes*.6,'delta mode substantially reduces actual snapshot payload')
  console.log(`1000 active and streamed, dusk: ${(fullBytes/1024).toFixed(1)} → ${(deltaBytes/1024).toFixed(1)} KiB/s (${(100*(1-deltaBytes/fullBytes)).toFixed(1)}% reduction)`)
  assert.ok(actors.every(a=>[a.p.x,a.p.y,a.p.z].every(Number.isFinite)))
})

test('doctor examines an occupied ward bed; nurses check carts regardless of occupancy',t=>{
  const island=new Island();t.after(()=>island.close())
  island.build('Meadow',config)
  const site=island.world.hospitals[0],id=joinGround(island),patient=island.members.get(id)
  let next=0
  for(const role of ['Doctor','Nurse'])for(const occupancy of ['empty','reserved','occupied',...(role==='Doctor'?['departing']:[])]) {
    const station=workplaceStation(site,role,0),stop=station.clinical
    const bed=siteInteractions(site).find(o=>o.id===stop.bed),slot=bed.slots[0]
    const actor=createNpcActor({id:'clinical-'+next++,preferences:{}},station.point,[],'Meadow')
    island.npcActors.set(actor.id,actor)
    assert.ok(island.reserveWork(actor,station))
    if(occupancy==='occupied'||occupancy==='departing') {
      Object.assign(patient.p,at(slot,slot.exit))
      assert.ok(island.performAction(id,'lieDown',bed.id,slot.id))
    } else if(occupancy==='reserved') {
      island.overrideReservations.set(bed.id+'/'+slot.id,actor)
    }
    const memory={},bindings={station,until:Infinity},seen=new Set()
    const work=()=>npcActions.doWork.run({island,actor,step:{station:'station',until:'until'},bindings,memory})
    let examined=false
    for(let i=0;i<120*20;i++) {
      assert.equal(work(),'running')
      seen.add(actor.state)
      if(actor.state==='Examining patient') {
        examined=true
        assert.equal(actor.p.workPose,'examinePatient')
        const point=stop.patientRoute.at(-1)
        assert.ok(Math.hypot(actor.p.x-point.x,actor.p.z-point.z)<.001)
        if(occupancy==='departing') {
          assert.ok(island.standUp(patient))
          continue
        }
        // End the shift at the bedside: the actor must first walk back.
        bindings.until=0
        break
      }
      if(actor.state==='Checking crash cart') {
        assert.equal(actor.p.workPose,'computer')
        break
      }
    }
    assert.equal(examined,role==='Doctor'&&['occupied','departing'].includes(occupancy))
    assert.equal(seen.has('Checking crash cart'),!examined||occupancy==='departing')
    bindings.until=0
    let released=false
    for(let i=0;i<120*15;i++) if(work()==='done'){released=true;break}
    assert.ok(released,'shift can end normally after the clinical stop')
    assert.ok(Math.hypot(actor.p.x-station.point.x,actor.p.z-station.point.z)<.001)
    assert.ok(!actor.work)
    if(occupancy==='occupied')assert.ok(island.standUp(patient))
    island.overrideReservations.delete(bed.id+'/'+slot.id)
    island.npcActors.delete(actor.id)
  }
})
