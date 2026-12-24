import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { npcActivities } from '../npc-activities.js'
import { createNpcActor,advanceNpc } from '../npc-controller.js'
import { armRest,skipRest,skipRestGestures } from '../npc-resting.js'
import { npcActions } from '../npc-actions.js'
import { advanceIdleGestures } from '../npc-idle-gestures.js'
import { advanceUnhoused } from '../npc-unhoused.js'
import { secondsAtMinute,scheduleClock } from '../npc-schedule.js'
import { joinGround } from '../fixtures/players.js'
import { tick } from '../client/movement.js'

function activity(actor,id,index,bindings,memory={}) {
  const definition=npcActivities[id]
  actor.activity={option:{activity:id},activity:definition,bindings}
  actor.activityId=id;actor.activityLabel=definition.label
  actor.stepIndex=index;actor.action=definition.steps[index].action
  actor.state=definition.steps[index].label;actor.actionState=memory
}

test('actual Island ticks skip sleeping and home-seated controllers, keep seats/needs/gestures live, and wake on the same tick',t=>{
  let now=secondsAtMinute(1500)+.1
  const wake=1502,cfg={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:1,bungalows:0,population:2}
  const pair=[true,false].map(enabled=>{
    const island=new Island(()=>0)
    t.after(()=>island.close())
    island.build('Meadow',cfg);const host=joinGround(island)
    island.worldTime=()=>now
    island.restingNpcEvents=enabled
    const [sleep,rest]=[...island.npcActors.values()]
    assert.ok(sleep&&rest)
    const home=sleep.opportunities[0].bindings
    Object.assign(sleep.p,home.homePoint)
    assert.ok(island.performAction(sleep.id,'sleep',home.bed.target,home.bed.slot))
    activity(sleep,'sleepAtHome',2,{...home,untilMinute:wake})
    const restHome=rest.opportunities[0].bindings
    const seat=restHome.homeSeats[0]
    assert.ok(seat)
    Object.assign(rest.p,seat.route.at(-1))
    assert.ok(island.reserveOverrideSlots(rest,[seat]))
    assert.ok(island.performAction(rest.id,'sit',seat.target,seat.slot))
    activity(rest,'stayHome',0,{...restHome,untilMinute:wake},{phase:'seated',seat,rest:{start:now},walk:{}})
    // Force an existing gesture boundary during the seated wait.
    rest.gestureOffset=0;rest.gestureHour=Math.floor(1500/60)-1
    rest.nextWaveCheck=now+.15
    return {island,host,sleep,rest,bed:home.bed,seat}
  })
  const [on,off]=pair
  const advance=()=> {
    now+=tick
    const p={},q={}
    assert.equal(on.island.advance(p),off.island.advance(q))
    const a=on.island.snapshot(),b=off.island.snapshot()
    assert.deepEqual(a.npcs,b.npcs)
    assert.deepEqual(a.offLights,b.offLights)
    assert.deepEqual(a.npcReservedOverrides,b.npcReservedOverrides)
    assert.deepEqual(on.sleep.needs,off.sleep.needs)
    assert.deepEqual(on.rest.needs,off.rest.needs)
    return [p,q]
  }
  let sleepSkips=0,seatSkips=0,gestureSkips=0
  for(let i=0;i<100;i++){
    const [p,q]=advance()
    sleepSkips+=p.restSleep??0;seatSkips+=p.restSeat??0;gestureSkips+=p.restGestures??0
    assert.equal(q.restSleep??0,0)
    assert.equal(q.restSeat??0,0)
  }
  assert.ok(sleepSkips>=45&&seatSkips>=45&&gestureSkips>=45)
  assert.ok(on.island.seatOccupied(on.bed.target,on.bed.slot))
  assert.ok(on.island.seatOccupied(on.seat.target,on.seat.slot))
  // Live changes to the rate and the optimization do not reset or delay rest.
  for(const {island,host} of pair)assert.ok(island.command(host,{type:'npcHz',hz:120,revision:island.revision}))
  assert.ok(on.island.command(on.host,{type:'restingNpcEvents',enabled:false,revision:on.island.revision}))
  assert.equal(advance()[0].restSleep,0)
  assert.ok(on.island.command(on.host,{type:'restingNpcEvents',enabled:true,revision:on.island.revision}))
  advance();assert.equal(advance()[0].restSleep,1)
  now=secondsAtMinute(wake)-tick*2
  advance()
  assert.equal(on.sleep.action,'waitUntil')
  for(let i=0;i<5;i++)advance()
  assert.equal(on.sleep.p.lying,null)
  assert.equal(on.rest.p.seated,null)
  assert.equal(on.island.seatOccupied(on.bed.target,on.bed.slot),false)
  // Re-enter sleep and interrupt it with the ordinary follow command.
  for(const {island,host,sleep,bed} of pair) {
    const home=sleep.opportunities[0].bindings
    Object.assign(sleep.p,home.homePoint)
    assert.ok(island.performAction(sleep.id,'sleep',bed.target,bed.slot))
    activity(sleep,'sleepAtHome',2,{...home,untilMinute:wake+60})
    sleep.point=null;sleep.cooldown=0;sleep.next=null
    Object.assign(island.members.get(host).p,home.homePoint,{grounded:true})
  }
  advance();assert.equal(advance()[0].restSleep,1)
  for(const {island,host,sleep} of pair)assert.ok(island.command(host,{type:'npcCommand',action:'follow',target:sleep.id,revision:island.revision}))
  const [p]=advance()
  assert.equal(p.restSleep,0)
  assert.equal(on.sleep.p.lying,null)
  assert.ok(on.sleep.command)
})

