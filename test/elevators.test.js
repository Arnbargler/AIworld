import test from 'node:test'
import assert from 'node:assert/strict'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { enclosedOfficeTypes,officeElevator as e,officeRise,officeLift,officeCenter } from '../client/assets/buildings/office-specs.js'
import { siteInteractions,siteBlocked,walkingHeight,doorId,localPoint } from '../client/buildings.js'
import { worldPoint,workplaceStation,workplaceRoute,navigationStep } from '../navigation.js'
import { Island } from '../session.js'
import { createNpcActor } from '../npc-controller.js'
import { npcActions } from '../npc-actions.js'
import { joinGround } from '../fixtures/players.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { generate } from '../world.js'

const site=type=>({type,id:0,x:0,y:0,z:0,turn:0})
const y=n=>officeLift+n*officeRise
const glassArea=d=>d.model.panes.reduce((sum,p)=>sum+Math.max(p.scale[0],p.scale[2])*p.scale[1],0)
test('both enclosed offices have 9 storeys, 40 reachable work seats, real stair routes and much less glazing',()=>{
  const old=glassArea(lowRiseDesigns.officeBuilding1)/7
  for(const type of enclosedOfficeTypes) {
    const s=site(type),design=lowRiseDesigns[type],objects=siteInteractions(s)
    assert.equal(design.storeys.walls.length,9)
    assert.equal(design.stairRoutes.length,8)
    assert.equal(design.model.doors.filter(d=>d.elevator).length,9)
    assert.ok(glassArea(design)/9<old*.35)
    assert.ok(design.model.parts.filter(p=>p.blocksLight).length>200)
    assert.equal(objects.flatMap(o=>o.slots).filter(s=>s.jobRole).length,42)
    for(let j=0;j<40;j++){
      const station=workplaceStation(s,'Office worker',j)
      assert.ok(station,type+' '+j)
      assert.equal(station.entry.at(-1).y,y(1+Math.floor(j/5)))
      assert.equal(station.entry.filter(p=>p.elevator).length,2)
    }
    const a=worldPoint(s,officeCenter,0.0625,0),b=worldPoint(s,officeCenter,y(8),0)
    assert.ok(workplaceRoute(s,a,b,{stairsOnly:true})?.some(p=>p.stair))
    for(let n=0;n<9;n++){
      const index=design.model.doors.findIndex(d=>d.level===n&&d.elevator)
      const q=design.model.doors[index]
      assert.equal(walkingHeight(s,e.x,e.insideZ,y(n)),y(n))
      assert.equal(siteBlocked(s,e.x,q.z,y(n),new Set()),true)
      assert.equal(siteBlocked(s,e.x,q.z,y(n),new Set([doorId(s,index)])),false)
    }
  }
})

const config={spacing:4,lakes:0,cities:1,citySize:5,officeBuildings:3,smallHouses:70,population:130}
test('balanced category places all three towers and grants actual NPC assignments',()=>{
  const w=generate('Meadow',config)
  assert.deepEqual([w.officeBuildings1.length,w.officeBuildings2.length,w.officeBuildings3.length],[1,1,1])
  assert.equal(w.population.jobs.filter(j=>j.id.startsWith('officeBuilding')).reduce((sum,j)=>sum+j.capacity,0),122)
  const scene=buildingScene(w,{value:0})
  assert.ok(scene.root.getObjectByName('office-building-2'))
  assert.ok(scene.root.getObjectByName('office-building-3'))
  assert.ok(scene.root.getObjectByName('elevator-door'))
  // The stairs are physically traversable without opening any elevator door.
  for(const s of [w.officeBuildings2[0],w.officeBuildings3[0]]) {
    const a=worldPoint(s,officeCenter,y(0),0),b=worldPoint(s,officeCenter,y(8),0)
    const path=workplaceRoute(s,a,b,{stairsOnly:true}),p={...a}
    for(const target of [...path.slice(1),...path.slice(0,-1).reverse()]) {
      let done=false
      for(let n=0;n<600;n++)if(navigationStep(w,p,target,.06,new Set())){done=true;break}
      assert.ok(done,s.type+' blocked stair '+JSON.stringify(target))
    }
    assert.ok(Math.abs(p.y-a.y)<.01)
  }
})

