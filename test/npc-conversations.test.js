import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp,mkdir,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as T from 'three'
import { LocalInference,parseDialogue,parseConversation,defaultAiUrl,defaultAiModel } from '../ai-inference.js'
import { NpcConversations,conversationEligible,dialoguePrompt } from '../npc-conversations.js'
import { NearbyResidents } from '../npc-nearby.js'
import { PedestrianCrossings } from '../pedestrian-crossings.js'
import { compileCity,emptyBlueprint } from '../client/city-blueprint.js'
import { chatTime } from '../npc-chat-context.js'
import { daySeconds,cycleSeconds } from '../client/day-cycle.js'
import { assignAddresses } from '../addresses.js'
import { doorId } from '../client/buildings.js'
import { createNpcActor,advanceNpc,npcSnapshots } from '../npc-controller.js'
import { npcMonitor } from '../npc-monitor.js'
import { npcSpeech,speechLines } from '../client/npc-speech.js'
import { createNpcModel } from '../client/npcs.js'
import { inferenceRates } from '../client/performance.js'
import { ServerGpuTelemetry } from '../server-gpu.js'

const lines=[{speaker:'A',text:'Hello there.'},{speaker:'B',text:'Lovely day!'}]
const reply=()=>({choices:[{message:{content:JSON.stringify({lines})}}],usage:{prompt_tokens:200,completion_tokens:40}})
function fixture() {
  const a=createNpcActor({id:'a',name:'William',species:'human',traits:{friendliness:80,chattiness:50,curiosity:91},job:{id:'job'}},{x:0,y:0,z:0,yaw:0},[],'Meadow')
  const b=createNpcActor({id:'b',name:'Susan',species:'human',traits:{friendliness:70,chattiness:49}},{x:1,y:0,z:0,yaw:0},[],'Meadow')
  const actors=new Map([[a.id,a],[b.id,b]])
  const near=new NearbyResidents()
  near.refresh(actors.values())
  let job,messages,cancelled=0
  const inference={ready:true,request(p){messages=p;this.ready=false
    return job={state:'pending',cancel(){cancelled++;this.state='cancelled'}}},stats(){return {}}}
  const manager=new NpcConversations(inference)
  const island={world:{population:{jobs:[{id:'job',role:'Teacher',address:'High School'}],npcs:[a.record,b.record]}},
    members:new Map([[1,{p:{x:2,y:0,z:1}}]]),npcActors:actors,petActors:new Map(),nearbyResidents:near,
    openDoors:new Set(),conversations:manager,worldTime:()=>0}
  return {a,b,island,manager,inference,get job(){return job},get messages(){return messages},get cancelled(){return cancelled}}
}

test('conversation threshold is strictly over 98; sleepers, pets, obstacles to attention, distant and busy actors cannot join',()=>{
  const {a,b,island}=fixture()
  const eligible=()=>conversationEligible(island,a,b,0)
  assert.equal(eligible(),true)
  b.record.traits.chattiness=48;assert.equal(eligible(),false)
  b.record.traits.chattiness=49
  a.record.traits.friendliness=2;b.record.traits.friendliness=0
  assert.equal(eligible(),true,'unfriendly but chatty residents can converse')
  for(const [field,value] of [['lying',{sleeping:true}],['vehicleId','gyro'],['grounded',false],
    ['workPose','computer'],['seated',{exercise:'running'}],['x',3],['y',2]]) {
    const old=b.p[field];b.p[field]=value;assert.equal(eligible(),false,field);b.p[field]=old
  }
  for(const field of ['command','override','work','elevatorTrip']){b[field]={};assert.equal(eligible(),false,field);delete b[field]}
  b.record.species='cat';assert.equal(eligible(),false);b.record.species='human'
  b.p.seated={height:.5,yaw:-Math.PI/2};assert.equal(eligible(),false,'cannot turn head 180 degrees on a bench')
  b.p.seated.yaw=0;assert.equal(eligible(),true,'sideways gaze on bench')
  island.members.get(1).p.x=40;assert.equal(eligible(),false)
})

