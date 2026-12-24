// Human-only curb admission, backed by the existing authoritative traffic
// phases and asphalt index. No pedestrian route search, clock or watchdog.
import { crossingLocal,waitingEdge } from './crosswalks.js'
import { signalKey } from './client/traffic-signal-layout.js'
import { npcRandom,redLightViolationChance } from './npc-personality.js'

const range=10,cell=12,curbBuffer=.45
const key=(x,z)=>x*4096+z
const siteKey=(x,z,y)=>signalKey(x,z)+','+Math.round(y*100)

function armGroup(n,x,z){
  let best=-Infinity,group=-1
  for(const [i,arms] of n.groups.entries())for(const a of arms){
    const score=(x-n.x)*a.x+(z-n.z)*a.z
    if(score>best){best=score;group=i}
  }
  return group
}

export class PedestrianSignals{
  constructor(signals,roads,crossings=[],seed=''){
    this.signals=signals;this.roads=roads;this.seed=seed
    this.cells=new Map()
    this.waits=0;this.waitSeconds=0;this.entries=0;this.violations=0
    const sites=new Map()
    for(const n of signals.nodes.values()){
      const zone={n,crossings:[]}
      sites.set(siteKey(n.x,n.z,n.y),zone)
      for(let i=Math.floor((n.x-range)/cell);i<=Math.floor((n.x+range)/cell);i++)
        for(let j=Math.floor((n.z-range)/cell);j<=Math.floor((n.z+range)/cell);j++){
          const k=key(i,j)
          if(!this.cells.has(k))this.cells.set(k,[])
          this.cells.get(k).push(zone)
        }
    }
    for(const c of crossings){
      const zone=sites.get(c.junction+','+Math.round(c.y*100))
      if(zone)zone.crossings.push({c,group:armGroup(zone.n,c.x,c.z)})
    }
  }
  zoneAt(p){
    const zones=this.cells.get(key(Math.floor(p.x/cell),Math.floor(p.z/cell)))
    if(!zones)return null
    let zone=null,dist=range**2
    for(const z of zones){
      const n=z.n,d=(p.x-n.x)**2+(p.z-n.z)**2
      if(d<=dist&&Math.abs(p.y-n.y)<.6){zone=z;dist=d}
    }
    return zone
  }
  groupAt(zone,p){
    // Marked stripes have the junction/arm assigned at generation, even
    // when the painted crossing has been moved around a chamfer or bend.
    let best=Infinity,group=-1
    for(const {c,group:g} of zone.crossings){
      const q=crossingLocal(c,p),d=Math.abs(q.along)
      if(d<=c.depth/2+.45&&Math.abs(q.across)<=waitingEdge+.45&&d<best){
        group=g;best=d
      }
    }
    // A shortcut immediately beside a signalized crossing obeys the same
    // arm's light. Away from this small zone, normal road avoidance applies.
    return group<0?armGroup(zone.n,p.x,p.z):group
  }
  disobeys(actor,n){
    let encounter=actor.signalEncounter
    if(encounter?.node!==n.index){
      const chance=redLightViolationChance(actor.record)
      const serial=actor.signalVisits=(actor.signalVisits??0)+1
      encounter=actor.signalEncounter={node:n.index,x:n.x,z:n.z,
        disobey:chance>0&&npcRandom(this.seed,actor.id??actor.record.id,['red-light',n.index,serial])<chance}
    }
    return encounter.disobey
  }
  // Check the ACTUAL proposed movement, including local avoidance and
  // route-recovery legs. Only entry onto asphalt is restricted; never
  // strand somebody already in the roadway when the phase changes.
  admit(actor,from,to,goal,seconds,wasWaiting){
    if(!this.signals.enabled||!this.cells.size||actor.record?.species!=='human')return true
    const encounter=actor.signalEncounter
    if(encounter&&(to.x-encounter.x)**2+(to.z-encounter.z)**2>(range+1)**2)actor.signalEncounter=null
    const zone=this.zoneAt(to)
    if(!zone)return true
    const dx=to.x-from.x,dz=to.z-from.z,length=Math.hypot(dx,dz)
    if(length<1e-8)return true
    // Look a body-width ahead, but never beyond the actual walking
    // target. A sidewalk-only trip must not get stopped by the signal.
    const extra=Math.min(curbBuffer,Math.max(0,Math.hypot(goal.x-to.x,goal.z-to.z)))
    const probe={x:to.x+dx/length*extra,y:to.y,z:to.z+dz/length*extra}
    if(!this.roads.onPavement(probe)||this.roads.onPavement(from))return true
    const n=zone.n,group=this.groupAt(zone,probe)
    const legal=n.stage==='green'&&group!==n.group
    if(!legal&&!this.disobeys(actor,n)){
      if(!wasWaiting)this.waits++
      this.waitSeconds+=seconds
      return false
    }
    // Count real roadway entries, not lookahead probes or every waiting
    // tick. The caller checks actual car/terrain collision before admission.
    if(this.roads.onPavement(to)){
      if(legal)this.entries++
      else this.violations++
    }
    return true
  }
  stats(){
    return {pedSignalWaits:this.waits,pedSignalWaitSeconds:this.waitSeconds,
      pedSignalEntries:this.entries,pedSignalViolations:this.violations}
  }
}
