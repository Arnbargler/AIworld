import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { NearbyResidents } from '../npc-nearby.js'
import { npcActions,walkPoint } from '../npc-actions.js'
import { createNpcActor,advanceNpc } from '../npc-controller.js'
import { tick } from '../client/movement.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { joinGround } from '../fixtures/players.js'
import { groundSpawn } from '../ground-spawn.js'
import { serverProfile } from '../server-profile.js'

const config={spacing:4,lakes:0,cities:1,citySize:2,population:0}
test('host can switch NPC cadence without changing the 120 Hz physics or losing a pending step',t=>{
  let now=0
  const island=new Island(()=>now)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const host=joinGround(island),guest=island.join()
  const command=(id,hz,revision=island.revision)=>island.command(id,{type:'npcHz',hz,revision})
  assert.equal(island.snapshot().npcHz,60)
  assert.equal(command(guest,120),false)
  assert.equal(command(host,90),false)
  assert.equal(command(host,'120'),false)
  assert.equal(command(host,120,island.revision-1),undefined)
  const actor=createNpcActor({id:'rate-test',species:'human'},groundSpawn(island.world),[],'Meadow')
  actor.cooldown=1200
  island.npcActors.set(actor.id,actor)
  const fleetAdvance=island.fleet.advance.bind(island.fleet)
  let physics=0
  island.fleet.advance=(...args)=>{physics++;fleetAdvance(...args)}
  let npcRuns=0
  function advance(n) {
    let count=0
    for(let i=0;i<n;i++) {
      now+=tick*1000
      if(island.advance())count++
      assert.equal(island.npcStepTicks,undefined)
    }
    npcRuns+=count
    return count
  }
  assert.equal(advance(120),60)
  assert.equal(physics,120)
  assert.equal(island.members.get(host).age,120)
  assert.equal(island.members.get(guest).age,120)
  assert.equal(actor.cooldown,1080)
  assert.equal(advance(1),0)
  assert.equal(command(host,120),true)
  assert.equal(island.snapshot().npcHz,120)
  assert.equal(advance(119),119)
  assert.equal(actor.cooldown,960)
  assert.equal(command(host,60),true)
  assert.equal(advance(120),60)
  assert.equal(physics,360)
  assert.equal(island.members.get(host).age,360)
  assert.equal(actor.cooldown,840)
  assert.equal(npcRuns,239)
  assert.equal(command(host,120),true)
  island.build('Meadow',config)
  assert.equal(island.snapshot().npcHz,120,'regeneration preserves host preference')
  assert.equal(island.npcPendingTicks,0)
})

test('walk displacement and countdowns use elapsed base ticks, including an odd-tick live switch',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const pose=groundSpawn(island.world,{clearance:5})
  const make=id=>createNpcActor({id,species:'human'},pose,[],'Meadow')
  const target={...pose,x:pose.x+1}
  const a=make('one'),b=make('two')
  const distance=actor=>Math.hypot(actor.p.x-pose.x,actor.p.z-pose.z)
  for(let i=0;i<20;i++)assert.equal(walkPoint(island,a,target),'moving')
  island.npcStepTicks=2
  for(let i=0;i<10;i++)assert.equal(walkPoint(island,b,target),'moving')
  assert.ok(Math.abs(distance(a)-20*walkingSpeedFor(a)*tick)<1e-7)
  assert.ok(Math.abs(distance(a)-distance(b))<1e-7)
  const actor=make('timer'),memory={},step={seconds:5*tick,countdown:true}
  assert.equal(npcActions.wait.run({island,actor,memory,step}),'running')
  assert.equal(memory.ticks,3)
  delete island.npcStepTicks
  assert.equal(npcActions.wait.run({island,actor,memory,step}),'running')
  assert.equal(memory.ticks,2)
  island.npcStepTicks=2
  assert.equal(npcActions.wait.run({island,actor,memory,step}),'done')
  assert.equal(memory.ticks,0)
  actor.cooldown=1;actor.point={ticks:1,target:{}}
  advanceNpc(island,actor)
  assert.equal(actor.cooldown,0)
  assert.equal(actor.point,null)
})

test('pedestrian index refreshes ten times per simulated second at either rate',()=>{
  for(const stride of [1,2]) {
    const grid=new NearbyResidents(),actors=new Map()
    for(let i=0;i<120;i+=stride)grid.advance(actors,stride)
    assert.equal(grid.revision,10)
    assert.equal(grid.tick,120/stride)
  }
})

test('F3 reports both rates and does not halve NPC population statistics on skipped physics ticks',()=>{
  const profile=serverProfile(0)
  for(let i=0;i<120;i++)profile.recordStep(i%2?4:2,i%2?{moved:200,stationary:800,controller:2}:{players:1},!!(i%2))
  const result=profile.take(1000)
  assert.equal(result.stepsPerSecond,120)
  assert.equal(result.npcStepsPerSecond,60)
  assert.equal(result.npcSamples,60)
  assert.equal(result.counts.moved,200)
  assert.equal(result.counts.stationary,800)
  assert.deepEqual(result.step.routine,[1,2])
})

