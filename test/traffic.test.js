import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTrafficNetwork,trafficPreview,pavedCarPose } from '../traffic-network.js'
import { Traffic,trafficHz,carContains,carsOverlap } from '../traffic.js'
import { steeringState } from '../traffic-steering.js'
import { NearbyResidents } from '../npc-nearby.js'
import { car,carFleet } from '../client/assets/vehicles/car.js'
import { trafficDebug,trafficLocator } from '../client/assets/traffic-debug.js'
import { compileCity,emptyBlueprint } from '../client/city-blueprint.js'
import { Island } from '../session.js'
import { Vector3 } from 'three'
import { packTraffic,unpackTraffic } from '../client/traffic-wire.js'
import { settings,controls,maxTrafficCars } from '../client/settings.js'
import { generateDefaults } from '../client/generation.js'
import { trafficCruiseSpeed,gyroHorizontalSpeed } from '../client/traffic-speed.js'

const road=(x,z,length,angle,startMiter=0,endMiter=0)=>({x,z,length,angle,startMiter,endMiter})
const square=[road(20,0,40,0,1,-1),road(40,20,40,Math.PI/2,1,-1),road(20,40,40,Math.PI,1,-1),road(0,20,40,-Math.PI/2,1,-1)]
const site=roads=>({roads,y:18})
const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])

test('right-hand lanes follow connected roads and valid turns without modifying inputs',()=>{
  const villages=[site(square)],before=structuredClone(villages),graph=buildTrafficNetwork(villages)
  assert.deepEqual(villages,before)
  assert.deepEqual(graph,buildTrafficNetwork(villages))
  assert.equal(graph.lanes.length,8)
  assert.equal(graph.usable,8)
  assert.ok(graph.lanes[0].points.every(p=>Math.abs(p[1]-1.5)<1e-6))
  assert.ok(graph.lanes[1].points.every(p=>Math.abs(p[1]+1.5)<1e-6))
  for(const lane of graph.lanes)for(const turn of lane.turns){
    const next=graph.lanes[turn.to]
    assert.equal(lane.to,next.from)
    assert.deepEqual(turn.points[0],lane.points.at(-1))
    assert.deepEqual(turn.points.at(-1),next.points[0])
    assert.ok(turn.length>0)
  }
})

test('terminal roads can turn around only if paved clearance permits; empty maps are supported',()=>{
  const graph=buildTrafficNetwork([site([road(20,0,40,0)])])
  assert.equal(graph.usable,2)
  assert.deepEqual(graph.lanes.map(l=>l.turns.map(t=>t.to)),[[1],[0]])
  assert.equal(buildTrafficNetwork([]).start,null)
  assert.equal(buildTrafficNetwork([site([road(1,0,2,0)])]).start,null)
})

test('one car drives continuously with fixed 20 Hz ticks, pauses on empty island and never teleports',()=>{
  const graph=buildTrafficNetwork([site(square)]),traffic=new Traffic(graph)
  let previous={...traffic.car}
  for(let i=0;i<120*180;i++){
    traffic.advance(members)
    const {x,z,speed}=traffic.car
    assert.ok(Math.hypot(x-previous.x,z-previous.z)<=7/trafficHz+.001)
    assert.ok(speed>=0&&speed<=7+.001)
    previous={...traffic.car}
  }
  assert.equal(traffic.stats().steps,180*trafficHz)
  assert.ok(traffic.stats().travelled>500)
  assert.ok(traffic.stats().turns>8)
  assert.ok(traffic.stats().visited>=4)
  const copy={...traffic.car}
  for(let i=0;i<120;i++)traffic.advance(new Map())
  assert.deepEqual(traffic.car,copy)
})

