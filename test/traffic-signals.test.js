import test from 'node:test'
import assert from 'node:assert/strict'
import {generateTrafficSignals,signalJunctions} from '../client/traffic-signal-layout.js'
import {TrafficSignals,lockMembers,turnKind} from '../traffic-signals.js'
import {buildTrafficNetwork} from '../traffic-network.js'
import {Traffic,trafficHz,carsOverlap} from '../traffic.js'
import {compileCity,emptyBlueprint} from '../client/city-blueprint.js'
import {trafficSignalView} from '../client/assets/traffic-signals.js'
import {generate} from '../world.js'
import {prepareBusService} from '../client/bus-routes.js'
import {settings,roadWidth,sidewalkWidth} from '../client/settings.js'
import {roadStrip} from '../client/assets/road-surface.js'
import {nearRoadPolygon} from '../client/road-corners.js'
import {generateCrosswalks} from '../crosswalks.js'
import {Matrix4,Vector3} from 'three'
import {generateDefaults} from '../client/generation.js'

const p=(x,z)=>({x,z}),pad={x:0,z:0,hx:200,hz:200,y:18}
const road=(id,a,b)=>({id,kind:'straight',points:[p(...a),p(...b)]})
const blueprint={...emptyBlueprint(),roads:[road('a',[-80,0],[80,0]),road('b',[0,-80],[0,80])]}
const scene=compileCity(blueprint,pad),villages=[{...scene,y:18}]
const graph=buildTrafficNetwork(villages),layout=generateTrafficSignals(villages,100,'Test')
const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
const node=graph.junctionPoints[0].id

test('density, manual placement and direction grouping use actual junctions',()=>{
  assert.equal(settings().trafficLightDensity,0)
  assert.equal(generateDefaults.trafficLightDensity,50)
  for(const bad of [-1,101,1.2,true])assert.throws(()=>settings({trafficLightDensity:bad}),RangeError)
  assert.equal(generateTrafficSignals(villages,0).length,0)
  assert.equal(layout.length,1)
  assert.equal(layout[0].groups.length,2)
  assert.ok(layout[0].groups.every(g=>g.length===2&&g[0].x*g[1].x+g[0].z*g[1].z<-.99))
  const design={...blueprint,trafficSignals:[{id:'light',x:0,z:0}]}
  const manual=compileCity(design,pad)
  assert.equal(generateTrafficSignals([{...manual,y:18,manual:true}],0).length,1)
  assert.equal(generateTrafficSignals([{...scene,y:18,manual:true}],100).length,0)
  assert.throws(()=>compileCity({...blueprint,trafficSignals:[{id:'bad',x:20,z:0}]},pad),/intersection/)
  assert.throws(()=>compileCity({...design,trafficSignals:[...design.trafficSignals,{id:'duplicate',x:0,z:0}]},pad),/Only one/)
  const extra=compileCity({...blueprint,roads:[...blueprint.roads,road('c',[40,-50],[40,0])]},pad)
  assert.equal(signalJunctions(extra.roads).length,2)
  const partial=generateTrafficSignals([{...extra,y:18}],50)
  assert.equal(partial.length,1)
  assert.deepEqual(partial,generateTrafficSignals([{...extra,y:18}],50))
  const all=generateTrafficSignals([{...extra,y:18}],100)
  assert.deepEqual(all.map(n=>n.groups.flat().length).sort(),[3,4])
  const authored=compileCity({...blueprint,roads:[...blueprint.roads,road('c',[40,-50],[40,0])],
    trafficSignals:[{id:'tee',x:40,z:0}]},pad)
  assert.equal(generateTrafficSignals([{...authored,y:18,manual:true}],0)[0].groups.flat().length,3)
  const mixed=compileCity({...blueprint,roads:[...blueprint.roads,road('c',[40,-50],[40,0]),road('d',[-40,-50],[-40,0]),road('e',[0,40],[50,40])]},pad)
  const mixedHalf=generateTrafficSignals([{...mixed,y:18}],50)
  assert.equal(mixedHalf.length,2)
  assert.deepEqual(mixedHalf.map(n=>n.groups.flat().length).sort(),[3,4])
})

