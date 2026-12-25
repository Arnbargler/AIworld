import { WebSocketServer, WebSocket } from 'ws'
import { Worker } from 'node:worker_threads'
import { serialize } from 'node:v8'
import { wirePeer, snapshotContext, peerPacket, snapshotWorldContext, trafficPoseBytes } from './snapshot-codec.js'
import { playerIdentity } from './player-identity.js'
import { tick } from './client/movement.js'
import { serverTiming } from './server-timing.js'
import { serverProfile,profileSampleStride } from './server-profile.js'
import { leisureDiagnostics } from './npc-leisure-stats.js'
import { packTraffic } from './client/traffic-wire.js'

export { curtainPacket } from './snapshot-codec.js'

export function connect(server,island) {
  const sockets = new WebSocketServer({server,path:'/play',maxPayload:2048,
    verifyClient:({origin,req})=>origin==='http://'+req.headers.host})
  const streams = new Map(),profilers=new Set()
  const leisure=leisureDiagnostics()
  let leisureStats=null,lastLeisure=-Infinity
  const canSend=socket=>socket.readyState===WebSocket.OPEN&&socket.bufferedAmount<65536
  const resetWire=peer=>{
    peer.epoch++
    peer.wire=wirePeer(peer.id,peer.streamEnabled,peer.deltaEnabled)
  }
  // Chat cursors and inspector selections are main-thread state; only build
  // these extras after accepting a frame for the actual socket.
  const extras=(socket,snapshot,profile)=>{
    const peer=streams.get(socket),packet={}
    if(peer.chatRevision!==snapshot.revision){peer.chatRevision=snapshot.revision;peer.chatSeq=0;peer.chatState=undefined}
    const localChat=island.conversations?.playerChats.packet(island.members.get(peer.id),peer)
    if(localChat)packet.localChat=localChat
    if(profilers.has(socket)) {
      if(profile)packet.profile=profile
      if(leisureStats)packet.leisure=leisureStats
      if(island.routeRecoveryStats)packet.recovery=island.routeRecoveryStats.snapshot()
      packet.furnitureStats=island.furnitureStats
      packet.trafficStats=snapshot.trafficStats??island.fleet?.traffic.stats()
      if(snapshot.poseBytes!==undefined)packet.trafficStats={...packet.trafficStats,poseBytes:snapshot.poseBytes}
      // Send inspector samples only to B subscribers, once per second
      // (or immediately on selection/revision change). Pose streaming is
      // unchanged; the browser follows its marker with the existing poses.
      const now=performance.now()
      if(peer.trafficInspectRevision!==snapshot.revision){
        peer.trafficInspectRevision=snapshot.revision
        peer.trafficInspectId=null;peer.trafficInspectAt=-Infinity
      }
      if(now-(peer.trafficInspectAt??-Infinity)>=1000){
        const inspector=island.fleet?.traffic.inspector(peer.trafficInspectId)
        if(inspector){packet.trafficInspector=inspector;peer.trafficInspectAt=now}
      }
      if(island.conversations)packet.ai=island.conversations.stats()
      if(island.gpuTelemetry)packet.serverGpu=island.gpuTelemetry.last
    }
    return packet
  }
  const diagnosticFrame=(snapshot,worker=false)=>({revision:snapshot.revision,trafficStats:snapshot.trafficStats,
    poseBytes:!worker&&profilers.size?trafficPoseBytes(snapshot):undefined})
  const send=(socket,snapshot,context,id,measure,profile,diagnostics)=>{
    if(!canSend(socket))return
    const peer=streams.get(socket),start=measure?performance.now():0
    const packet=peerPacket(snapshot,peer.wire,context)
    const encoded=measure?performance.now():0
    if(measure)measure.interest+=encoded-start
    Object.assign(packet,extras(socket,diagnostics,profile))
    socket.send(JSON.stringify(id===undefined?packet:{id,...packet}))
    if(measure)measure.encode+=performance.now()-encoded
  }

  // Exactly one read-only frame can be outstanding. A busy worker never
  // stalls physics or accumulates a queue of obsolete snapshots.
  let worker=null,workerStatus='off',pending=null,workerRevision
  const resetWires=()=>{for(const peer of streams.values())resetWire(peer)}
  function stopWorker(status='off') {
    const old=worker;worker=null;pending=null;workerRevision=undefined
    if(workerStatus!==status)resetWires()
    workerStatus=status
    old?.terminate().catch(()=>{})
  }
  function reconcileWorker() {
    if(island.snapshotWorkerEnabled!==true||!island.world||!island.members.size){
      if(worker||workerStatus!=='off')stopWorker()
      return
    }
    if(worker||workerStatus==='failed')return
    workerStatus='starting'
    let instance
    try {instance=new Worker(new URL('./snapshot-worker.js',import.meta.url))}
    catch(error){workerStatus='failed';console.warn('Snapshot worker unavailable:',error.message);return}
    worker=instance
    const failed=error=>{
      if(worker!==instance)return
      console.warn('Snapshot worker unavailable:',error?.message??'unexpected exit')
      stopWorker('failed')
    }
    instance.on('error',failed)
    instance.on('exit',()=>failed())
    instance.on('message',result=>{
      if(worker!==instance)return
      if(result.ready){workerStatus='ready';resetWires();return}
      const job=pending
      pending=null
      if(!job)return
      const start=performance.now()
      let sent=0,discarded=0
      job.diagnostics.poseBytes=result.poseBytes
      for(const {id,epoch,json} of result.packets){
        const socket=job.sockets.get(id),peer=streams.get(socket)
        if(!peer||peer.epoch!==epoch){discarded++;continue}
        if(island.snapshotWorkerEnabled!==true||job.revision!==island.revision||!canSend(socket)){
          // Worker advanced its baseline speculatively. Force the next
          // accepted packet to be a complete keyframe (including fixtures).
          resetWire(peer);discarded++;continue
        }
        const extra=extras(socket,job.diagnostics,job.profiler===profiling?job.profile:undefined)
        const suffix=Object.keys(extra).length?JSON.stringify(extra):null
        socket.send(suffix&&suffix.length>2?json.slice(0,-1)+','+suffix.slice(1):json)
        sent++
      }
      const delivery=performance.now()-start
      timing.record(start,{step:0,update:delivery,gap:0})
      if(profiling&&job.profiler===profiling)profiling.recordSnapshotResult(result.profile,
        {delivery,roundTrip:start-job.started,sent,discarded})
    })
  }
  // Browsers normally receive the cookie on GET /. Also issue it when
  // upgrading a fresh connection that did not load the page first.
  const identities=new WeakMap()
  sockets.on('headers',(headers,req)=>{
    const identity=playerIdentity(req.headers.cookie)
    identities.set(req,identity.id)
    if(identity.cookie)headers.push('Set-Cookie: '+identity.cookie)
  })
  sockets.on('connection',(socket,req)=>{
    if (island.members.size>=8) return socket.close(1013,'Island full')
    const id = island.join(identities.get(req)??playerIdentity(req.headers.cookie).id)
    const peer={id,streamEnabled:true,deltaEnabled:false,epoch:0,wire:wirePeer(id)}
    streams.set(socket,peer)
    socket.alive = true
    socket.on('pong',()=>{socket.alive=true})
    socket.on('error',()=>socket.terminate())
    socket.on('close',()=>{profilers.delete(socket);streams.delete(socket);island.leave(id);reconcileWorker()})
    socket.on('message',data=>{
      try {
        const message=JSON.parse(data)
        if(message?.type==='npcStream') {
          if(typeof message.enabled==='boolean'&&peer.streamEnabled!==message.enabled){
            peer.streamEnabled=message.enabled;peer.epoch++;peer.wire.stream.setEnabled(message.enabled)
          }
        } else if(message?.type==='npcDelta') {
          if(typeof message.enabled==='boolean'&&peer.deltaEnabled!==message.enabled){
            peer.deltaEnabled=message.enabled;peer.epoch++;peer.wire.delta.setEnabled(message.enabled)
          }
        } else if(message?.type==='profiling'&&typeof message.enabled==='boolean') {
          if(message.enabled){
            profilers.add(socket);streams.get(socket).trafficInspectAt=-Infinity
          }
          else profilers.delete(socket)
        } else if(message?.type==='trafficInspect'){
          const peer=streams.get(socket)
          if(profilers.has(socket)&&message.revision===island.revision&&
            (message.id===null||Number.isSafeInteger(message.id)&&message.id>=2)){
            peer.trafficInspectRevision=island.revision;peer.trafficInspectId=message.id
            peer.trafficInspectAt=-Infinity
          }
        } else {
          island.command(id,message)
          if(message?.type==='snapshotWorker')reconcileWorker()
        }
      }
      catch (error) {
        if (error instanceof SyntaxError || error instanceof RangeError) socket.close(1008,'Invalid message')
        else throw error
      }
    })
    const snapshot=packTraffic(island.snapshot())
    send(socket,{...snapshot,snapshotWorkerStatus:workerStatus},snapshotContext(snapshot,island.world),id,undefined,undefined,diagnosticFrame(snapshot))
  })

  let last = performance.now(), lag = 0, revision=island.revision
  let stepMs = 0, wasRunning=false
  const timing=serverTiming()
  let profiling=null,profileTick=0,profileNpcHz,profileRestingEvents,profileSeparatedDecisions,profileLightweightStopped,profileWorkerStatus,profileWorkerEnabled
  const clock = setInterval(()=>{
    const now = performance.now()
    reconcileWorker()
    const changed=revision!==island.revision
    const running=!!(island.world&&island.members.size)
    if(changed) {
      timing.reset();stepMs=0;lag=0
      revision=island.revision
    }
    const gap=changed||!wasRunning?0:now-last
    lag += Math.min(.1,gap/1000)
    last = now
    wasRunning=running
    if(!running) lag=0
    if(running&&profilers.size) {
      if(!profiling||changed||profileNpcHz!==island.npcHz||profileRestingEvents!==island.restingNpcEvents||profileSeparatedDecisions!==island.separatedNpcDecisions||profileLightweightStopped!==island.lightweightStoppedVehicles||profileWorkerStatus!==workerStatus||profileWorkerEnabled!==island.snapshotWorkerEnabled){profiling=serverProfile(now);profileTick=0;profileNpcHz=island.npcHz;profileRestingEvents=island.restingNpcEvents;profileSeparatedDecisions=island.separatedNpcDecisions;profileLightweightStopped=island.lightweightStoppedVehicles;profileWorkerStatus=workerStatus;profileWorkerEnabled=island.snapshotWorkerEnabled}
    } else profiling=null
    if(profilers.size)island.gpuTelemetry?.sample()
    if(changed||!profiling) {
      if(leisureStats)leisure.reset()
      leisureStats=null;lastLeisure=-Infinity
    }
    const profile=profiling?.take(now)
    const local=profiling?{ms:0,calls:0,peak:0}:null
    const measure=profiling?{ticks:0,snapshot:0,interest:0,encode:0}:null
    island.trafficProfiling=!!profiling
    if(local)island.localSearchProfile=local
    let steps = 0,peakStep=0,stepTotal=0
    while (lag>=tick) {
      const start=performance.now()
      // Rotate the sampled position through each group to avoid aliasing
      // periodic work such as the 10 Hz pedestrian-grid rebuild.
      const index=profiling?profileTick++:0
      const sample=profiling&&index%profileSampleStride===Math.floor(index/profileSampleStride)%profileSampleStride?{}:undefined
      const npcAdvanced=island.advance(sample)
      const elapsed=performance.now()-start
      profiling?.recordStep(elapsed,sample,npcAdvanced)
      peakStep=Math.max(peakStep,elapsed)
      stepTotal+=elapsed
      steps++
      lag -= tick
    }
    if(local)island.localSearchProfile=null
    if(measure)measure.ticks=performance.now()-now
    if (!island.members.size) return
    if (steps) stepMs = .9*stepMs+.1*stepTotal/steps
    // Publish completed update measurements from the preceding callback;
    // the next packet includes this callback's serialization/send cost.
    const snapshotStart=measure?performance.now():0
    if(profiling&&now-lastLeisure>=1000) {
      leisureStats=leisure.sample(island,island.worldTime());lastLeisure=now
    }
    if(workerStatus==='ready'&&pending) {
      profiling?.recordSnapshotSkip()
    } else {
      const snapshot=packTraffic({...island.snapshot(),snapshotWorkerStatus:workerStatus,stepMs:Number(stepMs.toFixed(4)),
        serverTiming:timing.snapshot(now),...(island.pathfinding&&{pathfinding:island.pathfinding.stats(!!profiling)})})
      const diagnostics=diagnosticFrame(snapshot,workerStatus==='ready')
      if(workerStatus==='ready') {
        const peers=[],recipients=new Map()
        for(const [socket,peer] of streams)if(canSend(socket)){
          peers.push({id:peer.id,epoch:peer.epoch,streamEnabled:peer.streamEnabled,deltaEnabled:peer.deltaEnabled})
          recipients.set(peer.id,socket)
        }
        if(measure)measure.snapshot=performance.now()-snapshotStart
        if(peers.length){
          const started=performance.now()
          const worldContext=workerRevision!==snapshot.revision?snapshotWorldContext(island.world):undefined
          pending={revision:snapshot.revision,sockets:recipients,diagnostics,profile,profiler:profiling,started}
          try {
            // V8 binary serialization preserves the plain snapshot values
            // and transferring its backing buffer avoids a second copy.
            const frame=serialize(snapshot)
            worker.postMessage({frame,worldContext,peers,activeIds:[...streams.values()].map(peer=>peer.id),measure:!!profiling},[frame.buffer])
            workerRevision=snapshot.revision
            const handoff=performance.now()-started
            if(measure)measure.snapshot+=handoff
            profiling?.recordSnapshotSubmit(handoff)
          } catch(error) {
            console.warn('Snapshot worker handoff failed:',error.message)
            stopWorker('failed')
          }
        }
      } else {
        const context=snapshotContext(snapshot,island.world)
        if(measure)measure.snapshot=performance.now()-snapshotStart
        for(const socket of streams.keys())send(socket,snapshot,context,undefined,measure,profile,diagnostics)
      }
    }
    const update=performance.now()-now
    if(running) timing.record(now,{step:peakStep,update,gap})
    if(measure)profiling.recordUpdate(update,measure,local)
  },1000/30)
  const heartbeat = setInterval(()=>{
    for (const socket of sockets.clients) {
      if (!socket.alive) socket.terminate()
      else { socket.alive=false; socket.ping() }
    }
  },10000)
  sockets.on('close',()=>{
    stopWorker()
    clearInterval(clock)
    clearInterval(heartbeat)
    island.close?.()
  })
  return sockets
}