test('car and bus cruise scale preserves level 5 and reaches horizontal flight speed at 20',()=>{
  for(const [type,cruise] of [['car',7],['bus',5.5]]){
    assert.equal(trafficCruiseSpeed(type,1),cruise/5)
    assert.equal(trafficCruiseSpeed(type,5),cruise)
    assert.equal(trafficCruiseSpeed(type,20),gyroHorizontalSpeed)
    for(let level=2;level<=20;level++)assert.ok(trafficCruiseSpeed(type,level)>trafficCruiseSpeed(type,level-1))
  }
  const villages=[site([road(0,0,1800,0)])],traffic=new Traffic(buildTrafficNetwork(villages)),nearby=new NearbyResidents()
  assert.equal(traffic.setSpeedLevel('car',20),true)
  for(let i=0;i<trafficHz*17;i++)traffic.step(members,nearby)
  assert.equal(traffic.car.speed,32)
  // With ample braking distance, still yield to a pedestrian at level 20.
  const target=traffic.ahead(140)
  const actor={record:{species:'human'},p:{...target,grounded:true}}
  nearby.refresh([actor])
  for(let i=0;i<trafficHz*15;i++){
    traffic.step(members,nearby)
    assert.equal(carContains(traffic.car,actor.p),false)
  }
  assert.ok(traffic.car.speed<.05)
  nearby.refresh([])
  traffic.setSpeedLevel('car',1)
  for(let i=0;i<trafficHz*3;i++)traffic.step(members,nearby)
  assert.ok(Math.abs(traffic.car.speed-1.4)<1e-8)
  assert.equal(traffic.busCruise,5.5)
})

test('car stops for a crossing sim and resumes normally when clear, without a recovery teleport',()=>{
  const graph=buildTrafficNetwork([site([road(50,0,100,0)])]),traffic=new Traffic(graph)
  const nearby=new NearbyResidents()
  for(let i=0;i<50;i++)traffic.step(members,nearby)
  const target=traffic.ahead(6)
  const actor={record:{species:'human'},p:{...target,grounded:true}}
  nearby.refresh([actor])
  for(let i=0;i<200;i++)traffic.step(members,nearby)
  assert.ok(traffic.car.speed<.05)
  assert.ok(traffic.stats().yieldSeconds>0)
  assert.equal(carContains(traffic.car,actor.p),false)
  const before=traffic.travelled
  nearby.refresh([])
  for(let i=0;i<100;i++)traffic.step(members,nearby)
  assert.ok(traffic.travelled-before>10)
})

test('a pedestrian beside the car does not pin it to a halt while it can move safely away',()=>{
  const traffic=new Traffic(buildTrafficNetwork([site([road(50,0,100,0)])]))
  const car=traffic.car,nearby=new NearbyResidents()
  const actor={record:{species:'human'},p:{x:car.x,y:car.y,z:car.z+1.135,grounded:true}}
  nearby.refresh([actor])
  for(let i=0;i<100;i++){
    traffic.step(members,nearby)
    assert.equal(carContains(car,actor.p),false)
  }
  assert.ok(traffic.travelled>5)
})

test('browser car pose and optional lane overlay create finite geometry and interpolate',()=>{
  const graph=buildTrafficNetwork([site(square)]),traffic=new Traffic(graph)
  const model=car(),debug=trafficDebug(trafficPreview(graph))
  model.update(traffic.car,traffic.car,.01)
  for(let i=0;i<30;i++)traffic.step(members)
  model.update(traffic.car,traffic.car,.025)
  assert.ok(Number.isFinite(model.root.position.x)&&Number.isFinite(model.root.rotation.y))
  assert.ok(Math.hypot(model.root.position.x-traffic.car.x,model.root.position.z-traffic.car.z)>0)
  model.update(traffic.car,traffic.car,.025)
  assert.equal(model.root.position.x,traffic.car.x)
  debug.update(traffic.car);assert.equal(debug.root.children.length,3)
})

test('manual curves and round turnarounds retain two directions on their short chords',()=>{
  const p=(x,z)=>({x,z}),blueprint=emptyBlueprint()
  blueprint.roads=[
    {id:'main',kind:'straight',points:[p(-110,0),p(110,0)]},
    {id:'cross',kind:'straight',points:[p(0,-100),p(0,100)]},
    {id:'bend',kind:'curve',points:[p(110,0),p(130,0),p(130,35)]},
    {id:'end',kind:'turnaround',points:[p(0,100),p(0,126)]}
  ]
  const scene=compileCity(blueprint,{x:0,z:0,hx:200,hz:200})
  const graph=buildTrafficNetwork([{...scene,y:18}])
  assert.equal(graph.lanes.length,2*scene.roads.length)
  // The short bare end of the curve cannot U-turn within its asphalt.
  // The rest of the network, including the actual bulb, remains usable.
  assert.ok(graph.usable>=graph.lanes.length*.8)
  const bulb=compileCity({...emptyBlueprint(),roads:[blueprint.roads[3]]},{x:0,z:0,hx:200,hz:200})
  const bulbGraph=buildTrafficNetwork([{...bulb,y:18}])
  assert.equal(bulbGraph.usable,2*bulb.roads.length)
  const traffic=new Traffic(graph)
  for(let i=0;i<trafficHz*600;i++)traffic.step(members)
  assert.ok(traffic.travelled>2000)
  assert.ok(traffic.visits.size>10)
})

