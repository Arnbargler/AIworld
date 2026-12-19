import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { workplaceStation } from '../navigation.js'
import { siteInteractions } from '../client/buildings.js'
import { aimedInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { npcActions,npcSpeed } from '../npc-actions.js'
import { createNpcActor } from '../npc-controller.js'
import { tick } from '../client/movement.js'
import { daySeconds,cycleSeconds } from '../client/day-cycle.js'

const config={spacing:4,lakes:0,bungalows:0,population:0,hospitals:1,policeStations:1,
  schools:1,pubs:1,burgerWorlds:1,prisons:1}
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
    assert.ok(Math.hypot(actor.p.x-old.x,actor.p.z-old.z)<=npcSpeed*tick+.0001,'no teleport')
    if(result==='done') return
    assert.notEqual(result,'failed')
  }
  assert.fail('Route did not finish: '+actor.state+' '+memory.index)
}

test('every job capacity has a unique clickable station and a collision-tested out-and-back route',()=>{
  const island=new Island();island.build('Meadow',config);island.join()
  const groups=[island.world.hospitals,island.world.policeStations,island.world.schools,
    island.world.pubs,island.world.burgerWorlds,island.world.prisons]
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
      const a=createNpcActor({id:'test',preferences:{}},station.entry[0],[],'Meadow')
      island.npcActors.set(a.id,a);island.openDoors.clear()
      assert.ok(island.reserveWork(a,station))
      walk(island,a,station.entry,1)
      const memory={},bindings={station,until:Infinity}
      const work=()=>npcActions.doWork.run({island,actor:a,step:{station:'station',until:'until'},bindings,memory})
      assert.equal(work(),'running')
      assert.equal(a.work.state,'At assigned workplace')
      if(station.pose==='seated') assert.equal(a.p.seated?.slot,station.slot)
      if(station.pose==='lying') assert.equal(a.p.lying?.slot,station.slot)
      bindings.until=0
      assert.equal(work(),'done')
      assert.ok(!a.work&&!a.p.seated&&!a.p.lying)
      if(station.round) {
        rounds++
        assert.ok(station.entry.some(p=>p.stair))
        assert.ok(station.round.filter(p=>p.door!==undefined).length>=2)
        walk(island,a,station.round,1);walk(island,a,station.round,-1)
      }
      walk(island,a,station.entry,-1)
      island.npcActors.delete(a.id)
    }
    for(const job of island.world.population.jobs.filter(j=>j.building===site.type+':'+site.id)) {
      for(let i=0;i<job.capacity;i++) assert.ok(stationKeys.delete(job.role+':'+i),job.role+' '+i)
    }
    assert.equal(stationKeys.size,0)
  }
  assert.equal(total,32);assert.equal(rounds,3)
})

test('players and NPCs share reservations, job poses and hospital rounds; cancellation and disconnect free them',()=>{
  const island=new Island();island.build('Meadow',config)
  const a=island.join(),b=island.join(),member=island.members.get(a),other=island.members.get(b)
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
  for(let n=0;n<120*180;n++) {
    island.advance()
    const state=island.snapshot().players.find(p=>p.id===a).work
    assert.equal(state.role,'Doctor')
    if(state.state==='Checking ward') reachedWard=true
    if(reachedWard&&state.state==='At assigned workplace') {returned=true;break}
  }
  assert.ok(reachedWard&&returned,member.work.state)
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
  const patient=target(hospital,'Patient')
  Object.assign(member.p,at(patient.slot));click(a,patient)
  for(let i=0;i<120;i++) island.advance()
  assert.equal(member.p.lying?.slot,patient.slot.id)
  island.leave(a)
  assert.ok(!island.seatOccupied(patient.object.id,patient.slot.id))
})

test('several scheduled hospital residents commute from homes to different jobs, then leave the ward at shift end',()=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',{spacing:4,lakes:0,smallVillages:1,smallHouses:12,hospitals:1,population:20})
  island.join()
  const workers=[...island.npcActors.values()].filter(a=>a.opportunities[0].activity==='workShift')
  assert.ok(workers.length>=3)
  const doctor=workers.find(a=>a.opportunities[0].bindings.station.role==='Doctor')
  assert.ok(doctor)
  const step=()=>{now+=tick*1000;island.advance()}
  // The next morning, after all ordinary workers' departure windows open.
  now=(cycleSeconds-daySeconds+(540-360)*daySeconds/840)*1000
  let checkedWard=false
  for(let n=0;n<120*240;n++) {
    step()
    if(doctor.state==='Checking ward') checkedWard=true
    if(checkedWard&&workers.every(a=>a.action==='doWork'&&a.work&&a.actionState.phase)) break
  }
  assert.ok(checkedWard,doctor.state)
  assert.ok(workers.every(a=>a.action==='doWork'&&a.work&&a.actionState.phase),workers.map(a=>a.state).join(', '))
  const positions=new Set(),slots=new Set()
  for(const a of workers) {
    const station=a.opportunities[0].bindings.station
    assert.equal(a.work.target,station.target)
    assert.equal(a.work.slot,station.slot)
    assert.ok(!slots.has(a.work.target+'/'+a.work.slot));slots.add(a.work.target+'/'+a.work.slot)
    const point=[a.p.x,a.p.y,a.p.z].map(v=>v.toFixed(2)).join(',')
    assert.ok(!positions.has(point));positions.add(point)
    if(station.role==='Patient') assert.equal(a.p.lying?.target,station.target)
  }
  now=(cycleSeconds-daySeconds+(1080-360)*daySeconds/840)*1000
  for(let n=0;n<120*300&&!workers.every(a=>a.cycles>=1);n++) step()
  for(const a of workers) {
    assert.equal(a.cycles,1,a.state)
    assert.ok(!a.work&&!a.p.lying&&!a.p.seated)
    const home=a.opportunities[0].bindings.homePoint
    assert.ok(Math.hypot(a.p.x-home.x,a.p.z-home.z)<.03)
  }
})
