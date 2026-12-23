import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCrosswalks,crossingPoint,crossingLocal,roadIndex,waitingEdge,crossingCorner,crossingDepth } from '../crosswalks.js'
import { outdoorRoute } from '../navigation.js'
import { generate } from '../world.js'
import { npcTraits,jaywalkChance,crossingPolicy } from '../npc-personality.js'
import { Traffic,carContains } from '../traffic.js'
import { occupiesCrosswalk,overlapsCrosswalk } from '../pedestrian-crossings.js'
import { sidewalkWidth } from '../client/settings.js'
import { buildTrafficNetwork } from '../traffic-network.js'
import { NearbyResidents } from '../npc-nearby.js'
import { villageRoads } from '../client/assets/roads.js'
import { compileCity,emptyBlueprint } from '../client/city-blueprint.js'
import { walkPoint,npcActions } from '../npc-actions.js'
import { tick } from '../client/movement.js'
import { createNpcActor } from '../npc-controller.js'

const road=(x,z,length,angle=0)=>({x,z,length,angle})
const flat=()=>{
  const w=generate('Meadow',{spacing:4,cities:0,lakes:0,houses:0,bungalows:0,population:0})
  w.heights.fill(18);w.levels.fill(0);w.props=[];w.dirtPaths=[]
  w.villages=[{y:18,paths:[],roads:[road(-30,0,60),road(30,0,60),road(0,-30,60,Math.PI/2),road(0,30,60,Math.PI/2)]}]
  generateCrosswalks(w.villages)
  return w
}
const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
const record=(id,scofflaw)=>({id,species:'human',traits:{scofflaw}})
function approach(traffic,back=0){
  const d=traffic.drivers[0],lane=traffic.graph.lanes.find(l=>l.toKey==='0,0'&&l.d[0]<-.99&&l.turns.length)
  assert.ok(lane)
  d.lane=lane;d.turning=false;d.distance=lane.length-back;d.chooseTurn()
  d.publish();d.cell=traffic.grid.set(d.car,d.cell)
  return d
}
test('only actual junction arms get corner-aligned crosswalks, batched into road geometry',()=>{
  const v={y:18,paths:[],roads:[road(-30,0,60),road(30,0,60),road(0,-30,60,Math.PI/2),road(0,30,60,Math.PI/2)]}
  generateCrosswalks([v])
  assert.equal(v.crosswalks.filter(c=>c.kind==='junction').length,4)
  assert.equal(v.crosswalks.length,4)
  assert.equal(crossingDepth,sidewalkWidth)
  for(const c of v.crosswalks)assert.ok(Math.abs(Math.hypot(c.x,c.z)-crossingCorner)<1e-6)
  const long={y:18,roads:[road(0,0,200)]};generateCrosswalks([long]);assert.equal(long.crosswalks.length,0)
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
  generateCrosswalks([manual]);assert.equal(manual.crosswalks.length,4)
  for(const c of manual.crosswalks)assert.ok(Math.abs(Math.hypot(c.x,c.z)-crossingCorner)<1e-6)
  design.roads[1].points.pop();design.roads[1].points.push({x:0,z:0})
  const tee=compileCity(design,{x:0,z:0,hx:200,hz:200})
  tee.y=18;generateCrosswalks([tee]);assert.equal(tee.crosswalks.length,3)
  const bend=emptyBlueprint()
  bend.roads=[{id:'curve',kind:'curve',points:[{x:-80,z:0},{x:0,z:0},{x:0,z:80}]}]
  const curved=compileCity(bend,{x:0,z:0,hx:200,hz:200})
  curved.y=18;generateCrosswalks([curved]);assert.equal(curved.crosswalks.length,0)
  const ring=emptyBlueprint()
  ring.roads=[{id:'ring',kind:'turnaround',points:[{x:0,z:0},{x:40,z:0}]}]
  const turnaround=compileCity(ring,{x:0,z:0,hx:200,hz:200})
  turnaround.y=18;generateCrosswalks([turnaround]);assert.equal(turnaround.crosswalks.length,0)
})
test('procedural wonky streets get only genuine junction markings clear of actual road edges',()=>{
  const w=generate('Meadow',{spacing:4,cities:1,citySize:7,cityShape:65,layoutRandomness:71,culDeSacs:6,smallHouses:60,population:0})
  const crossings=w.villages.flatMap(v=>v.crosswalks)
  assert.ok(crossings.length>10)
  assert.ok(crossings.some(c=>c.kind==='junction'))
  assert.ok(crossings.every(c=>c.kind==='junction'))
  for(const c of crossings){
    const [x,z]=c.junction.split(',').map(s=>Number(s)/1e4)
    assert.ok(Math.hypot(c.x-x,c.z-z)<=crossingCorner+4+.001)
    const roads=w.villages.find(v=>v.crosswalks.includes(c)).roads
    const arms=roads.filter(r=>[-1,1].some(sign=>Math.hypot(x-r.x-sign*Math.cos(r.angle)*r.length/2,z-r.z-sign*Math.sin(r.angle)*r.length/2)<.001))
    assert.ok(arms.length>=3&&arms.every(r=>!r.turnaround))
  }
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
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3)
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
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const nearby=new NearbyResidents()
  const p=crossingPoint(c,0,-waitingEdge),goal={...crossingPoint(c,0,waitingEdge),outdoor:true}
  const a=createNpcActor(record('a',0),p,[],'test')
  const island={world:w,openDoors:new Set(),fleet:{traffic,overlaps:(x,y,z)=>traffic.overlaps(x,y,z)},nearbyResidents:nearby,npcStepTicks:2}
  // Place a car on the actual corner stripe, headed into the junction.
  approach(traffic);assert.ok(overlapsCrosswalk(c,traffic.car))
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
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const d=approach(traffic,7)
  const nearby=new NearbyResidents(),a=createNpcActor(record('a',0),crossingPoint(c,0,-waitingEdge),[],'test')
  const goal={...crossingPoint(c,0,waitingEdge),outdoor:true}
  const island={world:w,openDoors:new Set(),fleet:{traffic,overlaps:(x,y,z)=>traffic.overlaps(x,y,z)},nearbyResidents:nearby,npcStepTicks:2}
  nearby.refresh([a]);walkPoint(island,a,goal)
  assert.equal(traffic.stats().crossingReservations,1)
  let yielded=false,stopped=false,reached=false
  for(let i=0;i<60*30;i++){
    if(i%3===0){
      nearby.refresh([a]);traffic.step(members,nearby,undefined,undefined,true)
      yielded||=traffic.stats().crosswalkYielding>0
      if(d.reason==='crosswalk') {
        stopped=true;assert.ok(!overlapsCrosswalk(c,d.car),'front bumper stays behind the stripe')
      }
    }
    if(walkPoint(island,a,goal)==='reached'){reached=true;break}
    assert.ok(!carContains(traffic.car,a.p))
  }
  traffic.crosswalks.refresh()
  assert.ok(yielded&&stopped&&reached)
  assert.equal(traffic.stats().legalCrossings,1)
  const before=traffic.travelled
  for(let i=0;i<100;i++)traffic.step(members,nearby,undefined,undefined,true)
  assert.ok(traffic.travelled>before+5)
})
test('rotated cars overlapping only the conservative box do not count as occupying a stripe',()=>{
  const c={x:0,y:18,z:0,angle:0,depth:crossingDepth}
  const diagonal={x:2.4,y:18,z:-4.6,yaw:Math.PI/4}
  assert.ok(overlapsCrosswalk(c,diagonal))
  assert.ok(!occupiesCrosswalk(c,diagonal),'the projected bounds overlap but the actual rectangles separate')
  assert.ok(occupiesCrosswalk(c,{...diagonal,x:0,z:-2.9}))
  assert.ok(!occupiesCrosswalk(c,{...diagonal,x:0,z:0,y:22}))
})

