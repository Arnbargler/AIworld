import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { createNpcActor,npcSnapshots } from '../npc-controller.js'
import { workplaceStation } from '../navigation.js'
import { npcActions } from '../npc-actions.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { tick } from '../client/movement.js'
import { siteInteractions } from '../client/buildings.js'
import { createNpcModel } from '../client/npcs.js'
import { batchNpcBody } from '../client/assets/people/batch.js'
import { avatarModels } from '../npc-roster.js'
import { npcPoseSampler } from '../client/npc-animation-lod.js'
import { diningRestaurantTypes as restaurantTypes } from '../client/assets/buildings/restaurant-specs.js'
import { buildingSites } from '../addresses.js'

test('staffed recreation and cleaning jobs use real collision-checked patrols and shared work actions',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  const types=['gym','pocketPark','school','hospital','burgerWorld','pub',...restaurantTypes]
  island.build('Meadow',{spacing:4,lakes:0,cities:0,population:0,bungalows:0,
    gyms:1,pocketParks:1,schools:1,hospitals:1,burgerWorlds:1,pubs:1,
    ...Object.fromEntries(restaurantTypes.map(type=>[type,1]))})
  const sites=[...buildingSites(island.world)].filter(({type})=>types.includes(type))
  assert.deepEqual(sites.map(s=>s.type).sort(),types.sort())
  for(const {site,type} of sites) {
    const jobs=island.world.population.jobs.filter(j=>j.building===type+':'+site.id)
    const cleaner=type==='gym'?'Custodian':'Janitor'
    assert.equal(jobs.find(j=>j.role===cleaner)?.capacity,1,type)
    const roles=type==='gym'?[[cleaner,0],...Array.from({length:3},(_,i)=>['Trainer',i])]:[[cleaner,0]]
    if(type==='gym') assert.deepEqual(jobs.map(j=>[j.role,j.capacity]),[['Trainer',3],['Custodian',1]])
    for(const [role,index] of roles) {
      const station=workplaceStation(site,role,index),label=type+':'+role+':'+index
      assert.ok(station?.rounds?.length,label)
      assert.ok(siteInteractions(site).some(o=>o.id===station.target&&o.slots.some(s=>s.id===station.slot&&!s.exercise&&!s.actions.includes('sit'))))
      const sweeping=role===cleaner
      assert.equal(station.workPose,sweeping?'sweep':undefined)
      const actor=createNpcActor({id:'cleaner',preferences:{}},station.entry[0],[],'Meadow')
      island.npcActors.set(actor.id,actor);island.openDoors.clear()
      assert.ok(island.reserveWork(actor,station))
      const tripMemory={}
      const walk=()=>npcActions.walkRoute.run({island,actor,step:{route:'trip',direction:1,label:'Walking to work'},bindings:{trip:station.entry},memory:tripMemory})
      for(let i=0;;i++) {
        assert.ok(i<120*180,label+' entry '+actor.state)
        if(walk()==='done') break
      }
      assert.equal(actor.p.workPose,undefined)
      const memory={},bindings={station,until:Infinity}
      const work=()=>npcActions.doWork.run({island,actor,step:{station:'station',until:'until'},bindings,memory})
      const floors=new Set()
      let moved=false,round=false,returned=false
      for(let i=0;i<120*720;i++) {
        const old={...actor.p}
        assert.equal(work(),'running',label)
        const distance=Math.hypot(actor.p.x-old.x,actor.p.z-old.z)
        assert.ok(distance<=walkingSpeedFor(actor)*(sweeping ? .4 : 1)*tick+.0001,label+' speed')
        if(distance>0) moved=true
        if(sweeping) assert.ok(['sweep','wipe','straighten'].includes(actor.p.workPose))
        if(memory.phase==='ward') {
          round=true;floors.add(Math.round((actor.p.y-site.y-.0625)/3.4))
        }
        if(round&&memory.phase==='base') {returned=true;break}
      }
      assert.ok(moved&&returned,label+' '+actor.state+' round '+memory.leg+' waypoint '+memory.walk?.index)
      if(type==='hospital') assert.deepEqual([...floors].sort(),[0,1,2,3])
      if(sweeping) assert.equal(npcSnapshots(island.npcActors)[0].workPose,'sweep')
      assert.ok(island.releaseWork(actor))
      assert.equal(actor.p.workPose,undefined)
      island.npcActors.delete(actor.id)
    }
  }
})

test('sweeping pose is lazy, moves the broom, and resets on other poses in batched and original rigs',()=>{
  for(const name of Object.values(avatarModels).flat()) for(const batched of [false,true]) {
    const model=createNpcModel(name)
    if(batched) batchNpcBody(model)
    const p={x:2,y:0,z:3,yaw:1.4,forward:.72,phase:1}
    model.pose(p,false,()=>0,0)
    assert.equal(model.root.getObjectByName('Sweeping broom'),undefined)
    model.pose({...p,workPose:'sweep'},false,()=>0,.2)
    const broom=model.root.getObjectByName('Sweeping broom'),first=broom.position.clone()
    assert.ok(broom.visible)
    model.pose({...p,workPose:'sweep'},false,()=>0,.9)
    assert.ok(broom.position.distanceTo(first)>.05)
    assert.ok(model.joints.every(j=>j.quaternion.toArray().every(Number.isFinite)))
    model.pose(p,false,()=>0,1)
    assert.equal(broom.visible,false)
    model.pose({...p,workPose:'sweep'},false,()=>0,1)
    model.sit(p,true)
    assert.equal(broom.visible,false)
  }
  const sampler=npcPoseSampler('cleaner'),eye={x:0,y:0,z:0},p={x:90,y:0,z:0}
  assert.ok(sampler.due(p,eye,0))
  assert.ok(!sampler.due(p,eye,0))
  assert.ok(sampler.due({...p,workPose:'sweep'},eye,0))
  assert.ok(sampler.due(p,eye,0))
})