test('real procedural generation supplies a driveable network, independent of parked-car count',()=>{
  const island=new Island()
  island.build('Meadow',{cities:1,citySize:5,population:0,spacing:4,cars:0})
  const fleet=island.fleet
  assert.ok(fleet.traffic.graph.usable>0)
  assert.equal(JSON.parse(island.json).trafficNetwork,undefined)
  const preview=JSON.parse(fleet.traffic.debugJSON())
  assert.ok(preview.lanes.length>0&&preview.turns.length>0)
  assert.equal(fleet.vehicles[0].type,'gyro')
  const v=fleet.vehicles[1]
  assert.equal(v.type,'car')
  assert.equal(fleet.nearby({...v,grounded:true}),undefined)
  assert.equal(fleet.overlaps(v.x,v.y,v.z),true)
  assert.ok(!fleet.boardPassenger('npc',{p:{...v}},v))
  fleet.advance(new Map())
  assert.equal(v.pilot,null)
  const id=island.join(),start={...v}
  for(let i=0;i<120;i++)island.advance()
  assert.ok(Math.hypot(v.x-start.x,v.z-start.z)>.5)
  assert.equal(island.snapshot().vehicles[1],v)
  island.leave(id)
  island.build('Meadow',{cities:0,population:0,spacing:4})
  assert.equal(island.fleet.vehicles.length,1)
  island.pathfinding?.stop()
})

test('50 cars follow queues and yield at intersections for ten simulated minutes',()=>{
  const p=(x,z)=>({x,z}),blueprint=emptyBlueprint()
  for(let i=-120;i<=120;i+=60){
    blueprint.roads.push({id:'h'+i,kind:'straight',points:[p(-120,i),p(120,i)]},
      {id:'v'+i,kind:'straight',points:[p(i,-120),p(i,120)]})
  }
  const scene=compileCity(blueprint,{x:0,z:0,hx:200,hz:200})
  const traffic=new Traffic(buildTrafficNetwork([{...scene,y:18}]),50)
  assert.equal(traffic.cars.length,50)
  let previous=traffic.cars.map(c=>({...c}))
  for(let tick=0;tick<trafficHz*600;tick++){
    traffic.step(members)
    for(let i=0;i<50;i++){
      const c=traffic.cars[i]
      assert.ok(Math.hypot(c.x-previous[i].x,c.z-previous[i].z)<=7/trafficHz+.001)
      for(let j=i+1;j<50;j++)assert.ok(!carsOverlap(c,traffic.cars[j],0),'Cars must not overlap')
      Object.assign(previous[i],c)
    }
  }
  const stats=traffic.stats()
  assert.ok(stats.crossings>1000)
  assert.ok(stats.moving>30)
  assert.ok(stats.longestWait<60)
  assert.ok(stats.grants>=stats.crossings)
  assert.equal(stats.moving+stats.stopped,50)
  assert.equal(traffic.overlaps(traffic.car.x,traffic.car.y,traffic.car.z),true)
})

test('road capacity limits spawn and zero cars is supported',()=>{
  const graph=buildTrafficNetwork([site([road(20,0,40,0)])])
  assert.equal(new Traffic(graph,0).cars.length,0)
  const fleet=new Traffic(graph,50)
  assert.ok(fleet.cars.length>0&&fleet.cars.length<50)
  for(let i=0;i<fleet.cars.length;i++)for(let j=i+1;j<fleet.cars.length;j++)
    assert.ok(!carsOverlap(fleet.cars[i],fleet.cars[j],0))
})

test('fleet uses five shared meshes and one instanced beacon draw with independent brake colours',()=>{
  const t=new Traffic(buildTrafficNetwork([site(square)]),50)
  const model=carFleet(),debug=trafficDebug(trafficPreview(t.graph))
  model.update(t.cars,.05)
  assert.deepEqual(model.root.children.map(m=>m.count),[t.cars.length,t.cars.length,4*t.cars.length,2*t.cars.length,2*t.cars.length])
  assert.ok(model.root.children.every(m=>m.isInstancedMesh))
  const [a,b]=t.cars
  a.braking=true;b.braking=false;model.update(t.cars,.05)
  const tail=model.root.children[4]
  assert.notDeepEqual(tail.instanceColor.array.slice(0,3),tail.instanceColor.array.slice(6,9))
  debug.update(t.cars)
  assert.equal(debug.root.children[2].count,t.cars.length)
  model.update([],.05);assert.ok(!model.root.visible)
})

