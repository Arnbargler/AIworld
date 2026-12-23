import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCrosswalks,crossingPoint,crossingLocal,roadIndex,waitingEdge } from '../crosswalks.js'
import { outdoorRoute } from '../navigation.js'
import { generate } from '../world.js'
import { npcTraits,jaywalkChance,crossingPolicy } from '../npc-personality.js'
import { Traffic,carContains } from '../traffic.js'
import { buildTrafficNetwork } from '../traffic-network.js'
import { NearbyResidents } from '../npc-nearby.js'
import { villageRoads } from '../client/assets/roads.js'
import { compileCity,emptyBlueprint } from '../client/city-blueprint.js'
import { walkPoint } from '../npc-actions.js'
import { createNpcActor } from '../npc-controller.js'

const road=(x,z,length,angle=0)=>({x,z,length,angle})
const flat=()=>{
  const w=generate('Meadow',{spacing:4,cities:0,lakes:0,houses:0,bungalows:0,population:0})
  w.heights.fill(18);w.levels.fill(0);w.props=[];w.dirtPaths=[]
  w.villages=[{y:18,paths:[],roads:[road(0,0,100)]}]
  generateCrosswalks(w.villages)
  return w
}
const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
const record=(id,scofflaw)=>({id,species:'human',traits:{scofflaw}})
test('junction arms and long streets get deterministic crosswalks with clear sidewalks, batched into road geometry',()=>{
  const v={y:18,paths:[],roads:[road(-30,0,60),road(30,0,60),road(0,-30,60,Math.PI/2),road(0,30,60,Math.PI/2)]}
  generateCrosswalks([v])
  assert.equal(v.crosswalks.filter(c=>c.kind==='junction').length,4)
  assert.ok(v.crosswalks.some(c=>c.kind==='midblock'))
  const index=roadIndex([v])
  for(const c of v.crosswalks) {
    assert.ok(index.at(c))
    for(const sign of [-1,1]){
      const p=crossingPoint(c,0,sign*waitingEdge)
      assert.ok(index.at(p,true))
      assert.equal(index.at(p),undefined)
    }
  }
  const snapshot=structuredClone(v.crosswalks);generateCrosswalks([v]);assert.deepEqual(v.crosswalks,snapshot)
  const geometry=villageRoads([v]).geometry
  assert.ok(geometry.attributes.position.array.every(Number.isFinite))
  const plain=villageRoads([{...v,crosswalks:[]}]).geometry
  assert.ok(geometry.index.count>plain.index.count)
  const design=emptyBlueprint()
  design.roads=[{id:'main',kind:'straight',points:[{x:-80,z:0},{x:80,z:0}]},
    {id:'side',kind:'straight',points:[{x:0,z:-50},{x:0,z:50}]}]
  const compiled=compileCity(design,{x:0,z:0,hx:200,hz:200})
  const manual={roads:compiled.roads,roadJoins:compiled.roadJoins,y:18}
  generateCrosswalks([manual]);assert.equal(manual.crosswalks.filter(c=>c.kind==='junction').length,4)
})
test('procedural wonky streets get junction and midblock markings clear of the actual road edges',()=>{
  const w=generate('Meadow',{spacing:4,cities:1,citySize:7,cityShape:65,layoutRandomness:71,culDeSacs:6,smallHouses:60,population:0})
  const crossings=w.villages.flatMap(v=>v.crosswalks)
  assert.ok(crossings.length>10)
  assert.ok(crossings.some(c=>c.kind==='junction'))
  assert.ok(crossings.some(c=>c.kind==='midblock'))
  const index=roadIndex(w.villages)
  for(const c of crossings){
    assert.ok(index.at(c))
    for(const side of [-1,1]){
      const p=crossingPoint(c,0,side*waitingEdge)
      assert.ok(index.at(p,true))
      assert.equal(index.at(p),undefined)
    }
  }
})
test('marked routes prefer the stripe but a scofflaw can select the old shorter route',()=>{
  const w=flat(),c=w.villages[0].crosswalks[0]
  assert.ok(c)
  const start={x:c.x+9,y:18,z:-4},end={x:c.x+9,y:18,z:4}
  const normal=outdoorRoute(w,start,end,true),jay=outdoorRoute(w,start,end,true,{jaywalk:true})
  assert.ok(normal&&jay)
  const middle=route=>{
    for(let i=1;i<route.length;i++){
      const a=route[i-1],b=route[i]
      if(a.z<=0&&b.z>=0&&b.z!==a.z)return a.x+(b.x-a.x)*(-a.z)/(b.z-a.z)
    }
  }
  assert.ok(Math.abs(middle(normal)-c.x)<c.depth/2+.5,JSON.stringify(normal))
  assert.ok(Math.abs(middle(jay)-start.x)<1,JSON.stringify(jay))
  assert.equal(npcTraits('seed','person').scofflaw,npcTraits('seed','person').scofflaw)
  assert.ok(jaywalkChance(record('a',100))>jaywalkChance(record('a',50))*5)
  const counts=value=>Array.from({length:2000},(_,i)=>crossingPolicy('seed',record('a'+i,value),start,end).jaywalk).filter(Boolean).length
  assert.ok(counts(100)>counts(50)*5)
  assert.ok(counts(100)<750&&counts(0)<35)
})
test('walkers wait at curb while a car occupies the stripe, then reserve and cross without a mutual wait',()=>{
  const w=flat(),c=w.villages[0].crosswalks[0],traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const nearby=new NearbyResidents()
  const p=crossingPoint(c,0,-waitingEdge),goal={...crossingPoint(c,0,waitingEdge),outdoor:true}
  const a=createNpcActor(record('a',0),p,[],'test')
  const island={world:w,openDoors:new Set(),fleet:{traffic,overlaps:(x,y,z)=>traffic.overlaps(x,y,z)},nearbyResidents:nearby,npcStepTicks:2}
  // The solo driver starts at the midpoint, on the midblock stripe.
  assert.ok(Math.abs(crossingLocal(c,traffic.car).along)<1)
  nearby.refresh([a])
  assert.equal(walkPoint(island,a,goal), 'moving')
  assert.ok(a.crossingState?.waiting)
  assert.equal(a.p.z,p.z)
  let completed=false
  for(let i=0;i<60*30;i++){
    if(i%3===0){nearby.refresh([a]);traffic.step(members,nearby,undefined,undefined,true)}
    const result=walkPoint(island,a,goal)
    assert.ok(!carContains(traffic.car,a.p))
    if(result==='reached'){completed=true;break}
  }
  traffic.crosswalks.refresh()
  assert.ok(completed,JSON.stringify({p:a.p,stats:traffic.stats()}))
  assert.equal(traffic.stats().legalCrossings,1)
  assert.equal(traffic.stats().crossingReservations,0)
  assert.ok(traffic.stats().crossingAvgWait>0)
  assert.ok(traffic.travelled>5)
})
test('an admitted pedestrian causes an approaching car to yield before the stripe and resume after exit',()=>{
  const w=flat(),c=w.villages[0].crosswalks[0],traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const d=traffic.drivers[0];d.distance-=14;d.publish();d.cell=traffic.grid.set(d.car,d.cell)
  const nearby=new NearbyResidents(),a=createNpcActor(record('a',0),crossingPoint(c,0,-waitingEdge),[],'test')
  const goal={...crossingPoint(c,0,waitingEdge),outdoor:true}
  const island={world:w,openDoors:new Set(),fleet:{traffic,overlaps:(x,y,z)=>traffic.overlaps(x,y,z)},nearbyResidents:nearby,npcStepTicks:2}
  nearby.refresh([a]);walkPoint(island,a,goal)
  assert.equal(traffic.stats().crossingReservations,1)
  let yielded=false,reached=false
  for(let i=0;i<60*30;i++){
    if(i%3===0){nearby.refresh([a]);traffic.step(members,nearby,undefined,undefined,true);yielded||=traffic.stats().crosswalkYielding>0}
    if(walkPoint(island,a,goal)==='reached'){reached=true;break}
    assert.ok(!carContains(traffic.car,a.p))
  }
  traffic.crosswalks.refresh()
  assert.ok(yielded&&reached)
  assert.equal(traffic.stats().legalCrossings,1)
  const before=traffic.travelled
  for(let i=0;i<100;i++)traffic.step(members,nearby,undefined,undefined,true)
  assert.ok(traffic.travelled>before+5)
})
test('a successful unmarked crossing is counted and never reserves a marked stripe',()=>{
  const w=flat(),traffic=new Traffic(buildTrafficNetwork(w.villages),0,w.villages)
  const a=createNpcActor(record('a',100),{x:18,y:18,z:-waitingEdge},[],'test'),goal={x:18,y:18,z:waitingEdge,outdoor:true,jaywalk:true}
  const nearby=new NearbyResidents(),island={world:w,openDoors:new Set(),fleet:{traffic,overlaps:()=>false},nearbyResidents:nearby,npcStepTicks:2}
  for(let i=0;i<600;i++){
    if(i%3===0)traffic.step(members,nearby)
    if(walkPoint(island,a,goal)==='reached')break
  }
  traffic.crosswalks.refresh()
  assert.equal(traffic.stats().jaywalkCrossings,1)
  assert.equal(traffic.stats().deliberateJaywalks,1)
  assert.equal(traffic.stats().legalCrossings,0)
  assert.equal(traffic.stats().crossingReservations,0)
})

test('a cancelled curb approach releases its claim on controller exit, not a watchdog',()=>{
  const w=flat(),c=w.villages[0].crosswalks[0],traffic=new Traffic(buildTrafficNetwork(w.villages),0,w.villages)
  const a=createNpcActor(record('a',0),crossingPoint(c,0,-waitingEdge),[],'test')
  const goal=crossingPoint(c,0,waitingEdge)
  assert.equal(traffic.crosswalks.walk(a,goal,traffic),false)
  assert.equal(traffic.stats().crossingReservations,1)
  for(let i=0;i<100;i++)traffic.step(members)
  assert.equal(traffic.stats().crossingReservations,1,'elapsed time cannot cancel the reservation')
  traffic.crosswalks.beginWalkerTick(a)
  traffic.crosswalks.endWalkerTick(a)
  assert.equal(traffic.stats().crossingReservations,0)
  assert.equal(traffic.stats().legalCrossings,0)
})
