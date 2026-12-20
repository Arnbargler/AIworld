import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { npcInterest, npcSnapshotContext } from '../npc-interest.js'
import { connect } from '../network.js'
import { npcDeltaDecoder } from '../client/npc-delta.js'
import { remotePlayers } from '../client/shared.js'
import { streamedCharacters } from '../client/npcs.js'

const npc=(id,x,z=0,extra={})=>({id,x,y:1,z,yaw:0,pitch:0,grounded:true,state:'At home',...extra})
const fixture=()=>({
  revision:1,players:[{id:1,x:0,y:1,z:0},{id:2,x:500,y:1,z:0}],
  npcs:[npc('near',15),npc('edge',120),npc('flight',175),npc('far',510,0,{action:'doWork',work:{target:'cart',slot:'doctor'}})],
  offLights:['house1'],openDoors:['door1'],vehicles:[],worldTime:3200
})
const world={npcActive:[{id:'far',shift:'night'}],npcFocus:{id:'far'}}
const ids=s=>s.npcs.map(n=>n.id)

test('independent horizontal interest, global counts/debug and reserved remote work',()=>{
  const snapshot=fixture(),before=JSON.stringify(snapshot),context=npcSnapshotContext(snapshot,world)
  const a=npcInterest(1),b=npcInterest(2)
  const first=a.snapshot(snapshot,context),second=b.snapshot(snapshot,context)
  assert.deepEqual(ids(first),['near','edge'])
  assert.deepEqual(ids(second),['far'])
  assert.deepEqual(first.npcSummary,{total:4,staff:1,onDuty:1,lunching:0,awayAtLunch:0,patients:0,admitted:0})
  assert.deepEqual(second.npcSummary,first.npcSummary)
  assert.deepEqual(first.npcDebug,snapshot.npcs[3])
  assert.ok(!('npcDebug' in second))
  assert.deepEqual(first.npcReservedWork,['cart/doctor'])
  assert.deepEqual(second.npcReservedWork,[])
  for(const key of ['players','openDoors','offLights','vehicles','worldTime','revision'])
    assert.deepEqual(first[key],snapshot[key])
  assert.equal(JSON.stringify(snapshot),before)
  a.setEnabled(false)
  assert.deepEqual(ids(a.snapshot(snapshot,context)),ids(snapshot))
  assert.deepEqual(ids(b.snapshot(snapshot,context)),['far'])
  a.setEnabled('true') // malformed toggle ignored
  assert.equal(a.snapshot(snapshot,context).npcStream.enabled,false)
  a.setEnabled(true)
  assert.deepEqual(ids(a.snapshot(snapshot,context)),['near','edge'])
})

test('radius has hysteresis, expands during flight, and resets on revision change',()=>{
  const snapshot=fixture(),a=npcInterest(1)
  const sample=()=>a.snapshot(snapshot,npcSnapshotContext(snapshot,world))
  assert.deepEqual(ids(sample()),['near','edge'])
  snapshot.npcs[1].x=139
  assert.ok(ids(sample()).includes('edge'))
  snapshot.npcs[1].x=141
  assert.ok(!ids(sample()).includes('edge'))
  snapshot.npcs[1].x=125
  assert.ok(!ids(sample()).includes('edge'))
  snapshot.npcs[1].x=120
  assert.ok(ids(sample()).includes('edge'))
  snapshot.npcs[1].x=135
  snapshot.revision++
  assert.ok(!ids(sample()).includes('edge'),'prior world membership cannot leak')
  snapshot.players[0].vehicleId='gyro'
  snapshot.players[0].y=250
  assert.deepEqual(ids(sample()),['near','edge','flight'],'vertical distance does not drop a town under a plane')
  snapshot.players[0].vehicleId=null
  assert.ok(!ids(sample()).includes('flight'))
  snapshot.players=[]
  assert.deepEqual(ids(sample()),[])
  const empty={revision:0,players:[]}
  assert.equal(a.snapshot(empty,null),empty)
})

test('streamed tracks and rigs disappear, dispose and re-enter at fresh position',()=>{
  const previous=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})}
  try {
    const tracks=remotePlayers(),records=new Map([['near',{id:'near',model:'male1',name:'Near'}]])
    const rigs=streamedCharacters(records)
    tracks.update([npc('near',15)])
    let poses=tracks.sample(1,.016)
    rigs.sync(poses,true)
    const first=rigs.loaded.get('near')
    assert.equal(rigs.root.children.length,1)
    let mesh,disposed=0
    first.root.traverse(o=>{if(o.isSkinnedMesh) mesh=o})
    mesh.geometry.addEventListener('dispose',()=>disposed++)
    tracks.update([])
    rigs.sync(tracks.sample(1,.016),true)
    assert.equal(rigs.loaded.size,0)
    assert.equal(rigs.root.children.length,0)
    assert.equal(disposed,1)
    tracks.update([npc('near',-95)])
    poses=tracks.sample(.5,.016)
    rigs.sync(poses,false)
    assert.equal(poses[0].x,-95)
    assert.notEqual(rigs.loaded.get('near'),first)
    let batched=false
    rigs.loaded.get('near').root.traverse(o=>{if(o.isSkinnedMesh) batched=true})
    assert.equal(batched,false)
    rigs.dispose()
    assert.equal(rigs.loaded.size,0)
  } finally {
    if(previous===undefined) delete globalThis.document
    else globalThis.document=previous
  }
})

