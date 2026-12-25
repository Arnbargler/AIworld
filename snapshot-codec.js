import { npcInterest, npcSnapshotContext } from './npc-interest.js'
import { npcDeltaEncoder, npcDeltaContext } from './npc-delta.js'

// Reliable ordered WebSocket: only send changed building masks; a new
// revision or join starts with the complete set of overrides.
export function curtainPacket(data,peer,cloned=false) {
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
    // The worker receives freshly cloned records, so identity is not stable
    // across frames. Compare only changed versions, by content on that path.
    packet.furniture=(furniture??[]).filter(record=>{
      const value=cloned?JSON.stringify(record):record
      if(peer.furniture.get(record.id)===value)return false
      peer.furniture.set(record.id,value);return true
    })
    peer.furnitureVersion=furnitureVersion
  }
  if(litterVersion!==undefined&&peer.litterVersion!==litterVersion) {
    packet.litter=litter??[];peer.litterVersion=litterVersion
  }
  return packet
}


export function wirePeer(id,streamEnabled=true,deltaEnabled=false) {
  const stream=npcInterest(id),delta=npcDeltaEncoder()
  stream.setEnabled(streamEnabled);delta.setEnabled(deltaEnabled)
  return {stream,delta}
}

export function snapshotContext(snapshot,world) {
  return {context:npcSnapshotContext(snapshot,world),fields:npcDeltaContext()}
}

export function peerPacket(snapshot,peer,{context,fields},cloned=false) {
  return curtainPacket(peer.delta.snapshot(peer.stream.snapshot(snapshot,context),fields),peer,cloned)
}

// Worker receives only the staff roster and debug actor id, once per island.
export function snapshotWorldContext(world) {
  return {npcActive:(world?.npcActive??[]).filter(n=>n.shift).map(n=>({id:n.id,shift:true})),npcFocus:world?.npcFocus&&{id:world.npcFocus.id}}
}

export function trafficPoseBytes(snapshot) {
  if(snapshot.trafficPoses)return JSON.stringify(snapshot.trafficPoses).length+(snapshot.busPoses?JSON.stringify(snapshot.busPoses).length:0)
}
