import test from 'node:test'
import assert from 'node:assert/strict'
import { npcTraits,personalityTraits,personalityProfile,traitValue,activityWeight,prefersClosedCurtains } from '../npc-personality.js'
import { generate } from '../world.js'
import { residentSchedule,secondsAtMinute } from '../npc-schedule.js'
import { chooseScheduledActivity,createNpcActor,npcSnapshots } from '../npc-controller.js'
import { resetHomeTask,homeTaskKind } from '../npc-home-tasks.js'
import { resetInspectionCooldown } from '../npc-inspection.js'
import { leisureRequest,leisureRestMinutes } from '../npc-leisure.js'
import { familiarDestinationIndex } from '../navigation.js'
import { advanceIdleGestures } from '../npc-idle-gestures.js'
import { dayShift,nightShift } from '../workplace-shifts.js'
import { npcActivities } from '../npc-activities.js'

const record=(name,value)=>({id:'resident',species:'human',traits:{[name]:value},
  preferences:Object.fromEntries(Object.keys(npcActivities).map(id=>[id,100]))})
const actor=(name,value)=>({...createNpcActor(record(name,value),{x:0,y:0,z:0},[],'Meadow'),leisureChoices:0})
const time=secondsAtMinute(500)

test('all 14 traits are stable, independent bounded integers, JSON safe and available to future AI',()=>{
  assert.equal(personalityTraits.length,14)
  const profiles=Array.from({length:1000},(_,i)=>npcTraits('Meadow','resident:'+i))
  assert.equal(new Set(profiles.map(p=>JSON.stringify(p))).size,1000)
  for(const name of personalityTraits) {
    const values=profiles.map(p=>p[name])
    assert.ok(values.every(v=>Number.isInteger(v)&&v>=(name==='chattiness'?10:0)&&v<=(name==='chattiness'?90:100)))
    assert.ok(new Set(values).size>(name==='chattiness'?75:95))
  }
  assert.deepEqual(profiles[0],npcTraits('Meadow','resident:0'))
  assert.notDeepEqual(profiles[0],npcTraits('Elsewhere','resident:0'))
  const w=generate('Meadow',{spacing:4,cities:0,population:100,houses:0,bungalows:0})
  for(const human of w.population.npcs.filter(n=>n.species==='human')) {
    assert.deepEqual(human.traits,npcTraits(w.seed,human.id))
    assert.deepEqual(personalityProfile(JSON.parse(JSON.stringify(human))),human.traits)
    const profile=personalityProfile(human)
    profile.cleanliness=-1
    assert.ok(human.traits.cleanliness>=0)
  }
  assert.ok(w.population.npcs.filter(n=>n.species!=='human').every(n=>!n.traits))
  assert.equal(traitValue({friendliness:90},'friendliness'),90)
  assert.equal(traitValue({},'cleanliness'),50)
  assert.equal(prefersClosedCurtains(record('privacy',0)),false)
  assert.equal(prefersClosedCurtains(record('privacy',100)),true)
  assert.ok(!('traits' in npcSnapshots(new Map([['resident',actor('privacy',100)]]))[0]))
})

test('cleanliness increases sweeping and straightening without replacing hunger, industriousness and curiosity shorten only bounded cooldowns',()=>{
  for(const kind of ['sweep','straighten']) {
    const count=value=>Array.from({length:2000},(_,i)=>homeTaskKind(actor('cleanliness',value),i)).filter(t=>t===kind).length
    assert.ok(count(100)>count(0)*4,kind)
  }
  const hungry=actor('cleanliness',100)
  hungry.needs.hunger=90
  assert.ok(Array.from({length:1000},(_,i)=>homeTaskKind(hungry,i)).filter(t=>t==='refrigerator').length>550)
  for(const [trait,reset,key] of [['industriousness',resetHomeTask,'homeTaskNext'],['curiosity',resetInspectionCooldown,'inspectionNext']]) {
    const low=actor(trait,0),high=actor(trait,100)
    for(let i=0;i<100;i++) {
      reset(low,time);reset(high,time)
      assert.ok(high[key]<=low[key])
      assert.ok(high[key]>=560&&low[key]<=680)
    }
  }
})

