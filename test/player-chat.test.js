import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { NpcConversations } from '../npc-conversations.js'
import { LocalInference,parsePlayerReply } from '../ai-inference.js'
import { createNpcActor,advanceNpc } from '../npc-controller.js'
import { NearbyResidents } from '../npc-nearby.js'
import { playerChatEligible,playerHistoryLimit,playerContactLimit,chatLogLimit } from '../player-chat.js'
import { Island } from '../session.js'
import { connect } from '../network.js'
import { doorId } from '../client/buildings.js'

const answer='I like it here. Have you been to the park?'
function fixture() {
  let seconds=0,requests=[],job
  const inference={ready:true,stats(){return {state:this.ready?'ready':'busy'}},
    request(messages,options){
      requests.push({messages,options});this.ready=false
      return job={state:'pending',cancel(){this.state='cancelled';inference.ready=true}}
    }}
  const manager=new NpcConversations(inference),chat=manager.playerChats
  const actor=createNpcActor({id:'npc:a',name:'Susan Smith',species:'human',traits:{friendliness:5,chattiness:10},home:{id:'home'}},{x:0,y:0,z:0,yaw:0},[],'Meadow')
  actor.state='Relaxing';actor.chatAfter=1000
  const member=(id,x,z=0,y=0)=>({id,p:{x,y,z,yaw:0,pitch:0,grounded:true},keys:new Set(['KeyW']),jump:true})
  const a=member(1,1.2),b=member(2,2),far=member(3,20),up=member(4,1,0,3)
  const island={world:{population:{npcs:[actor.record],jobs:[],residences:[{id:'home',address:'House 1'}]}},
    members:new Map([a,b,far,up].map(m=>[m.id,m])),npcActors:new Map([[actor.id,actor]]),petActors:new Map(),
    openDoors:new Set(),nearbyResidents:new NearbyResidents(),conversations:manager,worldTime:()=>seconds}
  island.nearbyResidents.refresh(island.npcActors.values())
  const advance=(n=1)=>{for(let i=0;i<n;i++){seconds+=1/60;manager.advance(island,seconds,1/60)}}
  function complete(text=answer){assert.ok(job);job.result=text;job.state='ready';inference.ready=true;advance(90)}
  const command=(m,action,extra={})=>chat.command(island,m,{action,...extra})
  return {island,manager,chat,actor,a,b,far,up,inference,requests,advance,complete,command,get job(){return job},set time(v){seconds=v}}
}

test('dropdown and direct reservation use live proximity, awake state, sight and exclusive ownership, not chattiness or cooldown',()=>{
  const f=fixture(),{a,b,far,up,actor,island,command,advance}=f
  advance()
  assert.deepEqual(a.chatTargets,[{id:actor.id,name:actor.record.name}])
  assert.deepEqual(far.chatTargets,[]);assert.deepEqual(up.chatTargets,[])
  assert.equal(command(far,'start',{target:actor.id}),false)
  actor.p.lying={sleeping:true}
  assert.equal(command(a,'start',{target:actor.id}),false)
  delete actor.p.lying
  assert.equal(command(a,'start',{target:actor.id}),true)
  assert.equal(a.keys.size,0);assert.equal(a.jump,false)
  assert.equal(actor.conversation.player,a)
  assert.equal(command(b,'start',{target:actor.id}),false)
  assert.equal(island.conversations.pairs.size,0)
  const before=actor.cooldown
  advanceNpc(island,actor)
  assert.equal(actor.cooldown,before)
  advance(90)
  assert.ok(Math.abs(actor.p.yaw+Math.PI/2)<.02)
  assert.ok(Math.abs(a.p.yaw-Math.PI/2)<.02)
  assert.equal(command(a,'end'),true)
  assert.equal(actor.conversation,undefined);assert.equal(a.chatSession,undefined);assert.equal(actor.p.chat,undefined)
  assert.equal(actor.p.yaw,0)
})