for(const hz of [60,120])test('virtual car walks NPCs into the cabin, carries people together, interlocks doors and exits on correct floors at '+hz+' Hz',()=>{
  const island=new Island()
  island.build('Meadow',{...config,population:0,smallHouses:0})
  const id=joinGround(island),member=island.members.get(id),s=island.world.officeBuildings2[0]
  const c=island.elevators.cars.get(s.type+'/'+s.id),station=workplaceStation(s,'Office worker',39)
  // Place a player by the lobby call button, not in the car yet.
  const pose=point=>Object.assign(member.p,point,{grounded:true,vy:0,supportY:point.y})
  pose(worldPoint(s,e.x,y(0),e.approachZ))
  assert.equal(island.command(id,{type:'elevatorFloor',floor:8,revision:island.revision}),false)
  island.command(id,{type:'interact',revision:island.revision})
  const stride=120/hz
  let frameCount=0
  const step=()=>island.elevators.advance(island,++frameCount%stride===0?stride:0)
  const until=(predicate,limit=120*90)=>{for(let i=0;i<limit;i++){if(predicate())return;step()}assert.fail('timed out')}
  until(()=>c.phase==='open')
  assert.equal(c.floor,0)
  assert.equal(island.openDoors.has(c.doors[0].id),true)
  assert.equal(island.setDoor({site:s,id:c.doors[8].id,door:c.doors[8].d},true,member),false)
  // Walk the player through the real door to a side of the cabin.
  const target=worldPoint(s,e.x,y(0),e.insideZ)
  for(let j=0;j<200;j++)if(navigationStep(island.world,member.p,target,.04,island.openDoors))break
  assert.ok(Math.hypot(member.p.x-target.x,member.p.z-target.z)<.05)
  assert.equal(island.command(id,{type:'elevatorFloor',floor:9,revision:island.revision}),false)
  assert.equal(island.command(id,{type:'elevatorFloor',floor:8,revision:island.revision}),true)
  until(()=>c.phase==='travel')
  assert.ok(c.doors.every(d=>!island.openDoors.has(d.id)))
  assert.equal(member.p.y,s.y+y(0))
  until(()=>c.phase==='opening')
  assert.equal(member.p.y,s.y+y(8))
  assert.ok(c.doors.every(d=>!island.openDoors.has(d.id)))
  until(()=>c.phase==='open')
  assert.equal(island.openDoors.has(c.doors[8].id),true)
  pose(worldPoint(s,e.x,y(0),e.approachZ))
  island.command(id,{type:'interact',revision:island.revision})
  until(()=>c.floor===0&&c.phase==='open')
  for(let j=0;j<200;j++)if(navigationStep(island.world,member.p,target,.04,island.openDoors))break
  assert.ok(Math.hypot(member.p.x-target.x,member.p.z-target.z)<.05)
  let sharedRide=false
  // Two simultaneous requests on distinct floors; route works in reverse,
  // queueing until the correct landing opens rather than teleporting on call.
  const records=[39,2].map((index,j)=>{
    const route=workplaceStation(s,'Office worker',index).entry
    const actor=createNpcActor({id:'lift-test-'+j,preferences:{},species:'human'},route[0],[],'Meadow')
    island.npcActors.set(actor.id,actor)
    return {actor,route,memory:{},done:false}
  })
  const walk=direction=>{
    for(const r of records){r.memory={};r.done=false}
    for(let frame=0;frame<120*180;frame++){
      for(const r of records)if(!r.done&&(frameCount+1)%stride===0){
        island.npcStepTicks=stride
        const result=npcActions.walkRoute.run({island,actor:r.actor,step:{route:'trip',direction,label:'Walking'},bindings:{trip:r.route},memory:r.memory})
        assert.notEqual(result,'failed')
        r.done=result==='done'
        delete island.npcStepTicks
      }
      step()
      if(!sharedRide&&c.phase==='open'&&c.floor===8&&Math.abs(member.p.y-s.y-y(8))<.01) {
        sharedRide=true
        pose(worldPoint(s,officeCenter,y(8),0))
      }
      assert.ok(c.doors.filter(d=>island.openDoors.has(d.id)).length<=1)
      if(c.phase==='travel')assert.ok(c.doors.every(d=>!island.openDoors.has(d.id)))
      if(records.every(r=>r.done))return
    }
    assert.fail('NPC queue failed '+records.map(r=>r.actor.state))
  }
  walk(1)
  assert.ok(sharedRide,'player rode with NPC to ninth floor')
  assert.equal(records[0].actor.p.y,station.entry.at(-1).y)
  walk(-1)
  assert.ok(records.every(r=>Math.abs(r.actor.p.y-s.y)<.15))
  island.close()
})

