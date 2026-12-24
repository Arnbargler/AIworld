import test from 'node:test'
import assert from 'node:assert/strict'
import { generate,previewDesignTerrain } from '../world.js'
import { buildTrafficNetwork,pavedCarPose,busPose,lanePose } from '../traffic-network.js'
import { prepareBusService,snapBusWaypoint } from '../client/bus-routes.js'
import { compileCity,emptyBlueprint,snapBuilding,cityBusNetwork } from '../client/city-blueprint.js'
import { Traffic,trafficHz,carsOverlap } from '../traffic.js'
import { busFleet,busSeats,busDriverSeat } from '../client/assets/vehicles/bus.js'
import { packTraffic,unpackTraffic } from '../client/traffic-wire.js'
import { Box3,Matrix4,Vector3 } from 'three'
import { busWidth,busLength,busAxle,busDoorAlong,carWidth,carContains } from '../vehicle-footprint.js'

const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
const config={cities:1,citySize:4,spacing:4,smallHouses:20,busStops:5,population:0,trafficCars:0,lakes:0}
function makeTraffic(world,count=0){
  const graph=buildTrafficNetwork(world.villages,new Set(world.busStops.map(s=>s.village)))
  world.busService=prepareBusService(graph,world)
  return new Traffic(graph,count,world.villages,world)
}
test('shuttle cruise can reach level 20 on a long road and still docks normally',()=>{
  const road=(x,z,length,angle)=>({x,z,length,angle,startMiter:1,endMiter:-1})
  const villages=[{y:18,roads:[road(350,0,700,0),road(700,350,700,Math.PI/2),road(350,700,700,Math.PI),road(0,350,700,-Math.PI/2)]}]
  const graph=buildTrafficNetwork(villages,new Set([0]))
  let id=graph.start,length=0
  const lanes=[]
  while(!lanes.includes(id)){
    lanes.push(id)
    const lane=graph.lanes[id],turn=lane.turns[0]
    length+=lane.length+turn.length;id=turn.to
  }
  assert.equal(id,graph.start)
  const route={id:'loop',lanes,length,requested:1,stops:[{offset:0,stop:'test'}]}
  const traffic=new Traffic(graph,0,villages,{busService:{routes:[route],requested:1,unserved:0}})
  const bus=traffic.cars[0]
  traffic.setSpeedLevel('bus',20)
  let fastest=0,dwell=0
  for(let i=0;i<trafficHz*120;i++){
    traffic.step(members)
    fastest=Math.max(fastest,bus.speed)
    if(bus.doorOpen){assert.equal(bus.speed,0);dwell++}
    assert.ok(pavedCarPose(graph,traffic.drivers[0].lane.village,bus))
  }
  assert.equal(fastest,32)
  assert.equal(dwell,6*trafficHz)
  assert.equal(traffic.carCruise,7)
  traffic.setSpeedLevel('bus',1)
  for(let i=0;i<trafficHz*10;i++)traffic.step(members)
  assert.ok(bus.speed<=1.1+1e-8)
})
test('generated shuttles are independent of autonomous test cars and serve their closed loops',()=>{
  const world=generate('Meadow',config),traffic=makeTraffic(world)
  assert.equal(world.busStops.length,5)
  assert.equal(traffic.stats().busRequested,10)
  assert.equal(traffic.stats().busSpawned,10)
  assert.equal(traffic.stats().spawned,0)
  assert.equal(world.busService.unserved,0)
  assert.equal(traffic.cars.every(c=>c.type==='bus'),true)
  const visited=new Set(),dwells=new Map(),previous=traffic.cars.map(c=>({...c}))
  for(let i=0;i<trafficHz*240;i++){
    traffic.step(members)
    for(const [j,c] of traffic.cars.entries()){
      assert.ok(Math.hypot(c.x-previous[j].x,c.z-previous[j].z)<.5)
      assert.ok(pavedCarPose(traffic.graph,traffic.drivers[j].lane.village,c),'shuttle pavement')
      if(c.doorOpen){
        assert.equal(c.speed,0);visited.add(c.stopId)
        if(!dwells.has(c.id))dwells.set(c.id,0)
        dwells.set(c.id,dwells.get(c.id)+1)
      }else if(dwells.has(c.id)){
        assert.equal(dwells.get(c.id),6*trafficHz);dwells.delete(c.id)
      }
      for(let k=j+1;k<traffic.cars.length;k++)assert.ok(!carsOverlap(c,traffic.cars[k],0))
      Object.assign(previous[j],c)
    }
  }
  assert.ok(traffic.stats().busArrivals>0)
  assert.ok(visited.size>=2)
})
test('manual routes snap to directed lanes, survive generation and can use streets without stops',()=>{
  const width=300,{pad}=previewDesignTerrain('Meadow',config,width),p=(x,z)=>({x:pad.x+x,z:pad.z+z})
  const blueprint=emptyBlueprint(),corners=[p(-60,-60),p(60,-60),p(60,60),p(-60,60)]
  blueprint.roads=corners.map((a,i)=>({id:'street'+i,kind:'straight',points:[a,corners[(i+1)%4]]}))
  const {roads}=compileCity(blueprint,pad)
  blueprint.buildings.push({id:'stop',...snapBuilding('busStop',p(0,-48),roads)})
  const {net,docks}=cityBusNetwork(compileCity(blueprint,pad),pad)
  assert.equal(docks.length,1)
  const other=snapBusWaypoint(net,p(58,0))
  assert.ok(other)
  const points=[docks[0],other].map(({x,z})=>({x,z}))
  blueprint.busRoutes=[{id:'loop',points}]
  const scene=compileCity(blueprint,pad)
  assert.equal(scene.busRoutes[0].requested,2)
  assert.ok(scene.busRoutes[0].lanes.length>=4)
  const legacy={...blueprint};delete legacy.busRoutes
  assert.equal(compileCity(legacy,pad).busRoutes.length,0)
  assert.throws(()=>compileCity({...blueprint,busRoutes:[{id:'bad',points:[p(0,0)]}]},pad),RangeError)
  const world=generate('Meadow',config,undefined,{width,blueprint}),traffic=makeTraffic(world,5)
  assert.equal(traffic.stats().busSpawned,2)
  assert.equal(traffic.stats().spawned,5)
  assert.equal(world.busService.routes[0].id,'loop')
  for(let i=0;i<trafficHz*120;i++){
    traffic.step(members)
    for(const [j,c] of traffic.cars.entries())for(let k=j+1;k<traffic.cars.length;k++)
      assert.ok(!carsOverlap(c,traffic.cars[k],0),'mixed traffic footprint')
  }
  assert.ok(traffic.stats().busArrivals>=1)
})
test('compact mixed vehicle snapshots and single animated door set use shared bus geometry',()=>{
  const bus={id:9,type:'bus',x:3,y:18,z:6,yaw:.6,speed:0,braking:true,doorOpen:false,routeId:'loop'}
  const car={...bus,id:8,type:'car'}
  const pose=unpackTraffic(packTraffic({vehicles:[car,bus]})).vehicles.find(v=>v.id===9)
  assert.equal(pose.type,'bus');assert.equal(pose.doorOpen,false);assert.equal(pose.routeId,'loop')
  const fleet=busFleet(2)
  fleet.update([pose],.05)
  assert.equal(busLength,5.2);assert.equal(busWidth,1.85)
  assert.equal(busSeats.length,9)
  const rearZ=Math.max(...busSeats.map(p=>p[2]))
  const rear=busSeats.filter(p=>p[2]===rearZ),side=busSeats.filter(p=>p[2]!==rearZ)
  const left=side.filter(([x])=>x<0),right=side.filter(([x])=>x>0)
  assert.equal(left.length,3);assert.equal(right.length,3);assert.equal(rear.length,3)
  assert.deepEqual(left.map(p=>p[2]),right.map(p=>p[2]))
  assert.deepEqual(rear.map(p=>p[0]),[-.53,0,.53])
  assert.ok(Math.min(...busSeats.map(p=>p[2]))>busDriverSeat[2])
  assert.ok(left.every(([x])=>x+.22<=-.35+1e-8)&&right.every(([x])=>x-.22>=.35-1e-8),'clear 70 cm centre aisle')
  assert.ok(rearZ-.21-(left.at(-1)[2]+.205)>.5,'rear bench legroom')
  // Verify the actual baked shell contains one continuous rear cushion and
  // a continuous backrest whose rear edge meets the inside of the end wall.
  const shell=fleet.root.children[0].geometry,positions=shell.attributes.position
  const parts=shell.userData.partRanges.map(([start,count])=>{
    const box=new Box3(),point=new Vector3()
    for(let i=start;i<start+count;i++)box.expandByPoint(point.fromBufferAttribute(positions,i))
    return box
  })
  const close=(a,b)=>Math.abs(a-b)<.001
  const benchParts=parts.filter(b=>b.min.x<-.75&&b.max.x>.75)
  const cushion=benchParts.find(b=>close(b.min.y,.80)&&close(b.max.y,.92)&&close(b.min.z,rearZ-.21)&&close(b.max.z,rearZ+.21))
  assert.ok(cushion&&rear.every(([x,y,z])=>cushion.containsPoint(new Vector3(x,y,z))),'all three slots share a real bench cushion')
  const back=benchParts.find(b=>close(b.max.y,1.385)&&close(b.max.z,busLength/2-.095))
  assert.ok(back,'bench back is flush against the inner rear wall')
  // Render every component at zero yaw, including wheels and both doors.
  // The visible vehicle must remain inside the authoritative footprint.
  const rendered=busFleet(1)
  const widthCheck={...pose,x:0,y:0,z:0,yaw:0}
  const measure=()=>{
    for(const mesh of rendered.root.children){
      mesh.geometry.computeBoundingBox()
      for(let i=0;i<mesh.count;i++){
        const matrix=new Matrix4();mesh.getMatrixAt(i,matrix)
        const box=new Box3().copy(mesh.geometry.boundingBox).applyMatrix4(matrix)
        assert.ok(box.min.x>=-busWidth/2-.001&&box.max.x<=busWidth/2+.001,mesh.name||'bus component within physical width')
        assert.ok(box.min.z>=-busLength/2-.001&&box.max.z<=busLength/2+.001,mesh.name||'bus component within physical length')
      }
    }
  }
  rendered.update([widthCheck],.05);measure()
  const wheel=rendered.root.children[3],wheelMatrix=new Matrix4()
  for(let i=0;i<4;i++){
    wheel.getMatrixAt(i,wheelMatrix)
    assert.ok(close(wheelMatrix.elements[14],i%2===0?-busAxle:busAxle),'rendered axle matches pavement probe')
  }
  const door=rendered.root.children[2],doorMatrix=new Matrix4()
  door.getMatrixAt(0,doorMatrix);const firstDoorZ=doorMatrix.elements[14]
  door.getMatrixAt(1,doorMatrix)
  assert.ok(close((doorMatrix.elements[14]+firstDoorZ)/2,-busDoorAlong),'rendered door matches dock offset')
  rendered.update([{...widthCheck,doorOpen:true}],.5);measure()
  assert.equal(fleet.root.children.length,6)
  const doors=fleet.root.children[2],closed=new Matrix4(),opened=new Matrix4()
  assert.equal(doors.count,2);doors.getMatrixAt(0,closed)
  fleet.update([{...pose,doorOpen:true}],.5);doors.getMatrixAt(0,opened)
  assert.ok(!closed.equals(opened))
})


