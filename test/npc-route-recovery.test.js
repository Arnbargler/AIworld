import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { PathfindingQueue } from '../pathfinding.js'
import { createNpcActor } from '../npc-controller.js'
import { npcActions } from '../npc-actions.js'
import { recoverWalk,recoveryStats,beginRecoveryTick,endRecoveryTick,protectedEdge } from '../npc-route-recovery.js'
import { worldPoint,recoveryRoute,standingPoint,outdoorRoute,navigationStep } from '../navigation.js'
import { siteBlocked,localPoint,doorId } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { tick } from '../client/movement.js'

const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const human=(id,p)=>createNpcActor({id,species:'human'},p,[],'Meadow')
const p=(x,z=0)=>({x,y:0,z})

test('a blocked Lantern server walks around the real table and chairs, rejoins exactly and keeps the route immutable',async t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,familyRestaurant2:1})
  island.pathfinding=new PathfindingQueue(island.world,[])
  t.after(()=>island.close())
  const site=island.world.familyRestaurant2[0],start=worldPoint(site,-2,.0625,.05),end=worldPoint(site,2,.0625,.05)
  const actor=human('server',start),route=[start,end],original=JSON.stringify(route),memory={}
  island.npcActors.set(actor.id,actor)
  island.npcStepTicks=2
  let blocked=false,planning=false,detoured=false,done=false
  for(let n=0;n<900;n++) {
    const before={...actor.p}
    beginRecoveryTick(actor)
    const result=npcActions.walkRoute.run({island,actor,step:{route:'round',direction:1,label:'Serving tables'},bindings:{round:route},memory})
    endRecoveryTick(island,actor)
    const q=localPoint(site,actor.p.x,actor.p.z)
    assert.ok(!siteBlocked(site,q.x,q.z,actor.p.y-site.y,island.openDoors),'never enters furniture')
    assert.ok(dist(before,actor.p)<=actor.walkingSpeed*2*tick+1e-7,'never jumps')
    blocked ||= actor.state==='Route blocked'
    planning ||= actor.state==='Recovering route'
    detoured ||= Math.abs(actor.p.z-start.z)>.6
    if(actor.routeRecovery?.job?.state==='pending')await actor.routeRecovery.job.done
    if(result==='done'){done=true;break}
  }
  assert.ok(blocked&&planning&&detoured&&done)
  assert.ok(dist(actor.p,end)<1e-6)
  assert.equal(JSON.stringify(route),original)
  assert.deepEqual(island.routeRecoveryStats.snapshot(),{stuck:0,pending:0,recovered:1,failed:0,fan:0,grid:1,bridge:0,outdoor:0,escapes:0})
  assert.equal(island.pathfinding.stats(true).kinds.recoverRoute.searches,1)
})

test('recovery respects closed and open-but-protected doorways, and avoids snapshotted vehicles',t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,familyRestaurant2:1})
  t.after(()=>island.close())
  const site=island.world.familyRestaurant2[0],start=worldPoint(site,0,.0625,7.15),end=worldPoint(site,0,0,8.85)
  assert.equal(recoveryRoute(island.world,{start,targets:[{index:1,next:end}],openDoors:[doorId(site,0)]}),undefined)
  const a=worldPoint(site,-3,0,9.5),b=worldPoint(site,3,0,9.5)
  const vehicle=worldPoint(site,0,0,9.5)
  const detour=recoveryRoute(island.world,{start:a,targets:[{index:1,next:b}],vehicles:[vehicle]})
  assert.ok(detour?.route.length>2,'detour around the vehicle')
  assert.equal(detour.kind,'fan')
  for(let i=1;i<detour.route.length;i++) {
    const from=detour.route[i-1],to=detour.route[i]
    for(let j=0;j<=20;j++)assert.ok(dist({x:from.x+(to.x-from.x)*j/20,z:from.z+(to.z-from.z)*j/20},vehicle)>=1.3)
  }
})