test('dormancy invalidates on commands, conversations, outings, pose, step, overrides and hungry patients',()=>{
  const actor=createNpcActor({species:'human',id:'test'},{x:0,y:0,z:0},[],'Meadow')
  const island={restingNpcEvents:true}
  actor.p.seated={target:'seat',slot:'1'}
  for(const [target,key,value] of [
    [actor,'command',{}],[actor,'conversation',{}],[actor,'socialOuting',{}],[actor,'point',{}],
    [actor,'elevatorTrip',{}],[actor,'routeRecovery',{}],[actor,'override',{}],[actor,'stepIndex',10],
    [actor,'work',{}],[actor.p,'seated',null],[actor.p,'x',2]
  ]){
    const previous=target[key]
    armRest(island,actor,1000)
    assert.equal(skipRest(island,actor,900,1),true)
    target[key]=value
    assert.equal(skipRest(island,actor,900,1),false,key)
    target[key]=previous
  }
  actor.needs.hunger=69
  armRest(island,actor,1000,Infinity,true)
  assert.ok(skipRest(island,actor,900,1))
  actor.needs.hunger=70
  assert.equal(skipRest(island,actor,900,1),false)
  const assignment={}
  armRest(island,actor,Infinity,Infinity,true,assignment)
  actor.needs.hunger=20
  assert.ok(skipRest(island,actor,900,1))
  assignment.slot={target:'bed',slot:'1'}
  assert.equal(skipRest(island,actor,900,1),false)
  actor.p.seated.exercise='bike'
  armRest(island,actor,1000)
  assert.equal(skipRest(island,actor,900,1),false)
})

test('scheduled seated desk action resumes at lunch and keeps active/clinical work out of dormancy',()=>{
  let now=secondsAtMinute(800)+.1
  const island={restingNpcEvents:true,worldTime:()=>now}
  const actor=createNpcActor({species:'human',id:'worker',schedule:{work:{depart:700,end:1100},lunch:{depart:900,end:950,seconds:60}}},
    {x:0,y:0,z:0},[],'Meadow')
  actor.p.seated={target:'desk',slot:'1'}
  actor.work={target:'desk',slot:'1'}
  const station={target:'desk',slot:'1',pose:'seated',point:{x:0,y:0,z:0},anchor:[0,0,0],workPose:'computer'}
  activity(actor,'workShift',3,{station,untilMinute:1100},{phase:'base',baseLitterChecked:true})
  const run=()=>npcActions.doWork.run({island,actor,step:npcActivities.workShift.steps[3],bindings:actor.activity.bindings,memory:actor.actionState})
  assert.equal(run(),'running')
  assert.ok(skipRest(island,actor,899,now))
  now=secondsAtMinute(900)+.1
  assert.equal(skipRest(island,actor,scheduleClock(now).absolute,now),false)
  assert.equal(run(),'running')
  assert.equal(actor.actionState.phase,'break')
  assert.equal(actor.lunch.destination,'Workplace')
  assert.equal(actor.restWait,null)
  // A seated station making rounds still counts its base ticks and never parks.
  now=secondsAtMinute(800)+.1
  station.rounds=[{}]
  actor.actionState={phase:'base',baseLitterChecked:true,pause:600,lunchDone:true}
  actor.lunch=null
  assert.equal(run(),'running')
  assert.equal(actor.actionState.pause,599)
  assert.equal(actor.restWait,null)
})

