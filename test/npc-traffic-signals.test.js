import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { generateTrafficSignals } from '../client/traffic-signal-layout.js'
import { generateCrosswalks,crossingPoint,curb,waitingEdge } from '../crosswalks.js'
import { buildTrafficNetwork } from '../traffic-network.js'
import { Traffic,carContains } from '../traffic.js'
import { turnKind } from '../traffic-signals.js'
import { NearbyResidents } from '../npc-nearby.js'
import { npcActions,walkPoint } from '../npc-actions.js'
import { createNpcActor } from '../npc-controller.js'
import { redLightViolationChance } from '../npc-personality.js'
import { recoveryStats } from '../npc-route-recovery.js'

const road=(x,z,length,angle=0)=>({x,z,length,angle})
const world=generate('Pedestrian signal test',{spacing:4,cities:0,lakes:0,houses:0,bungalows:0,population:0})
world.heights.fill(18);world.levels.fill(0);world.props=[];world.dirtPaths=[]
world.villages=[{y:18,paths:[],roads:[road(-30,0,60),road(30,0,60),road(0,-30,60,Math.PI/2),road(0,30,60,Math.PI/2)]}]
generateCrosswalks(world.villages)
world.trafficSignals=generateTrafficSignals(world.villages,100,world.seed)
world.busService={routes:[],requested:0,unserved:0}
const graph=buildTrafficNetwork(world.villages)
const crossing=world.villages[0].crosswalks.find(c=>c.x>3)
const start=crossingPoint(crossing,0,-waitingEdge),end=crossingPoint(crossing,0,waitingEdge)
function fixture(traits={scofflaw:10},id='walker',species='human',from=start){
  const traffic=new Traffic(graph,0,world.villages,world)
  const n=[...traffic.signals.nodes.values()][0]
  const blockedGroup=n.groups.findIndex(g=>g.some(a=>a.x>.99))
  n.group=blockedGroup;n.stage='green'
  const actor=createNpcActor({id,species,traits},from,[],world.seed)
  const island={world,fleet:{traffic,overlaps:()=>false},openDoors:new Set(),npcStepTicks:2,
    routeRecoveryStats:recoveryStats(),litter:null}
  return {traffic,n,blockedGroup,actor,island}
}
function runner(f,trip=[start,end]){
  const memory={}
  return ()=>npcActions.walkRoute.run({island:f.island,actor:f.actor,step:{route:'trip',direction:1,label:'Walking'},bindings:{trip},memory})
}
test('legal walkers wait off asphalt, never replan or reroll, and resume on parallel green',()=>{
  const f=fixture(),{traffic,n,blockedGroup,actor,island}=f,step=runner(f)
  for(let i=0;i<60*35;i++)assert.equal(step(),'running')
  assert.equal(actor.state,'Waiting for traffic light')
  assert.ok(!traffic.roads.onPavement(actor.p))
  assert.ok(Math.abs(actor.p.z)>=curb+.4,'stand back from actual road edge')
  assert.equal(island.routeRecoveryStats.active.size,0)
  assert.equal(island.routeRecoveryStats.failed,0)
  assert.equal(actor.signalVisits,1)
  assert.equal(traffic.pedestrianSignals.waits,1)
  assert.ok(traffic.pedestrianSignals.waitSeconds>30)
  n.stage='amber';for(let i=0;i<60;i++)step()
  assert.equal(actor.state,'Waiting for traffic light')
  n.stage='allred';for(let i=0;i<60;i++)step()
  assert.equal(actor.state,'Waiting for traffic light')
  n.stage='green';n.group=1-blockedGroup
  let entered=false,done=false
  for(let i=0;i<600;i++){
    done=step()==='done'
    if(traffic.roads.onPavement(actor.p)&&!entered){
      entered=true
      // A change while already crossing must not strand the pedestrian.
      n.stage='amber'
    }
    if(done)break
  }
  assert.ok(entered&&done)
  assert.equal(traffic.pedestrianSignals.entries,1)
  assert.equal(traffic.pedestrianSignals.violations,0)
  assert.equal(actor.signalVisits,1)
})
test('the opposite stripe group, nearby unmarked crossings and disabled signals behave correctly',()=>{
  const f=fixture()
  const side=crossingPoint(crossing,2,-waitingEdge),opposite=crossingPoint(crossing,2,waitingEdge)
  Object.assign(f.actor.p,side)
  const step=runner(f,[side,opposite])
  for(let i=0;i<300;i++)step()
  assert.equal(f.actor.state,'Waiting for traffic light','unmarked shortcut near the same junction obeys the signal')
  f.traffic.signals.setEnabled(false,0)
  let result
  for(let i=0;i<600;i++){result=step();if(result==='done')break}
  assert.equal(result,'done')
  assert.equal(f.traffic.pedestrianSignals.violations,0)
  const other=world.villages[0].crosswalks.find(c=>c.z>3)
  const a=crossingPoint(other,0,-waitingEdge),b=crossingPoint(other,0,waitingEdge)
  const g=fixture(undefined,'other','human',a),cross=runner(g,[a,b])
  for(let i=0;i<600;i++){result=cross();if(result==='done')break}
  assert.equal(result,'done','road perpendicular to green traffic can be crossed')
  assert.equal(g.traffic.pedestrianSignals.entries,1)
})
test('high scofflaw needs aligned traits; violation is rare and stable across an encounter',()=>{
  assert.equal(redLightViolationChance({traits:{scofflaw:74,restlessness:100,adventurousness:100}}),0)
  assert.equal(redLightViolationChance({traits:{scofflaw:100,restlessness:30,adventurousness:30,punctuality:100}}),0)
  const traits={scofflaw:100,restlessness:100,adventurousness:100,punctuality:100}
  const f=fixture(traits),s=f.traffic.pedestrianSignals
  let violator=null,violations=0
  for(let i=0;i<200;i++){
    const a={id:'risk'+i,record:{id:'risk'+i,species:'human',traits}}
    const result=s.disobeys(a,f.n)
    for(let j=0;j<10;j++)assert.equal(s.disobeys(a,f.n),result)
    assert.equal(a.signalVisits,1)
    if(result){violations++;violator=a.id}
  }
  assert.ok(violations>20&&violations<90)
  const g=fixture(traits,violator),step=runner(g)
  let done=false
  for(let i=0;i<600;i++){if(step()==='done'){done=true;break}}
  assert.ok(done)
  assert.equal(g.traffic.pedestrianSignals.violations,1)
  assert.equal(g.traffic.pedestrianSignals.entries,0)
  assert.equal(g.actor.signalVisits,1)
  // A permitted red crossing does not bypass the existing physical veto.
  const h=fixture(traits,violator)
  h.island.fleet.overlaps=(x,y,z)=>Math.abs(z)<2
  for(let i=0;i<300;i++)walkPoint(h.island,h.actor,end)
  assert.ok(h.actor.p.z<=-2)
})
test('sidewalk-only, midblock, animals and upper-floor movement are not signal-gated',()=>{
  const f=fixture(),p=f.actor.p
  const sidewalk={x:start.x+6,y:start.y,z:start.z}
  for(let i=0;i<600;i++)if(walkPoint(f.island,f.actor,sidewalk)==='reached')break
  assert.ok(Math.abs(p.x-sidewalk.x)<1e-5)
  assert.equal(f.traffic.pedestrianSignals.waits,0)
  const mid={x:20,y:18,z:-waitingEdge},other={...mid,z:waitingEdge}
  const g=fixture(undefined,'mid','human',mid)
  for(let i=0;i<600;i++)if(walkPoint(g.island,g.actor,other)==='reached')break
  assert.equal(g.actor.p.z,other.z)
  const h=fixture(undefined,'dog','dog')
  for(let i=0;i<600;i++)if(walkPoint(h.island,h.actor,end)==='reached')break
  assert.equal(h.actor.p.z,end.z)
  assert.equal(h.traffic.pedestrianSignals.waits,0)
  const s=f.traffic.pedestrianSignals
  assert.equal(s.admit(f.actor,{...start,y:22},{...start,y:22,z:-2.9},{...end,y:22},1/60,false),true)
})