test('real WebSocket clients receive distinct streams and toggle independently', {timeout:5000},async t=>{
  const state=fixture(),members=new Map()
  let next=1
  const island={world,members,revision:1,join(){const id=next++;members.set(id,true);return id},
    leave(id){members.delete(id)},advance(){},snapshot(){return state},command(){}}
  const http=createServer(),server=connect(http,island)
  const clients=[]
  t.after(async()=>{
    for(const socket of clients) socket.terminate()
    await new Promise(resolve=>server.close(resolve))
    await new Promise(resolve=>http.close(resolve))
  })
  http.listen(0,'127.0.0.1')
  await once(http,'listening')
  const base='127.0.0.1:'+http.address().port
  const join=async()=>{
    const socket=new WebSocket('ws://'+base+'/play',{origin:'http://'+base})
    clients.push(socket)
    const [message]=await once(socket,'message')
    return [socket,JSON.parse(message)]
  }
  async function matching(socket,predicate) {
    for(let i=0;i<20;i++) {
      const [message]=await once(socket,'message')
      const data=JSON.parse(message)
      if(predicate(data)) return data
    }
    assert.fail('stream did not change')
  }
  const [a,first]=await join(),[b,second]=await join()
  assert.deepEqual(ids(first),['near','edge'])
  assert.deepEqual(ids(second),['far'])
  a.send(JSON.stringify({type:'npcStream',enabled:false,revision:1}))
  const full=await matching(a,s=>!s.npcStream.enabled)
  assert.deepEqual(ids(full),ids(state))
  assert.ok(full.serverTiming,'peak metrics are present on live snapshots')
  assert.ok(full.serverTiming.updatePeakMs>=0&&full.serverTiming.mapPeakMs>=full.serverTiming.updatePeakMs)
  const [message]=await once(b,'message')
  assert.deepEqual(ids(JSON.parse(message)),['far'])
  a.send(JSON.stringify({type:'npcStream',enabled:true,revision:1}))
  assert.deepEqual(ids(await matching(a,s=>s.npcStream.enabled)),['near','edge'])
})

test('WebSocket delta opt-in, independent preferences, streaming changes and world replacement', {timeout:5000},async t=>{
  const state=fixture(),members=new Map()
  let next=1
  const island={world,members,join(){const id=next++;members.set(id,true);return id},
    leave(id){members.delete(id)},advance(){},snapshot(){return state},command(){}}
  const http=createServer(),server=connect(http,island),clients=[]
  t.after(async()=>{
    for(const socket of clients) socket.terminate()
    await new Promise(resolve=>server.close(resolve))
    await new Promise(resolve=>http.close(resolve))
  })
  http.listen(0,'127.0.0.1')
  await once(http,'listening')
  const base='127.0.0.1:'+http.address().port
  const join=async()=>{
    const socket=new WebSocket('ws://'+base+'/play',{origin:'http://'+base})
    clients.push(socket)
    const decoder=npcDeltaDecoder(),packets=[]
    socket.on('message',message=>{
      const wire=JSON.parse(message)
      packets.push({wire,decoded:decoder.decode(wire)})
    })
    await once(socket,'message')
    return {socket,packets,send:(type,enabled)=>socket.send(JSON.stringify({type,enabled,revision:state.revision}))}
  }
  async function wait(client,predicate) {
    for(let i=0;i<30;i++) {
      const result=client.packets.find(predicate)
      if(result) return result
      await once(client.socket,'message')
    }
    assert.fail('packet not received')
  }
  const a=await join(),b=await join()
  assert.deepEqual(ids(a.packets[0].decoded),['near','edge'])
  a.send('npcDelta',true)
  await wait(a,p=>p.wire.npcDeltaEnabled&&p.wire.npcs)
  const idle=await wait(a,p=>p.wire.npcDelta)
  assert.deepEqual(idle.wire.npcDelta,{})
  assert.deepEqual(ids(idle.decoded),['near','edge'])
  state.npcs[0].x=18
  state.npcs[1].x=150
  const moved=await wait(a,p=>p.wire.npcDelta?.remove?.includes('edge'))
  assert.deepEqual(ids(moved.decoded),['near'])
  assert.equal(moved.decoded.npcs[0].x,18)
  assert.ok(b.packets.every(p=>p.wire.npcs&&!p.wire.npcDelta))
  a.send('npcStream',false)
  const all=await wait(a,p=>p.decoded.npcStream?.enabled===false)
  assert.deepEqual(ids(all.decoded),ids(state))
  assert.ok(!Object.hasOwn(all.decoded,'npcDebug'))
  assert.deepEqual(all.decoded.npcReservedWork,[])
  a.send('npcStream',true)
  await wait(a,p=>p.wire.npcDelta?.remove?.includes('far'))
  state.revision++
  state.npcs=[npc('near',19)]
  const fresh=await wait(a,p=>p.wire.revision===2)
  assert.ok(fresh.wire.npcs)
  assert.deepEqual(ids(fresh.decoded),['near'])
  a.send('npcDelta',false)
  await wait(a,p=>p.wire.revision===2&&!p.wire.npcDeltaEnabled&&p.wire.npcs)
  assert.ok(b.packets.every(p=>!p.wire.npcDeltaEnabled))
})
