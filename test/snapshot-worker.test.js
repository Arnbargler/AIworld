import test from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { serialize } from 'node:v8'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocket } from 'ws'
import { connect } from '../network.js'
import { peerPacket,wirePeer,snapshotContext,snapshotWorldContext } from '../snapshot-codec.js'
import { npcDeltaDecoder } from '../client/npc-delta.js'
import { serverProfile } from '../server-profile.js'
import { Island } from '../session.js'

const world={npcActive:[{id:'a',shift:true}],npcFocus:{id:'b'}}
const fixture=()=>({revision:1,players:[{id:1,x:0,z:0},{id:2,x:300,z:0}],
  npcs:[{id:'a',x:1,z:0,action:'doWork',work:{target:'site',slot:'desk'}},{id:'b',x:300,z:0}],
  curtainVersion:1,curtainMasks:[['site',3]],fixtureVersion:1,openFridges:['f'],televisions:[],
  furnitureVersion:1,furniture:[{id:'chair',phase:'moved',choice:1}],litterVersion:1,litter:[{id:'l'}],
  vehicles:[],trafficPoses:[[2,0,0,0,0,0,0]]})

test('worker uses original codec, keeps per-peer deltas, and recovers rejected frames via fresh epoch',async t=>{
  const worker=new Worker(new URL('../snapshot-worker.js',import.meta.url))
  t.after(()=>worker.terminate())
  assert.equal((await once(worker,'message'))[0].ready,true)
  const snapshot=fixture(),requests=[{id:1,epoch:0,streamEnabled:true,deltaEnabled:true},{id:2,epoch:0,streamEnabled:true,deltaEnabled:true}]
  const peers=[wirePeer(1,true,true),wirePeer(2,true,true)]
  const send=async(worldContext,measure=true)=>{
    const frame=serialize(snapshot)
    worker.postMessage({frame,worldContext,peers:requests,activeIds:[1,2],measure},[frame.buffer])
    const [result]=await once(worker,'message')
    return result
  }
  const check=async(worldContext)=>{
    const result=await send(worldContext)
    const context=snapshotContext(snapshot,world)
    const expected=peers.map(peer=>JSON.parse(JSON.stringify(peerPacket(snapshot,peer,context))))
    assert.deepEqual(result.packets.map(p=>JSON.parse(p.json)),expected)
    assert.ok(result.profile.total>=0)
    assert.equal(result.poseBytes,JSON.stringify(snapshot.trafficPoses).length)
    return expected
  }
  const initial=await check(snapshotWorldContext(world))
  assert.deepEqual(initial.map(p=>p.npcs.map(n=>n.id)),[['a'],['b']])
  snapshot.npcs[0].x=3;snapshot.furnitureVersion++;snapshot.furniture.push({id:'bench',phase:'moved',choice:2})
  const change=await check()
  assert.deepEqual(change[0].furniture,[snapshot.furniture[1]],'stable cloned furniture must not be resent')
  snapshot.npcs[0].x=4;await send() // simulate discarded encoded frame
  requests[0].epoch++;peers[0]=wirePeer(1,true,true)
  requests[1].epoch++;peers[1]=wirePeer(2,true,true)
  snapshot.npcs[0].x=5
  const repaired=await check()
  assert.deepEqual(repaired[0].npcs,[snapshot.npcs[0]])
  assert.deepEqual(repaired[0].curtains,snapshot.curtainMasks)
  assert.deepEqual(repaired[0].furniture,snapshot.furniture)
  snapshot.revision++;snapshot.npcs[1].x=20
  const newRevision=await check(snapshotWorldContext(world))
  assert.equal(newRevision[0].npcs.length,2)
  assert.equal((await send(undefined,false)).profile,undefined)
})

