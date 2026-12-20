// Reconstruct the complete streamed list before it reaches interpolation,
// rig lifecycle, interaction occupancy, or navigation debug. Unchanged
// actors keep their record; changed ones receive new objects.
const metadata=['npcDebug','npcReservedWork','npcReservedOverrides','npcSummary']
export function npcDeltaDecoder() {
  let revision,previous,meta
  return {
    decode(packet) {
      const {npcDelta:delta,npcDeltaEnabled=false,...snapshot}=packet
      if(!delta) {
        revision=packet.revision
        previous=packet.npcs
        meta=Object.fromEntries(metadata.filter(key=>Object.hasOwn(packet,key)).map(key=>[key,packet[key]]))
        return {...snapshot,npcWire:{delta:npcDeltaEnabled,keyframe:true,records:packet.npcs?.length??0}}
      }
      if(!previous||revision!==packet.revision) throw Error('NPC delta without a matching baseline')
      const remove=new Set(delta.remove??[])
      const patches=new Map((delta.change??[]).map(([id,set,unset])=>[id,{set,unset}]))
      const npcs=previous.filter(npc=>!remove.has(npc.id)).map(npc=>{
        const patch=patches.get(npc.id)
        if(!patch) return npc
        const result={...npc,...patch.set}
        for(const key of patch.unset??[]) delete result[key]
        return result
      })
      for(const [index,npc] of delta.add??[]) npcs.splice(index,0,npc)
      for(const key of metadata) {
        if(Object.hasOwn(packet,key)) {
          if(packet[key]===null) delete meta[key]
          else meta[key]=packet[key]
        }
        if(Object.hasOwn(meta,key)) snapshot[key]=meta[key]
        else delete snapshot[key]
      }
      previous=npcs
      return {...snapshot,npcs,npcWire:{delta:true,keyframe:false,
        records:(delta.add?.length??0)+(delta.change?.length??0),removed:remove.size}}
    }
  }
}