test('traffic wire poses are compact, accurate and leave authoritative vehicles unchanged',()=>{
  const traffic=new Traffic(buildTrafficNetwork([site(square)]),50)
  const gyro={id:1,type:'gyro',pilot:'player'}
  for(let i=0;i<20;i++)traffic.step(members)
  const state={vehicles:[gyro,...traffic.cars]},before=structuredClone(state),packed=packTraffic(state)
  const decoded=unpackTraffic(JSON.parse(JSON.stringify(packed)))
  assert.deepEqual(state,before)
  assert.deepEqual(decoded.vehicles[0],gyro)
  for(let i=1;i<state.vehicles.length;i++){
    const a=state.vehicles[i],b=decoded.vehicles[i]
    assert.equal(a.id,b.id);assert.equal(a.braking,b.braking)
    assert.ok(Math.abs(a.x-b.x)<=.005001&&Math.abs(a.z-b.z)<=.005001)
    assert.ok(Math.abs(a.yaw-b.yaw)<=.000501)
  }
  assert.ok(JSON.stringify(packed).length<JSON.stringify(state).length*.5)
})

test('1000-car request reaches simulation, compact wire, all five render batches and debug beacons',()=>{
  assert.equal(maxTrafficCars,1000)
  assert.equal(controls.trafficCars[2],1000)
  assert.equal(settings({trafficCars:'1000'}).trafficCars,1000)
  assert.equal(settings({trafficCars:0}).trafficCars,0)
  assert.equal(settings().trafficCars,1)
  assert.equal(generateDefaults.trafficCars,139)
  assert.throws(()=>settings({trafficCars:1001}),RangeError)
  // Dense, connected synthetic grid with adequate safe space for the cap.
  const roads=[]
  for(let i=0;i<10;i++)for(let j=0;j<10;j++){
    if(i<9)roads.push(road((i+.5)*90,j*90,90,0))
    if(j<9)roads.push(road(i*90,(j+.5)*90,90,Math.PI/2))
  }
  const villages=[site(roads)],graph=buildTrafficNetwork(villages)
  const traffic=new Traffic(graph,settings({trafficCars:1000}).trafficCars,villages)
  assert.equal(traffic.cars.length,1000)
  for(let tick=0;tick<trafficHz;tick++)traffic.step(members)
  const stats=traffic.stats()
  assert.equal(stats.requested,1000)
  assert.equal(stats.spawned,1000)
  assert.equal(stats.steps,trafficHz)
  assert.ok(stats.travelled>0)
  for(let i=0;i<traffic.cars.length;i++)for(let j=i+1;j<traffic.cars.length;j++)
    assert.ok(!carsOverlap(traffic.cars[i],traffic.cars[j],0))
  const wire=unpackTraffic(JSON.parse(JSON.stringify(packTraffic({vehicles:traffic.cars}))))
  assert.equal(wire.vehicles.length,1000)
  assert.equal(wire.vehicles.at(-1).id,1001)
  const fleet=carFleet(),debug=trafficDebug(trafficPreview(graph))
  fleet.update(wire.vehicles,.05)
  assert.deepEqual(fleet.root.children.map(mesh=>mesh.count),[1000,1000,4000,2000,2000])
  assert.equal(fleet.pose(1001).x,wire.vehicles.at(-1).x)
  debug.update(wire.vehicles)
  assert.equal(debug.root.children[2].count,1000)
  const small=new Traffic(buildTrafficNetwork([site(square)]),1000)
  assert.ok(small.cars.length<1000,'do not overfill a short road network')
})

test('50 cars keep progressing in a wonky procedural city with short road chords',()=>{
  const island=new Island()
  try {
    island.build('Meadow',{cities:1,citySize:10,population:0,spacing:4,cars:0,trafficCars:50,
      smallHouses:200,hills:15,mountains:35,roughness:10,island:435,density:53,
      layoutRandomness:71,cityShape:65,culDeSacs:7,lakes:1})
    const traffic=island.fleet.traffic
    assert.equal(traffic.cars.length,50)
    for(let i=0;i<trafficHz*600;i++){
      traffic.step(members)
      for(let j=0;j<50;j++)for(let k=j+1;k<50;k++)
        assert.ok(!carsOverlap(traffic.cars[j],traffic.cars[k],0),'Cars must not overlap on curved roads')
    }
    const stats=traffic.stats()
    assert.ok(stats.crossings>1000)
    assert.ok(stats.moving>=40)
  } finally {island.pathfinding?.stop()}
})