function stalledFixture() {
  const stats=recoveryStats(),requests=[]
  const island={npcStepTicks:2,openDoors:new Set(),fleet:{vehicles:[]},routeRecoveryStats:stats,
    pathfinding:{request(kind,data){const job={state:'pending',kind,data};requests.push(job);return job},
      cancel(job){if(job.state==='pending')job.state='cancelled'}}}
  return {island,stats,requests}
}
test('recovery escalates at 0.5/0.75/5/10 seconds at both NPC rates and never skips protected edges',()=>{
  for(const dt of [1,2]) {
    const {island,stats,requests}=stalledFixture();island.npcStepTicks=dt
    const route=[p(0),p(2),p(4),{...p(6),door:'gate'},p(8),{...p(10),stair:true},p(12)]
    const actor=human('walker',route[0]),memory={},move=()=> 'blocked'
    let at=0,exhausted=0
    for(let i=0;i<120*12/dt;i++) {
      at+=dt
      const outcome=recoverWalk(island,actor,route,0,1,route.length-1,memory,move)
      if(outcome.exhausted){exhausted++;assert.ok(at>=1200)}
      if(at===60)assert.equal(stats.snapshot().stuck,1)
      for(const job of requests)if(job.state==='pending')job.state='ready'
      if(at===90)assert.equal(requests.length,1)
      if(at===600)assert.equal(requests.length,2)
      if(at===1200)assert.equal(requests.length,3)
    }
    assert.deepEqual(requests.map(j=>j.data.targets[0].index),[1,2,2])
    assert.equal(stats.snapshot().failed,1)
    assert.equal(exhausted,1,'exhaustion is signalled once, not on every blocked tick')
    assert.equal(stats.snapshot().recovered,0)
    assert.equal(stats.snapshot().pending,0)
    assert.equal(protectedEdge(route,2,3),true)
    assert.equal(protectedEdge(route,3,2),true)
    assert.ok(protectedEdge(route,4,5))
    assert.ok(protectedEdge([p(0),{...p(2),elevator:'lift'}],0,1))
  }
})

test('persistent routes may keep retrying, and progress on the exhaustion tick suppresses abandonment',()=>{
  for(const dt of [1,2]){
    const {island,stats,requests}=stalledFixture();island.npcStepTicks=dt
    const route=[p(0),p(2)],actor=human('walker',route[0]),memory={},events=[]
    for(let i=0;i<120*35/dt;i++){
      const outcome=recoverWalk(island,actor,route,0,1,1,memory,()=> 'blocked')
      for(const job of requests)if(job.state==='pending')job.state='ready'
      if(outcome.exhausted)events.push(i*dt/120)
    }
    assert.equal(events.length,2,'fixed routes still get another bounded recovery cycle')
    assert.equal(stats.snapshot().stuck,1)
    assert.equal(memory.routeProgress.index,0)
    assert.equal(actor.p.x,0)
    const fixture=stalledFixture()
    fixture.island.npcStepTicks=dt
    const a=human('clearing',route[0]),m={}
    for(let i=0;i<120*12/dt;i++){
      const outcome=recoverWalk(fixture.island,a,route,0,1,1,m,()=>{
        // The obstruction clears on the very tick that the last worker
        // result exhausts recovery. Prefer real progress over the event.
        if(a.routeRecovery?.failed){a.p.x+=.1;return 'moving'}
        return 'blocked'
      })
      for(const job of fixture.requests)if(job.state==='pending')job.state='ready'
      assert.ok(!outcome.exhausted)
      if(a.p.x>0)break
    }
    assert.ok(a.p.x>0)
    assert.equal(fixture.stats.snapshot().stuck,0)
  }
})

test('reverse recovery stops before the outbound door edge; a later rejoin only advances on arrival',()=>{
  const {island,stats,requests}=stalledFixture()
  const route=[p(0),{...p(2),door:'gate'},p(4),p(6),p(8)]
  const actor=human('walker',route[4]),memory={}
  for(let i=0;i<300;i++) {
    recoverWalk(island,actor,route,4,-1,0,memory,()=> 'blocked')
    if(requests.length===1)requests[0].state='ready'
  }
  const job=requests[1]
  assert.ok(job)
  assert.equal(job.data.targets[0].index,1,'stop on the near side of door')
  job.result={route:[p(8),p(7,1),p(2)],index:1};job.state='ready'
  let r=recoverWalk(island,actor,route,4,-1,0,memory,()=> 'moving')
  assert.equal(r.result,'recovering')
  assert.equal(r.index,3,'original next remains authoritative before rejoin')
  const walk=goal=>{Object.assign(actor.p,goal);return 'reached'}
  r=recoverWalk(island,actor,route,4,-1,0,memory,walk)
  assert.equal(r.result,'recovering')
  r=recoverWalk(island,actor,route,4,-1,0,memory,walk)
  assert.equal(r.result,'reached')
  assert.equal(r.index,1)
  assert.equal(stats.snapshot().recovered,1)
})

