import { deserialize } from 'node:v8'
import { parentPort } from 'node:worker_threads'
import { wirePeer,snapshotContext,peerPacket,trafficPoseBytes } from './snapshot-codec.js'

// Persistent, per-connection wire state; no access to the live island.
// Main requests a new epoch after any discarded encoded packet.
const peers=new Map()
let world
parentPort.on('message',({frame,worldContext,peers:recipients,activeIds,measure})=>{
  const start=measure?performance.now():0
  const snapshot=deserialize(frame)
  const unpacked=measure?performance.now():0
  if(worldContext)world=worldContext
  const active=new Set(activeIds)
  for(const id of peers.keys())if(!active.has(id))peers.delete(id)
  const context=snapshotContext(snapshot,world)
  const poseBytes=measure?trafficPoseBytes(snapshot):undefined
  const prepared=measure?performance.now():0
  let interest=0,encode=0
  const packets=[]
  for(const request of recipients){
    let peer=peers.get(request.id)
    if(!peer||peer.epoch!==request.epoch){
      peer={...wirePeer(request.id,request.streamEnabled,request.deltaEnabled),epoch:request.epoch}
      peers.set(request.id,peer)
    }
    const at=measure?performance.now():0
    const packet=peerPacket(snapshot,peer,context,true)
    const encoded=measure?performance.now():0
    const json=JSON.stringify(packet)
    if(measure){interest+=encoded-at;encode+=performance.now()-encoded}
    packets.push({id:request.id,epoch:request.epoch,json})
  }
  parentPort.postMessage({packets,poseBytes,profile:measure?{unpack:unpacked-start,context:prepared-unpacked,interest,encode,total:performance.now()-start}:undefined})
})
parentPort.postMessage({ready:true})
