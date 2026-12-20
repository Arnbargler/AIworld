import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { createNpcActor } from '../npc-controller.js'
import { npcActions } from '../npc-actions.js'
import { npcSpeed,walkingSpeedFor,residentWalkingSpeedPercent } from '../npc-mobility.js'
import { tick } from '../client/movement.js'
import { secondsAtMinute } from '../npc-schedule.js'
import { beginLunch } from '../npc-lunch.js'

test('all 1000 human records get stable, independent 85.0–105.0% walking traits in tenths',()=>{
  const config={spacing:4,lakes:0,bungalows:0,population:1000}
  const humans=w=>w.population.npcs.filter(r=>r.species==='human')
  const records=humans(generate('Meadow',config))
  assert.equal(records.length,1000)
  const speeds=new Map(records.map(r=>[r.id,r.walkingSpeedPercent]))
  for(const r of records) {
    const percent=r.walkingSpeedPercent
    assert.ok(percent>=85&&percent<=105)
    assert.equal(Math.round(percent*10)/10,percent)
    assert.equal(percent,residentWalkingSpeedPercent('Meadow',r.id))
    const a=createNpcActor(r,{x:0,y:0,z:0},[],'Meadow')
    assert.ok(Math.abs(a.walkingSpeed-npcSpeed*percent/100)<1e-12)
  }
  assert.ok(new Set(speeds.values()).size>180)
  for(const r of humans(generate('Meadow',{...config,population:40})))
    assert.equal(r.walkingSpeedPercent,speeds.get(r.id))
  assert.ok(records.some(r=>residentWalkingSpeedPercent('Other',r.id)!==r.walkingSpeedPercent))
})

test('two residents walking the same route separate at their exact individual speeds in both directions',t=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0})
  t.after(()=>island.close())
  const start=island.world.spawn,end={...start,x:start.x+3}
  const trip=[start,end]
  const actors=[85,105].map(walkingSpeedPercent=>
    createNpcActor({id:'test:'+walkingSpeedPercent,walkingSpeedPercent},start,[],'Meadow'))
  const run=(actor,direction,memory)=>npcActions.walkRoute.run({island,actor,step:{route:'trip',direction},bindings:{trip},memory})
  for(const direction of [1,-1]) {
    const origin=direction===1?start:end,goal=direction===1?end:start
    const memories=[{},{}]
    for(let i=0;i<100;i++) for(const [j,a] of actors.entries()) {
      const old={...a.p}
      assert.equal(run(a,direction,memories[j]),'running')
      assert.ok(Math.abs(Math.hypot(a.p.x-old.x,a.p.z-old.z)-walkingSpeedFor(a)*tick)<1e-8)
    }
    for(const a of actors) assert.ok(Math.abs(Math.hypot(a.p.x-origin.x,a.p.z-origin.z)-walkingSpeedFor(a)*tick*100)<1e-8)
    assert.ok(Math.abs(Math.abs(actors[1].p.x-actors[0].p.x)-.3)<1e-8)
    for(const [j,a] of actors.entries()) {
      let result,steps=0
      do {result=run(a,direction,memories[j]);assert.ok(++steps<400)} while(result==='running')
      assert.equal(result,'done')
      assert.ok(Math.hypot(a.p.x-goal.x,a.p.z-goal.z)<1e-8)
      assert.equal(a.walkingSpeed,npcSpeed*a.record.walkingSpeedPercent/100)
    }
  }
  assert.equal(walkingSpeedFor({p:start}),npcSpeed,'player-assisted work keeps base walking speed')
})

test('lunch round-trip budgeting uses the actual walking pace and preserves coverage',()=>{
  const until=1000,now=secondsAtMinute(until)-205
  const destination={kind:'restaurant',address:'Restaurant',preference:'visitRestaurant',length:90,onsite:false}
  for(const [percent,offsite] of [[85,false],[105,true]]) {
    const actor=createNpcActor({id:'test:'+percent,walkingSpeedPercent:percent,preferences:{visitRestaurant:100}},
      {x:0,y:0,z:0},[],'Meadow')
    actor.work={}
    const memory={lunchWindow:{end:until,seconds:60}}
    let coverage
    const island={worldTime:()=>now,seatOccupied:()=>false,lunchCoverage:(a,returnAt)=>{
      coverage=returnAt
      return 'allowed'
    }}
    assert.equal(beginLunch({island,actor,memory,bindings:{meals:[destination]}},until,900),true)
    assert.equal(actor.lunch.offsite,offsite)
    if(offsite) {
      assert.ok(Math.abs(coverage-(now+2*(destination.length/walkingSpeedFor(actor)+12)+75))<1e-8)
      assert.ok(coverage<secondsAtMinute(until))
    } else assert.equal(coverage,undefined)
  }
})
