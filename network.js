import { WebSocketServer, WebSocket } from 'ws'
import { npcInterest, npcSnapshotContext } from './npc-interest.js'
import { npcDeltaEncoder, npcDeltaContext } from './npc-delta.js'
import { playerIdentity } from './player-identity.js'
import { tick } from './client/movement.js'
import { serverTiming } from './server-timing.js'
import { serverProfile,profileSampleStride } from './server-profile.js'
import { leisureDiagnostics } from './npc-leisure-stats.js'
import { packTraffic } from './client/traffic-wire.js'

// Reliable ordered WebSocket: only send changed building masks; a new
// revision or join starts with the complete set of overrides.
export function curtainPacket(data,peer) {
  const {curtainMasks,curtainVersion,fixtureVersion,furnitureVersion,furniture,openFridges,televisions,litterVersion,litter,lockedEntrances,...packet}=data
  if(peer.curtainRevision!==data.revision) {
    peer.curtainRevision=data.revision;peer.curtainVersion=-1;peer.fixtureVersion=-1;peer.furnitureVersion=-1;peer.furniture=new Map();peer.litterVersion=-1;peer.curtains=new Map()
  }
  if(curtainVersion!==undefined&&peer.curtainVersion!==curtainVersion) {
    packet.curtains=(curtainMasks??[]).filter(([key,mask])=>peer.curtains.get(key)!==mask)
    for(const [key,mask] of packet.curtains) peer.curtains.set(key,mask)
    peer.curtainVersion=curtainVersion
  }
  if(fixtureVersion!==undefined&&peer.fixtureVersion!==fixtureVersion) {
    packet.openFridges=openFridges??[]
    packet.lockedEntrances=lockedEntrances??[]
    packet.televisions=televisions??[]
    peer.fixtureVersion=fixtureVersion
  }
  if(furnitureVersion!==undefined&&peer.furnitureVersion!==furnitureVersion) {
    packet.furniture=(furniture??[]).filter(record=>peer.furniture.get(record.id)!==record)
    for(const record of packet.furniture)peer.furniture.set(record.id,record)
    peer.furnitureVersion=furnitureVersion
  }
  if(litterVersion!==undefined&&peer.litterVersion!==litterVersion) {
    packet.litter=litter??[];peer.litterVersion=litterVersion
  }
  return packet
}

export function connect(server,island) {
  const sockets = new WebSocketServer({server,path:'/play',maxPayload:2048,
    verifyClient:({origin,req})=>origin==='http://'+req.headers.host})
  const streams = new WeakMap(),profilers=new Set()
  const leisure=leisureDiagnostics()
  let leisureStats=null,lastLeisure=-Infinity
  const send = (socket,snapshot,context,fields,id,measure,profile)=>{
    if (socket.readyState===WebSocket.OPEN && socket.bufferedAmount<65536) {
      const peer=streams.get(socket),{stream,delta}=peer
      const start=measure?performance.now():0
      const data=delta.snapshot(stream.snapshot(snapshot,context),fields)
      const packet=curtainPacket(data,peer)
      if(peer.chatRevision!==snapshot.revision){peer.chatRevision=snapshot.revision;peer.chatSeq=0;peer.chatState=undefined}
      const localChat=island.conversations?.playerChats.packet(island.members.get(peer.id),peer)
      if(localChat)packet.localChat=localChat
      const encoded=measure?performance.now():0
      if(measure)measure.interest+=encoded-start
      if(profilers.has(socket)) {
        if(profile)packet.profile=profile
        if(leisureStats)packet.leisure=leisureStats
        if(island.routeRecoveryStats)packet.recovery=island.routeRecoveryStats.snapshot()
        packet.furnitureStats=island.furnitureStats
        packet.trafficStats=snapshot.trafficStats??island.fleet?.traffic.stats()
        if(snapshot.trafficPoses)packet.trafficStats={...packet.trafficStats,poseBytes:JSON.stringify(snapshot.trafficPoses).length+(snapshot.busPoses?JSON.stringify(snapshot.busPoses).length:0)}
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
      socket.send(JSON.stringify(id===undefined?packet:{id,...packet}))
      if(measure)measure.encode+=performance.now()-encoded
    }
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
    const stream = npcInterest(id)
    const delta=npcDeltaEncoder()
    streams.set(socket,{id,stream,delta})
    socket.alive = true
    socket.on('pong',()=>{socket.alive=true})
    socket.on('error',()=>socket.terminate())
    socket.on('close',()=>{profilers.delete(socket);island.leave(id)})
    socket.on('message',data=>{
      try {
        const message=JSON.parse(data)
        if(message?.type==='npcStream') {
          stream.setEnabled(message.enabled)
        } else if(message?.type==='npcDelta') {
          delta.setEnabled(message.enabled)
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
        } else island.command(id,message)
      }
      catch (error) {
        if (error instanceof SyntaxError || error instanceof RangeError) socket.close(1008,'Invalid message')
        else throw error
      }
    })
    const snapshot=packTraffic(island.snapshot())
    send(socket,snapshot,npcSnapshotContext(snapshot,island.world),npcDeltaContext(),id)
  })

  let last = performance.now(), lag = 0, revision=island.revision
  let stepMs = 0, wasRunning=false
  const timing=serverTiming()
  let profiling=null,profileTick=0,profileNpcHz,profileRestingEvents,profileSeparatedDecisions,profileLightweightStopped
  const clock = setInterval(()=>{
    const now = performance.now()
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
      if(!profiling||changed||profileNpcHz!==island.npcHz||profileRestingEvents!==island.restingNpcEvents||profileSeparatedDecisions!==island.separatedNpcDecisions||profileLightweightStopped!==island.lightweightStoppedVehicles){profiling=serverProfile(now);profileTick=0;profileNpcHz=island.npcHz;profileRestingEvents=island.restingNpcEvents;profileSeparatedDecisions=island.separatedNpcDecisions;profileLightweightStopped=island.lightweightStoppedVehicles}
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
    const snapshot = packTraffic({...island.snapshot(),stepMs:Number(stepMs.toFixed(4)),
      serverTiming:timing.snapshot(now),...(island.pathfinding&&{pathfinding:island.pathfinding.stats(!!profiling)})})
    const context = npcSnapshotContext(snapshot,island.world)
    const fields=npcDeltaContext()
    if(measure)measure.snapshot=performance.now()-snapshotStart
    for (const socket of sockets.clients) if(streams.has(socket)) send(socket,snapshot,context,fields,undefined,measure,profile)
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
    clearInterval(clock)
    clearInterval(heartbeat)
    island.close?.()
  })
  return sockets
}