test('inspector identifies the actual resident and traces an observed mutual wait without recovery',()=>{
  const traffic=new Traffic(buildTrafficNetwork([site([road(50,0,100,0)])]))
  const nearby=new NearbyResidents()
  for(let i=0;i<50;i++)traffic.step(members,nearby)
  const actor={id:42,record:{species:'human',name:'Test Walker'},p:{...traffic.ahead(6),grounded:true},state:'Waiting for car',
    vehicleAvoidance:{waiting:true,car:traffic.car}}
  nearby.refresh([actor])
  for(let i=0;i<200;i++)traffic.step(members,nearby,undefined,undefined,true)
  const {longest,selected}=traffic.inspector(traffic.car.id)
  assert.equal(longest.length,1)
  assert.deepEqual(longest[0],selected)
  assert.equal(selected.nodes[0].reason,'pedestrian')
  assert.equal(selected.nodes[0].blocker.id,42)
  assert.equal(selected.nodes[0].blocker.name,'Test Walker')
  assert.equal(selected.nodes[0].blocker.waitingForCar,traffic.car.id)
  assert.equal(selected.cycle,true)
  assert.ok(selected.nodes[0].wait>5)
  nearby.refresh([])
  for(let i=0;i<100;i++)traffic.step(members,nearby,undefined,undefined,true)
  assert.equal(traffic.inspector(traffic.car.id).selected.nodes[0].blocker,null)
  assert.equal(traffic.inspector(traffic.car.id).selected.nodes[0].reason,null)
  traffic.step(members,nearby)
  assert.equal(traffic.inspector(traffic.car.id),null)
  assert.equal(traffic.drivers[0].personBlocker,null)
})

test('diagnostic fleet steps preserve decisions, poses, queues, counters and locks',()=>{
  const graph=buildTrafficNetwork([site(square)])
  const a=new Traffic(graph,50),b=new Traffic(graph,50)
  const grid=new NearbyResidents()
  grid.refresh([{id:10,record:{species:'human',name:'Walker'},p:{...a.ahead(10),grounded:true}}])
  for(let i=0;i<1800;i++){
    a.step(members,grid)
    b.step(members,grid,undefined,undefined,true)
    assert.deepEqual(a.cars,b.cars)
  }
  assert.deepEqual(a.stats(),b.stats())
  assert.deepEqual([...a.locks].map(([node,l])=>[node,l.d.id,l.clearAt]),[...b.locks].map(([node,l])=>[node,l.d.id,l.clearAt]))
  const sample=b.inspector(b.car.id)
  assert.ok(sample.longest.length<=5)
  assert.ok(sample.longest.every((c,i)=>i===0||c.nodes[0].wait<=sample.longest[i-1].nodes[0].wait))
  assert.equal(sample.selected.nodes[0].id,b.car.id)
  assert.ok(sample.longest.some(c=>c.nodes.length>1),'queues should reveal an upstream dependency')
  assert.ok(sample.longest.some(c=>c.nodes.some(n=>n.reason==='pedestrian'&&n.blocker?.name==='Walker')))
  assert.doesNotThrow(()=>JSON.stringify(sample))
})


test('car locator follows the rendered car pose and survives the map camera independently of lane debug',()=>{
  const traffic=new Traffic(buildTrafficNetwork([site(square)]),50)
  const fleet=carFleet(),locator=trafficLocator(),observer=new Vector3(0,130,0)
  fleet.update(traffic.cars,.05)
  const id=traffic.car.id
  locator.update(fleet.pose(id),false,observer)
  assert.equal(locator.root.visible,true)
  assert.equal(locator.root.position.x,traffic.car.x)
  assert.equal(locator.root.children[0].visible,true)
  locator.update(fleet.pose(id),true,observer)
  assert.equal(locator.root.children[0].visible,false)
  assert.equal(locator.root.children[1].visible,true)
  locator.update(null,true,observer)
  assert.equal(locator.root.visible,false)
  locator.dispose()
})

