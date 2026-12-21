import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { siteInteractions,doorId } from '../client/buildings.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { nightLighting } from '../client/night-lighting.js'
import { curtainPacket } from '../network.js'
import { npcRandom } from '../npc-personality.js'
import { advanceIdleGestures,gestures,waveCooldownMinutes } from '../npc-idle-gestures.js'
import { createNpcModel } from '../client/npcs.js'
import { avatarModels } from '../npc-roster.js'
import { batchNpcBody } from '../client/assets/people/batch.js'
import { homeTasks } from '../npc-home-tasks.js'
import { advanceNpc,chooseScheduledActivity } from '../npc-controller.js'
import { secondsAtMinute,scheduleClock } from '../npc-schedule.js'
import { overrideReady } from '../npc-overrides.js'
import { tick } from '../client/movement.js'
import { joinGround } from '../fixtures/players.js'

test('refrigerator contact opens a synchronized leaf and independent lamp, no repeated wire state',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,cities:0,apartments2:1,pubs:1,population:0})
  const {world}=island,site=world.apartments2[0]
  const object=siteInteractions(site).find(o=>o.model==='refrigerator'&&o.slots[0].approaches.length)
  assert.ok(object)
  const slot=object.slots[0],[x,y,z]=slot.approaches[0]
  const id=joinGround(island),actor=island.members.get(id)
  Object.assign(actor.p,{x,y,z,grounded:true,vehicleId:null})
  const scene=buildingScene(world,{value:0}),door=scene.root.children.find(m=>m.name==='refrigerator doors')
  const light=scene.root.children.find(m=>m.name==='refrigerator interior light')
  assert.ok(door&&light)
  const lamp=scene.fixtures.find(f=>f.fixtureSwitch===object.id)
  assert.ok(lamp&&lamp.range<3)
  const lights=nightLighting(scene.fixtures,{value:0},scene.occluders)
  const matrix=new T.Matrix4(),before=door.instanceMatrix.array.slice(),peer={}
  const initial=curtainPacket(island.snapshot(),peer)
  assert.deepEqual(initial.openFridges,[])
  assert.ok(!('openFridges' in curtainPacket(island.snapshot(),peer)))
  assert.ok(island.performAction(id,'open',object.id,slot.id))
  const opened=curtainPacket(island.snapshot(),peer)
  assert.deepEqual(opened.openFridges,[object.id])
  scene.syncLiving(opened.openFridges,opened.lockedEntrances);lights.syncFridges(opened.openFridges)
  assert.notDeepEqual(door.instanceMatrix.array,before)
  assert.ok(Array.from({length:light.count},(_,i)=>{light.getMatrixAt(i,matrix);return matrix.determinant()}).some(n=>n>0))
  assert.deepEqual(curtainPacket(island.snapshot(),{}).openFridges,[object.id])
  assert.ok(island.performAction(id,'close',object.id,slot.id))
  scene.syncLiving([],[]);lights.syncFridges([])
  assert.deepEqual(door.instanceMatrix.array,before)
  assert.ok(Array.from({length:light.count},(_,i)=>{light.getMatrixAt(i,matrix);return matrix.determinant()}).every(n=>n===0))
  lights.dispose()
})

test('closed staffed venues deny entry, allow exit and their own staff, and reopen',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,cities:0,pubs:1,population:0})
  const site=island.world.pubs[0],door=lowRiseDesigns.pub.model.doors[0],id=doorId(site,0)
  const yaw=site.yaw??site.turn*Math.PI/2,pose=(x,z)=>({x:site.x+x*Math.cos(yaw)+z*Math.sin(yaw),y:site.y,z:site.z-x*Math.sin(yaw)+z*Math.cos(yaw)})
  const target={id,site,door},outside={p:pose(door.x+door.width/2,door.z+3)}
  const inside={p:pose(door.x+door.width/2,door.z-3)}
  island.setWorkplaceClosed(site,true)
  assert.ok(island.lockedEntrances.has(id))
  assert.equal(island.canOpenDoor(target,outside),false)
  assert.equal(island.setDoor(target,true,outside),false)
  assert.equal(island.canOpenDoor(target,inside),true)
  assert.equal(island.canOpenDoor(target,{...outside,record:{job:{id:'pub:'+site.id+':Bartender'}}}),true)
  assert.ok(island.setDoor(target,true,inside))
  island.setWorkplaceClosed(site,false)
  assert.equal(island.canOpenDoor(target,outside),true)
  assert.equal(island.lockedEntrances.size,0)
})