function installRoad(f,villages=[{y:0,roads:[{x:0,z:0,length:40,angle:0}],
  crosswalks:[{x:0,z:0,y:0,angle:0,depth:1.5}]}]){
  f.island.world.villages=villages
  f.island.fleet={traffic:{crosswalks:new PedestrianCrossings(villages),cars:[]}}
}
test('ambient chats exclude either resident on the roadway or crosswalk, even without test cars',()=>{
  const f=fixture(),{a,b,island,manager}=f
  installRoad(f)
  assert.equal(conversationEligible(island,a,b,0),false)
  manager.advance(island,0,1/60)
  assert.equal(f.job,undefined,'no inference request on the roadway')
  assert.equal(manager.pairs.size,0)
  a.p.z=2.8;b.p.z=3.5
  assert.equal(conversationEligible(island,a,b,1),false,'one resident is still on the road')
  assert.equal(conversationEligible(island,b,a,1),false,'check both participants')
  a.p.z=3.5
  assert.equal(conversationEligible(island,a,b,1),true,'sidewalks remain eligible')
  a.p.z=b.p.z=0;a.p.y=b.p.y=3
  island.members.get(1).p.y=3
  assert.equal(conversationEligible(island,a,b,1),true,'a different elevation is not the road')
  a.p.z=b.p.z=3.5;a.p.y=b.p.y=0;island.members.get(1).p.y=0
  island.nearbyResidents.refresh(island.npcActors.values())
  manager.advance(island,1,1/60)
  assert.ok(f.job&&a.conversation&&b.conversation)
})
test('ambient chats also exclude asphalt bevels between manually drawn roads',()=>{
  const f=fixture(),{a,b,island}=f
  const design=emptyBlueprint()
  design.roads=[{id:'one',kind:'straight',points:[{x:-30,z:0},{x:0,z:0}]},
    {id:'two',kind:'straight',points:[{x:0,z:0},{x:-20,z:10}]}]
  const compiled=compileCity(design,{x:0,z:0,hx:100,hz:100})
  installRoad(f,[{y:0,roads:compiled.roads,roadJoins:compiled.roadJoins}])
  const roads=island.fleet.traffic.crosswalks.roads
  const join=compiled.roadJoins.find(j=>{
    const p={x:j.asphalt.reduce((s,q)=>s+q[0],0)/3,y:0,z:j.asphalt.reduce((s,q)=>s+q[1],0)/3}
    return !roads.at(p)&&roads.onPavement(p)
  })
  assert.ok(join,'fixture has a paved corner outside the normal strips')
  const p={x:join.asphalt.reduce((s,q)=>s+q[0],0)/3,y:0,z:join.asphalt.reduce((s,q)=>s+q[1],0)/3}
  Object.assign(a.p,p);Object.assign(b.p,p,{x:p.x+.5})
  assert.equal(conversationEligible(island,a,b,0),false)
})
for(const active of [false,true])test(`a ${active?'speaking':'pending'} ambient pair is interrupted if a resident ends up on the road`,()=>{
  const f=fixture(),{a,b,island,manager}=f
  installRoad(f)
  a.p.z=b.p.z=3.5
  manager.advance(island,0,1/60)
  assert.ok(a.conversation&&b.conversation)
  if(active){
    f.job.state='ready';f.job.result=lines
    for(let i=1;i<=90;i++)manager.advance(island,i/60,1/60)
    assert.ok(a.p.chat.text||b.p.chat.text)
  }
  a.p.z=2.8
  manager.advance(island,active?2:.6,1/60)
  assert.equal(manager.pairs.size,0)
  assert.equal(manager.interrupted,1)
  assert.equal(a.conversation,undefined);assert.equal(b.conversation,undefined)
  assert.equal(a.p.chat,undefined);assert.equal(b.p.chat,undefined)
  assert.equal(f.cancelled,active?0:1)
  assert.equal(manager.finished,0)
})
test('released followers may chat during their original wait, but never during active commands or after the deadline',()=>{
  const f=fixture(),{a,b,island,manager}=f
  let seconds=0
  island.worldTime=()=>seconds
  for(const phase of ['following','stopping','returning']) {
    a.command={phase,until:10}
    assert.equal(conversationEligible(island,a,b,seconds),false,phase)
  }
  a.command={kind:'follow',phase:'waiting',until:10,leader:1}
  b.command={kind:'follow',phase:'waiting',until:15,leader:1}
  a.state=b.state='Waiting after command'
  assert.equal(conversationEligible(island,a,b,0),true)
  assert.equal(conversationEligible(island,a,b,10),false)
  manager.advance(island,seconds,1/60)
  assert.ok(a.conversation&&b.conversation)
  f.job.state='ready';f.job.result=lines
  for(let i=1;i<65;i++){
    seconds=i/60
    manager.advance(island,seconds,1/60)
    advanceNpc(island,a);advanceNpc(island,b)
  }
  assert.equal(a.p.chat.text,lines[0].text)
  assert.equal(a.command.until,10)
  assert.equal(b.command.until,15)
  seconds=10
  manager.advance(island,seconds,1/60)
  assert.equal(manager.pairs.size,0)
  assert.equal(a.p.chat,undefined);assert.equal(b.p.chat,undefined)
  assert.equal(b.p.yaw,0)
  advanceNpc(island,a)
  assert.equal(a.command,null,'expired wait resumes routine immediately')
  advanceNpc(island,b)
  assert.equal(b.command.phase,'waiting')
  assert.equal(b.command.until,15,'partner wait not reset or extended')
})

