import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { advanceNpc,chooseScheduledActivity } from '../npc-controller.js'
import { siteInteractions,setFurnitureChoice } from '../client/buildings.js'
import { secondsAtMinute,scheduleClock } from '../npc-schedule.js'
import { tick } from '../client/movement.js'
import { overrideReady } from '../npc-overrides.js'

test('two apartment residents share their own living-room seating, return for bedtime, and never claim the lobby or other units',t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,apartments2:1,population:10})
  t.after(()=>island.close())
  const objects=siteInteractions(island.world.apartments2[0])
  const actors=[...island.npcActors.values()]
  assert.equal(actors.length,10)
  for(const actor of actors) {
    const seats=actor.opportunities.find(o=>o.activity==='stayHome').bindings.homeSeats
    assert.ok(seats.length>=1&&seats.length<=4)
    assert.ok(seats.every(s=>objects.find(o=>o.id===s.target)?.residenceId===actor.record.home.id))
    assert.ok(seats.every(s=>s.route[0]===actor.opportunities[0].bindings.homePoint))
  }
  const a=actors[0],b=actors.find(other=>other!==a&&other.record.home.id===a.record.home.id)
  // Change a chair after routes were prepared; residents must select its
  // current reserved location, not the stale pre-generation approach.
  const chair=island.world.apartments2[0].amenities.find(p=>p.unit===201&&p.kind==='chair')
  assert.ok(chair.slots.length===2)
  setFurnitureChoice(island.world.apartments2[0],chair,1-chair.choice)
  // Use a common, otherwise empty evening gap and a known bedtime so the
  // test exercises the actual scheduler rather than only calling sit.
  for(const actor of [a,b]) {
    actor.record.schedule={wake:360,bed:1320,walk:{depart:650,end:700},pub:{depart:1100,end:1150}}
    actor.homeTaskNext=actor.inspectionNext=Infinity
    actor.needs.comfort=80
    actor.record.preferences.stayHome=100
  }
  let now=secondsAtMinute(1250)
  island.worldTime=()=>now
  const advance=()=>{now+=tick;advanceNpc(island,a);advanceNpc(island,b)}
  assert.equal(chooseScheduledActivity(a,now)?.option.activity,'stayHome')
  let shared=false
  for(let i=0;i<Math.ceil(18/tick);i++) {
    advance()
    if(a.p.seated&&b.p.seated) {
      shared=true
      assert.notEqual(a.p.seated.target+'/'+a.p.seated.slot,b.p.seated.target+'/'+b.p.seated.slot)
      assert.equal(a.state,'Relaxing at home')
      assert.equal(b.state,'Relaxing at home')
      break
    }
  }
  assert.ok(shared,[a.state,b.state].join(', '))
  assert.ok(!overrideReady(a),'cannot start an override while seated')
  // Clock passes the rest deadline; still execute movement normally.
  now=secondsAtMinute(Math.max(a.activity.bindings.untilMinute,b.activity.bindings.untilMinute))
  for(let i=0;i<Math.ceil(45/tick)&&(!a.p.lying||!b.p.lying);i++) advance()
  assert.ok(a.p.lying?.sleeping&&b.p.lying?.sleeping,[a.state,b.state].join(', '))
  assert.ok(a.needs.comfort<80&&b.needs.comfort<80)
  assert.ok(scheduleClock(now).absolute>=1320)
  assert.equal(a.activityId,'sleepAtHome')
  assert.equal(b.activityId,'sleepAtHome')
})

test('a full living room does not strand its resident or supersede the next obligation',t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,apartments2:1,population:2})
  t.after(()=>island.close())
  const actor=[...island.npcActors.values()][0]
  actor.record.schedule={wake:360,bed:1320,walk:{depart:650,end:700}}
  actor.homeTaskNext=actor.inspectionNext=Infinity
  const seats=actor.opportunities.find(o=>o.activity==='stayHome').bindings.homeSeats
  const occupant={id:'test-reservations'}
  assert.ok(island.reserveOverrideSlots(occupant,seats))
  const now=secondsAtMinute(1290)
  island.worldTime=()=>now
  const before={...actor.p}
  advanceNpc(island,actor)
  assert.equal(actor.activity,null)
  assert.deepEqual(actor.p,before)
  assert.ok(overrideReady(actor))
  assert.equal(chooseScheduledActivity(actor,now),null)
  island.releaseOverrideSlots(occupant)
  assert.equal(chooseScheduledActivity(actor,secondsAtMinute(1320))?.option.activity,'sleepAtHome')
})