test('host controls the live pedestrian stop radius and retains it across island regeneration',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const host=joinGround(island),guest=island.join()
  const change=(id,radius,revision=island.revision)=>island.command(id,{type:'pedestrianStopRadius',radius,revision})
  assert.equal(island.snapshot().pedestrianStopRadius,20)
  assert.equal(change(guest,10),false)
  assert.equal(change(host,10,island.revision-1),undefined)
  for(const value of [-1,51,2.5,'20',null])assert.equal(change(host,value),false)
  assert.equal(change(host,8),true)
  assert.equal(island.fleet.traffic.stops.radius,8)
  assert.equal(island.snapshot().pedestrianStopRadius,8)
  island.build('Meadow',config)
  assert.equal(island.snapshot().pedestrianStopRadius,8)
  assert.equal(island.fleet.traffic.stops.radius,8)
})


test('host adjusts car and bus speed independently and levels survive island regeneration',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const host=joinGround(island),guest=island.join()
  const change=(id,vehicle,level,revision=island.revision)=>island.command(id,{type:'trafficSpeed',vehicle,level,revision})
  assert.equal(island.snapshot().carSpeedLevel,5)
  assert.equal(island.snapshot().busSpeedLevel,5)
  assert.equal(island.fleet.traffic.carCruise,7)
  assert.equal(island.fleet.traffic.busCruise,5.5)
  assert.equal(change(guest,'car',20),false)
  assert.equal(change(host,'car',20,island.revision-1),undefined)
  for(const level of [0,21,2.5,'20',null])assert.equal(change(host,'bus',level),false)
  assert.equal(change(host,'gyro',20),false)
  assert.equal(change(host,'car',20),true)
  assert.equal(island.snapshot().carSpeedLevel,20)
  assert.equal(island.fleet.traffic.carCruise,32)
  assert.equal(island.fleet.traffic.busCruise,5.5)
  assert.equal(change(host,'bus',1),true)
  assert.equal(island.snapshot().busSpeedLevel,1)
  assert.equal(island.fleet.traffic.busCruise,1.1)
  assert.equal(island.fleet.traffic.carCruise,32)
  island.build('Meadow',config)
  assert.equal(island.snapshot().carSpeedLevel,20)
  assert.equal(island.snapshot().busSpeedLevel,1)
  assert.equal(island.fleet.traffic.carCruise,32)
  assert.equal(island.fleet.traffic.busCruise,1.1)
})

test('traffic rule toggles are independent, host-only and persist through generation',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const host=joinGround(island),guest=island.join()
  const change=(id,rule,enabled,revision=island.revision)=>island.command(id,{type:'trafficRule',rule,enabled,revision})
  for(const rule of ['safeTurnBypass','crossingPriority']){
    assert.equal(island.snapshot()[rule],false)
    assert.equal(change(guest,rule,true),false)
    assert.equal(change(host,rule,true,island.revision-1),undefined)
    assert.equal(change(host,rule,1),false)
  }
  assert.equal(island.snapshot().lightweightStoppedVehicles,true)
  assert.equal(change(guest,'lightweightStoppedVehicles',false),false)
  assert.equal(change(host,'lightweightStoppedVehicles','false'),false)
  assert.equal(change(host,'lightweightStoppedVehicles',false,island.revision-1),undefined)
  assert.equal(change(host,'lightweightStoppedVehicles',false),true)
  assert.equal(change(host,'carSpeedLevel',true),false)
  assert.equal(change(host,'safeTurnBypass',true),true)
  assert.equal(island.snapshot().crossingPriority,false)
  assert.equal(change(host,'crossingPriority',true),true)
  assert.equal(change(host,'safeTurnBypass',false),true)
  island.build('Meadow',config)
  assert.equal(island.snapshot().safeTurnBypass,false)
  assert.equal(island.snapshot().crossingPriority,true)
  assert.equal(island.fleet.traffic.safeTurnBypass,false)
  assert.equal(island.fleet.traffic.crossingPriority,true)
  assert.equal(island.snapshot().lightweightStoppedVehicles,false)
  assert.equal(island.fleet.traffic.lightweightStoppedVehicles,false)
  assert.equal(change(host,'lightweightStoppedVehicles',true),true)
  assert.equal(island.fleet.traffic.lightweightStoppedVehicles,true)
})


test('traffic light switch and green timing are host-only, validated and retained through generate',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const host=joinGround(island),guest=island.join()
  const timing=(id,seconds,revision=island.revision)=>island.command(id,{type:'trafficSignalTiming',seconds,revision})
  assert.equal(island.snapshot().trafficLightsEnabled,true)
  assert.equal(island.snapshot().greenPhaseSeconds,20)
  assert.equal(timing(guest,10),false)
  for(const invalid of [4,61,10.5,'20',null])assert.equal(timing(host,invalid),false)
  assert.equal(timing(host,12,island.revision-1),undefined)
  assert.equal(timing(host,12),true)
  const toggle=(id,enabled)=>island.command(id,{type:'trafficRule',rule:'trafficLightsEnabled',enabled,revision:island.revision})
  assert.equal(toggle(guest,false),false)
  assert.equal(toggle(host,false),true)
  island.build('Meadow',config)
  assert.equal(island.snapshot().trafficLightsEnabled,false)
  assert.equal(island.snapshot().greenPhaseSeconds,12)
  assert.equal(island.fleet.traffic.signals.enabled,false)
})