test('default local inference uses the discovered Colossus router and exact Dolphin model alias; overrides remain available',()=>{
  const service=new LocalInference()
  assert.equal(defaultAiUrl,'http://127.0.0.1:8082/v1/chat/completions')
  assert.equal(defaultAiModel,'Dolphin3.0-Llama3.1-8B-Q8_0')
  assert.equal(String(service.url),defaultAiUrl)
  assert.equal(service.model,defaultAiModel)
  const overridden=new LocalInference({url:'http://127.0.0.1:9000/v1/chat/completions',model:'custom'})
  assert.equal(overridden.url.port,'9000');assert.equal(overridden.model,'custom')
})

test('prompt includes both actual occupations, all traits and outstanding needs rather than instructions to execute actions',()=>{
  const {a,b,island}=fixture()
  a.needs.hunger=88;a.needs.comfort=25
  const prompt=dialoguePrompt(island,a,b,1200)
  const data=JSON.parse(prompt[1].content)
  assert.equal(data.residents[0].occupation,'Teacher')
  assert.equal(data.residents[0].workplace,'High School')
  assert.equal(data.residents[0].traits.curiosity,91)
  assert.equal(Object.keys(data.residents[0].traits).length,16)
  assert.equal(data.residents[0].traits.laziness,50)
  assert.equal(data.residents[0].traits.scofflaw,50)
  assert.deepEqual(data.residents[0].needs,{hunger:88,comfort:25})
  assert.equal(data.residents[1].traits.friendliness,70)
  assert.match(prompt[0].content,/0 satisfied, 100 urgent/)
})

test('conversation clock names the actual lighting at midnight, sunrise, midday and sunset',()=>{
  assert.deepEqual(chatTime(daySeconds+300),{day:1,clock:'01:00',period:'late night',lighting:'Dark night; no sunshine'})
  assert.match(chatTime(daySeconds-1).lighting,/Dusk; fading sunlight/)
  assert.match(chatTime(daySeconds+1).lighting,/Dusk twilight; sun below horizon/)
  assert.match(chatTime(cycleSeconds-1).lighting,/Predawn twilight; sun below horizon/)
  assert.match(chatTime(cycleSeconds).lighting,/Dawn; dim rising sunlight/)
  assert.equal(chatTime(daySeconds/2).lighting,'Daylight')
  const {a,b,island}=fixture()
  const prompt=dialoguePrompt(island,a,b,daySeconds+300)
  assert.equal(JSON.parse(prompt[1].content).time.lighting,'Dark night; no sunshine')
  assert.match(prompt[0].content,/Never mention present sunshine at night/)
})