test('leisure traits affect real activity weights, retain preferences and vary familiar venues',()=>{
  const first=(name,value,id)=> {
    const a=actor(name,value)
    a.leisureOpportunity={activities:['visitPub','visitRestaurant','visitPark','visitGym']}
    return Array.from({length:1000},()=>leisureRequest(a).activities[0]).filter(x=>x===id).length
  }
  assert.ok(first('athleticism',100,'visitGym')>first('athleticism',0,'visitGym')*4)
  assert.ok(first('sociability',100,'visitPub')>first('sociability',0,'visitPub'))
  assert.ok(first('frugality',100,'visitPark')>first('frugality',0,'visitPark')*2)
  assert.ok(leisureRestMinutes(actor('sociability',100))<leisureRestMinutes(actor('sociability',0)))
  const count=weight=>Array.from({length:300},(_,i)=>familiarDestinationIndex(['a','b','c'],i/300,'b',weight))
  assert.ok(count(4).filter(i=>i===1).length>count(.35).filter(i=>i===1).length*3)
  assert.equal(new Set(count(4)).size,3)
  assert.equal(new Set(count(.35)).size,3)
  const custom={newActivity:{traitWeights:{curiosity:[.2,1.8]}}}
  const r=record('curiosity',100);r.preferences.newActivity=10
  assert.equal(activityWeight(r,'newActivity',custom),18)
  r.preferences.newActivity=0
  assert.equal(activityWeight(r,'newActivity',custom),0)
})

test('punctuality shifts departure within authorized ordinary and overnight windows, not finish or sleep',()=>{
  for(const shift of [undefined,dayShift,nightShift]) {
    const low=residentSchedule('Meadow','resident','Officer',shift,record('punctuality',0))
    const high=residentSchedule('Meadow','resident','Officer',shift,record('punctuality',100))
    const [min,max]=shift?.depart??[465,540]
    assert.ok(high.work.depart<low.work.depart)
    assert.ok(high.work.depart>=min&&low.work.depart<=max)
    assert.equal(high.work.end,low.work.end)
    assert.equal(high.bed,low.bed)
    assert.equal(high.wake,low.wake)
  }
})

test('idle gesture probabilities respond to traits while remaining restricted to eligible poses',()=>{
  const counts=(name,value)=>{
    const a=actor(name,value);a.record.traits.friendliness=0;a.gestureOffset=0
    const counts={phone:0,watch:0,stretch:0}
    for(let hour=0;hour<1000;hour++)for(let j=0;j<4;j++){
      advanceIdleGestures({},a,hour*60,hour*60+j*10,true)
      if(a.p.gesture)counts[a.p.gesture]++
    }
    return counts
  }
  for(const [name,gesture] of [['techAffinity','phone'],['punctuality','watch'],['restlessness','stretch']])
    assert.ok(counts(name,100)[gesture]>counts(name,0)[gesture]*1.5,gesture)
})

test('restless residents sit for shorter sessions; voluntary traits never replace a due obligation',()=>{
  const pose={x:0,y:0,z:0},station={target:'job',slot:'desk',point:pose}
  const make=value=>{
    const a=actor('restlessness',value)
    a.record.schedule={wake:360,bed:1320,work:{depart:600,end:900},walk:{depart:700,end:800}}
    a.opportunities=[
      {activity:'stayHome',bindings:{homeSeats:[{length:1}]}},
      {activity:'workShift',bindings:{trip:[pose,pose],station}},
      {activity:'sleepAtHome',bindings:{bed:{target:'bed',slot:'sleep'},homePoint:pose}}
    ]
    return a
  }
  const catalogue={...npcActivities,stayHome:{...npcActivities.stayHome,steps:[{action:'wait',seconds:1}]},
    workShift:{steps:[{action:'wait',seconds:1}]},sleepAtHome:{steps:[{action:'wait',seconds:1}]}}
  const low=make(0),high=make(100)
  const now=secondsAtMinute(400)
  assert.ok(chooseScheduledActivity(high,now,catalogue).bindings.untilMinute<chooseScheduledActivity(low,now,catalogue).bindings.untilMinute)
  for(const a of [low,high]) {
    assert.equal(chooseScheduledActivity(a,secondsAtMinute(600),catalogue).option.activity,'workShift')
    assert.equal(chooseScheduledActivity(a,secondsAtMinute(1350),catalogue).option.activity,'sleepAtHome')
  }
})