test('enclosed offices have attached stairwell sconces and a clear shared waiting layout on every floor',()=>{
  for(const type of enclosedOfficeTypes) {
    const s=site(type),d=lowRiseDesigns[type],{entry,hub,spots}=e.waiting
    const parts=d.model.parts
    assert.ok(!parts.some(p=>p.color===0x45534d),'no old stair sign lettering')
    for(let n=0;n<e.levels;n++) {
      // The rear stair wall is at z=-5.5 (8 cm thick on its inner side).
      const z=-5.5+.08
      const height=y(n)+officeRise-.4
      const near=(p,x,h,v)=>Math.abs(p.position[0]-x)<1e-6&&Math.abs(p.position[1]-h)<1e-6&&Math.abs(p.position[2]-v)<1e-6
      const shell=parts.find(p=>near(p,e.x,height,z+.04)&&p.scale[2]===.08)
      const light=parts.find(p=>near(p,e.x,height,z+.11)&&p.color==='cool-light'&&p.lamp?.aim[2]===1)
      assert.ok(shell&&light,type+' stairwell wall fixture floor '+n)
      assert.ok(!parts.some(p=>p.color==='cool-light'&&near(p,e.x,y(n)+officeRise-.175,-3.1)),
        'no floating stairwell ceiling bulb')
      const clear=(a,b)=>{
        const count=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.08))
        for(let i=0;i<=count;i++) {
          const x=a[0]+(b[0]-a[0])*i/count,z=a[1]+(b[1]-a[1])*i/count
          assert.ok(!siteBlocked(s,x,z,y(n),new Set(),.3),type+' floor '+n+' blocked lobby step '+x+','+z)
          assert.equal(walkingHeight(s,x,z,y(n)),y(n),'waiting cannot enter the stair void')
        }
      }
      clear([e.x,e.approachZ],entry);clear(entry,hub)
      for(const [i,p] of spots.entries()) {
        clear(hub,p)
        for(const q of spots.slice(i+1)) {
          const distance=Math.hypot(p[0]-q[0],p[1]-q[1])
          assert.ok(distance>=.99,'distinct waiting positions')
          if(distance<=3.1&&(p[0]===q[0]||p[1]===q[1]))clear(p,q)
        }
      }
    }
  }
})

test('mixed stationary and roaming lobby waiters face the car, keep queue order and board safely',t=>{
  const island=new Island()
  t.after(()=>island.close())
  island.build('Meadow',{...config,population:0,smallHouses:0})
  const s=island.world.officeBuildings3[0],c=island.elevators.cars.get(s.type+'/'+s.id)
  const anchor=n=>({...worldPoint(s,e.x,y(n),e.approachZ),elevator:s.type+'/'+s.id})
  const records=Array.from({length:16},(_,i)=>{
    const actor=createNpcActor({id:'lobby-'+i,preferences:{},traits:{restlessness:i%2?100:0},species:'human'},anchor(0),[],'Meadow')
    island.npcActors.set(actor.id,actor)
    return {actor,memory:{},done:false}
  })
  // Simulate a delayed car so the short local wandering has time to happen.
  Object.assign(c,{floor:8,phase:'travel',target:0,time:25,riders:[]})
  const ticket=r=>{
    if(!r.done)r.done=island.elevators.ride(r.actor,anchor(0),anchor(1),r.memory)==='reached'
  }
  const boarded=[]
  const roaming=new Set(),stationary=new Set()
  for(let frame=0;frame<120*150;frame++) {
    for(const r of records)ticket(r)
    const poses=records.map(r=>({...r.actor.p}))
    island.elevators.advance(island)
    assert.ok(c.doors.filter(d=>island.openDoors.has(d.id)).length<=1)
    if(c.phase==='travel')assert.ok(c.doors.every(d=>!island.openDoors.has(d.id)))
    assert.ok([...c.trips.values()].filter(r=>['boarding','aboard','exiting'].includes(r.phase)).length<=e.capacity)
    for(const [i,r] of records.entries()) {
      const trip=c.trips.get(r.actor.id),p=r.actor.p,prev=poses[i]
      assert.ok(Math.hypot(p.x-prev.x,p.z-prev.z)<.03,'no horizontal teleport')
      if(trip?.phase==='waiting') {
        const q=localPoint(s,p.x,p.z)
        assert.ok(!siteBlocked(s,q.x,q.z,p.y-s.y,island.openDoors,.3))
        if(trip.wait.phase==='wandering'&&Math.hypot(p.x-prev.x,p.z-prev.z)>.001)roaming.add(r.actor.id)
        if(trip.wait.phase==='resting'&&!trip.wait.roam) {
          stationary.add(r.actor.id)
          assert.ok(Math.hypot(p.x-prev.x,p.z-prev.z)<.03)
          const door=worldPoint(s,e.x,y(0),e.z)
          const angle=Math.atan2(p.x-door.x,p.z-door.z)
          assert.ok(Math.cos(p.yaw-angle)>Math.cos(.45),'idle resident faces roughly toward lift')
        }
      }
      if(trip?.phase==='boarding'&&!boarded.includes(r.actor.id))boarded.push(r.actor.id)
    }
    if(frame===120*20) {
      const waiters=[...c.trips.values()]
      assert.equal(waiters.length,16)
      assert.equal(new Set(waiters.map(r=>r.wait.spot)).size,16,'no final queue-point pileup')
    }
    if(records.every(r=>r.done))break
  }
  assert.ok(stationary.size>0,'some residents remain at their waiting positions')
  assert.ok(roaming.size>0,'other residents walk between nearby free waiting positions')
  assert.deepEqual(boarded,records.map(r=>r.actor.id),'physical wandering does not reorder the queue')
  assert.ok(records.every(r=>r.done&&Math.abs(r.actor.p.y-s.y-y(1))<.01))
  assert.equal(c.trips.size,0)
})