test('live WebSocket switching, profiling, backpressure, independent recipient preferences and revision', {timeout:10000},async t=>{
  const state=fixture(),members=new Map()
  let next=1,steps=0,onCapture=null
  const island={world,members,revision:1,snapshotWorkerEnabled:false,
    join(){const id=next++;members.set(id,true);return id},leave(id){members.delete(id)},
    advance(){steps++;return true},worldTime:()=>0,snapshot(){onCapture?.();return {...state,snapshotWorkerEnabled:this.snapshotWorkerEnabled}},
    command(id,msg){if(id===1&&msg.type==='snapshotWorker')this.snapshotWorkerEnabled=msg.enabled}}
  // The profile sampler can operate on an empty actor roster in this fixture.
  island.npcActors=new Map()
  const http=createServer(),server=connect(http,island),clients=[]
  t.after(async()=>{
    for(const s of clients)s.terminate()
    await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>http.close(resolve))
  })
  http.listen(0,'127.0.0.1');await once(http,'listening')
  const url='127.0.0.1:'+http.address().port
  async function join(){
    const socket=new WebSocket('ws://'+url+'/play',{origin:'http://'+url})
    clients.push(socket)
    const packets=[],decoder=npcDeltaDecoder()
    socket.on('message',message=>{const wire=JSON.parse(message);packets.push({wire,decoded:decoder.decode(wire)})})
    await once(socket,'message')
    return {socket,packets,send:(type,enabled)=>socket.send(JSON.stringify({type,enabled,revision:island.revision}))}
  }
  async function wait(client,predicate){
    for(let i=0;i<120;i++){
      const result=client.packets.find(predicate)
      if(result)return result
      await once(client.socket,'message')
    }
    assert.fail('packet not received')
  }
  const a=await join(),b=await join()
  a.send('npcDelta',true);b.send('npcStream',false);b.send('npcDelta',true)
  await wait(a,p=>p.wire.npcDelta)
  a.send('snapshotWorker',true)
  const active=await wait(a,p=>p.wire.snapshotWorkerStatus==='ready')
  assert.equal(active.decoded.npcWire.keyframe,true)
  assert.deepEqual(active.decoded.npcs.map(n=>n.id),['a'])
  const all=await wait(b,p=>p.wire.snapshotWorkerStatus==='ready')
  assert.deepEqual(all.decoded.npcs.map(n=>n.id),['a','b'])
  const before=steps
  state.npcs[0].x=6
  await wait(a,p=>p.wire.snapshotWorkerStatus==='ready'&&p.decoded.npcs[0].x===6)
  assert.ok(steps>before)
  // Block the first socket after the main thread submits a frame, but
  // before its worker result is handled. The second recipient proves
  // that exact frame completed; the first must recover with a keyframe.
  const outbound=[...server.clients][0]
  state.npcs[0].x=7
  onCapture=()=>{
    onCapture=null
    queueMicrotask(()=>Object.defineProperty(outbound,'bufferedAmount',{configurable:true,value:70000}))
  }
  await wait(b,p=>p.decoded.npcs[0].x===7)
  assert.ok(!a.packets.some(p=>p.decoded.npcs[0].x===7))
  delete outbound.bufferedAmount
  state.npcs[0].x=8
  const recovered=await wait(a,p=>p.decoded.npcs[0].x===8)
  assert.equal(recovered.decoded.npcWire.keyframe,true)
  a.send('profiling',true)
  const profile=await wait(a,p=>p.wire.profile?.snapshotWorker?.completed>0)
  assert.ok(profile.wire.profile.snapshotWorker.handoff[0]>=0)
  assert.ok(profile.wire.profile.snapshotWorker.sent>0)
  island.revision=state.revision=2;state.npcs[0].x=9
  const fresh=await wait(a,p=>p.wire.revision===2)
  assert.equal(fresh.decoded.npcWire.keyframe,true)
  assert.equal(fresh.decoded.npcs[0].x,9)
  a.send('snapshotWorker',false)
  const off=await wait(a,p=>p.wire.revision===2&&p.wire.snapshotWorkerStatus==='off')
  assert.equal(off.decoded.npcWire.keyframe,true)
  assert.equal(off.decoded.npcs[0].x,9)
})

test('host setting validated and retained on replacement',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  const config={spacing:4,lakes:0,cities:1,citySize:2,population:0}
  island.build('Meadow',config)
  const host=island.join(),guest=island.join()
  const change=(id,enabled,revision=island.revision)=>island.command(id,{type:'snapshotWorker',enabled,revision})
  assert.equal(island.snapshot().snapshotWorkerEnabled,false)
  assert.equal(change(guest,true),false)
  assert.equal(change(host,'true'),false)
  assert.equal(change(host,true,island.revision-1),undefined)
  assert.equal(change(host,true),true)
  island.build('Meadow',config)
  assert.equal(island.snapshot().snapshotWorkerEnabled,true)
  assert.equal(change(host,false),true)
})

test('worker timings exclude worker CPU from main duty and include async socket delivery',()=>{
  const p=serverProfile(0)
  p.recordUpdate(10,{ticks:5,snapshot:2,interest:0,encode:0},{ms:0,calls:0,peak:0})
  p.recordSnapshotSubmit(1)
  p.recordSnapshotSkip()
  p.recordSnapshotResult({unpack:1,context:1,interest:2,encode:3,total:7},{delivery:2,roundTrip:8,sent:1,discarded:1})
  const r=p.take(1000)
  assert.equal(r.updateAvgMs,12);assert.equal(r.mainBusyPercent,1.2)
  assert.deepEqual(r.snapshotWorker,{submitted:1,completed:1,skipped:1,sent:1,discarded:1,
    handoff:[1,1],unpack:[1,1],context:[1,1],interest:[2,2],encode:[3,3],total:[7,7],roundTrip:[8,8],delivery:[2,2]})
})