function assertPoleGeometry(villages,sites){
  for(const [vi,v] of villages.entries()){
    const outer=[...v.roads.map(r=>roadStrip({...r,angle:r.angle??(r.vertical?Math.PI/2:0)},roadWidth+2*sidewalkWidth)),
      ...(v.roadJoins??[]).map(j=>j.outer)]
    const paths=(v.paths??[]).map(r=>roadStrip({...r,angle:r.angle??(r.vertical?Math.PI/2:0)},r.width??1.55))
    for(const n of sites.filter(n=>n.village===vi))for(const a of n.groups.flat()){
      assert.ok(a.pole,'every approach has a visible pole')
      const {x,z,dx,dz}=a.pole,p=[x,z]
      assert.ok(!outer.some(q=>nearRoadPolygon(p,q,.19)),'base outside all roads and sidewalks')
      assert.ok(outer.some(q=>nearRoadPolygon(p,q,.61)),'base close to outer sidewalk edge')
      assert.ok(!paths.some(q=>nearRoadPolygon(p,q,.19)),'base clear of building paths')
      assert.ok((x-n.x)*a.x+(z-n.z)*a.z>0,'pole is on approaching side')
      assert.ok((x-n.x)*a.z-(z-n.z)*a.x>0,'pole is on approaching driver right')
      assert.ok(dx*a.x+dz*a.z>.5,'head faces approaching traffic')
    }
  }
}
test('signal poles sit outside the actual sidewalk and face their near-side approach, including skewed T and X corners',()=>{
  const skew=compileCity({...emptyBlueprint(),roads:[
    road('a',[-80,0],[80,0]),road('b',[-25,-60],[25,60]),road('c',[40,0],[60,-55])
  ]},pad)
  const map=[{...skew,y:18}]
  generateCrosswalks(map)
  const sites=generateTrafficSignals(map,100,'skew')
  assert.equal(sites.length,2)
  assert.deepEqual(sites.map(n=>n.groups.flat().length).sort(),[3,4])
  assert.ok(skew.roadJoins.some(j=>j.chamfer))
  assertPoleGeometry(map,sites)
  // Instance transforms follow the generated location and face the
  // actual approaching direction, not the old fixed segment offset.
  const view=trafficSignalView(sites),matrix=new Matrix4(),vector=new Vector3()
  const arms=sites.flatMap(n=>n.groups.flat())
  assert.equal(view.root.children[0].count,arms.length)
  for(const [i,a] of arms.entries()){
    view.root.children[0].getMatrixAt(i,matrix);vector.setFromMatrixPosition(matrix)
    assert.ok(Math.hypot(vector.x-a.pole.x,vector.z-a.pole.z)<1e-4)
    view.root.children[2].getMatrixAt(i*3,matrix);vector.setFromMatrixPosition(matrix)
    assert.ok(Math.hypot(vector.x-a.pole.x-a.pole.dx*.131,vector.z-a.pole.z-a.pole.dz*.131)<1e-4)
  }
})
test('wonky procedural city places all T and X poles off pavement and shares density fairly',()=>{
  const w=generate('Meadow',{spacing:4,cities:1,citySize:7,cityShape:65,layoutRandomness:71,culDeSacs:0,smallHouses:60,population:0,trafficLightDensity:100})
  const expected=w.villages.flatMap(v=>signalJunctions(v.roads))
  assert.equal(w.trafficSignals.length,expected.length)
  assert.ok(w.trafficSignals.some(n=>n.groups.flat().length===3))
  assert.ok(w.trafficSignals.some(n=>n.groups.flat().length===4))
  assertPoleGeometry(w.villages,w.trafficSignals)
  const half=generateTrafficSignals(w.villages,50,w.seed)
  assert.equal(half.length,w.villages.reduce((sum,v)=>sum+Math.round(signalJunctions(v.roads).length/2),0))
  assert.ok(half.some(n=>n.groups.flat().length===3))
  assert.ok(half.some(n=>n.groups.flat().length===4))
  assertPoleGeometry(w.villages,half)
})