test('an uncommitted car in the braking buffer yields to a pedestrian and both finish crossing',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const d=approach(traffic,2.2),nearby=new NearbyResidents()
  assert.ok(overlapsCrosswalk(c,d.car),'car is inside the old broad braking box')
  assert.ok(!occupiesCrosswalk(c,d.car),'but the bumper has not entered the stripe')
  const a=createNpcActor(record('a',0),crossingPoint(c,0,-waitingEdge),[],'test')
  const goal={...crossingPoint(c,0,waitingEdge),outdoor:true}
  const island={world:w,openDoors:new Set(),fleet:{traffic,overlaps:(x,y,z)=>traffic.overlaps(x,y,z)},nearbyResidents:nearby,npcStepTicks:2}
  nearby.refresh([a]);walkPoint(island,a,goal)
  assert.ok(!a.crossingState.waiting,'neither committed: pedestrian wins, even at the edge of the braking buffer')
  assert.equal(traffic.stats().crossingReservations,1)
  let yielded=false,reached=false
  for(let i=0;i<60*20;i++){
    if(i%3===0){
      nearby.refresh([a]);traffic.step(members,nearby,undefined,undefined,true)
      yielded||=d.reason==='crosswalk'
      if(a.crossingState)assert.ok(!occupiesCrosswalk(c,d.car),'uncommitted vehicle must not enter an admitted stripe')
    }
    if(walkPoint(island,a,goal)==='reached'){reached=true;break}
    assert.ok(!carContains(d.car,a.p))
  }
  traffic.crosswalks.refresh()
  assert.ok(yielded&&reached)
  assert.equal(traffic.stats().legalCrossings,1)
  const travelled=d.travelled
  for(let i=0;i<100;i++)traffic.step(members,nearby)
  assert.ok(d.travelled>travelled+3)
})