test('a chat-start snapshot bounds visible names, counts bystanders once, includes pets and actual local venues',()=>{
  const f=fixture(),{a,b,island,manager}=f
  const add=(id,x,y,z,state='Walking outside')=>{
    const actor=createNpcActor({id,name:id,species:'human'},{x,y,z},[],'Meadow')
    actor.state=state;island.npcActors.set(id,actor);return actor
  }
  for(let i=0;i<8;i++)add('Neighbour '+i,3+i,0,0)
  add('Remote resident',80,0,0)
  add('Different floor',1,3,1)
  add('Sleeping resident',1,0,2).p.lying={sleeping:true}
  island.world.population.npcs.push({id:'unspawned',name:'Unspawned resident',species:'human'})
  island.members.set(2,{p:{x:1,y:50,z:1,grounded:false}})
  island.members.set(3,{p:{x:2,y:0,z:2,grounded:true,vehicleId:'gyro'}})
  island.petActors.set('cat',{record:{name:'Cat1',species:'cat'},p:{x:2,y:0,z:2},state:'Napping in park'})
  island.petActors.set('dog',{record:{name:'Dog1',species:'dog'},p:{x:90,y:0,z:0},state:'Walking to park'})
  const site=(type,id,x,z)=>({type,id,x,y:0,z,turn:0,village:0})
  Object.assign(island.world,{burgerWorlds:[site('burgerWorld',0,28,15)],
    fastFood2:[site('fastFood2',0,40,16)],fastFood3:[site('fastFood3',0,60,14)],
    familyRestaurant1:[site('familyRestaurant1',0,160,0)],
    pocketParks:[site('pocketPark',0,12,12)],
    churches:[site('church',0,50,22)],gyms:[site('gym',0,25,35)],
    convenienceStore:[site('convenienceStore',0,32,40)]})
  assignAddresses(island.world)
  a.scheduleNext={label:'Attend assigned job',minute:1500}
  a.record.preferences={visitPark:93,visitChurch:72,visitRestaurant:70}
  island.nearbyResidents.refresh(island.npcActors.values())
  manager.advance(island,daySeconds+300,1/60)
  const data=JSON.parse(f.messages[1].content)
  assert.equal(data.time.clock,'01:00')
  assert.equal(data.nearby.otherResidents,8)
  assert.equal(data.nearby.unnamedPeople,1)
  assert.equal(data.nearby.totalPeopleIncludingSpeakers,11)
  assert.equal(data.nearby.nearestResidents.length,5)
  assert.ok(data.nearby.nearestResidents.every(n=>n.person==='Unfamiliar resident'&&!n.name&&n.activity==='Walking outside'))
  assert.deepEqual(data.nearby.pets,[{name:'Cat1',species:'cat',activity:'Napping in park'}])
  assert.equal(data.nearbyVenues.restaurant.length,2)
  assert.match(data.nearbyVenues.restaurant[0].name,/Burger World/)
  assert.match(data.nearbyVenues.restaurant[1].name,/Taco Town/)
  assert.match(data.nearbyVenues.church[0].name,/Church/)
  assert.match(data.nearbyVenues.park[0].name,/Pocket Park/)
  assert.match(data.nearbyVenues.shop[0].name,/24\/7/)
  assert.equal(data.nearbyVenues.pub.length,0)
  assert.ok(!JSON.stringify(data).includes('Remote resident'))
  assert.ok(!JSON.stringify(data).includes('Different floor'))
  assert.ok(!JSON.stringify(data).includes('Unspawned resident'))
  assert.ok(!JSON.stringify(data).includes('Maple Room'))
  assert.deepEqual(data.residents[0].nextScheduled,{activity:'Attend assigned job',time:'01:00'})
  assert.deepEqual(data.residents[0].interests,['Visit park','Visit church'])
  assert.equal(data.residents[0].posture,'Standing')
})

