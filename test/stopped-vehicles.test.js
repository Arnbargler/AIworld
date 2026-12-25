import test from 'node:test'
import assert from 'node:assert/strict'
import {Traffic,trafficHz} from '../traffic.js'
import {TrafficProfile} from '../traffic-profile.js'
import {buildTrafficNetwork} from '../traffic-network.js'
import {steeringPlan} from '../traffic-steering.js'
import {NearbyResidents} from '../npc-nearby.js'
import {vehicleLength,carPoint} from '../vehicle-footprint.js'
import {generate} from '../world.js'
import {prepareBusService} from '../client/bus-routes.js'

const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
const road={x:50,z:0,length:100,angle:0,startMiter:0,endMiter:0}
const graph=buildTrafficNetwork([{roads:[road],y:18}])
const rule='lightweightStoppedVehicles'
const state=d=>({car:d.car,reason:d.reason,wait:d.wait,maxWait:d.maxWait,yielding:d.yielding,
  yieldSeconds:d.yieldSeconds,distance:d.distance,travelled:d.travelled,lane:d.lane.id,next:d.next.to,
  turning:d.turning,steering:d.steering,nextSteeringCheck:d.nextSteeringCheck,failedSteering:d.failedSteering,
  routeIndex:d.routeIndex,nextStopIndex:d.nextStopIndex,departAt:d.departAt,stopCycle:d.stopCycle})
const lockState=t=>[...t.locks].map(([id,l])=>[id,l.d.id,l.clearAt,l.extra?.d.id,l.more?.map(x=>x.d.id)])
const actor=p=>({id:'person',record:{species:'human',name:'Test person'},p:{...p,grounded:true}})

test('exact hard-stop fast path preserves brakes, waits and live pedestrian precedence; immediate release',()=>{
  const pair=[false,true].map(enabled=>{
    const t=new Traffic(graph),d=t.drivers[0],nearby=new NearbyResidents()
    t.setRule(rule,enabled);t.diagnosing=true
    const clearance=t.vehicleClearance.bind(t)
    let calls=0
    t.vehicleClearance=(...args)=>{calls++;return clearance(...args)}
    return {t,d,nearby,calls:()=>calls}
  })
  const [base,fast]=pair
  const step=(queue,junction,reason,withPerson=false)=>{
    for(const {t,d,nearby} of pair){
      d.queueFree=queue;d.junctionFree=junction;d.junctionReason=reason
      nearby.refresh(withPerson?[actor(carPoint(d.car,vehicleLength(d.car)/2+.4,0))]:[])
      d.personBlocker=null
      d.step(members,nearby,undefined,undefined,t)
    }
    assert.deepEqual(state(fast.d),state(base.d))
    assert.equal(fast.t.stops.waitSeconds,base.t.stops.waitSeconds)
    assert.equal(fast.t.signals.waitSeconds,base.t.signals.waitSeconds)
    assert.equal(fast.d.personBlocker?.id,base.d.personBlocker?.id)
  }
  step(0,Infinity,null);assert.equal(fast.d.reason,'following')
  step(0,0,'signal');assert.equal(fast.d.reason,'signal')
  step(0,0,'stop');assert.equal(fast.d.reason,'stop')
  step(0,0,'stop',true);assert.equal(fast.d.reason,'pedestrian');assert.equal(fast.d.car.braking,true)
  step(Infinity,Infinity,null,true);assert.equal(fast.d.reason,'pedestrian')
  assert.equal(fast.calls(),0);assert.equal(base.calls(),5)
  // Even a tiny positive gap must use the unchanged clearance/safety path.
  step(1e-12,Infinity,null);assert.equal(fast.calls(),1);assert.ok(fast.d.car.speed>0)
  step(0,Infinity,null);assert.equal(fast.calls(),2,'moving at start uses original controller')
  assert.equal(fast.d.car.speed,0)
  step(Infinity,Infinity,null);assert.ok(fast.d.car.speed>0,'release on first eligible tick')
  assert.equal(fast.calls(),3)
})

test('stopped vehicles with active steering always run the full controller',()=>{
  const t=new Traffic(graph),d=t.drivers[0]
  d.steering=steeringPlan(null,d.travelled,d.car.yaw,.55)
  d.queueFree=0
  const clearance=t.vehicleClearance.bind(t)
  let calls=0;t.vehicleClearance=(...args)=>{calls++;return clearance(...args)}
  d.step(members,new NearbyResidents(),undefined,undefined,t)
  assert.equal(calls,1)
  assert.equal(d.car.speed,0)
})