test('fixed green, amber and all-red clocks advance without erasing held reservations',()=>{
  const s=new TrafficSignals(graph,layout,trafficHz),n=s.nodes.get(node),locks=new Map()
  const group=n.group
  s.advance(20*trafficHz-1,locks,false);assert.equal(n.stage,'green')
  s.advance(20*trafficHz,locks,false);assert.equal(n.stage,'amber')
  s.advance(23*trafficHz,locks,false);assert.equal(n.stage,'allred')
  locks.set(node,{})
  s.advance(24*trafficHz-1,locks,false);assert.equal(n.stage,'allred')
  s.advance(24*trafficHz,locks,false);assert.equal(n.stage,'green');assert.notEqual(n.group,group)
  assert.ok(locks.has(node))
  assert.equal(s.stats().signalOccupiedGreens,1)
  locks.clear()
  s.advance(44*trafficHz,locks,false);assert.equal(n.stage,'amber')
  s.advance(47*trafficHz,locks,false);assert.equal(n.stage,'allred')
  s.advance(48*trafficHz,locks,false);assert.equal(n.stage,'green')
  assert.equal(s.stats().signalOccupiedGreens,1)
  s.setEnabled(false,10);assert.equal(s.phases,'-')
  s.setEnabled(true,10);assert.equal(s.phases,'r')
  assert.equal(s.setGreen(4,10),false);assert.equal(s.setGreen(10,10),true)
})

function fixture(count=4){
  const t=new Traffic(graph,count,villages,{trafficSignals:layout,busService:{routes:[],requested:0,unserved:0}})
  t.stops.setRadius(0)
  const incoming=graph.lanes.filter(l=>l.to===node)
  function place(d,lane,kind,remaining){
    d.lane=lane;d.turning=false;d.next=lane.turns.find(turn=>turnKind(lane,graph.lanes[turn.to])===kind)
    assert.ok(d.next,'turn should exist')
    d.distance=lane.length-(remaining??t.byLane.get(lane.id).run.stopMargin)
    d.car.speed=0;d.publish();d.cell=t.grid.set(d.car,d.cell)
  }
  return {t,incoming,place,n:t.signals.nodes.get(node)}
}
test('opposing straight movements share a green; red straight is held, right-on-red requires a stop',()=>{
  const {t,incoming,place,n}=fixture()
  const green=incoming.filter(l=>t.signals.laneGroups.get(l.id)===n.group)
  const red=incoming.filter(l=>!green.includes(l))
  place(t.drivers[0],green[0],'straight')
  place(t.drivers[1],green[1],'straight')
  place(t.drivers[2],red[0],'straight')
  place(t.drivers[3],red[1],'right')
  const right=t.drivers[3];right.car.speed=.3
  t.junctions(t.queues())
  let active=lockMembers(t.locks.get(node))
  assert.equal(active.length,2)
  assert.ok(active.every(l=>green.includes(l.d.lane)))
  assert.equal(t.drivers[2].junctionReason,'signal')
  assert.equal(right.junctionReason,'signal')
  right.car.speed=0
  t.steps++;t.junctions(t.queues())
  active=lockMembers(t.locks.get(node))
  // Only permit the right turn if it is compatible with BOTH held paths.
  assert.equal(!!t.lockFor(node,right),active.filter(l=>l.d!==right).every(l=>t.movements.compatible(l,{d:right,run:t.position(right).run,turn:right.next})))
  // Red straight is never admitted until its phase.
  assert.equal(t.lockFor(node,t.drivers[2]),null)
})