test('the actual player words and each model reply feed bounded multi-turn history and re-engagement with the same resident',()=>{
  const f=fixture(),{a,b,far,up,actor,chat,command,advance,complete,requests}=f
  command(a,'start',{target:actor.id})
  assert.equal(command(a,'say',{text:'My name is Arn. What is your name?'}),true)
  assert.equal(command(a,'say',{text:'Another message before reply'}),false)
  advance()
  assert.equal(requests[0].options.kind,'player')
  assert.match(requests[0].messages[0].content,/Susan Smith/)
  assert.match(requests[0].messages[0].content,/physically present/)
  assert.match(requests[0].messages[0].content,/"friendliness":5/)
  assert.match(requests[0].messages[0].content,/"home":"House 1"/)
  assert.match(requests[0].messages[0].content,/"totalPeopleIncludingSpeakers":3/)
  assert.deepEqual(requests[0].messages.slice(1),[{role:'user',content:'My name is Arn. What is your name?'}])
  complete("I'm Susan. Nice to meet you, Arn.")
  assert.equal(actor.p.chat.text,"I'm Susan. Nice to meet you, Arn.")
  assert.equal(a.chatLog.length,2);assert.equal(b.chatLog.length,2)
  assert.equal(a.chatLog[0].name,'You');assert.equal(b.chatLog[0].name,'Visitor')
  assert.equal(far.chatLog,undefined);assert.equal(up.chatLog,undefined)
  const peer={}
  assert.equal(chat.packet(a,peer).events.length,2)
  assert.equal(chat.packet(a,peer),undefined,'no repeated speech on subsequent packets')
  command(a,'end');command(a,'start',{target:actor.id})
  command(a,'say',{text:'Do you remember my name?'});advance()
  assert.deepEqual(requests[1].messages.slice(1),[
    {role:'user',content:'My name is Arn. What is your name?'},
    {role:'assistant',content:"I'm Susan. Nice to meet you, Arn."},
    {role:'user',content:'Do you remember my name?'}])
  complete()
  for(let i=0;i<10;i++){command(a,'say',{text:'Question '+i});advance();complete()}
  assert.equal(a.chatSession.history.length,playerHistoryLimit)
  assert.equal(chat.stats().playerChatTurns,12)
  assert.equal(a.chatHistories.size,1)
  assert.equal(command(a,'say',{text:'x'.repeat(301)}),false)
  assert.equal(command(a,'say',{text:'\u0000'}),false)
})

test('no audible speech through the house wall/closed door, no cross-floor or distant events; repeat lines have distinct sequences',()=>{
  const f=fixture(),{island,a,b,actor,chat,far}=f
  const house={type:'house',id:0,x:0,y:0,z:0,turn:0}
  island.world.houses=[house]
  Object.assign(actor.p,{x:0,z:3})
  Object.assign(a.p,{x:0,z:5})
  Object.assign(b.p,{x:.5,z:3.2})
  assert.equal(playerChatEligible(island,a,actor,0),false)
  chat.emit(island,actor,'Hello',0)
  assert.equal(a.chatLog,undefined);assert.equal(b.chatLog.length,1)
  island.openDoors.add(doorId(house,0))
  assert.equal(playerChatEligible(island,a,actor,0),true)
  chat.emit(island,actor,'Hello',0)
  chat.emit(island,actor,'Hello',0)
  assert.deepEqual(a.chatLog.map(e=>e.seq),[1,2])
  for(let i=0;i<120;i++)chat.emit(island,actor,'Hello',0)
  assert.equal(a.chatLog.length,chatLogLimit)
  assert.equal(far.chatLog,undefined)
})