test('a car actually occupying the stripe gets precedence over an admission that is still at the curb',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const d=approach(traffic,7),a=createNpcActor(record('a',0),crossingPoint(c,0,-3.3),[],'test')
  const goal=crossingPoint(c,0,waitingEdge),crossings=traffic.crosswalks
  assert.equal(crossings.walk(a,goal,traffic),false)
  assert.ok(!a.crossingState.entered)
  assert.equal(crossings.stats().crossingReservations,1)
  // A committed turn on the adjoining road can put a vehicle on the
  // stripe after admission but before the pedestrian actually enters.
  approach(traffic,0);traffic.steps++
  assert.ok(occupiesCrosswalk(c,d.car))
  const retreat=crossings.walk(a,goal,traffic)
  assert.deepEqual(retreat.point,crossingPoint(c,0,-waitingEdge))
  assert.equal(a.crossingState.waiting,true)
  assert.equal(a.crossingState.blocker,d.car)
  assert.equal(crossings.stats().crossingReservations,0)
  assert.equal(crossings.clearance(d,2),Infinity)
  // A new gap, not a timer, allows the walker to claim the stripe again.
  approach(traffic,7);traffic.steps++
  Object.assign(a.p,crossingPoint(c,0,-waitingEdge))
  assert.equal(crossings.walk(a,goal,traffic),false)
  assert.equal(crossings.stats().crossingReservations,1)
})

test('a resident already on the marked road acquires and retains priority even without a curb admission',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const d=approach(traffic,2.2),crossings=traffic.crosswalks
  const a=createNpcActor(record('a',0),crossingPoint(c,0,-2.8),[],'test')
  const goal=crossingPoint(c,0,waitingEdge)
  assert.equal(crossings.walk(a,goal,traffic),false)
  assert.ok(a.crossingState.entered&&!a.crossingState.waiting)
  assert.equal(crossings.stats().crossingReservations,1)
  assert.ok(Number.isFinite(crossings.clearance(d,2)))
  // If a car is also already on the stripe, it can only clear subject to
  // the normal live person guard; the walker never loses their claim.
  approach(traffic,0);traffic.steps++
  assert.equal(crossings.walk(a,goal,traffic),false)
  assert.ok(a.crossingState.entered&&!a.crossingState.waiting)
  assert.equal(crossings.stats().crossingReservations,1)
  crossings.beginWalkerTick(a);crossings.endWalkerTick(a)
  assert.equal(crossings.stats().crossingReservations,1,'a pedestrian pausing inside retains priority')
  Object.assign(a.p,goal);crossings.refresh()
  assert.equal(crossings.stats().crossingReservations,0)
  assert.equal(crossings.stats().legalCrossings,1)
})

test('a car that cannot brake before the stripe clears first, a stationary or departing car does not take priority',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const crossings=traffic.crosswalks,d=approach(traffic,4)
  const a=createNpcActor(record('a',0),crossingPoint(c,0,-waitingEdge),[],'test'),goal=crossingPoint(c,0,waitingEdge)
  d.car.speed=7
  assert.ok(!occupiesCrosswalk(c,d.car))
  assert.equal(crossings.walk(a,goal,traffic),true)
  assert.equal(a.crossingState.blocker,d.car)
  d.car.yaw+=Math.PI;traffic.steps++
  assert.equal(crossings.walk(a,goal,traffic),false,'departing car no longer claims the stripe')
  assert.equal(crossings.stats().crossingReservations,1)
})

test('an admitted curbside pedestrian changing direction cancels its claim immediately',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),0,w.villages)
  const a=createNpcActor(record('a',0),crossingPoint(c,0,-waitingEdge),[],'test')
  const crossings=traffic.crosswalks
  assert.equal(crossings.walk(a,crossingPoint(c,0,waitingEdge),traffic),false)
  assert.equal(crossings.stats().crossingReservations,1)
  assert.equal(crossings.walk(a,crossingPoint(c,1,-waitingEdge),traffic),false)
  assert.equal(crossings.stats().crossingReservations,0)
})

