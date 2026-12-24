import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTrafficNetwork} from '../traffic-network.js'
import {Traffic,carsOverlap,trafficHz} from '../traffic.js'
import {generate} from '../world.js'
import {prepareBusService} from '../client/bus-routes.js'
import {compileCity,emptyBlueprint} from '../client/city-blueprint.js'

const road=(x,z,angle)=>({x,z,length:40,angle,startMiter:0,endMiter:0})
const villages=[{roads:[road(-20,0,0),road(20,0,0),road(0,20,Math.PI/2)],y:18}]
const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
function fixture({conflict=false,bus=false,blockedExit=false}={}){
  const map=bus?[{...compileCity({...emptyBlueprint(),roads:[
    {id:'a',kind:'straight',points:[{x:-40,z:0},{x:0,z:0}]},
    {id:'b',kind:'straight',points:[{x:0,z:0},{x:40,z:0}]},
    {id:'c',kind:'straight',points:[{x:0,z:0},{x:0,z:40}]}
  ]},{x:0,z:0,hx:200,hz:200}),y:18}]:villages
  const graph=buildTrafficNetwork(map,bus?new Set([0]):undefined)
  const route={id:'test',lanes:[5,1,0,4],requested:1,stops:[{offset:0,stop:'test'}]}
  if(bus)route.length=route.lanes.reduce((sum,id,i)=>{
    const l=graph.lanes[id]
    return sum+l.length+l.turns.find(t=>t.to===route.lanes[(i+1)%route.lanes.length]).length
  },0)
  const t=new Traffic(graph,bus?1:blockedExit?3:2,map,bus?{busService:{routes:[route],requested:1,unserved:0}}:undefined)
  t.stops.setRadius(0)
  const holder=t.drivers[0],candidate=t.drivers[1],node=graph.junctionPoints[0].id
  function place(d,lane,target,remaining){
    d.lane=graph.lanes[lane];d.turning=false
    d.next=d.lane.turns.find(t=>t.to===target)
    d.distance=d.lane.length-remaining
    d.car.speed=0;d.publish();d.cell=t.grid.set(d.car,d.cell)
  }
  // South approach turning left, west approach turning right. The
  // alternate west approach going straight conflicts with the left turn.
  place(holder,5,1,bus?t.byLane.get(5).run.busStopMargin:3.2)
  place(candidate,0,conflict?2:4,t.byLane.get(0).run.stopMargin)
  if(bus){holder.routeIndex=0;holder.busOffset=0;holder.stopCycle=1;holder.nextStopIndex=0}
  if(blockedExit)place(t.drivers[2],4,5,graph.lanes[4].length-1)
  holder.waitSince=0;candidate.waitSince=1;t.steps=2
  const arbitrate=()=>t.junctions(t.queues())
  return {t,holder,candidate,node,arbitrate,place}
}
test('safe right turn can bypass a reserved T junction, never a conflicting turn',()=>{
  for(const bus of [false,true])for(const conflict of [false,true]){
    const {t,holder,candidate,node,arbitrate}=fixture({conflict,bus})
    assert.equal(t.safeTurnBypass,false)
    arbitrate()
    assert.equal(t.locks.get(node).d,holder)
    arbitrate()
    assert.equal(t.locks.get(node).extra,undefined)
    t.setRule('safeTurnBypass',true)
    arbitrate()
    assert.equal(t.locks.get(node).extra?.d.id,conflict?undefined:candidate.id,'bus='+bus+', conflict='+conflict)
    assert.equal(t.stats().queueBypasses,conflict?0:1)
    if(conflict)continue
    assert.equal(t.stats().locks,2)
    assert.equal(t.trySteering(candidate,0,Infinity,()=>false,[]),false)
    // Both reservations remain valid on disabling the rule during the turn.
    t.setRule('safeTurnBypass',false)
    t.setRule('crossingPriority',true)
    let cleared=false
    for(let i=0;i<400;i++){
      t.step(members,undefined,undefined,undefined,true)
      assert.ok(!carsOverlap(holder.car,candidate.car,0),'no physical overlap')
      if(!t.locks.get(node)){
        cleared=true;break
      }
    }
    assert.ok(cleared,'both vehicles cleared the junction naturally')
    assert.equal(holder.sharedJunctions,0);assert.equal(candidate.sharedJunctions,0)
    assert.ok(holder.crossings>=1&&candidate.crossings>=1)
    assert.ok(t.stats().priorityMoves>0)
  }
})
test('shared reservations obey active pedestrian stop zones and existing vehicle clearance',()=>{
  const {t,holder,candidate,node,arbitrate}=fixture()
  arbitrate()
  t.setRule('safeTurnBypass',true)
  t.stops.active.add(node)
  arbitrate()
  assert.equal(t.locks.get(node).extra,undefined)
  assert.equal(holder.junctionReason,'stop');assert.equal(candidate.junctionReason,'stop')
  t.stops.active.clear()
  arbitrate()
  assert.equal(t.locks.get(node).extra.d,candidate)
  t.diagnosing=true
  const inspected=t.inspector(candidate.id)
  assert.equal(inspected.selected.nodes[0].held[0].node,node)
})
test('physical entry gets priority over older approaching request only when enabled',()=>{
  for(const enabled of [false,true]){
    const {t,holder,candidate,node,arbitrate,place}=fixture()
    place(candidate,0,4,1)
    t.setRule('crossingPriority',enabled)
    arbitrate()
    assert.equal(t.locks.get(node).d,enabled?candidate:holder)
    assert.equal(t.stats().priorityGrants,enabled?1:0)
    // Existing reservation is honoured; committed drivers move first
    // even if their normal insertion order is later in the fleet.
    if(enabled){
      const order=[]
      for(const d of t.drivers)d.step=()=>order.push(d.id)
      t.step(members)
      assert.deepEqual(order,[candidate.id,holder.id])
    }
  }
})

test('a receiving lane occupied at its entrance cannot be shared',()=>{
  const {t,candidate,node,arbitrate}=fixture({blockedExit:true})
  arbitrate()
  t.setRule('safeTurnBypass',true)
  arbitrate()
  assert.equal(t.locks.get(node).extra,undefined)
  assert.equal(candidate.junctionFree,0)
})
test('both rules enabled in a generated 50-car, 10-bus fleet preserve reservations and overlap guards',()=>{
  const world=generate('Meadow',{cities:1,citySize:4,spacing:4,smallHouses:20,busStops:5,population:0,trafficCars:50,lakes:0})
  const graph=buildTrafficNetwork(world.villages,new Set(world.busStops.map(s=>s.village)))
  world.busService=prepareBusService(graph,world)
  const t=new Traffic(graph,50,world.villages,world)
  t.setRule('safeTurnBypass',true);t.setRule('crossingPriority',true);t.stops.setRadius(0)
  for(let i=0;i<trafficHz*120;i++){
    t.step(members)
    for(const d of t.drivers){
      if(d.turning&&t.external(d.lane,d.next))assert.ok(t.lockFor(d.lane.to,d),'reserved crossing')
      for(const other of t.nearCars(d.car,6))if(other.id>d.id)assert.ok(!carsOverlap(d.car,other,0),'no physical overlap')
    }
  }
  const s=t.stats()
  assert.equal(s.spawned,50);assert.equal(s.busSpawned,10)
  assert.ok(s.queueBypasses>0&&s.priorityMoves>0&&s.busArrivals>0)
})