test('a compliant curb waiter lets green traffic pass with intersection shutdown disabled',()=>{
  const f=fixture(),{actor,island}=f
  const t=new Traffic(graph,1,world.villages,world),n=[...t.signals.nodes.values()][0]
  n.group=f.blockedGroup;n.deadline=Infinity;t.stops.setRadius(0)
  island.fleet={traffic:t,overlaps:(x,y,z)=>t.overlaps(x,y,z)}
  island.nearbyResidents=new NearbyResidents()
  const residents=new Map([[actor.id,actor]]),members=new Map([[1,{p:{x:100,y:100,z:100,vehicleId:1}}]])
  island.npcActors=residents
  const step=runner(f)
  for(let i=0;i<60;i++){island.nearbyResidents.advance(residents,2);step()}
  assert.equal(actor.state,'Waiting for traffic light')
  const d=t.drivers[0],lane=graph.lanes.find(l=>l.to===graph.junctionPoints[0].id&&l.d[0]<-.99)
  d.lane=lane;d.turning=false;d.next=lane.turns.find(q=>turnKind(lane,graph.lanes[q.to])==='straight')
  d.distance=lane.length-20;d.car.speed=7;d.publish();d.cell=t.grid.set(d.car,d.cell)
  let min=Infinity
  for(let i=0;i<60*10&&!d.crossings;i++){
    island.nearbyResidents.advance(residents,2);step()
    if(i%3===0)t.step(members,island.nearbyResidents)
    min=Math.min(min,d.car.speed)
    assert.ok(!carContains(d.car,actor.p))
    assert.ok(!t.roads.onPavement(actor.p))
  }
  assert.ok(d.crossings,'green car passes the waiting pedestrian')
  assert.ok(min>2,'curb waiter should not stop green traffic')
  assert.equal(actor.state,'Waiting for traffic light')
})