test('inference queue is exclusive, replies never canned on failure, and commands, distance, expiry, departure and replacement release the resident',()=>{
  for(const reason of ['failure','command','distance','expiry','departure','replacement']) {
    const f=fixture(),{a,actor,chat,command,advance,manager,island,inference}=f
    command(a,'start',{target:actor.id})
    inference.ready=false
    command(a,'say',{text:'Hello'});advance()
    assert.equal(chat.stats().playerChatQueued,1)
    inference.ready=true;advance();assert.ok(f.job)
    if(reason==='failure'){
      f.job.state='failed';advance()
      assert.equal(a.chatLog.length,1)
      assert.match(a.chatNotice,/No reply/)
      assert.equal(a.chatSession.history.length,0)
      command(a,'end')
    }
    if(reason==='command')manager.interrupt(actor)
    if(reason==='distance'){a.p.x=50;advance(20)}
    if(reason==='expiry'){f.time=130;advance()}
    if(reason==='departure'){island.members.delete(a.id);advance()}
    if(reason==='replacement')manager.stop()
    assert.equal(actor.conversation,undefined,reason)
    assert.equal(actor.p.chat,undefined,reason)
    assert.equal(a.chatSession,undefined,reason)
    assert.equal(f.job.state,reason==='failure'?'failed':'cancelled')
  }
})

test('direct player conversation interrupts an ambient pair and queued player turns take priority over ambient scan',()=>{
  const f=fixture(),{a,actor,island,manager,chat,advance,command,requests,inference}=f
  const other=createNpcActor({id:'npc:b',name:'Joe',species:'human',traits:{chattiness:90}},{x:1.5,y:0,z:1},[],'Meadow')
  actor.record.traits.chattiness=90;actor.chatAfter=0
  island.npcActors.set(other.id,other);island.nearbyResidents.refresh(island.npcActors.values())
  advance();assert.equal(manager.pairs.size,1)
  assert.equal(command(a,'start',{target:actor.id}),true)
  assert.equal(manager.pairs.size,0);assert.equal(other.conversation,undefined)
  assert.equal(requests.length,1);assert.equal(f.job.state,'cancelled')
  command(a,'say',{text:'Hi'});advance()
  assert.equal(requests.at(-1).options.kind,'player')
  assert.equal(chat.sessions.size,1)
  assert.equal(inference.ready,false)
})

test('ambient dialogue enters the listening log only when each line is actually spoken',()=>{
  const f=fixture(),{a,b,far,actor,island,manager,advance,inference}=f
  const other=createNpcActor({id:'npc:b',name:'Joe',species:'human',traits:{chattiness:90}},{x:1.5,y:0,z:1},[],'Meadow')
  actor.record.traits.chattiness=90;actor.chatAfter=0
  island.npcActors.set(other.id,other);island.nearbyResidents.refresh(island.npcActors.values())
  advance()
  assert.equal(manager.pairs.size,1)
  assert.equal(a.chatLog,undefined)
  f.job.result=[{speaker:'A',text:'Hello'},{speaker:'B',text:'Hello'}]
  f.job.state='ready';inference.ready=true
  advance(90)
  assert.equal(a.chatLog.length,1)
  assert.equal(a.chatLog[0].name,'Susan Smith')
  advance(240)
  assert.deepEqual(a.chatLog.map(e=>[e.seq,e.name,e.text]),[[1,'Susan Smith','Hello'],[2,'Joe','Hello']])
  assert.equal(b.chatLog.length,2);assert.equal(far.chatLog,undefined)
})

test('contact transcript LRU is bounded per connection',()=>{
  const f=fixture(),{a,actor,island,command}=f
  for(let i=0;i<playerContactLimit+3;i++){
    const id='npc:extra'+i
    const NPC=createNpcActor({...actor.record,id},{x:0,y:0,z:0},[],'Meadow')
    island.npcActors.set(id,NPC)
    assert.equal(command(a,'start',{target:id}),true)
    command(a,'end')
  }
  assert.equal(a.chatHistories.size,playerContactLimit)
  assert.equal(a.chatHistories.has('npc:extra0'),false)
})