test('a clear green grants permission before normal braking begins',()=>{
  const {t,incoming,place,n}=fixture(1)
  const lane=incoming.find(l=>t.signals.laneGroups.get(l.id)===n.group),d=t.drivers[0]
  place(d,lane,'straight',t.byLane.get(lane.id).run.stopMargin+5)
  d.car.speed=7
  t.junctions(t.queues())
  assert.ok(t.lockFor(node,d),'green request should be granted before the old 2.4 m request point')
  assert.equal(d.junctionFree,Infinity)
})
test('three consecutive green-light cars cross without unnecessary full stops',()=>{
  const {t,incoming,place,n}=fixture(3)
  const lane=incoming.find(l=>t.signals.laneGroups.get(l.id)===n.group)
  n.deadline=Infinity
  for(const [i,d] of t.drivers.entries()){
    place(d,lane,'straight',20+i*8)
    d.car.speed=7
  }
  const minimum=t.drivers.map(()=>Infinity)
  for(let i=0;i<trafficHz*15&&!t.drivers.every(d=>d.crossings);i++){
    t.step(members)
    for(const [j,d] of t.drivers.entries()){
      if(!d.crossings)minimum[j]=Math.min(minimum[j],d.car.speed)
      if(d.turning&&t.external(d.lane,d.next))assert.ok(t.lockFor(d.lane.to,d))
      for(const other of t.drivers.slice(j+1))assert.ok(!carsOverlap(d.car,other.car,0))
    }
  }
  assert.ok(t.drivers.every(d=>d.crossings),'all three should cross')
  assert.ok(minimum.every(speed=>speed>=2),'no stop at the green: '+minimum.join(', '))
  assert.ok(t.signals.concurrentGrants>=2,'followers share the moving leader path')
})
test('same-path permission is not granted behind a stopped green leader or on red',()=>{
  for(const red of [false,true]){
    const {t,incoming,place,n}=fixture(2)
    const lane=incoming.find(l=>(t.signals.laneGroups.get(l.id)!==n.group)===red)
    const [a,b]=t.drivers
    place(a,lane,'right')
    place(b,lane,'right',30)
    t.junctions(t.queues())
    assert.ok(t.lockFor(node,a))
    a.turning=true;a.distance=a.next.length/2;a.car.speed=red?2:0
    a.publish();a.cell=t.grid.set(a.car,a.cell)
    place(b,lane,'right')
    t.junctions(t.queues())
    assert.equal(t.lockFor(node,b),null,red?'red-right must still wait':'stationary leader must not grant follow-through')
  }
})

