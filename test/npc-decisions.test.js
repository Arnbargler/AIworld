import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { createNpcActor,advanceNpc } from '../npc-controller.js'
import { skipNpcDecision,decisionPeriodTicks } from '../npc-decisions.js'
import { npcActions } from '../npc-actions.js'
import { npcActivities } from '../npc-activities.js'
import { secondsAtMinute,scheduleClock } from '../npc-schedule.js'
import { joinGround } from '../fixtures/players.js'
import { tick } from '../client/movement.js'
import { serverProfile } from '../server-profile.js'

const actor=id=>createNpcActor({species:'human',id},{x:0,y:0,z:0},[],'Meadow')
const config={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:1,bungalows:0,population:2}

test('failed idle retries occupy stable 10 Hz slots, only after the original cooldown at both NPC rates',()=>{
  for(const stride of [1,2]) {
    const island={separatedNpcDecisions:true,npcStepTicks:stride,worldTime:()=>secondsAtMinute(800)+.1}
    const population=Array.from({length:1000},(_,i)=>actor('npc:resident:'+String(i).padStart(4,'0')))
    const counts=Array(decisionPeriodTicks/stride).fill(0)
    for(const a of population) {
      advanceNpc(island,a)
      assert.equal(a.cooldown,120)
      for(let t=0;t<120;t+=stride)assert.equal(skipNpcDecision(island,a,800,island.worldTime(),t+stride),'deadline')
      assert.equal(a.cooldown,0)
      let slots=0
      while(skipNpcDecision(island,a,800,island.worldTime(),120+(slots+1)*stride)==='staggered')slots++
      assert.ok(slots<counts.length)
      counts[slots]++
      assert.equal(a.choiceCount,0)
    }
    assert.ok(counts.every(n=>n>0&&n<1000/counts.length*1.3),String(counts))
  }
})

test('new civil minute, due schedule, pending leisure, override and movement bypass stagger',()=>{
  const island={separatedNpcDecisions:true,npcStepTicks:2}
  for(const key of ['newMinute','scheduleNext','leisurePlanning','command','conversation','socialOuting','override','point','routeRecovery','next','elevatorTrip','activity']){
    const a=actor(key)
    a.decisionRetryMinute=800;a.decisionPhase=0
    assert.equal(skipNpcDecision(island,a,800,0,2),'staggered') // no possible slot until tick 12
    if(key==='scheduleNext')a.scheduleNext={minute:800}
    else if(key!=='newMinute')a[key]={}
    assert.equal(skipNpcDecision(island,a,key==='newMinute'?801:800,0,2),false,key)
  }
})

test('unhoused pending route and retry gates wake on real result or original deadline',()=>{
  const island={separatedNpcDecisions:true}
  const a=actor('unhoused')
  a.unhoused={phase:'idle',next:50,queueRetryAt:55}
  assert.equal(skipNpcDecision(island,a,800,54,1),'deadline')
  assert.equal(skipNpcDecision(island,a,800,55,2),false)
  a.unhoused={phase:'planning',job:{state:'pending'},requested:60}
  assert.equal(skipNpcDecision(island,a,800,150,1),'pending')
  assert.equal(skipNpcDecision(island,a,800,150.01,2),false)
  a.unhoused.job.state='ready'
  assert.equal(skipNpcDecision(island,a,800,61,1),false)
  a.unhoused.phase='walking';a.unhoused.job.state='pending'
  assert.equal(skipNpcDecision(island,a,800,61,1),false)
  const b=actor('inspection')
  b.action='inspectSurroundings';b.activity={bindings:{deadline:100}}
  b.actionState={phase:'planning',handle:{state:'pending'}}
  assert.equal(skipNpcDecision(island,b,800,84,1),'pending')
  assert.equal(skipNpcDecision(island,b,800,85,1),false)
  b.actionState.handle.state='ready'
  assert.equal(skipNpcDecision(island,b,800,84,1),false)
})

