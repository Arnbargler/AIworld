import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { npcActivities } from '../npc-activities.js'
import { npcPreferences } from '../npc-personality.js'
import { createNpcActor,advanceNpc,chooseActivity,chooseScheduledActivity } from '../npc-controller.js'
import { npcActions } from '../npc-actions.js'
import { leisureRequest } from '../npc-leisure.js'
import { secondsAtMinute } from '../npc-schedule.js'
import { tick } from '../client/movement.js'
import { siteInteractions,nearbyDoor } from '../client/buildings.js'

const config={spacing:4,lakes:0,pubs:1,apartments1:0,bungalows:0}
const pos=([x,y,z])=>({x,y,z})
const binding=(object,slot)=>({target:object.id,slot:slot.id})
const addActor=(island,identity,pose,preferences,opportunities)=>{
  const actor=createNpcActor({id:identity,preferences},pose,opportunities,island.world.seed)
  island.npcActors.set(actor.id,actor)
  return actor
}

test('every human gets independent seeded preferences that survive regeneration and new activity definitions',()=>{
  const a=generate('Meadow',config),b=generate('Meadow',config),c=generate('Another',config)
  assert.deepEqual(a.population,b.population)
  const humans=a.population.npcs.filter(n=>n.species==='human')
  assert.equal(humans.length,20)
  assert.equal(new Set(humans.map(n=>JSON.stringify(n.preferences))).size,humans.length)
  for(const resident of humans) {
    assert.deepEqual(Object.keys(resident.preferences),Object.keys(npcActivities).filter(id=>!npcActivities[id].temporary))
    assert.ok(Object.values(resident.preferences).every(weight=>Number.isInteger(weight)&&weight>=1&&weight<=100))
    assert.notDeepEqual(resident.preferences,c.population.npcs.find(n=>n.id===resident.id).preferences)
    const {newHobby,...old}=npcPreferences(a.seed,resident.id,{...npcActivities,newHobby:{label:'New hobby'}})
    assert.deepEqual(old,resident.preferences)
    assert.ok(newHobby>=1&&newHobby<=100)
  }
  assert.ok(a.population.npcs.filter(n=>n.species!=='human').every(n=>!('preferences' in n)))
  assert.notEqual(humans[0].preferences,humans[1].preferences)
})

test('weighted selection is deterministic, ignores unavailable or invalid activities and does not count multiple destinations as extra preference',()=>{
  const catalogue={
    quiet:{label:'Quiet time',steps:[{action:'wait',seconds:1}]},
    active:{label:'Active time',steps:[{action:'wait',seconds:1}]},
    unfinished:{label:'Unfinished'},
    unknown:{steps:[{action:'teleport'}]},
    missing:{steps:[{action:'sit',seat:'chair'}]},
    zero:{steps:[{action:'wait',seconds:1}]}
  }
  const record={id:'resident:choice',preferences:{quiet:95,active:5,unfinished:100,unknown:100,missing:100,zero:0}}
  const options=Object.keys(catalogue).map(activity=>({activity,bindings:{}}))
  const a=createNpcActor(record,{x:0,y:0,z:0},options,'Meadow')
  const b=createNpcActor(record,{x:0,y:0,z:0},[...options,...Array.from({length:20},()=>options[1])],'Meadow')
  const choices=Array.from({length:200},()=>chooseActivity(a,catalogue).option.activity)
  const repeated=Array.from({length:200},()=>chooseActivity(b,catalogue).option.activity)
  assert.deepEqual(choices,repeated)
  assert.deepEqual(new Set(choices),new Set(['quiet','active']))
  assert.ok(choices.filter(activity=>activity==='quiet').length>170)
  assert.equal(chooseActivity(createNpcActor(record,{x:0,y:0,z:0},options.slice(2),'Meadow'),catalogue),null)
})

test('the same declarative seat activity runs independently for two residents in one booth',()=>{
  const island=new Island()
  island.build('Meadow',config)
  island.join()
  const booth=siteInteractions(island.world.pubs[0]).find(o=>o.model==='diningBooth')
  const [preferred]=booth.slots
  const definition={rest:{label:'Take a break',completionLabel:'Rested',cooldownSeconds:3,steps:[
    {action:'sit',seat:'chair',label:'Finding seat'},
    {action:'wait',seconds:2,label:'Resting',countdown:true},
    {action:'standUp',label:'Leaving seat'}
  ]}}
  const opportunity={activity:'rest',bindings:{chair:binding(booth,preferred)}}
  const a=addActor(island,'npc:one',pos(preferred.approaches[0]),{rest:70},[opportunity])
  const b=addActor(island,'npc:two',pos(preferred.approaches[0]),{rest:90},[opportunity])
  let both=false
  for(let i=0;i<120*6&&(!a.cycles||!b.cycles);i++) {
    advanceNpc(island,a,definition)
    advanceNpc(island,b,definition)
    if(a.p.seated&&b.p.seated) {
      both=true
      assert.notEqual(a.p.seated.slot,b.p.seated.slot)
      assert.notEqual(a.actionState,b.actionState)
      const snapshots=island.snapshot().npcs
      assert.ok(snapshots.every(s=>s.activity==='rest'&&s.seated))
    }
  }
  assert.ok(both)
  for(const actor of [a,b]) {
    assert.equal(actor.cycles,1)
    assert.equal(actor.state,'Rested')
    assert.equal(actor.p.seated,null)
  }
})