test('real inference parser supports plain speech, preserves profanity and rejects invalid content',async()=>{
  assert.equal(parsePlayerReply('  Hello, damn it!\nHow are you? '),'Hello, damn it! How are you?')
  for(const text of ['','<script>','x'.repeat(501)])assert.throws(()=>parsePlayerReply(text))
  let request
  const service=new LocalInference({fetcher:async(_url,init)=>{
    request=JSON.parse(init.body)
    return new Response(JSON.stringify({choices:[{message:{content:answer}}]}))
  }})
  const job=service.request([{role:'user',content:'Hi'}],{kind:'player'})
  await job.promise
  assert.equal(job.state,'ready');assert.equal(job.result,answer)
  assert.equal(request.max_tokens,180)
  assert.equal(service.stats().completed,1)
})

test('real Island and WebSocket clients: nearby chat is connection-local, pauses motion and resumes after reply or disconnect',{timeout:10000},async t=>{
  let modelRequests=0
  const service=new LocalInference({fetcher:async()=>{
    modelRequests++
    return new Response(JSON.stringify({choices:[{message:{content:answer}}]}))
  }})
  const island=new Island(undefined,undefined,service)
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:4,recreation:2,population:2,bungalows:0})
  const http=createServer(),server=connect(http,island),clients=[]
  t.after(async()=>{
    for(const c of clients)c.socket.terminate()
    await new Promise(resolve=>server.close(resolve))
    await new Promise(resolve=>http.close(resolve))
  })
  http.listen(0,'127.0.0.1');await once(http,'listening')
  const base='127.0.0.1:'+http.address().port
  async function join() {
    const socket=new WebSocket('ws://'+base+'/play',{origin:'http://'+base}),packets=[]
    const c={socket,packets,send:msg=>socket.send(JSON.stringify({...msg,revision:island.revision}))}
    clients.push(c);socket.on('message',data=>packets.push(JSON.parse(data)))
    await once(socket,'message');c.id=packets[0].id;return c
  }
  async function waitFor(c,fn) {
    for(let i=0;i<160;i++) {
      const packet=c.packets.find(fn)
      if(packet)return packet
      await once(c.socket,'message')
    }
    assert.fail('Expected chat packet missing')
  }
  const a=await join(),b=await join(),actor=[...island.npcActors.values()][0]
  const park=island.unhousedDestinations.parks[0]
  assert.ok(park)
  const player=island.members.get(a.id)
  island.fleet.vehicles[0].pilot=null
  Object.assign(player.p,park.point,{vehicleId:null,grounded:true,vy:0,x:park.point.x-1})
  Object.assign(island.members.get(b.id).p,park.point,{x:park.point.x+100,grounded:true})
  for(const n of island.npcActors.values()){
    if(n.work)island.releaseWork(n)
    n.activity=null;n.activityId=null;n.action=null;n.cooldown=100000;n.chatAfter=100000
    Object.assign(n.p,park.point,{grounded:true,yaw:0,lying:null,seated:null})
    n.state='Relaxing in park'
  }
  await waitFor(a,p=>p.localChat?.state?.targets.some(n=>n.id===actor.id))
  a.send({type:'playerChat',action:'start',target:actor.id})
  await waitFor(a,p=>p.localChat?.state?.active?.id===actor.id)
  const oldX=player.p.x
  a.send({type:'input',keys:['KeyW'],yaw:0,pitch:0,jump:true})
  a.send({type:'playerChat',action:'say',text:'Hello!'})
  await waitFor(a,p=>p.localChat?.events?.some(e=>e.text===answer))
  assert.equal(modelRequests,1);assert.equal(player.p.x,oldX)
  assert.ok(a.packets.some(p=>p.localChat?.events?.some(e=>e.text==='Hello!')))
  assert.ok(!b.packets.some(p=>p.localChat?.events?.length||p.localChat?.state?.active))
  assert.equal(a.packets.flatMap(p=>p.localChat?.events??[]).filter(e=>e.text===answer).length,1)
  a.socket.terminate()
  await once(a.socket,'close')
  for(let i=0;i<20&&actor.conversation;i++)await once(b.socket,'message')
  assert.equal(actor.conversation,undefined)
  assert.equal(actor.p.chat,undefined)
})