test('settled standing post wakes at original lunch minute and never defers active rounds or changed pose',()=>{
  let now=secondsAtMinute(800)+.1
  const island={separatedNpcDecisions:true,restingNpcEvents:false,worldTime:()=>now}
  const a=createNpcActor({species:'human',id:'worker',schedule:{work:{depart:700,end:1100},lunch:{depart:900,end:950,seconds:60}}},
    {x:0,y:0,z:0},[],'Meadow')
  a.work={target:'counter',slot:'1'}
  a.action='doWork';a.actionState={phase:'base',baseLitterChecked:true}
  const station={target:'counter',slot:'1',pose:'standing',point:{x:0,y:0,z:0},anchor:[0,0,0],workPose:'cashier'}
  a.activity={option:{activity:'workShift'},activity:npcActivities.workShift,bindings:{station,untilMinute:1100}}
  const run=()=>npcActions.doWork.run({island,actor:a,step:{station:'station',until:'untilMinute'},bindings:a.activity.bindings,memory:a.actionState})
  assert.equal(run(),'running')
  assert.equal(skipNpcDecision(island,a,899,now,1),'deadline')
  a.p.x=.1
  assert.equal(skipNpcDecision(island,a,899,now,2),false)
  assert.equal(run(),'running')
  now=secondsAtMinute(900)+.1
  assert.equal(skipNpcDecision(island,a,scheduleClock(now).absolute,now,3),false)
  assert.equal(run(),'running')
  assert.equal(a.actionState.phase,'break')
  assert.equal(a.lunch.destination,'Workplace')
  now=secondsAtMinute(800)+.1
  a.actionState={phase:'base',baseLitterChecked:true,pause:600,lunchDone:true}
  station.rounds=[{}]
  assert.equal(run(),'running')
  assert.equal(a.actionState.pause,599)
  assert.equal(a.decisionWait,null)
  assert.equal(skipNpcDecision(island,a,800,now,4),false)
})

test('real Island ticks match walking poses and idle cooldowns with decisions on/off, including live rate switch',t=>{
  let now=secondsAtMinute(800)+.1
  const pair=[true,false].map(enabled=>{
    const island=new Island(()=>0)
    t.after(()=>island.close())
    island.build('Meadow',config);const host=joinGround(island)
    island.worldTime=()=>now;island.separatedNpcDecisions=enabled;island.restingNpcEvents=false
    const [walker,idler]=[...island.npcActors.values()]
    assert.ok(walker&&idler)
    const home=walker.opportunities[0].bindings
    const route=home.homeSeats[0].route
    Object.assign(walker.p,route[0])
    walker.activity={option:{activity:'testWalk'},activity:{steps:[{action:'walkRoute',route:'trip',direction:1,label:'Walking test'}],cooldownSeconds:60},bindings:{trip:route}}
    walker.stepIndex=0;walker.action='walkRoute';walker.activityId='testWalk';walker.state='Walking test';walker.actionState={}
    idler.cooldown=4000
    return {island,host,walker,idler}
  })
  let skips=0,moves=0
  for(let i=0;i<240;i++) {
    if(i===83)for(const {island,host} of pair)assert.ok(island.command(host,{type:'npcHz',hz:120,revision:island.revision}))
    now+=tick
    const p={},q={}
    const [a,b]=pair
    assert.equal(a.island.advance(p),b.island.advance(q))
    assert.deepEqual(a.island.snapshot().npcs,b.island.snapshot().npcs)
    assert.deepEqual(a.island.snapshot().offLights,b.island.snapshot().offLights)
    assert.equal(a.idler.cooldown,b.idler.cooldown)
    skips+=p.decisionDeadline??0;moves+=p.moved??0
    assert.equal(q.decisionDeadline??0,0)
  }
  assert.ok(skips>100);assert.ok(moves>10)
  const {island,host}=pair[0],guest=island.join()
  const toggle=(id,enabled)=>island.command(id,{type:'separatedNpcDecisions',enabled,revision:island.revision})
  assert.equal(toggle(guest,false),false)
  assert.equal(toggle(host,'false'),false)
  assert.equal(toggle(host,false),true)
  assert.equal(island.snapshot().separatedNpcDecisions,false)
  island.build('Meadow',{...config,population:0})
  assert.equal(island.snapshot().separatedNpcDecisions,false)
})

test('B decision timing partitions routine cost and samples saved counts independently',()=>{
  const profile=serverProfile(0)
  profile.recordStep(10,{controller:6,movement:2,steering:.5,decisionSelection:1.2,decisionGate:.3,
    decisionCalls:2,decisionDeadline:250,decisionPending:10,decisionStaggered:20},true)
  profile.recordStep(2,{},false)
  const r=profile.take(1000)
  assert.deepEqual(r.step.routine,[2,4])
  assert.deepEqual(r.npcDecision,{selection:[.6,1.2],action:[1.25,2.5],gate:[.15,.3]})
  assert.equal(r.counts.decisionDeadline,250)
  assert.equal(r.counts.decisionCalls,2)
})