test('nearby context does not reveal a person behind a closed front door',()=>{
  const {a,b,island}=fixture()
  const house={type:'house',id:0,x:0,y:0,z:0,turn:0,address:'City 1 · House 1 #1'}
  island.world.houses=[house]
  Object.assign(a.p,{x:0,z:5})
  Object.assign(b.p,{x:.45,z:5})
  const c=createNpcActor({id:'c',name:'Inside resident',species:'human'},{x:0,y:0,z:3},[],'Meadow')
  island.npcActors.set(c.id,c)
  island.nearbyResidents.refresh(island.npcActors.values())
  const data=()=>JSON.parse(dialoguePrompt(island,a,b,0)[1].content)
  assert.equal(data().nearby.otherResidents,0)
  island.openDoors.add(doorId(house,0))
  assert.equal(data().nearby.otherResidents,1)
  assert.equal(data().nearby.nearestResidents[0].person,'Unfamiliar resident')
  const {memory}=island.conversations
  const intro=[{speaker:'A',text:'Hello.'},{speaker:'B',text:"I'm Inside."}]
  memory.remember(a,c,intro,{at:1})
  assert.equal(data().nearby.nearestResidents[0].person,'Unfamiliar resident','name hidden from the shared prompt until both know it')
  memory.remember(b,c,intro,{at:2})
  assert.equal(data().nearby.nearestResidents[0].name,'Inside resident')
})

test('a pair pauses its route and retains its seat, faces before speaking, alternates, then resumes their untouched action',()=>{
  const f=fixture(),{a,b,island,manager}=f
  a.activity={activity:{steps:[{action:'walkRoute'}]},bindings:{}}
  a.activityId='walk';a.action='walkRoute';a.actionState={index:4};a.state='Walking to work'
  b.p.seated={height:.5,yaw:0};const seat=b.p.seated
  const before=[a.p.x,a.p.y,a.p.z,b.p.x,b.p.y,b.p.z]
  manager.advance(island,0,1/60)
  assert.equal(manager.pairs.size,1);assert.ok(a.conversation&&b.conversation)
  assert.equal(a.p.chat.text,'')
  assert.equal(f.messages.length,2)
  let advanced=0
  const actions={walkRoute:{run(){advanced++;return 'running'}}}
  advanceNpc(island,a,{},actions);assert.equal(advanced,0)
  assert.deepEqual(a.actionState,{index:4})
  f.job.state='ready';f.job.result=lines
  manager.advance(island,.1,1/60)
  assert.equal(a.p.chat.text,'','must not speak until physically facing')
  for(let i=2;i<65;i++)manager.advance(island,i/60,1/60)
  assert.ok(Math.abs(a.p.yaw+Math.PI/2)<.02)
  assert.ok(Math.abs(b.p.yaw-Math.PI/2)<.02)
  assert.equal(a.p.chat.text,lines[0].text);assert.equal(b.p.chat.text,'')
  const snapshot=npcSnapshots(island.npcActors)
  assert.equal(snapshot[0].chat.text,lines[0].text)
  assert.equal(snapshot[0].state,'Chatting with Susan')
  assert.equal(npcMonitor(island,{roster:true}).activities[0],'Chatting with Susan')
  for(let i=65;i<300;i++)manager.advance(island,i/60,1/60)
  assert.equal(b.p.chat.text,lines[1].text);assert.equal(a.p.chat.text,'')
  for(let i=300;i<600;i++)manager.advance(island,i/60,1/60)
  assert.equal(manager.finished,1);assert.equal(manager.pairs.size,0)
  assert.equal(a.p.chat,undefined);assert.equal(b.p.chat,undefined)
  assert.equal(b.p.seated,seat)
  assert.deepEqual([a.p.x,a.p.y,a.p.z,b.p.x,b.p.y,b.p.z],before)
  assert.equal(a.p.yaw,0);assert.equal(b.p.yaw,0)
  assert.ok(a.chatAfter>60&&b.chatAfter>60)
  advanceNpc(island,a,{},actions);assert.equal(advanced,1)
})