test('hospital assignment event and hunger wake a patient without changing admission timing',()=>{
  const actor=createNpcActor({species:'human',id:'patient'},{x:0,y:0,z:0},[],'Meadow')
  const island={restingNpcEvents:true,worldTime:()=>secondsAtMinute(800)}
  actor.p.seated={target:'bench',slot:'1'}
  actor.override={phase:'waitingForBed',untilMinute:800}
  const step=npcActivities.hospitalStay.steps[3],placement={}
  activity(actor,'hospitalStay',3,{placement})
  const run=()=>npcActions.awaitAssignment.run({island,actor,step,bindings:{placement}})
  assert.equal(run(),'running')
  assert.equal(actor.override.untilMinute,undefined)
  assert.ok(skipRest(island,actor,800,100))
  actor.needs.hunger=80
  assert.equal(skipRest(island,actor,800,100),false)
  assert.equal(run(),'running')
  assert.equal(actor.needs.hunger,10)
  assert.ok(skipRest(island,actor,800,100))
  Object.assign(placement,{slot:{target:'bed',slot:'1'},route:[{x:0,y:0,z:0},{x:1,y:0,z:0}]})
  assert.equal(skipRest(island,actor,800,100),false)
  assert.equal(run(),'done')
  assert.equal(actor.p.seated.target,'bench','normal controller releases seat on the next authored step')
})

test('seated leisure and unhoused shelter sleep retain the real deadline and completion side effects',()=>{
  let now=secondsAtMinute(1500)+.1,meals=0
  const island={restingNpcEvents:true,worldTime:()=>now,litter:{waste(){meals++}},standUp(a){a.p.lying=null;return true}}
  const actor=createNpcActor({species:'human',id:'visitor'}, {x:0,y:0,z:0},[],'Meadow')
  actor.p.seated={target:'seat',slot:'1'}
  actor.needs.hunger=90
  const start=now,until=now+45,visit={activity:'visitRestaurant',address:'Lantern',homeLength:1}
  activity(actor,'visitRestaurant',0,{visit,deadline:until+120},{phase:'stay',trip:visit,until,dwell:45,action:{}})
  advanceNpc(island,actor)
  assert.ok(skipRest(island,actor,scheduleClock(now).absolute,now))
  now=until
  assert.equal(skipRest(island,actor,scheduleClock(now).absolute,now),false)
  advanceNpc(island,actor)
  assert.equal(actor.actionState.phase,'stand')
  assert.equal(actor.needs.hunger,20)
  assert.equal(meals,1)
  const sleeper=createNpcActor({species:'human',id:'shelter'}, {x:0,y:0,z:0},[],'Meadow')
  sleeper.p.lying={sleeping:true}
  sleeper.unhoused={phase:'sleeping',wakeAt:1600,count:1}
  advanceUnhoused(island,sleeper,npcActions)
  assert.ok(skipRest(island,sleeper,1599,now))
  now=secondsAtMinute(1600)+.1
  assert.equal(skipRest(island,sleeper,1600,now),false)
  advanceUnhoused(island,sleeper,npcActions)
  assert.equal(sleeper.p.lying,null)
  assert.equal(sleeper.unhoused.phase,'idle')
})

test('seated gesture gate never skips an existing overlay, encounter or hourly draw',()=>{
  const a=createNpcActor({species:'human',id:'gesture'}, {x:0,y:0,z:0},[],'Meadow')
  a.p.seated={target:'seat'}
  a.nextWaveCheck=10;a.gestureOffset=0;a.gestureHour=10
  assert.ok(skipRestGestures(a,600,9))
  assert.equal(skipRestGestures(a,600,10),false)
  assert.equal(skipRestGestures(a,660,9),false)
  for(const key of ['gesture','look','pickup']) {
    a.p[key]='active';assert.equal(skipRestGestures(a,600,9),false);delete a.p[key]
  }
  a.gestureQueue=['phone']
  assert.equal(skipRestGestures(a,600,9),false)
  advanceIdleGestures({},a,600,9,true)
  assert.equal(a.p.gesture,'phone')
})

test('rest flag is host-only, boolean, and retained across regeneration',t=>{
  const a=new Island(()=>0),cfg={spacing:4,lakes:0,cities:1,citySize:2,population:0}
  t.after(()=>a.close())
  a.build('Meadow',cfg);const host=joinGround(a),guest=a.join()
  const toggle=(id,enabled)=>a.command(id,{type:'restingNpcEvents',enabled,revision:a.revision})
  assert.equal(a.snapshot().restingNpcEvents,true)
  assert.equal(toggle(guest,false),false)
  assert.equal(toggle(host,'false'),false)
  assert.equal(toggle(host,false),true)
  a.build('Meadow',cfg)
  assert.equal(a.snapshot().restingNpcEvents,false)
})