test('recovery jobs are capped, cancelled on interruption and do not run while traversing doors',()=>{
  const {island,stats,requests}=stalledFixture(),route=[p(0),p(2)]
  const actors=Array.from({length:10},(_,i)=>[human('walker'+i,route[0]),{}])
  for(let n=0;n<125;n++)for(const [a,m] of actors)recoverWalk(island,a,route,0,1,1,m,()=> 'blocked')
  assert.equal(requests.length,4)
  assert.equal(stats.snapshot().pending,4)
  assert.equal(stats.snapshot().stuck,10)
  for(const [a] of actors){beginRecoveryTick(a);endRecoveryTick(island,a)}
  assert.ok(requests.every(job=>job.state==='cancelled'))
  assert.equal(stats.snapshot().pending,0)
  assert.equal(stats.snapshot().stuck,0)
  const door=[p(0),{...p(2),door:'locked'}],actor=human('door',door[0]),memory={}
  for(let n=0;n<700;n++)recoverWalk(island,actor,door,0,1,1,memory,()=> 'blocked',true)
  assert.equal(requests.length,4,'no search around a protected door')
  assert.equal(stats.snapshot().failed,1)
})

test('a transient blockage is counted recovered only when the actual waypoint is reached',()=>{
  const {island,stats}=stalledFixture(),route=[p(0),p(2)],actor=human('walker',route[0]),memory={}
  for(let n=0;n<35;n++)recoverWalk(island,actor,route,0,1,1,memory,()=> 'blocked')
  assert.equal(stats.snapshot().stuck,1)
  recoverWalk(island,actor,route,0,1,1,memory,()=> {actor.p.x+=.1;return 'moving'})
  assert.equal(stats.snapshot().stuck,0)
  assert.equal(stats.snapshot().recovered,0)
  recoverWalk(island,actor,route,0,1,1,memory,goal=> {Object.assign(actor.p,goal);return 'reached'})
  assert.equal(stats.snapshot().recovered,1)
})

test('outdoor recovery bridges the real wall-clearance gap without teleporting',t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,familyRestaurant2:1})
  t.after(()=>island.close())
  const world=island.world,site=world.familyRestaurant2[0],half=lowRiseDesigns[site.type].plan.width/2
  const terrain=(x,z)=>{
    const p=worldPoint(site,x,0,z)
    return standingPoint(world,p.x,p.z,ground(world.heights,p.x,p.z),island.openDoors)
  }
  const start=terrain(half+.47,0),end=terrain(half+24,0)
  assert.ok(start&&end)
  assert.equal(outdoorRoute(world,start,end,false),undefined,'strict search rejects a legal wall-hugging start')
  const result=recoveryRoute(world,{start,targets:[{index:1,next:end}],long:true})
  assert.equal(result?.kind,'bridge')
  assert.deepEqual(result.route[0],start)
  assert.equal(result.index,1)
  const actor={...start}
  for(const goal of result.route.slice(1)) {
    let reached=false
    for(let n=0;n<3000;n++) {
      const before={...actor}
      reached=navigationStep(world,actor,goal,.025,island.openDoors)
      assert.ok(dist(before,actor)<=.025001,'no teleport')
      assert.ok(reached||dist(actor,before)>0,'every walking step is collision-valid')
      if(reached)break
    }
    assert.ok(reached)
  }
  assert.ok(dist(actor,end)<1e-6)
})