test('completed introductions and recaps inform repeat chats; interrupted reply creates no memory',()=>{
  const f=fixture(),{a,b,island,manager,inference}=f
  const memory=manager.memory
  manager.advance(island,0,1/60)
  let context=JSON.parse(f.messages[1].content).relationship
  assert.equal(context.previousConversations,0)
  assert.equal(context.A.knowsPartnerName,false)
  f.job.state='ready'
  f.job.result=[{speaker:'A',text:"Hello Susan! I'm William."},{speaker:'B',text:"Hi William! I'm Susan."}]
  f.job.memory='They introduced themselves by name.'
  f.job.impressions={A:'positive',B:'negative'}
  for(let i=1;i<65;i++)manager.advance(island,i/60,1/60)
  assert.equal(a.p.chat.text,"Hello there! I'm William.")
  assert.equal(memory.stats().knownPairs,0,'speech not finished')
  for(let i=65;i<900;i++)manager.advance(island,i/60,1/60)
  assert.equal(memory.get(a.id,b.id).knowsName,true)
  assert.equal(memory.get(b.id,a.id).knowsName,true)
  assert.equal(memory.get(a.id,b.id).affection,56)
  assert.equal(memory.get(b.id,a.id).affection,44)
  assert.equal(memory.stats().knownPairs,1)
  assert.equal(memory.stats().knownNames,2)
  assert.equal(memory.stats().storedRecaps,2)
  const stats=npcMonitor(island,{stats:a.id}).stats.social
  assert.equal(stats.totalContacts,1)
  assert.equal(stats.contacts[0].name,'Susan')
  assert.match(stats.contacts[0].recaps[0].summary,/Hello there/)
  inference.ready=true
  a.chatAfter=b.chatAfter=0
  manager.advance(island,150,1/60)
  context=JSON.parse(f.messages[1].content).relationship
  assert.equal(context.previousConversations,1)
  assert.equal(context.A.knowsPartnerName,true)
  assert.equal(context.memories.length,1,'shared recap sent only once')
  assert.deepEqual(context.memories[0].rememberedBy,['A','B'])
  assert.equal(manager.stats().repeatChats,1)
  assert.equal(manager.stats().recallChats,1)
  f.job.state='ready';f.job.result=[{speaker:'A',text:'Hi Susan!'}, {speaker:'B',text:'Hi William!'}]
  f.job.memory='They made plans to meet next week.'
  for(let i=1;i<65;i++)manager.advance(island,150+i/60,1/60)
  assert.equal(a.p.chat.text,'Hi Susan!')
  manager.interrupt(a)
  assert.equal(memory.get(a.id,b.id).conversations,1)
  assert.equal(memory.get(a.id,b.id).recaps.length,1)
})

test('optional model memory metadata is bounded and invalid metadata does not reject dialogue',()=>{
  const data=parseConversation(JSON.stringify({lines,memory:'They chatted about the park.',impressions:{A:'positive',B:'negative'},outing:null}))
  assert.equal(data.memory,'They chatted about the park.')
  assert.deepEqual(data.impressions,{A:'positive',B:'negative'})
  assert.deepEqual(parseConversation(JSON.stringify({lines,memory:'x'.repeat(181),impressions:{A:'invented'}})),{lines,outing:null})
})

test('commands, leaving observers, failure and world shutdown release both participants and abort pending inference',()=>{
  for(const reason of ['command','observer','failed','shutdown']) {
    const f=fixture(),{a,b,island,manager}=f
    manager.advance(island,0,1/60)
    if(reason==='command')manager.interrupt(a)
    if(reason==='observer'){island.members.clear();manager.advance(island,1,1/60)}
    if(reason==='failed'){f.job.state='failed';manager.advance(island,1,1/60)}
    if(reason==='shutdown')manager.stop()
    assert.equal(manager.pairs.size,0,reason)
    assert.equal(a.conversation,undefined);assert.equal(b.conversation,undefined)
    assert.equal(a.p.chat,undefined);assert.equal(b.p.chat,undefined)
    assert.equal(f.cancelled,reason==='failed'?0:1)
  }
})

