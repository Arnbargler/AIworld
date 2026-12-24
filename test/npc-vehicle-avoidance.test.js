import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { createNpcActor } from '../npc-controller.js'
import { createPetActor,advancePet } from '../npc-pets.js'
import { npcActions } from '../npc-actions.js'
import { buildTrafficNetwork } from '../traffic-network.js'
import { Traffic } from '../traffic.js'
import { carPoint,carLocal,carContains,carGap,vehicleContains,carSegment } from '../vehicle-footprint.js'
import { recoveryRoute } from '../navigation.js'
import { tick } from '../client/movement.js'

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
function fixture(t,angle=0){
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,hills:0,mountains:0,rocks:0,forest:0,trafficCars:0})
  t.after(()=>island.close())
  const {x,y,z}=island.world.spawn
  const graph=buildTrafficNetwork([{y,roads:[{x,z,length:40,angle,startMiter:0,endMiter:0}]}])
  const traffic=new Traffic(graph)
  island.fleet.traffic=traffic;island.fleet.vehicles.push(traffic.car)
  return {island,traffic,car:traffic.car}
}
function walker(island,start){
  const actor=createNpcActor({id:'walker',species:'human'},start,[],'Meadow')
  island.npcActors=new Map([[actor.id,actor]])
  return actor
}
function step(island,actor,trip,memory){
  const dt=island.npcStepTicks??1
  island.nearbyResidents.advance(island.npcActors,dt)
  const old={...actor.p}
  const result=npcActions.walkRoute.run({island,actor,step:{route:'trip',direction:1,label:'Walking'},
    bindings:{trip},memory})
  assert.ok(distance(old,actor.p)<=actor.walkingSpeed*tick*dt+1e-8,'never teleport')
  return result
}
test('pedestrian walks around the full length of a stopped rotated car and returns to the original waypoint',t=>{
  const {island,traffic,car}=fixture(t,.72)
  const start=carPoint(car,3.0,0),end=carPoint(car,-4,0),trip=[start,end],before=JSON.stringify(trip)
  const actor=walker(island,start),memory={}
  let result,side=0
  for(let n=0;n<2000;n++){
    result=step(island,actor,trip,memory)
    assert.ok(!carContains(car,actor.p),'pedestrian cannot enter the padded car footprint')
    assert.notEqual(actor.state,'Recovering route','local car detour must not trigger worker recovery')
    side=Math.max(side,distance(actor.p,carPoint(car,0,0))<3?Math.abs((actor.p.x-car.x)*Math.cos(car.yaw)-(actor.p.z-car.z)*Math.sin(car.yaw)):0)
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.equal(distance(actor.p,end),0)
  assert.ok(side>1.2,'uses a car-width side path')
  assert.equal(JSON.stringify(trip),before)
  assert.equal(island.routeRecoveryStats?.pending.size??0,0)
  assert.ok(traffic.pedestrianDetours>0&&traffic.pedestrianRejoins>0)
})
test('oncoming car yields and pedestrian walks past it, letting the driver resume',t=>{
  const {island,traffic,car}=fixture(t)
  const start=carPoint(car,7,0),end=carPoint(car,-8,0),trip=[start,end]
  const actor=walker(island,start),memory={}
  let result,stopped=false,resumed=false
  for(let n=0;n<2600;n++){
    result=step(island,actor,trip,memory)
    traffic.advance(members,island.nearbyResidents)
    if(traffic.drivers[0].reason==='pedestrian')stopped=true
    if(stopped&&car.speed>1)resumed=true
    assert.ok(!carContains(car,actor.p),'no car collision')
    if(result==='done'&&resumed)break
  }
  assert.ok(stopped,'car yields to pedestrian')
  assert.ok(resumed,'car drives again')
  assert.equal(result,'done')
  assert.ok(traffic.pedestrianDetours>0)
})
test('a waypoint covered by a car causes a lateral refuge, not a mutual standstill or fake arrival',t=>{
  const {island,traffic,car}=fixture(t)
  const start=carPoint(car,2.15,0),end=carPoint(car,0,0)
  const trip=[start,end],actor=walker(island,start),memory={}
  let result
  for(let n=0;n<800;n++){
    result=step(island,actor,trip,memory)
    assert.notEqual(result,'done')
    assert.ok(!carContains(car,actor.p))
    if(actor.vehicleAvoidance?.waiting)break
  }
  assert.ok(actor.vehicleAvoidance?.waiting,'wait in a verified side refuge while destination is occupied')
  assert.equal(actor.state,'Waiting for car')
  assert.ok(traffic.pedestrianRefuges>0)
  for(let n=0;n<1800;n++){
    traffic.advance(members,island.nearbyResidents)
    result=step(island,actor,trip,memory)
    assert.ok(!carContains(car,actor.p))
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.equal(distance(actor.p,end),0)
})
test('route recovery rejects the nose and rear of the actual serialized car rectangle',t=>{
  const {island,car}=fixture(t,.62)
  const front=carPoint(car,1.9,0),rear=carPoint(car,-1.9,0),side=carPoint(car,0,1.2)
  assert.equal(vehicleContains(car,front),true)
  assert.equal(vehicleContains(car,rear),true)
  assert.equal(vehicleContains(car,side),false)
  const start=carPoint(car,4,0),end=carPoint(car,-4,0)
  island.world.heights.fill(car.y);island.world.levels.fill(car.y-1)
  const result=recoveryRoute(island.world,{start,targets:[{index:1,next:end}],vehicles:[{...car}]})
  assert.ok(result?.route?.length>2)
  for(let i=1;i<result.route.length;i++)assert.equal(carSegment(car,result.route[i-1],result.route[i],.3),null)
})

function petWalker(island,species,start,end){
  const actor=createPetActor({id:'pet',name:species==='cat'?'Cat1':'Dog1',species},
    {pose:start,parkId:'origin',spot:0},'Meadow',0)
  actor.action='petWalk';actor.route=[start,end];actor.destination={parkId:'destination',spot:1}
  delete actor.p.gesture
  island.petActors=new Map([[actor.id,actor]])
  return actor
}
function petStep(island,actor,n,rate=60){
  island.npcStepTicks=120/rate
  island.nearbyResidents.advance(island.npcActors,island.npcStepTicks)
  const old={...actor.p}
  advancePet(island,actor,n/rate)
  assert.ok(distance(old,actor.p)<=actor.walkingSpeed/rate+1e-8,'pet must walk out, not teleport')
}

for(const species of ['cat','dog']){
  test(`${species} clears a stopped vehicle at the bumper and completes its original trip`,t=>{
    const {island,traffic,car}=fixture(t)
    const start=carPoint(car,species==='cat'?2.35:2.45,0),end=carPoint(car,-4,0)
    const actor=petWalker(island,species,start,end),route=actor.route,before=JSON.stringify(route)
    let yielded=false,resumed=false,detoured=false
    for(let n=0;n<60*40;n++){
      for(let i=0;i<2;i++)traffic.advance(members,island.nearbyResidents,island.petActors,undefined,true)
      if(traffic.drivers[0].reason==='pedestrian'){
        yielded=true
        const info=traffic.inspector(car.id).selected.nodes[0]
        assert.equal(info.blocker.kind,'pet')
        assert.equal(info.blocker.name,actor.record.name)
      }
      if(yielded&&car.speed>1)resumed=true
      if(actor.cycles<1)petStep(island,actor,n)
      detoured ||= actor.state==='Walking around car'
      assert.ok(!carContains(car,actor.p),'pet must stay clear of the car')
      if(actor.cycles===1&&resumed)break
    }
    assert.ok(yielded&&resumed,'car yields, then drives away naturally')
    assert.ok(detoured,'pet actually executes a bypass')
    assert.equal(actor.cycles,1)
    assert.equal(distance(actor.p,end),0)
    assert.equal(actor.at.parkId,'destination')
    assert.equal(actor.state,'Napping in park')
    assert.equal(JSON.stringify(route),before)
    assert.equal(actor.vehicleAvoidance,null)
    assert.ok(traffic.stats().petDetours>0)
    assert.ok(traffic.stats().petRejoins>0)
    assert.equal(traffic.stats().pedestrianDetours,0)
  })
}

test('cat waits at a verified side refuge for a covered waypoint rather than holding up traffic',t=>{
  const {island,traffic,car}=fixture(t,.62)
  const start=carPoint(car,2.35,0),end=carPoint(car,0,0)
  const actor=petWalker(island,'cat',start,end)
  let n=0
  for(;n<120*12&&!actor.vehicleAvoidance?.waiting;n++){
    petStep(island,actor,n,120)
    assert.equal(actor.index,0)
    assert.ok(!carContains(car,actor.p))
  }
  assert.ok(actor.vehicleAvoidance?.waiting)
  assert.equal(actor.state,'Waiting for car')
  assert.ok(traffic.stats().petRefuges>0)
  // A real side refuge does not claim the original covered waypoint.
  assert.equal(actor.cycles,0)
  const refuge={...actor.p}
  for(let end=n+120*2;n<end;n++){
    petStep(island,actor,n,120)
    assert.equal(distance(actor.p,refuge),0)
    assert.equal(actor.state,'Waiting for car')
  }
  // Start the previously stopped driver. No timer removes either actor.
  for(let end=n+120*25;n<end&&actor.cycles===0;n++){
    traffic.advance(members,island.nearbyResidents,island.petActors)
    petStep(island,actor,n,120)
    assert.ok(!carContains(car,actor.p))
  }
  assert.equal(actor.cycles,1)
  assert.equal(distance(actor.p,end),0)
  assert.ok(traffic.stats().petRejoins>0)
})


// Real T/X junction geometry: two different committed continuations from
// precisely the same stationary incoming position.
function turningFixture(t){
  const {island,traffic:old}=fixture(t)
  const {x,y,z}=island.world.spawn
  const roads=[{x:x-15,z,length:30,angle:0},{x:x+15,z,length:30,angle:0},
    {x,z:z-15,length:30,angle:Math.PI/2},{x,z:z+15,length:30,angle:Math.PI/2}]
    .map(r=>({...r,startMiter:0,endMiter:0}))
  const village={roads,y},graph=buildTrafficNetwork([village]),traffic=new Traffic(graph,1,[village])
  island.fleet.traffic=traffic
  island.fleet.vehicles=island.fleet.vehicles.filter(v=>v!==old.car)
  island.fleet.vehicles.push(traffic.car)
  const driver=traffic.drivers[0]
  driver.lane=graph.lanes[0];driver.next=driver.lane.turns.find(t=>t.to===2)
  driver.turning=false;driver.distance=driver.lane.length-.3
  driver.publish();driver.cell=traffic.grid.set(driver.car,driver.cell)
  return {island,traffic,driver,car:driver.car,turn:driver.lane.turns.find(t=>t.to===6)}
}
for(const [species,along,side,pad] of [['human',1,-2,.62],['cat',.5,-1.5,.62],['dog',2,1.5,.72]]){
  test(`${species} chooses a new refuge when a stationary driver's intended turn would sweep the old one`,t=>{
    const {island,traffic,driver,car,turn}=turningFixture(t)
    const start=carPoint(car,along,side),end=carPoint(car,0,0),trip=[start,end]
    const actor=species==='human'?walker(island,start):petWalker(island,species,start,end)
    const memory={},prefix=species==='human'?'pedestrian':'pet'
    let n=0
    const walk=()=>{
      if(species==='human')assert.notEqual(step(island,actor,trip,memory),'done')
      else {petStep(island,actor,n,120);assert.equal(actor.cycles,0)}
      n++
      assert.ok(!carContains(car,actor.p),'actual collision clearance remains enforced')
    }
    for(;n<1800&&!actor.vehicleAvoidance?.waiting;)walk()
    assert.ok(actor.vehicleAvoidance?.waiting,'first safe refuge reached')
    const first={...actor.p},old=traffic.refugeSweep(car),carBefore={...car}
    assert.ok(old.every(p=>!carContains(p,first,pad)))
    assert.equal(traffic.refugeSweep(car),old,'unchanged geometry reuses preview')
    driver.next=turn
    const newSweep=traffic.refugeSweep(car)
    assert.notEqual(newSweep,old)
    assert.deepEqual(car,carBefore,'changed intended turn, not car position')
    assert.ok(newSweep.some(p=>carGap(p,first)<.48),'old safe refuge crosses future yielding envelope')
    for(let i=0;i<1800;i++){
      walk()
      if(actor.vehicleAvoidance?.waiting&&distance(actor.p,first)>.1)break
    }
    assert.ok(actor.vehicleAvoidance?.waiting,'arrived at new refuge')
    assert.ok(distance(actor.p,first)>.1,'actually walked to another refuge')
    assert.ok(newSweep.every(p=>!carContains(p,actor.p,pad)),'new waiting pose clears committed turn')
    assert.ok(traffic.stats()[prefix+'RefugeVetoes']>0)
    assert.ok(traffic.stats()[prefix+'RefugeRelocations']>0)
    assert.equal(traffic.stats()[prefix+'RefugeFallbacks'],0)
    assert.equal(traffic.refugePreviews,2,'no new preview for unchanged geometry')
    // Isolate the local collision rule from the separately tested area
    // closure rule. The car must move itself, with the walker still visible
    // to the live yielding probes. Neither actor gets reset.
    traffic.stops.setRadius(0)
    let arrived=false
    for(let i=0;i<2400;i++){
      traffic.advance(members,island.nearbyResidents,island.petActors)
      if(!arrived){
        if(species==='human')arrived=step(island,actor,trip,memory)==='done'
        else {petStep(island,actor,n++,120);arrived=actor.cycles===1}
      }
      assert.ok(!carContains(car,actor.p))
      if(arrived&&driver.travelled>3)break
    }
    assert.ok(driver.travelled>3,'driver clears the bend without a reset')
    assert.ok(arrived,'walker resumes original route')
    assert.ok(distance(actor.p,end)<1e-5)
  })
}

function addStoppedCar(island,traffic,base,along,side=0){
  const car={...base,...carPoint(base,along,side),id:traffic.cars.length+2,speed:0}
  traffic.cars.push(car);traffic.grid.set(car);island.fleet.vehicles.push(car)
  return car
}

test('a covered intermediate waypoint can be bypassed through a stationary queue without waiting for any driver',t=>{
  const {island,traffic,car}=fixture(t)
  car.speed=0
  const cars=[car,addStoppedCar(island,traffic,car,4.8),addStoppedCar(island,traffic,car,-4.8)]
  const start=carPoint(car,0,2.3),covered=carPoint(car,0,0),end=carPoint(car,0,-2.3)
  const trip=[start,covered,end],before=JSON.stringify(trip),actor=walker(island,start),memory={}
  let result
  for(let n=0;n<2400;n++){
    result=step(island,actor,trip,memory)
    for(const c of cars)assert.ok(!carContains(c,actor.p),'keeps actual clearance')
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.ok(distance(actor.p,end)<1e-5)
  assert.equal(JSON.stringify(trip),before)
  assert.ok(traffic.pedestrianQueuePlans>0)
  assert.equal(traffic.pedestrianForwardRejoins,1)
  assert.equal(island.routeRecoveryStats?.pending.size??0,0)
})

test('a covered final waypoint does not skip an annotated door or stair edge',t=>{
  const {island,traffic,car}=fixture(t)
  const start=carPoint(car,0,2.3),covered=carPoint(car,0,0),beyond={...carPoint(car,0,-2.3),door:'protected'}
  const trip=[start,covered,beyond],actor=walker(island,start),memory={}
  for(let n=0;n<700;n++){
    assert.notEqual(step(island,actor,trip,memory),'done')
    assert.ok(!carContains(car,actor.p))
  }
  assert.equal(actor.index,0)
  assert.ok(actor.vehicleAvoidance?.waiting)
  assert.equal(traffic.pedestrianForwardRejoins,0)
})

test('a stationary primary blocker is reconsidered when a different car frees the forward anchor',t=>{
  const {island,traffic,car}=fixture(t)
  car.speed=0
  const other=addStoppedCar(island,traffic,car,0,-2.6)
  const start=carPoint(car,0,2.3),end=carPoint(car,0,-2.6)
  const trip=[start,carPoint(car,0,0),end],actor=walker(island,start),memory={}
  // Both waypoints are occupied; allow the Sim to reach its side refuge.
  for(let n=0;n<800;n++){
    assert.notEqual(step(island,actor,trip,memory),'done')
    if(actor.vehicleAvoidance?.waiting)break
  }
  assert.ok(actor.vehicleAvoidance?.waiting)
  const unchanged={x:car.x,z:car.z}
  // Move the second car out of the way without moving the primary blocker.
  const cell=traffic.grid.set(other)
  Object.assign(other,carPoint(car,8,-2.6));traffic.grid.set(other,cell)
  let result
  for(let n=0;n<2400;n++){
    result=step(island,actor,trip,memory)
    assert.ok(!carContains(car,actor.p)&&!carContains(other,actor.p))
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.deepEqual({x:car.x,z:car.z},unchanged)
  assert.ok(distance(actor.p,end)<1e-5)
  assert.equal(traffic.pedestrianForwardRejoins,1)
})

test('oblique path past a stationary rotated bumper finishes one bypass instead of wobbling at 60 or 120 Hz',t=>{
  const {island,traffic,car}=fixture(t,.72)
  // The previous single-car planner abandoned and recreated this bypass
  // every resident-grid refresh (89 plans in 1100 ticks at 60 Hz).
  car.speed=0
  for(const dt of [1,2])for(const side of [-2,2]){
    island.npcStepTicks=dt
    const start=carPoint(car,2.3,0),end=carPoint(car,-4,side),trip=[start,end],before=JSON.stringify(trip)
    const actor=walker(island,start),memory={},plans=traffic.pedestrianDetours,rejoins=traffic.pedestrianRejoins
    let result
    for(let n=0;n<1200/dt;n++){
      result=step(island,actor,trip,memory)
      assert.ok(!carContains(car,actor.p))
      if(result==='done')break
    }
    assert.equal(result,'done')
    assert.ok(distance(actor.p,end)<1e-5)
    assert.equal(JSON.stringify(trip),before)
    assert.equal(traffic.pedestrianDetours-plans,1,'commit to the clear bypass rather than restarting it')
    assert.equal(traffic.pedestrianRejoins-rejoins,1)
  }
})

test('a newly obstructed bypass chooses another heading while the original car remains stationary',t=>{
  const {island,traffic,car}=fixture(t,.72)
  island.npcStepTicks=2;car.speed=0
  const start=carPoint(car,3,0),end=carPoint(car,-4,0),trip=[start,end]
  const actor=walker(island,start),memory={}
  assert.equal(step(island,actor,trip,memory),'running')
  const plan=actor.vehicleAvoidance?.plan
  assert.ok(plan&&!plan.refuge)
  const side=Math.sign(carLocal(car,plan.points[0]).side)
  // A second vehicle enters the chosen side of the already committed
  // bypass, but leaves the other side geometrically accessible.
  const other=addStoppedCar(island,traffic,car,2.5,side*2.3)
  const original={x:car.x,z:car.z}
  let result
  for(let n=0;n<1200;n++){
    result=step(island,actor,trip,memory)
    assert.ok(!carContains(car,actor.p)&&!carContains(other,actor.p))
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.ok(distance(actor.p,end)<1e-5)
  assert.deepEqual({x:car.x,z:car.z},original)
  assert.ok(traffic.pedestrianDirectionChanges>0,'the actually obstructed leg causes a different direction')
})

for(const species of ['cat','dog']){
  test(`${species} walks around a stationary queue and rejoins beyond a covered waypoint`,t=>{
    const {island,traffic,car}=fixture(t)
    car.speed=0
    const cars=[car,addStoppedCar(island,traffic,car,5.4),addStoppedCar(island,traffic,car,-5.4)]
    const start=carPoint(car,0,2.3),end=carPoint(car,0,-2.3)
    const actor=petWalker(island,species,start,end)
    const route=actor.route=[start,carPoint(car,0,0),end],before=JSON.stringify(route)
    for(let n=0;n<60*30&&actor.cycles===0;n++){
      petStep(island,actor,n)
      for(const c of cars)assert.ok(!carContains(c,actor.p,species==='dog'?.5:.34),'pet stays outside its clearance')
      if(actor.cycles===0)assert.equal(actor.index,0,'no early waypoint arrival')
    }
    assert.equal(actor.cycles,1)
    assert.ok(distance(actor.p,end)<1e-5)
    assert.equal(actor.state,'Napping in park')
    assert.equal(JSON.stringify(route),before)
    const stats=traffic.stats()
    assert.equal(stats.petQueuePlans,1)
    assert.equal(stats.petForwardRejoins,1)
    assert.ok(stats.petQueueProbes>0&&stats.petQueueProbes<=32)
    assert.equal(stats.pedestrianQueuePlans,0)
  })

  test(`${species} reconsiders a refuge when another car moves away from the route`,t=>{
    const {island,traffic,car}=fixture(t)
    car.speed=0
    const other=addStoppedCar(island,traffic,car,0,-2.6)
    const start=carPoint(car,0,2.3),end=carPoint(car,0,-2.6)
    const actor=petWalker(island,species,start,end)
    actor.route=[start,carPoint(car,0,0),end]
    let n=0
    for(;n<60*15&&!actor.vehicleAvoidance?.waiting;n++)petStep(island,actor,n)
    assert.ok(actor.vehicleAvoidance?.waiting)
    assert.equal(actor.index,0)
    const probes=traffic.petQueueProbes
    for(let until=n+60*2;n<until;n++)petStep(island,actor,n)
    assert.equal(traffic.petQueueProbes,probes,'unchanged queue must not repeatedly search')
    const cell=traffic.grid.set(other),original={x:car.x,z:car.z}
    Object.assign(other,carPoint(car,8,-2.6));traffic.grid.set(other,cell)
    for(let until=n+60*30;n<until&&actor.cycles===0;n++){
      petStep(island,actor,n)
      assert.ok(!carContains(car,actor.p)&&!carContains(other,actor.p))
    }
    assert.equal(actor.cycles,1)
    assert.ok(distance(actor.p,end)<1e-5)
    assert.deepEqual({x:car.x,z:car.z},original)
    assert.equal(traffic.petForwardRejoins,1)
  })

  test(`${species} takes another heading if a committed detour becomes obstructed`,t=>{
    const {island,traffic,car}=fixture(t,.72)
    car.speed=0
    const start=carPoint(car,3,0),end=carPoint(car,-4,0)
    const actor=petWalker(island,species,start,end)
    petStep(island,actor,0)
    const plan=actor.vehicleAvoidance?.plan
    assert.ok(plan&&!plan.refuge)
    const side=Math.sign(carLocal(car,plan.points[0]).side)
    const other=addStoppedCar(island,traffic,car,2.5,side*2.3)
    for(let n=1;n<60*30&&actor.cycles===0;n++){
      petStep(island,actor,n)
      assert.ok(!carContains(car,actor.p)&&!carContains(other,actor.p))
    }
    assert.equal(actor.cycles,1)
    assert.ok(distance(actor.p,end)<1e-5)
    assert.ok(traffic.stats().petDirectionChanges>0)
  })
}

test('pet waits rather than skipping a protected route edge or claiming an occupied final destination',t=>{
  const {island,traffic,car}=fixture(t)
  car.speed=0
  const start=carPoint(car,0,2.3),covered=carPoint(car,0,0)
  const actor=petWalker(island,'dog',start,covered)
  actor.route=[start,covered,{...carPoint(car,0,-2.3),door:'protected'}]
  for(let n=0;n<60*12;n++){
    petStep(island,actor,n)
    assert.equal(actor.index,0)
    assert.equal(actor.cycles,0)
    assert.ok(!carContains(car,actor.p))
    if(actor.vehicleAvoidance?.waiting)break
  }
  assert.ok(actor.vehicleAvoidance?.waiting)
  assert.equal(traffic.petForwardRejoins,0)
})