test('mixed traffic A/B preserves poses, live wait chains, locks, route choices and bus stops through closures and settings changes',()=>{
  const w=generate('Meadow',{cities:1,citySize:4,spacing:4,smallHouses:20,busStops:5,population:0,trafficCars:100,lakes:0,trafficLightDensity:100})
  const graph=buildTrafficNetwork(w.villages,new Set(w.busStops.map(s=>s.village)))
  w.busService=prepareBusService(graph,w)
  const pair=[false,true].map(enabled=>{
    const t=new Traffic(graph,100,w.villages,w)
    t.setRule(rule,enabled);t.stops.setRadius(20)
    return {t,nearby:new NearbyResidents(),pets:new Map(),players:new Map(members)}
  })
  const [a,b]=pair
  const junctions=graph.junctionPoints.filter((_,i)=>i%2===0)
  let fast=0,lifeform=0,queue=0,arrivals=0
  for(let tick=0;tick<trafficHz*90;tick++){
    // Use the same deterministic live obstacles, independent of the fleet.
    // Move them in/out of the live vehicle search and the closure radius.
    for(const {t,nearby,pets,players} of pair){
      if(tick===trafficHz*20)t.stops.setRadius(0)
      if(tick===trafficHz*40){t.setRule('safeTurnBypass',true);t.setRule('crossingPriority',true)}
      if(tick===trafficHz*60)t.setRule('trafficLightsEnabled',false)
      if(tick===trafficHz*70)t.setRule('trafficLightsEnabled',true)
      const people=tick%100<55?junctions.map((p,i)=>({...actor({x:p.x+(tick%5)*.25,y:p.y,z:p.z}),id:'person'+i})):[]
      nearby.refresh(people)
      const point=t.drivers.find(d=>!d.bus).ahead(2)
      pets.clear();players.delete(2)
      if(tick%100<25)pets.set(3,actor(point))
      if(tick%100>=25&&tick%100<50)players.set(2,actor(point))
      const aircraft=tick%100>=50&&tick%100<65?{id:1,grounded:true,...point}:null
      const s=new TrafficProfile().begin(tick,tick*50)
      t.step(players,nearby,pets,aircraft,true,s)
      if(t===b.t){queue+=s.fastQueueStops;lifeform+=s.fastLifeformStops;fast+=s.fastQueueStops+s.fastLifeformStops}
    }
    assert.deepEqual(b.t.drivers.map(state),a.t.drivers.map(state),'driver state tick '+tick)
    assert.deepEqual(lockState(b.t),lockState(a.t))
    assert.equal(b.t.signals.phases,a.t.signals.phases)
    assert.equal(b.t.grants,a.t.grants)
    assert.equal(b.t.safetyStops,a.t.safetyStops)
    assert.equal(b.t.busArrivals,a.t.busArrivals)
    assert.equal(b.t.signals.waitSeconds,a.t.signals.waitSeconds)
    assert.equal(b.t.stops.waitSeconds,a.t.stops.waitSeconds)
    if(tick%20===0)assert.deepEqual(b.t.inspector(a.t.cars[0].id),a.t.inspector(a.t.cars[0].id))
    arrivals=b.t.busArrivals
  }
  assert.ok(fast>0&&queue>0&&lifeform>0)
  assert.ok(b.t.probes<a.t.probes)
  assert.ok(arrivals>0)
})

test('traffic sampling counts fast paths and clears the recent window when toggled',()=>{
  const t=new Traffic(graph),nearby=new NearbyResidents()
  nearby.refresh([actor(carPoint(t.car,vehicleLength(t.car)/2+.4,0))])
  for(let i=0;i<120;i++)t.advance(members,nearby,undefined,undefined,true)
  assert.equal(t.stats().workload.counts.fastLifeformStops,1)
  assert.equal(t.stats().workload.counts.fastQueueStops,0)
  assert.equal(t.setRule(rule,'false'),false)
  assert.equal(t.setRule(rule,false),true)
  assert.equal(t.stats().workload,undefined)
  for(let i=0;i<6;i++)t.advance(members,nearby,undefined,undefined,true)
  assert.equal(t.stats().workload.samples,1)
  assert.equal(t.stats().workload.counts.fastLifeformStops,0)
  assert.equal(t.car.speed,0)
})