test('dialogue parser rejects unexpected speakers, nonalternating lines, markup and oversized replies',()=>{
  assert.deepEqual(parseDialogue(JSON.stringify({lines})),lines)
  for(const invalid of [{lines:[lines[0],lines[0]]},{lines:[lines[0],{speaker:'C',text:'Hi'}]},
    {lines:[lines[0],{speaker:'B',text:'<script>'}]},{lines:[lines[0],{speaker:'B',text:'x'.repeat(121)}]}])
    assert.throws(()=>parseDialogue(JSON.stringify(invalid)))
  assert.throws(()=>parseDialogue('not JSON'))
})

test('real loopback model API handles one nonblocking request, model/token metrics and backoff',async t=>{
  let request,fail=false
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c)
    request=JSON.parse(Buffer.concat(chunks))
    if(fail){res.writeHead(503).end();return}
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(reply()))
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  let clock=0
  const service=new LocalInference({url:'http://127.0.0.1:'+server.address().port+'/v1/chat/completions',model:'test-model',now:()=>clock})
  const pending=service.request([{role:'user',content:'test'}])
  assert.equal(pending.state,'pending');assert.equal(service.request([]),null)
  clock=50;assert.equal(service.stats().busyMs,50)
  await pending.promise
  assert.deepEqual(pending.result,lines);assert.equal(request.model,'test-model');assert.equal(request.stream,false)
  assert.equal(service.stats().outputTokens,40)
  assert.equal(service.stats().promptTokens,200)
  fail=true
  const bad=service.request([]);await bad.promise
  assert.equal(service.stats().failed,1);assert.equal(service.ready,false)
  clock+=30001;assert.equal(service.ready,true)
  assert.equal(new LocalInference({url:'off'}).request([]),null)
})

test('inference timeout and cancellation do not hang the simulation or leave service busy',async()=>{
  const fetcher=(_url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('abort')),{once:true}))
  const service=new LocalInference({fetcher,timeout:10})
  const pending=service.request([])
  // Keep a ref'd timer alive so the intentionally unref'd inference timeout can fire.
  await Promise.all([pending.promise,new Promise(resolve=>setTimeout(resolve,30))])
  assert.equal(pending.state,'failed');assert.equal(service.stats().failed,1)
  const other=new LocalInference({fetcher})
  const cancelled=other.request([]);cancelled.cancel();await cancelled.promise
  assert.equal(cancelled.state,'cancelled');assert.equal(other.stats().cancelled,1);assert.equal(other.ready,true)
})

test('speech texture wraps long words, appears only for a nearby visible speaker and is disposed when finished',()=>{
  assert.deepEqual(speechLines('a longword',s=>s.length,4),['a','long','word'])
  const old=globalThis.document
  globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({measureText:s=>({width:s.length*14}),
    beginPath(){},roundRect(){},fill(){},stroke(){},fillText(){},moveTo(){},lineTo(){},closePath(){}})})}
  try {
    const root=new T.Group(),label=new T.Object3D(),speech=npcSpeech()
    label.position.set(0,2,0);label.scale.set(2,1,1)
    const p={x:0,y:0,z:0,chat:{with:'b',text:'Good morning'}}
    speech.update(root,p,label,true,p)
    assert.equal(root.children.length,1)
    const sprite=root.children[0],map=sprite.material.map
    assert.ok(sprite.position.y>2);assert.equal(sprite.material.depthTest,true)
    speech.update(root,p,label,true,p);assert.equal(sprite.material.map,map)
    let disposed=false;map.addEventListener('dispose',()=>disposed=true)
    speech.update(root,p,label,false,p)
    assert.equal(disposed,true);assert.equal(root.children.length,0)
    speech.update(root,p,label,true,{x:40,y:0,z:0});assert.equal(root.children.length,0)
    speech.update(root,{...p,chat:{with:'b',text:''}},label,true,p);assert.equal(root.children.length,0)
  } finally {globalThis.document=old}
})