test('a temporary escape is collision checked and avoids recently visited positions',t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,familyRestaurant2:1})
  t.after(()=>island.close())
  const site=island.world.familyRestaurant2[0],start=worldPoint(site,-3,0,9.5),vehicle=worldPoint(site,0,0,9.5)
  const query={start,targets:[{index:1,next:vehicle}],vehicles:[vehicle],allowEscape:true}
  const first=recoveryRoute(island.world,query)
  assert.equal(first?.kind,'escape')
  const goal=first.route.at(-1)
  assert.equal(first.index,undefined)
  for(let i=0;i<=50;i++)assert.ok(dist({x:start.x+(goal.x-start.x)*i/50,z:start.z+(goal.z-start.z)*i/50},vehicle)>=1.3)
  const second=recoveryRoute(island.world,{...query,visited:[goal,start]})
  assert.equal(second?.kind,'escape')
  assert.ok(dist(second.route.at(-1),goal)>.75)
  assert.equal(recoveryRoute(island.world,{...query,allowEscape:false}),undefined)
})

test('walking an escape preserves the original route and only counts a genuine rejoin',()=>{
  const {island,stats,requests}=stalledFixture(),route=[p(0),p(2)],actor=human('walker',route[0]),memory={}
  for(let n=0;n<610;n++) {
    recoverWalk(island,actor,route,0,1,1,memory,()=> 'blocked')
    if(requests.length<3&&requests.at(-1))requests.at(-1).state='ready'
  }
  const job=requests[2]
  assert.ok(job.data.allowEscape)
  job.result={route:[p(0),p(-1,1)],kind:'escape'};job.state='ready'
  const walk=goal=>{Object.assign(actor.p,goal);return 'reached'}
  const moved=recoverWalk(island,actor,route,0,1,1,memory,walk)
  assert.equal(moved.result,'recovering')
  assert.equal(moved.index,1)
  assert.equal(stats.snapshot().escapes,1)
  assert.equal(stats.snapshot().recovered,0)
  assert.equal(stats.snapshot().stuck,1)
  recoverWalk(island,actor,route,0,1,1,memory,()=> assert.fail('do not walk back into the obstruction while replanning'))
  const rejoin=requests[3]
  assert.deepEqual(rejoin.data.start,p(-1,1))
  assert.deepEqual(rejoin.data.visited,[p(0),p(-1,1)])
  rejoin.result={route:[p(-1,1),p(2)],index:1,kind:'fan'};rejoin.state='ready'
  const done=recoverWalk(island,actor,route,0,1,1,memory,walk)
  assert.equal(done.result,'reached')
  assert.equal(stats.snapshot().recovered,1)
  assert.equal(stats.snapshot().fan,1)
  assert.equal(stats.snapshot().stuck,0)
})

test('static furniture covering an intermediate route point can be bypassed in the first worker request',async t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,familyRestaurant2:1})
  island.pathfinding=new PathfindingQueue(island.world,[])
  t.after(()=>island.close())
  const site=island.world.familyRestaurant2[0],start=worldPoint(site,-2,.0625,.05),end=worldPoint(site,2,.0625,.05)
  const blocked=worldPoint(site,0,.0625,.05)
  const q=localPoint(site,blocked.x,blocked.z)
  assert.ok(siteBlocked(site,q.x,q.z,blocked.y-site.y,island.openDoors))
  const actor=human('covered-server',start),route=[start,blocked,end],original=JSON.stringify(route),memory={}
  island.npcActors.set(actor.id,actor);island.npcStepTicks=2
  let result
  for(let n=0;n<900;n++){
    const before={...actor.p}
    beginRecoveryTick(actor)
    result=npcActions.walkRoute.run({island,actor,step:{route:'round',direction:1,label:'Serving tables'},bindings:{round:route},memory})
    endRecoveryTick(island,actor)
    const q=localPoint(site,actor.p.x,actor.p.z)
    assert.ok(!siteBlocked(site,q.x,q.z,actor.p.y-site.y,island.openDoors))
    assert.ok(dist(before,actor.p)<=actor.walkingSpeed*2*tick+1e-7)
    if(actor.routeRecovery?.job?.state==='pending')await actor.routeRecovery.job.done
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.ok(dist(actor.p,end)<1e-5)
  assert.equal(JSON.stringify(route),original)
  assert.equal(island.pathfinding.stats(true).kinds.recoverRoute.searches,1)
})