test('idle gesture rates are stable; wave recipient cooldown is shared across friendly actors',()=>{
  assert.equal(gestures.watch.chance,.15);assert.equal(gestures.phone.chance,.10)
  assert.equal(gestures.stretch.chance,.05);assert.ok(gestures.phone.seconds>gestures.watch.seconds)
  assert.equal(waveCooldownMinutes,720)
  const make=(id,friendliness,x)=>({id,seed:'Meadow',record:{species:'human',friendliness},p:{x,y:0,z:0,grounded:true},nextWaveCheck:0})
  const ids=Array.from({length:100},(_,i)=>'friendly-'+i).filter(id=>npcRandom('Meadow',id,'wave-encounter:1')<.2)
  assert.ok(ids.length>1)
  const a=make(ids[0],100,-2),b=make(ids[1],100,2),c=make('receiver',0,0)
  const island={world:{},actors:()=>[a,b,c],openDoors:new Set()}
  // Use moving NPCs: wave is independent of the idle-only phone/watch rolls.
  advanceIdleGestures(island,a,700,10,false)
  assert.equal(a.p.gesture,'wave');assert.equal(c.waveReceivedUntil,1420)
  advanceIdleGestures(island,b,700,10,false)
  assert.equal(b.p.gesture,undefined)
  advanceIdleGestures(island,a,701,14,false)
  assert.equal(a.p.gesture,undefined)
  const actor=make('seated',0,20)
  actor.p.seated={yaw:0,height:.5};actor.gestureOffset=0
  const counts={watch:0,phone:0,stretch:0}
  for(let hour=0;hour<1000;hour++) {
    for(let j=0;j<3;j++) {
      advanceIdleGestures(island,actor,hour*60,hour*60+j*10,true)
      if(actor.p.gesture) counts[actor.p.gesture]++
    }
  }
  assert.ok(counts.watch>100&&counts.watch<200,JSON.stringify(counts))
  assert.ok(counts.phone>60&&counts.phone<140,JSON.stringify(counts))
  assert.equal(counts.stretch,0)
})

test('every shared rig poses and clears phone, watch, stretch, wave and work gestures',()=>{
  for(const name of Object.values(avatarModels).flat()) {
    const model=createNpcModel(name);batchNpcBody(model)
    const pose={x:0,y:0,z:0,yaw:0,grounded:true,phase:0,forward:0}
    for(const gesture of ['watch','phone','stretch','wave']) {
      for(const seated of [undefined,{height:.5,yaw:0}]) {
        model.pose({...pose,gesture,seated},false,()=>0,1)
        assert.ok(model.joints.every(j=>j.quaternion.toArray().every(Number.isFinite)))
        if(gesture==='phone')assert.ok(model.root.getObjectByName('Phone').visible)
      }
    }
    for(const workPose of ['wipe','stock','inspectShelf','computer','straighten']) model.pose({...pose,workPose},false,()=>0,2)
    model.pose(pose,false,()=>0,3)
    assert.equal(model.root.getObjectByName('Phone').visible,false)
  }
})

test('household refrigerator, window and sweep are finite worker-routed tasks',async t=>{
  assert.ok(homeTasks.refrigerator.max<homeTasks.window.min&&homeTasks.window.max<homeTasks.sweep.min)
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,apartments2:1,population:2})
  const [actor]=island.npcActors.values()
  let now=secondsAtMinute(1250)
  island.worldTime=()=>now
  actor.record.schedule={wake:360,bed:1410,walk:{depart:650,end:700}}
  actor.record.preferences.stayHome=0
  actor.inspectionNext=99999
  for(const task of ['refrigerator','window','sweep']) {
    actor.homeTaskNext=scheduleClock(now).absolute
    actor.needs.hunger=40
    const wanted=Object.keys(homeTasks).indexOf(task)
    while(Math.floor(npcRandom(actor.seed,actor.id,'home-task:'+actor.homeTaskCount)*3)!==wanted)actor.homeTaskCount++
    const chosen=chooseScheduledActivity(actor,now)
    assert.equal(chosen?.option.activity,'homeTask');assert.equal(chosen.bindings.task,task)
    actor.cooldown=0
    advanceNpc(island,actor)
    await island.pathfinding.idle()
    let observed=false,ticks=0
    while(actor.activity&&ticks++<Math.ceil(140/tick)) {
      now+=tick;advanceNpc(island,actor)
      if(task==='refrigerator'&&island.openFridges.size)observed=true
      if(task==='window'&&actor.state==='Looking out window')observed=true
      if(task==='sweep'&&actor.p.workPose==='sweep')observed=true
    }
    assert.ok(observed,task+' never executed')
    assert.equal(actor.activity,null,task)
    assert.ok(overrideReady(actor),task+' returned home')
    assert.equal(island.openFridges.size,0)
    assert.equal(island.overrideReservations.size,0)
    assert.equal(actor.p.workPose,undefined)
  }
})
