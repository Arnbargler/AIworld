import test from 'node:test'
import assert from 'node:assert/strict'
import { generate,previewDesignTerrain } from '../world.js'
import { buildTrafficNetwork,pavedCarPose } from '../traffic-network.js'
import { prepareBusService,snapBusWaypoint } from '../client/bus-routes.js'
import { compileCity,emptyBlueprint,snapBuilding,cityBusNetwork } from '../client/city-blueprint.js'
import { Traffic,trafficHz,carsOverlap } from '../traffic.js'
import { busFleet,busSeats } from '../client/assets/vehicles/bus.js'
import { packTraffic,unpackTraffic } from '../client/traffic-wire.js'
import { Matrix4 } from 'three'

const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
const config={cities:1,citySize:4,spacing:4,smallHouses:20,busStops:5,population:0,trafficCars:0,lakes:0}
function makeTraffic(world,count=0){
  const graph=buildTrafficNetwork(world.villages,new Set(world.busStops.map(s=>s.village)))
  world.busService=prepareBusService(graph,world)
  return new Traffic(graph,count,world.villages,world)
}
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
  assert.equal(busSeats.length,12)
  assert.equal(fleet.root.children.length,6)
  const doors=fleet.root.children[2],closed=new Matrix4(),opened=new Matrix4()
  assert.equal(doors.count,2);doors.getMatrixAt(0,closed)
  fleet.update([{...pose,doorOpen:true}],.5);doors.getMatrixAt(0,opened)
  assert.ok(!closed.equals(opened))
})