test('a catalogue activity uses the shared light switch and door mechanics with NPC gestures',()=>{
  const island=new Island()
  island.build('Meadow',{...config,pubs:0,houses:1,population:0})
  island.join()
  const house=island.world.houses[0],objects=siteInteractions(house)
  const light=objects.find(o=>o.model==='lightSwitch'),toggle=light.slots[0]
  const door=objects.find(o=>o.model==='door')
  const atDoor=door.slots[0].approaches.map(pos).find(p=>nearbyDoor(island.world,p)?.id===door.legacyDoorId)
  assert.ok(atDoor)
  const doorActivity={entry:{label:'Operate door',steps:[
    {action:'setDoor',door:'entry',open:true},
    {action:'wait',seconds:2*tick},
    {action:'setDoor',door:'entry',open:false}
  ]}}
  // Pick a valid approach where both door poses leave the actor clear.
  const doorActor=addActor(island,'npc:door',atDoor,{entry:100},[{activity:'entry',bindings:{entry:door.legacyDoorId}}])
  advanceNpc(island,doorActor,doorActivity)
  assert.ok(island.openDoors.has(door.legacyDoorId))
  for(let i=0;i<120&&!doorActor.cycles;i++) advanceNpc(island,doorActor,doorActivity)
  assert.equal(doorActor.cycles,1)
  assert.ok(!island.openDoors.has(door.legacyDoorId))
  island.npcActors.delete(doorActor.id)
  const lightsActivity={lights:{label:'Operate lights',steps:[
    {action:'useObject',target:'switch',verb:'turnOff'},
    {action:'wait',seconds:1},
    {action:'useObject',target:'switch',verb:'turnOn'}
  ]}}
  const actor=addActor(island,'npc:light',pos(toggle.approaches[0]),{lights:100},[{activity:'lights',bindings:{switch:binding(light,toggle)}}])
  advanceNpc(island,actor,lightsActivity)
  assert.ok(island.offLights.has(light.circuit))
  assert.deepEqual(island.snapshot().npcs[0].point.target,toggle.anchor)
  for(let i=0;i<15;i++) advanceNpc(island,actor,lightsActivity)
  assert.ok(island.snapshot().npcs[0].point.weight>0)
  for(let i=0;i<120&&!actor.cycles;i++) advanceNpc(island,actor,lightsActivity)
  assert.equal(actor.cycles,1)
  assert.ok(!island.offLights.has(light.circuit))
})

test('new action handlers compose without controller edits, use per-step memory, and fail without skipping ahead',()=>{
  const island=new Island()
  island.build('Meadow',config)
  island.join()
  const catalogue={example:{label:'Test mechanic',steps:[
    {action:'custom',ticks:2},{action:'custom',ticks:3},{action:'refuse'},{action:'custom',ticks:1}
  ]}}
  let calls=0
  const actions={...npcActions,custom:{
    ready:step=>Number.isInteger(step.ticks),
    run:({step,memory})=>{calls++;memory.count=(memory.count??0)+1;return memory.count===step.ticks?'done':'running'}
  },refuse:{ready:()=>true,run:()=>'failed'}}
  const actor=addActor(island,'npc:custom',island.world.spawn,{example:100},[{activity:'example',bindings:{}}])
  for(let i=0;i<6;i++) advanceNpc(island,actor,catalogue,actions)
  assert.equal(calls,5)
  assert.equal(actor.cycles,0)
  assert.equal(actor.state,'Activity blocked')
  assert.ok(actor.cooldown>0)
  assert.equal(actor.activity,null)
})

test('free-time preferences are deterministic and available between ordinary and explicit shifts',()=>{
  const home={x:0,y:0,z:0},route=[home,{x:1,y:0,z:0}]
  const make=(schedule,preferences)=> {
    const actor=createNpcActor({id:'resident:leisure',preferences,schedule},home,
      [{activity:'workShift',scheduled:true,bindings:{homePoint:home}},
       {activity:'sleepAtHome',scheduled:true,bindings:{homePoint:home}}],'Meadow')
    actor.leisureOpportunity=Object.assign((a,request)=>({activity:request.activities[0],kind:'pub',
      venueId:'pub:0',address:'Pub',route,homeRoute:route,length:1,homeLength:1,
      seat:{target:'booth',slot:'left'},seats:[]}),{activities:['visitPub','visitRestaurant','visitPark']})
    actor.leisureNextCheck=0
    return actor
  }
  const ordinary={wake:360,bed:1380,work:{depart:480,end:960}}
  const shift={...ordinary,shift:'day'}
  const catalogue={...npcActivities,workShift:{steps:[{action:'wait',seconds:1}]},sleepAtHome:{steps:[{action:'wait',seconds:1}]}}
  for(const schedule of [ordinary,shift]) {
    const actor=make(schedule,{visitPub:100,visitRestaurant:0,visitPark:0})
    assert.equal(chooseScheduledActivity(actor,secondsAtMinute(1000),catalogue).option.activity,'visitPub')
    const busy=make(schedule,{visitRestaurant:100})
    assert.equal(chooseScheduledActivity(busy,secondsAtMinute(600),catalogue).option.activity,'workShift')
    assert.equal(busy.leisureChoices,undefined)
    assert.equal(chooseScheduledActivity(busy,secondsAtMinute(1400),catalogue).option.activity,'sleepAtHome')
    assert.equal(busy.leisureChoices,undefined)
  }
  const preferences={visitPub:95,visitRestaurant:5,visitPark:0}
  const a=make(ordinary,preferences),b=make(ordinary,preferences)
  const draw=actor=>Array.from({length:200},()=>leisureRequest(actor).activities)
  const choices=draw(a)
  assert.deepEqual(choices,draw(b))
  assert.ok(choices.every(c=>c.length===2&&!c.includes('visitPark')))
  assert.ok(choices.filter(c=>c[0]==='visitPub').length>170)
  assert.ok(choices.some(c=>c[0]==='visitRestaurant'))
})
