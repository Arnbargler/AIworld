import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'
import { LocalInference,parseConversation } from '../ai-inference.js'
import { socialOffers } from '../npc-social-outings.js'
import { socialVenues } from '../social-routes.js'
import { parkEntry } from '../navigation.js'
import { dialoguePrompt } from '../npc-conversations.js'

test('structured proposal allows profanity, variable dialogue length, and only known outings',()=>{
  const lines=Array.from({length:6},(_,i)=>({speaker:i%2?'B':'A',text:i?'Okay.':'Damn, I am hungry.'}))
  assert.deepEqual(parseConversation(JSON.stringify({lines,outing:'restaurant'})),{lines,outing:'restaurant'})
  assert.equal(parseConversation(JSON.stringify({lines,outing:'teleport'})).outing,null)
  assert.throws(()=>parseConversation(JSON.stringify({lines:[...lines,{speaker:'A',text:'Bye'}]})))
})

test('a model-agreed restaurant visit uses real worker routes, separate seats, meals and restores both park routines',async t=>{
  let clock=0
  const requests=[]
  const inference=new LocalInference({fetcher:async(_url,options)=>{
    requests.push(JSON.parse(options.body))
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({outing:'restaurant',memory:'They agreed to eat at Burger World.',impressions:{A:'positive',B:'neutral'},lines:[
      {speaker:'A',text:'Hungry? Burger World?'},{speaker:'B',text:'Sounds good. Let us go.'}]})}}]}))
  }})
  const island=new Island(()=>clock,undefined,inference)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:3,smallHouses:8,restaurants:8,recreation:6,churches:2,gyms:1,population:2,bungalows:0})
  const player=joinGround(island),[a,b]=island.npcActors.values()
  const park=island.world.pocketParks.find(p=>socialVenues(island.world,'restaurant',parkEntry(p,0).route.at(-1)).length)
  assert.ok(park,'fixture must choose a park within social dining range')
  for(const [i,actor] of [a,b].entries()){
    if(actor.work)island.releaseWork(actor)
    actor.activity=null;actor.activityId=null;actor.cooldown=100000
    actor.record.schedule=undefined;actor.record.traits.chattiness=90
    actor.needs.hunger=85
    actor.state='Relaxing in park'
    const entry=parkEntry(park,i)
    Object.assign(actor.p,entry.route.at(-1),{grounded:true,yaw:0,seated:null,lying:null})
    assert.ok(island.performAction(actor.id,'sit',entry.seat.target,entry.seat.slot))
  }
  const before=[a,b].map(actor=>({x:actor.p.x,y:actor.p.y,z:actor.p.z,target:actor.seat.id,slot:actor.seat.slot}))
  Object.assign(island.members.get(player).p,a.p,{seated:null,x:a.p.x-2,grounded:true})
  const advance=n=>{for(let i=0;i<n;i++){clock+=1000/120;island.advance()}}
  const manager=island.conversations
  assert.ok(socialOffers(island,a,b,island.worldTime()).includes('restaurant'))
  const counts=new Set(Array.from({length:100},(_,i)=>JSON.parse(dialoguePrompt(island,a,b,i)[1].content).lineCount))
  assert.deepEqual([...counts].sort(),[2,3,4,5,6])
  a.command={phase:'waiting',until:island.worldTime()+60}
  assert.deepEqual(socialOffers(island,a,b,island.worldTime()),[])
  delete a.command
  a.record.schedule={wake:360,bed:1400,work:{depart:1201,end:1350}}
  assert.deepEqual(socialOffers(island,a,b,island.worldTime()),[],'due shift soon')
  delete a.record.schedule
  advance(4)
  assert.equal(manager.pairs.size,1)
  await inference.active.promise
  advance(1400)
  assert.equal(requests.length,1)
  assert.equal(manager.memory.inspect(a.id).contacts[0].recaps[0].summary,'They agreed to eat at Burger World.')
  assert.equal(manager.memory.get(a.id,b.id).affection,56)
  assert.equal(manager.memory.get(b.id,a.id).affection,50)
  const group=[...manager.outings.groups][0]
  assert.ok(group,'finished chat should queue a real social route')
  await group.job.done
  assert.ok(group.job.result,'worker can route both park seats to restaurant')
  assert.notDeepEqual(group.job.result.legs[0].seat,group.job.result.legs[1].seat)
  // Outings continue even when the observer is no longer nearby.
  island.members.get(player).p.x+=300
  let visited=false
  for(let i=0;i<26000&&manager.outings.groups.size;i++){
    advance(1)
    if(group.phase==='visiting')visited=true
  }
  assert.ok(visited,'both residents arrive and eat together')
  assert.equal(manager.outings.completed,1)
  assert.equal(manager.outings.groups.size,0)
  for(const [i,actor] of [a,b].entries()){
    assert.ok(actor.needs.hunger<50)
    assert.equal(actor.state,'Relaxing in park')
    assert.equal(actor.seat.id,before[i].target)
    assert.equal(actor.seat.slot,before[i].slot)
    assert.equal(actor.p.x,before[i].x);assert.equal(actor.p.z,before[i].z)
    assert.equal(actor.socialOuting,undefined)
  }
  for(const actor of [a,b])actor.needs.hunger=85
  assert.equal(manager.outings.start(island,[a,b],'restaurant',island.worldTime()),true)
  const pending=[...manager.outings.groups][0]
  manager.outings.interrupt(island,a)
  assert.equal(pending.job.state,'cancelled')
  assert.equal(manager.outings.groups.size,0)
  assert.equal(manager.outings.cancelled,1)
  assert.equal(b.seat.id,before[1].target)
  assert.equal(b.socialOuting,undefined)
})
