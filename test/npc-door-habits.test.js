import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { npcRandom } from '../npc-personality.js'
import { shouldCloseUsedDoor,completeDoorPass } from '../npc-door-habits.js'
import { npcActions } from '../npc-actions.js'
import { runInspection } from '../npc-inspection.js'
import { inspectionPlanner } from '../inspection-routes.js'
import { residentHomes } from '../resident-homes.js'
import { homeExit } from '../navigation.js'
import { nearbyDoor,siteInteractions } from '../client/buildings.js'

const habitActor=(laziness)=>({id:'resident',seed:'Meadow',record:{species:'human',traits:{laziness}}})
function rollFor(actor,predicate) {
  let count=0
  while(!predicate(npcRandom(actor.seed,actor.id,'door-habit:'+count)))count++
  actor.doorHabitCount=count
  return count
}

test('laziness threshold is strict, draws once per eligible event and uses independent seeded 10%/50% probabilities',()=>{
  for(const laziness of [0,49,50,90,91,100]) {
    const a=habitActor(laziness)
    let leaves=0,tidies=0
    for(let i=0;i<10000;i++) {
      if(!shouldCloseUsedDoor(a,true))leaves++
      if(shouldCloseUsedDoor(a,false))tidies++
    }
    if(laziness>90)assert.ok(leaves>900&&leaves<1100,leaves)
    else assert.equal(leaves,0)
    if(laziness<50)assert.ok(tidies>4800&&tidies<5200,tidies)
    else assert.equal(tidies,0)
    assert.equal(a.doorHabitCount??0,(laziness<50||laziness>90)?10000:0)
  }
  const legacy={record:{species:'human'}}
  assert.equal(shouldCloseUsedDoor(legacy,true),true)
  assert.equal(shouldCloseUsedDoor(legacy,false),false)
  assert.equal(shouldCloseUsedDoor({},true),true)
  assert.equal(shouldCloseUsedDoor({},false),false)
})

test('real door passage can leave a house door open and another passage can close it in either direction',t=>{
  const island=new Island(()=>0);t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:0,houses:1,bungalows:0,population:1})
  const resident=residentHomes(island.world)[0],actor=island.npcActors.get(resident.record.id)
  const exit=homeExit(resident),i=exit.findIndex(p=>p.door),route=exit.slice(i-1,i+1)
  const door=route[1].door
  const run=(direction,laziness,predicate)=>{
    const origin=route[direction===1?0:1],memory={}
    Object.assign(actor.p,origin,{grounded:true,lying:null,seated:null,vehicleId:null,supportY:origin.y})
    actor.record.traits.laziness=laziness
    const count=rollFor(actor,predicate)
    let result='running'
    for(let tick=0;tick<700&&result==='running';tick++)result=npcActions.walkRoute.run({island,actor,step:{route:'trip',direction},bindings:{trip:route},memory})
    assert.equal(result,'done',actor.state)
    assert.equal(actor.doorHabitCount,count+1,'one completed crossing, not one roll per tick')
  }
  run(1,100,r=>r<.1)
  assert.ok(island.openDoors.has(door))
  run(-1,49,r=>r>=.5)
  assert.ok(island.openDoors.has(door))
  run(1,49,r=>r<.5)
  assert.ok(!island.openDoors.has(door))
  run(-1,91,r=>r>=.1)
  assert.ok(!island.openDoors.has(door))
  // Secured door closures still use the existing policy.
  const target=nearbyDoor(island.world,actor.p,door)
  island.openDoors.add(door);island.lockedEntrances.add(door)
  const count=rollFor(actor,r=>r<.1)
  completeDoorPass(island,actor,target,true)
  assert.ok(!island.openDoors.has(door))
  assert.equal(actor.doorHabitCount,count)
})

test('ordinary inspection planner supplies the real door ID and fridge object; actual inspections and fridge use roll once and release reservations',t=>{
  const island=new Island(()=>0);t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:0,bungalows:0,apartments2:1,population:1})
  const resident=residentHomes(island.world)[0],actor=island.npcActors.get(resident.record.id)
  const plan=inspectionPlanner(island.world,[resident])
  const tour=plan({residentId:actor.id,start:resident.foot,speed:1.8,seconds:120})
  assert.ok(tour.stops.some(s=>s.door!==undefined))
  assert.ok(tour.stops.some(s=>s.refrigerator))
  const fridge=siteInteractions(resident.site).find(o=>o.model==='refrigerator'&&o.residenceId===actor.record.home.id)
  const slot=fridge.slots[0],approach=slot.approaches[0],p={x:approach[0],y:approach[1],z:approach[2]}
  Object.assign(actor.p,p,{grounded:true,lying:null,seated:null,vehicleId:null,supportY:p.y})
  let now=0;island.worldTime=()=>now
  const stop={route:[p],back:[p],seconds:5,anchor:slot.anchor,label:'refrigerator',target:fridge.id,slot:slot.id,refrigerator:true}
  const run=(task,laziness,condition)=>{
    actor.record.traits.laziness=laziness
    const count=rollFor(actor,condition)
    const memory={phase:'walk',stops:[{...stop,...(task?{task:'refrigerator'}:{})}],index:0,walk:{}}
    const bindings={deadline:now+100,minutes:2,...(task?{task:'refrigerator'}:{})}
    const ctx={island,actor,bindings,memory}
    assert.equal(runInspection(ctx,npcActions),'running')
    now+=12
    let result
    for(let i=0;i<400;i++)if((result=runInspection(ctx,npcActions))!=='running')break
    assert.equal(result,'done')
    assert.equal(actor.doorHabitCount,count+1)
    assert.equal(island.overrideReservations.size,0)
  }
  run(true,100,r=>r<.1)
  assert.ok(island.openFridges.has(fridge.id))
  run(false,49,r=>r>=.5)
  assert.ok(island.openFridges.has(fridge.id))
  run(false,49,r=>r<.5)
  assert.ok(!island.openFridges.has(fridge.id))
  island.setFridge(fridge.id,true)
  run(true,49,r=>r<.5)
  assert.ok(!island.openFridges.has(fridge.id))
  // Inspect a real reachable structural door without traversing it.
  const doorStop=tour.stops.find(s=>s.door!==undefined)
  const at=doorStop.route.at(-1)
  Object.assign(actor.p,{x:at.x,y:at.y,z:at.z,supportY:at.y})
  island.openDoors.add(doorStop.door)
  const count=rollFor(actor,r=>r<.5)
  const memory={phase:'walk',stops:[{...doorStop,route:[at],back:[at]}],index:0,walk:{}}
  runInspection({island,actor,bindings:{deadline:now+100},memory},npcActions)
  assert.equal(actor.doorHabitCount,count+1)
  assert.ok(!island.openDoors.has(doorStop.door))
})