test('four compatible right turns share a junction and drain normally after lights are disabled',()=>{
  const {t,incoming,place}=fixture()
  for(const [i,d] of t.drivers.entries())place(d,incoming[i],'right')
  t.junctions(t.queues())
  assert.equal(lockMembers(t.locks.get(node)).length,4)
  assert.equal(t.stats().signalConcurrentGrants,3)
  t.setRule('trafficLightsEnabled',false)
  for(let i=0;i<400&&t.locks.has(node);i++){
    t.step(members)
    for(const d of t.drivers)for(const other of t.nearCars(d.car,6))if(other.id>d.id)assert.ok(!carsOverlap(d.car,other,0))
  }
  assert.equal(t.locks.has(node),false)
  assert.ok(t.drivers.every(d=>!d.sharedJunctions))
})
test('left turn yields to conflicting opposing green straight even if it waited longer',()=>{
  const {t,incoming,place,n}=fixture(2)
  const green=incoming.filter(l=>t.signals.laneGroups.get(l.id)===n.group)
  place(t.drivers[0],green[0],'left');place(t.drivers[1],green[1],'straight')
  t.drivers[0].waitSince=0;t.drivers[1].waitSince=1;t.steps=2
  t.junctions(t.queues())
  assert.equal(t.locks.get(node).d,t.drivers[1])
  assert.equal(t.lockFor(node,t.drivers[0]),null)
})
test('amber stops a safe-to-brake approach but preserves a committed vehicle',()=>{
  const {t,incoming,place,n}=fixture(2)
  const green=incoming.filter(l=>t.signals.laneGroups.get(l.id)===n.group)
  const [a,b]=t.drivers
  place(a,green[0],'straight');place(b,green[1],'straight',1)
  t.junctions(t.queues())
  assert.equal(lockMembers(t.locks.get(node)).length,2)
  n.stage='amber';n.deadline=Infinity
  t.junctions(t.queues())
  assert.equal(t.lockFor(node,a),null)
  assert.ok(t.lockFor(node,b))
  assert.equal(a.junctionReason,'signal')
  assert.equal(a.sharedJunctions,0);assert.equal(b.sharedJunctions,0)
})
test('next green admits compatible traffic while preserving an occupied crossing and blocking conflicting traffic',()=>{
  for(const kind of ['right','straight']){
    const {t,incoming,place,n}=fixture(2)
    const oldLane=incoming.find(l=>t.signals.laneGroups.get(l.id)===n.group)
    const nextLane=incoming.find(l=>t.signals.laneGroups.get(l.id)!==n.group)
    const [a,b]=t.drivers
    place(a,oldLane,kind);place(b,nextLane,kind,30)
    t.junctions(t.queues())
    const held=t.lockFor(node,a)
    assert.ok(held)
    a.turning=true;a.distance=a.next.length/2;a.publish();a.cell=t.grid.set(a.car,a.cell)
    place(b,nextLane,kind)
    n.stage='allred';n.deadline=++t.steps
    t.junctions(t.queues())
    assert.equal(n.stage,'green')
    assert.equal(n.group,t.signals.laneGroups.get(nextLane.id))
    assert.equal(t.lockFor(node,a),held,'previous crossing remains protected')
    assert.equal(t.stats().signalOccupiedGreens,1)
    assert.equal(!!t.lockFor(node,b),kind==='right','only compatible movements share')
  }
})
test('renderer batches every head and updates only changed authoritative colour states',()=>{
  const view=trafficSignalView(layout)
  assert.equal(view.root.children.length,3)
  const lens=view.root.children[2];assert.equal(lens.count,12)
  view.sync('0');const green=lens.instanceColor.array.slice(),version=lens.instanceColor.version
  view.sync('0');assert.equal(lens.instanceColor.version,version)
  view.sync('r');assert.notDeepEqual(lens.instanceColor.array,green)
  view.sync('-');assert.notDeepEqual(lens.instanceColor.array,green)
})
test('generated mixed fleet uses signals without overlap or unreserved crossing',()=>{
  const world=generate('Meadow',{cities:1,citySize:4,spacing:4,smallHouses:20,busStops:5,population:0,trafficCars:50,lakes:0,trafficLightDensity:100})
  const graph=buildTrafficNetwork(world.villages,new Set(world.busStops.map(s=>s.village)))
  world.busService=prepareBusService(graph,world)
  const t=new Traffic(graph,50,world.villages,world)
  t.stops.setRadius(0)
  for(let i=0;i<trafficHz*120;i++){
    t.step(members,undefined,undefined,undefined,true)
    for(const d of t.drivers){
      if(d.turning&&t.external(d.lane,d.next))assert.ok(t.lockFor(d.lane.to,d),'reserved crossing')
      for(const other of t.nearCars(d.car,6))if(other.id>d.id)assert.ok(!carsOverlap(d.car,other,0),'no physical overlap')
    }
  }
  const s=t.stats()
  assert.ok(s.signalCount>0&&s.signalCrossings>0&&s.signalConcurrentGrants>0&&s.busArrivals>0,JSON.stringify(s))
  console.log('Signal soak:',JSON.stringify({signals:s.signalCount,crossings:s.signalCrossings,concurrent:s.signalConcurrentGrants,rightOnRed:s.signalRightOnRed,arrivals:s.busArrivals,clockMs:s.signalAvgMs}))
})
