// Interest management changes only recipients of live actor snapshots.
// Every resident stays authoritative; passive waits use their event deadlines.
export const npcInterestRadius = {walking:120,flying:180,buffer:20}

export function npcSnapshotContext(snapshot,world) {
  if(!snapshot.npcs) return null
  const staff=new Set((world?.npcActive??[]).filter(n=>n.shift).map(n=>n.id))
  return {
    summary:{total:snapshot.npcs.length,staff:staff.size,
      onDuty:snapshot.npcs.filter(n=>staff.has(n.id)&&n.action==='doWork'&&n.work&&!n.work.away).length,
      lunching:snapshot.npcs.filter(n=>n.lunch).length,awayAtLunch:snapshot.npcs.filter(n=>n.lunch?.offsite).length,
      patients:snapshot.npcs.filter(n=>n.override?.kind==='hospital').length,
      admitted:snapshot.npcs.filter(n=>n.override?.kind==='hospital'&&n.override.phase==='admitted').length},
    demo:snapshot.npcs.find(n=>n.id===world?.npcFocus?.id)
  }
}

export function npcInterest(id) {
  let revision, included=new Set(), enabled=true
  return {
    setEnabled(value) {
      if(typeof value!=='boolean') return
      if(enabled!==value) included.clear()
      enabled=value
    },
    snapshot(snapshot,context) {
      if(revision!==snapshot.revision) {
        revision=snapshot.revision
        included.clear()
      }
      if(!context) return snapshot
      const p=snapshot.players.find(p=>p.id===id)
      const radius=p?.vehicleId?npcInterestRadius.flying:npcInterestRadius.walking
      const npcs=enabled?snapshot.npcs.filter(n=>{
        if(!p) return false
        const limit=radius+(included.has(n.id)?npcInterestRadius.buffer:0)
        return (p.x-n.x)**2+(p.z-n.z)**2<=limit**2
      }):snapshot.npcs
      included=new Set(enabled?npcs.map(n=>n.id):[])
      // Retain one debug actor's position/state globally, without causing a
      // distant body to load. Work reservations may be at a different location
      // from their actor; retain their slot IDs even when the actor is absent.
      const npcDebug=context.demo&&!npcs.includes(context.demo)?context.demo:undefined
      const npcReservedWork=enabled?snapshot.npcs
        .filter(n=>n.work&&!included.has(n.id)).map(n=>n.work.target+'/'+n.work.slot):[]
      return {...snapshot,npcs,npcSummary:context.summary,npcStream:{enabled,radius},
        ...(npcDebug?{npcDebug}:{}),npcReservedWork}
    }
  }
}