test('B counts a direct mutual wait on a marked stripe as well as ordinary pedestrian yielding',()=>{
  const w=flat(),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages),d=traffic.drivers[0]
  const a=createNpcActor(record('a',0),{x:0,y:18,z:0},[],'test')
  a.vehicleAvoidance={waiting:true,car:d.car};d.crosswalkBlocker=a;d.reason='crosswalk'
  traffic.diagnosing=true
  assert.equal(traffic.stats().pedestrianMutualWaits,1)
  traffic.diagnosing=false
  assert.equal(traffic.stats().pedestrianMutualWaits,0)
})

test('a car waiting for a junction reservation stops outside its approach stripe',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3)
  const traffic=new Traffic(buildTrafficNetwork(w.villages),2,w.villages)
  const d=approach(traffic,10),other=traffic.drivers[1]
  traffic.locks.set(d.lane.to,{d:other,clearAt:null})
  traffic.junctions(traffic.queues())
  const run=traffic.byLane.get(d.lane.id).run
  assert.equal(d.junctionFree,Math.max(0,10-run.stopMargin))
  assert.ok(!overlapsCrosswalk(c,d.ahead(d.junctionFree)))
  assert.ok(overlapsCrosswalk(c,d.ahead(10)),'the old lane endpoint itself overlaps the stripe')
})
test('skewed intersection uses an earlier stop line when its sidewalk corner lies further out',()=>{
  const angle=Math.PI/3,u=Math.cos(angle),v=Math.sin(angle)
  const village={y:18,roads:[road(-30,0,60),road(30,0,60),road(-30*u,-30*v,60,angle),road(30*u,30*v,60,angle)]}
  generateCrosswalks([village])
  assert.equal(village.crosswalks.length,4)
  const c=village.crosswalks.find(c=>c.x>3&&Math.abs(c.z)<.01)
  const traffic=new Traffic(buildTrafficNetwork([village]),2,[village]),d=approach(traffic,12)
  const run=traffic.byLane.get(d.lane.id).run
  assert.ok(run.stopMargin>3.2)
  traffic.locks.set(d.lane.to,{d:traffic.drivers[1],clearAt:null})
  traffic.junctions(traffic.queues())
  assert.ok(!overlapsCrosswalk(c,d.ahead(d.junctionFree)))
  assert.ok(overlapsCrosswalk(c,d.ahead(12-3.2)),'original fixed stop margin would block the stripe')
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
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3),traffic=new Traffic(buildTrafficNetwork(w.villages),0,w.villages)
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

function coveredCrossing({reverse=false,long=false,protectedNext=false,final=false,marked=true,uncommitted=false}={}){
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3)
  if(!marked)w.villages[0].crosswalks=[]
  const traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages),nearby=new NearbyResidents()
  const d=approach(traffic,uncommitted?2.2:0),point=(along,across)=>({...crossingPoint(c,along,across),outdoor:true})
  // The walker is already crossing; a car physically occupies a later
  // route vertex. One alternative rejoin leads to the other sidewalk.
  const x=uncommitted?.65:0
  const start=point(x,0),covered=point(x,-1.5),end=point(x,-waitingEdge)
  const tail=point(long?20:x+1,-waitingEdge)
  const route=final?[start,covered]:protectedNext?[start,covered,{...end,stair:true},tail]:
    long?[start,covered,point(0,-20)]:[start,covered,end,tail]
  if(reverse)route.reverse()
  const a=createNpcActor(record('a',0),start,[],'test'),direction=reverse?-1:1,memory={}
  const island={world:w,openDoors:new Set(),fleet:{traffic,overlaps:(x,y,z)=>traffic.overlaps(x,y,z)},
    nearbyResidents:nearby,npcStepTicks:2}
  const actors=new Map([[a.id,a]])
  const walk=()=>{
    const before={...a.p};nearby.advance(actors,2)
    traffic.crosswalks.beginWalkerTick(a)
    const result=npcActions.walkRoute.run({island,actor:a,step:{route:'trip',direction,label:'Walking'},bindings:{trip:route},memory})
    traffic.crosswalks.endWalkerTick(a)
    assert.ok(Math.hypot(a.p.x-before.x,a.p.z-before.z)<=a.walkingSpeed*2*tick+1e-8,'no teleport')
    assert.ok(!carContains(d.car,a.p),'no vehicle overlap')
    return result
  }
  return {a,d,c,traffic,nearby,walk,route,memory,island,covered,tail,direction}
}
for(const reverse of [false,true])test(`a covered marked-crosswalk intermediate waypoint is bypassed in the ${reverse?'reverse':'forward'} route direction`,()=>{
  const {a,traffic,nearby,d,walk,route,memory,covered,island}=coveredCrossing({reverse})
  const original=JSON.stringify(route),start=reverse?route.length-1:0,limit=reverse?0:route.length-1
  let result,started=false
  for(let i=0;i<60*25;i++){
    result=walk()
    if(traffic.crosswalkBypassPlans&&!started){
      started=true
      assert.equal(memory.index,start,'do not advance the route upon finding a path')
    }
    assert.ok(Math.hypot(a.p.x-covered.x,a.p.z-covered.z)>.2,'never visit occupied vertex')
    if(result==='done')break
  }
  assert.ok(started)
  assert.equal(result,'done')
  assert.equal(memory.index,limit)
  assert.equal(a.p.x,route[limit].x);assert.equal(a.p.z,route[limit].z)
  assert.equal(JSON.stringify(route),original)
  assert.ok(traffic.stats().crosswalkBypassRejoins>0)
  assert.equal(traffic.stats().crossingReservations,0)
  assert.equal(island.routeRecoveryStats?.pending.size??0,0)
  assert.equal(traffic.pedestrianRefuges,0)
  // Even though the car remained stopped and solid throughout the bypass,
  // its ordinary traffic logic can move on once the crossing is clear.
  nearby.refresh([a])
  const before=d.travelled
  for(let i=0;i<100;i++)traffic.step(members,nearby)
  assert.ok(d.travelled>before+1)
})
test('a long next segment rejoins at a real forward point without jumping to its remote endpoint',()=>{
  const {a,traffic,walk,route,memory}=coveredCrossing({long:true})
  for(let i=0;i<60*25&&!traffic.crosswalkBypassRejoins;i++){
    assert.notEqual(walk(),'done')
  }
  assert.equal(traffic.crosswalkBypassRejoins,1)
  assert.equal(memory.index,1)
  assert.equal(a.p.x,route[1].x)
  assert.ok(a.p.z<route[1].z&&a.p.z>route[2].z)
  let result
  for(let i=0;i<60*40;i++){result=walk();if(result==='done')break}
  assert.equal(result,'done')
  assert.equal(a.p.z,route[2].z)
})
for(const options of [{final:true},{protectedNext:true},{marked:false}])test(`a covered waypoint is not skipped for ${JSON.stringify(options)}`,()=>{
  const {a,traffic,walk,memory}=coveredCrossing(options)
  for(let i=0;i<600;i++){
    assert.notEqual(walk(),'done')
    if(a.vehicleAvoidance?.waiting)break
  }
  assert.equal(memory.index,0)
  assert.equal(traffic.crosswalkBypassPlans,0)
  assert.equal(traffic.crosswalkBypassRejoins,0)
})