test('opposing shuttles pass on a six-metre road with real clearance even on a shallow angle',()=>{
  const width=300,{pad}=previewDesignTerrain('Meadow',config,width),p=(x,z)=>({x:pad.x+x,z:pad.z+z})
  const blueprint=emptyBlueprint(),corners=[p(-60,-60),p(60,-60),p(60,60),p(-60,60)]
  blueprint.roads=corners.map((a,i)=>({id:'street'+i,kind:'straight',points:[a,corners[(i+1)%4]]}))
  const {roads}=compileCity(blueprint,pad)
  blueprint.buildings.push({id:'inner',...snapBuilding('busStop',p(0,-48),roads)},
    {id:'outer',...snapBuilding('busStop',p(0,-72),roads)})
  const {docks}=cityBusNetwork(compileCity(blueprint,pad),pad)
  assert.equal(docks.length,2)
  blueprint.busRoutes=docks.map((d,i)=>({id:'direction'+i,points:[{x:d.x,z:d.z}]}))
  const world=generate('Meadow',config,undefined,{width,blueprint}),traffic=makeTraffic(world)
  assert.equal(traffic.stats().busSpawned,4)
  let passes=0
  const passing=new Set()
  for(let i=0;i<trafficHz*150;i++){
    traffic.step(members)
    for(const [j,a] of traffic.drivers.entries()){
      assert.ok(pavedCarPose(traffic.graph,a.lane.village,a.car))
      for(let k=j+1;k<traffic.drivers.length;k++){
        const b=traffic.drivers[k],opposite=a.lane.from===b.lane.to&&a.lane.to===b.lane.from
        assert.ok(!carsOverlap(a.car,b.car,0),'no physical overlap')
        if(!opposite||a.turning||b.turning)continue
        const dx=b.car.x-a.car.x,dz=b.car.z-a.car.z,along=dx*a.lane.d[0]+dz*a.lane.d[1]
        const key=j+':'+k
        if(along>0&&along<8&&a.car.speed>.1&&b.car.speed>.1)passing.add(key)
        if(along< -busLength&&passing.delete(key))passes++
      }
    }
  }
  assert.ok(passes>0,'opposing buses physically passed')
  assert.ok(traffic.drivers.every(d=>d.travelled>100),'both directions progress')
  // Straight opposing lanes no longer brush within the .18 m prediction
  // margin even when one bus is already beginning to turn.
  const lane=traffic.graph.lanes.find(l=>l.turns.length&&l.length>20)
  const opposite=traffic.graph.lanes.find(l=>l.from===lane.to&&l.to===lane.from)
  const a={...busPose(lanePose(lane,lane.length/2)),y:18}
  const b={...busPose(lanePose(opposite,opposite.length/2)),y:18}
  assert.ok(Math.abs(Math.hypot(a.x-b.x,a.z-b.z)-2.8)<1e-6)
  for(const degree of [-12,0,12])assert.ok(!carsOverlap(a,{...b,yaw:b.yaw+degree*Math.PI/180},.18))
})

