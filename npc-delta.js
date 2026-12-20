// Per-send tick cache. Capture JSON field values once, shared across recipients.
// Nested values are compared by content, not mutable actor references.
export function npcDeltaContext() {
  const cache=new WeakMap()
  return npc=>{
    let fields=cache.get(npc)
    if(!fields) {
      fields=Object.create(null)
      for(const key of Object.keys(npc)) {
        const value=npc[key]
        if(key==='id'||value===undefined) continue
        fields[key]=value!==null&&typeof value==='object'?[JSON.stringify(value)]:value
      }
      cache.set(npc,fields)
    }
    return fields
  }
}
const equal=(a,b)=>Object.is(a,b)||(Array.isArray(a)&&Array.isArray(b)&&a[0]===b[0])
const metadata=['npcDebug','npcReservedWork','npcReservedOverrides','npcSummary']

// Baselines belong to one connection and advance only when a packet is sent.
// WebSocket supplies reliable ordered delivery; skipped/backpressured ticks
// do not advance the baseline. New revisions and mode changes use keyframes.
export function npcDeltaEncoder() {
  let enabled=false,revision,previous,meta
  return {
    setEnabled(value) {
      if(typeof value!=='boolean'||value===enabled) return
      enabled=value
      previous=undefined
    },
    snapshot(snapshot,fields=npcDeltaContext()) {
      if(!enabled||!snapshot.npcs) {
        previous=undefined
        return snapshot
      }
      const {npcs,...rest}=snapshot
      const current=new Map(npcs.map(npc=>[npc.id,fields(npc)]))
      const nextMeta=metadata.map(key=>JSON.stringify(snapshot[key]))
      // Survivors normally retain authoritative actor-map order. If that
      // changes, send a new full list rather than silently reorder the HUD.
      const oldOrder=previous&&[...previous.keys()].filter(id=>current.has(id))
      const newOrder=previous&&[...current.keys()].filter(id=>previous.has(id))
      const keyframe=revision!==snapshot.revision||!previous||
        oldOrder.some((id,i)=>id!==newOrder[i])
      let packet
      if(keyframe) packet={...snapshot,npcDeltaEnabled:true}
      else {
        const delta={}
        const remove=[...previous.keys()].filter(id=>!current.has(id))
        const add=[],change=[]
        for(const [index,npc] of npcs.entries()) {
          const before=previous.get(npc.id),after=current.get(npc.id)
          if(!before) {add.push([index,npc]);continue}
          const set={},unset=[]
          for(const key of Object.keys(after)) if(!equal(before[key],after[key])) set[key]=npc[key]
          for(const key of Object.keys(before)) if(!Object.hasOwn(after,key)) unset.push(key)
          if(Object.keys(set).length||unset.length)
            change.push(unset.length?[npc.id,set,unset]:[npc.id,set])
        }
        if(add.length) delta.add=add
        if(change.length) delta.change=change
        if(remove.length) delta.remove=remove
        packet={...rest,npcDeltaEnabled:true,npcDelta:delta}
        for(const [i,key] of metadata.entries()) {
          if(meta[i]===nextMeta[i]) delete packet[key]
          else if(snapshot[key]===undefined) packet[key]=null
        }
      }
      previous=current
      meta=nextMeta
      revision=snapshot.revision
      return packet
    }
  }
}