test('a yielding car outside the stripe and a pedestrian with a covered waypoint both complete their crossing',()=>{
  const {a,c,d,traffic,nearby,walk,memory,route}=coveredCrossing({uncommitted:true})
  assert.ok(!occupiesCrosswalk(c,d.car))
  assert.ok(carContains(d.car,route[1]))
  let result,yielded=false,resumed=false
  for(let i=0;i<60*30;i++){
    if(result!=='done')result=walk()
    if(i%3===0){
      traffic.step(members,nearby,undefined,undefined,true)
      yielded ||= d.reason==='crosswalk'
      resumed ||= yielded&&d.car.speed>1
    }
    if(result==='done'&&resumed)break
  }
  assert.ok(yielded,'uncommitted car yields at stripe')
  assert.ok(resumed,'driver leaves under ordinary traffic rules')
  assert.equal(result,'done')
  assert.equal(memory.index,route.length-1)
  assert.equal(traffic.crosswalkBypassRejoins,1)
  assert.equal(traffic.stats().crossingReservations,0)
})

test('a second solid car across every forward anchor leaves the original route intact',()=>{
  const {a,d,traffic,walk,route,memory}=coveredCrossing()
  const second={...d.car,id:99,x:route[2].x+.5,z:route[2].z}
  traffic.cars.push(second);traffic.grid.set(second)
  const original=JSON.stringify(route)
  for(let i=0;i<600;i++){
    assert.notEqual(walk(),'done')
    assert.ok(!carContains(second,a.p))
    if(a.vehicleAvoidance?.waiting)break
  }
  assert.ok(traffic.crosswalkBypassAttempts>0)
  assert.equal(traffic.crosswalkBypassPlans,0)
  assert.equal(traffic.crosswalkBypassRejoins,0)
  assert.equal(memory.index,0)
  assert.equal(JSON.stringify(route),original)
})