test('a car gently steers past an offset opposing car, then rejoins its own route',()=>{
  const graph=buildTrafficNetwork([site([road(50,0,100,0)])])
  const traffic=new Traffic(graph),original=traffic.car
  // A stopped car angled on an opposing approach, close enough to clip
  // the ordinary lane centre but with usable pavement to its right.
  const blocker={...original,id:99,x:original.x+7,z:-.2,yaw:original.yaw+Math.PI}
  traffic.grid.set(blocker)
  const start=original.x
  let previous={...original},maxOffset=0,observed=false
  for(let i=0;i<180;i++){
    traffic.step(members,undefined,undefined,undefined,true)
    const d=traffic.drivers[0],node=traffic.inspector(original.id).selected.nodes[0]
    assert.ok(!carsOverlap(original,blocker,0))
    assert.ok(pavedCarPose(graph,0,original))
    assert.ok(Math.hypot(original.x-previous.x,original.z-previous.z)<=7/trafficHz+.001)
    assert.equal(d.lane.id,0)
    if(d.steering){
      observed=true
      assert.ok(node.steering)
      maxOffset=Math.max(maxOffset,Math.abs(original.z-1.5))
    }
    previous={...original}
  }
  assert.ok(observed&&maxOffset>=.24&&maxOffset<=1.000001)
  assert.ok(original.x>start+12)
  assert.ok(Math.abs(original.z-1.5)<1e-6)
  assert.ok(traffic.stats().steeringStarts>0&&traffic.stats().steeringRejoins>0)
})

test('unchanged impossible clearance is not repeatedly searched or cleared by a watchdog',()=>{
  const graph=buildTrafficNetwork([site([road(50,0,100,0)])])
  const t=new Traffic(graph),car=t.car,blocker={...car,id:99,x:car.x+7}
  t.grid.set(blocker)
  for(let i=0;i<trafficHz*20;i++)t.step(members)
  assert.equal(car.speed,0)
  assert.equal(t.stats().steeringStarts,0)
  const before=t.stats(),position={...car}
  for(let i=0;i<trafficHz*120;i++)t.step(members)
  assert.deepEqual(car,position)
  assert.equal(t.stats().steeringAttempts,before.steeringAttempts)
  assert.ok(t.stats().maxWait>=120)
  assert.ok(!carsOverlap(car,blocker,0))
  // A changed encounter enables another decision without a cooldown
  // that tries to move the car out of a stationary jam.
  const oldCell=t.grid.set(blocker)
  blocker.z=-1.5;t.grid.set(blocker,oldCell)
  for(let i=0;i<trafficHz*4;i++)t.step(members)
  assert.ok(car.x>position.x+3)
})

test('local steering breaks a real cul-de-sac reservation cycle without bypassing lane queues',()=>{
  const p=(x,z)=>({x,z}),blueprint=emptyBlueprint()
  blueprint.roads=[
    {id:'stem',kind:'straight',points:[p(0,-130),p(0,0)]},
    {id:'end',kind:'turnaround',points:[p(0,0),p(0,26)]}
  ]
  const graph=buildTrafficNetwork([{...compileCity(blueprint,{x:0,z:0,hx:200,hz:200}),y:18}])
  const baseline=new Traffic(graph,8),traffic=new Traffic(graph,8)
  baseline.trySteering=()=>false
  let cyclesObserved=false
  for(let i=0;i<trafficHz*300;i++){
    baseline.step(members,undefined,undefined,undefined,true)
    traffic.step(members)
    if(i%trafficHz===0&&baseline.inspector().longest.some(c=>c.cycle))cyclesObserved=true
    for(let j=0;j<traffic.cars.length;j++){
      const d=traffic.drivers[j],car=d.car
      assert.ok(pavedCarPose(graph,d.lane.village,car))
      if(d.steering)assert.ok(Math.abs(steeringState(d.steering,d.travelled).offset)<=1.000001)
      // Any car actually on an external turn must still own its reservation.
      if(d.turning&&traffic.external(d.lane,d.next))assert.equal(traffic.locks.get(d.lane.to)?.d,d)
      for(let k=j+1;k<traffic.cars.length;k++)assert.ok(!carsOverlap(car,traffic.cars[k],0))
    }
  }
  assert.ok(cyclesObserved)
  assert.equal(baseline.stats().moving,0)
  assert.ok(baseline.stats().maxWait>200)
  assert.ok(traffic.stats().steeringStarts>=1&&traffic.stats().steeringRejoins>=1)
  assert.ok(traffic.stats().travelled>baseline.stats().travelled*3)
  assert.ok(traffic.stats().moving>=6)
  assert.ok(traffic.stats().grants>=traffic.stats().crossings)
})