test('seated humanoid turns its head toward a partner without rotating the seat/body',()=>{
  const npc=createNpcModel('male1')
  npc.pose({x:0,y:0,z:0,yaw:Math.PI/2,pitch:.2,seated:{yaw:0,height:.45},chat:{with:'a',text:''}},false,()=>0,0)
  assert.equal(npc.root.rotation.y,0)
  const head=npc.root.getObjectByName('head')
  assert.ok(Math.abs(head.rotation.y-Math.PI/2)<.001)
  assert.ok(Math.abs(head.rotation.x-.2)<.001)
})

test('AI F3 reports inference time separately from optional read-only hardware utilization',async t=>{
  assert.deepEqual(inferenceRates({ageMs:1000,busyMs:100,outputTokens:5,requests:1},
    {ageMs:2000,busyMs:500,outputTokens:15,requests:2}),{busy:40,tokens:10})
  const root=await mkdtemp(join(tmpdir(),'aiworld-gpu-'));t.after(()=>rm(root,{recursive:true,force:true}))
  const device=join(root,'card1','device');await mkdir(device,{recursive:true})
  await writeFile(join(device,'vendor'),'0x8086\n')
  await writeFile(join(device,'gpu_busy_percent'),'37\n')
  await writeFile(join(device,'mem_info_vram_used'),'1048576\n')
  const gpu=new ServerGpuTelemetry({root})
  await gpu.sample()
  assert.deepEqual(gpu.last,{state:'available',card:'card1',busy:37,used:1048576,total:null})
  const missing=new ServerGpuTelemetry({root,card:'card9'})
  await missing.sample();assert.equal(missing.last.state,'unavailable')
})

test('real Island ticks initiate an observed park dialogue at 60 Hz and a human command interrupts the pair',async t=>{
  const {Island}=await import('../session.js')
  const {joinGround}=await import('../fixtures/players.js')
  let clock=0
  const inference=new LocalInference({fetcher:async()=>new Response(JSON.stringify(reply()),{status:200})})
  const island=new Island(()=>clock,undefined,inference)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:4,recreation:2,population:2,bungalows:0})
  const id=joinGround(island)
  const [a,b]=island.npcActors.values()
  const park=island.unhousedDestinations.parks[0]
  assert.ok(park&&a&&b)
  for(const actor of [a,b]) {
    actor.record.traits.chattiness=75
    if(actor.work)island.releaseWork(actor)
    actor.activity=null;actor.activityId=null;actor.action=null;actor.cooldown=100000
    actor.state='Relaxing in park'
    Object.assign(actor.p,park.point,{grounded:true,yaw:0,seated:null,lying:null})
  }
  b.p.x+=1.2
  Object.assign(island.members.get(id).p,park.point,{x:park.point.x-1,yaw:0,grounded:true})
  const advance=n=>{for(let i=0;i<n;i++){clock+=1000/120;island.advance()}}
  advance(4)
  assert.equal(island.conversations.pairs.size,1)
  await inference.active.promise
  advance(160)
  const snaps=island.snapshot().npcs.filter(n=>[a.id,b.id].includes(n.id))
  assert.equal(snaps.filter(n=>n.chat?.text).length,1)
  assert.ok(snaps.every(n=>n.state.startsWith('Chatting with')))
  assert.equal(inference.stats().completed,1)
  assert.ok(island.command(id,{type:'npcCommand',revision:island.revision,target:a.id,action:'follow'}))
  assert.equal(island.conversations.pairs.size,0)
  assert.equal(a.p.chat,undefined);assert.equal(b.p.chat,undefined)
  assert.equal(a.command.phase,'following')
})