test('shorter bus clears an angled oncoming car without changing safety padding',()=>{
  const angle=22*Math.PI/180,pad=.18
  const bus={type:'bus',x:0,y:0,z:0,yaw:angle}
  const car={type:'car',x:2.9,y:0,z:0,yaw:Math.PI}
  // At this angle the old 5.8 m bus projected into the car's lane.
  const reach=length=>length/2*Math.sin(angle)+busWidth/2*Math.cos(angle)+carWidth/2+pad
  assert.ok(reach(5.8)>car.x&&reach(busLength)<car.x)
  assert.equal(carsOverlap(bus,car,pad),false)
  // Still reject a genuine overlap, and use the new body for pedestrian clearance.
  assert.equal(carsOverlap(bus,{...car,x:2.7},pad),true)
  const front={x:-Math.sin(angle)*2.55,y:0,z:-Math.cos(angle)*2.55}
  const beyond={x:-Math.sin(angle)*2.75,y:0,z:-Math.cos(angle)*2.75}
  assert.ok(carContains(bus,front,0))
  assert.ok(!carContains(bus,beyond,0))
})

test('chamfered sharp two-way bend keeps the inner car swept path clear of an opposing bus',()=>{
  const a={x:-20,z:0},b={x:0,z:0},angle=70*Math.PI/180,c={x:20*Math.cos(angle),z:20*Math.sin(angle)}
  const scene=compileCity({...emptyBlueprint(),roads:[
    {id:'a',kind:'straight',points:[a,b]},{id:'b',kind:'straight',points:[b,c]}]},
    {x:0,z:0,hx:100,hz:100})
  assert.equal(scene.roadJoins.filter(j=>j.chamfer).length,1)
  function swept(joins){
    const net=buildTrafficNetwork([{y:18,roads:scene.roads,roadJoins:joins}],new Set([0]))
    const inner=net.lanes.find(l=>l.toKey==='0,0'&&l.d[0]>.99)
    const outer=net.lanes.find(l=>l.toKey==='0,0'&&l!==inner)
    assert.ok(inner?.turns.length&&outer?.turns.length)
    function samples(lane,bus){
      const turn=lane.turns[0],next=net.lanes[turn.to],poses=[]
      for(const [path,start,end] of [[lane,Math.max(0,lane.length-4),lane.length],
        [turn,0,turn.length],[next,0,Math.min(4,next.length)]]){
        for(let s=start;s<=end;s+=.25){
          let pose={...lanePose(path,s),y:18}
          if(bus)pose=busPose(pose)
          assert.ok(pavedCarPose(net,lane.village,pose),'real vehicle footprint remains on pavement')
          poses.push(pose)
        }
      }
      return poses
    }
    const cars=samples(inner,false),buses=samples(outer,true)
    return cars.reduce((n,p)=>n+buses.filter(q=>carsOverlap(p,q,.18)).length,0)
  }
  assert.ok(swept(scene.roadJoins.filter(j=>!j.chamfer))>0)
  assert.equal(swept(scene.roadJoins),0)
})
