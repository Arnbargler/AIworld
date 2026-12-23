// Persistent garbage: event-only spatial queries, no cleanup timer or global
// per-tick scan. Items remain until collected (or a new island is generated).
import { npcRandom,traitValue } from './npc-personality.js'
import { siteAt,curtainSightBlocked,siteInteractions } from './client/buildings.js'
import { buildingSites } from './addresses.js'

export const litterLimit=2048
export const onCleaningRound=actor=>actor.work&&!actor.work.away&&/janitor|custodian/i.test(actor.record?.job?.id??'')
const cell=2,key=(x,z)=>Math.floor(x/cell)+','+Math.floor(z/cell)
const bucket=(map,p)=>map.get(key(p.x,p.z))
const add=(map,p)=>{const k=key(p.x,p.z);if(!map.has(k))map.set(k,new Set());map.get(k).add(p)}
const point=([x,y,z])=>({x,y,z})
function nearest(map,p,range,accept) {
  let best,d2=range*range
  for(let x=Math.floor((p.x-range)/cell);x<=Math.floor((p.x+range)/cell);x++)
    for(let z=Math.floor((p.z-range)/cell);z<=Math.floor((p.z+range)/cell);z++)
      for(const q of map.get(x+','+z)??[]) {
        const d=(q.x-p.x)**2+(q.z-p.z)**2
        if(d<=d2&&Math.abs(p.y-q.y)<.35&&accept(q)){best=q;d2=d}
      }
  return best
}
export class ResidentLitter {
  items=new Map()
  cells=new Map()
  bins=new Map()
  binEntries=new Map()
  version=0
  nextId=1
  cached=[]
  dirty=false
  constructor(world) {
    this.world=world
    for(const {site} of buildingSites(world)) {
      if(!site.amenities?.length&&!['pocketPark','furnitureStore'].includes(site.type))continue
      for(const object of siteInteractions(site))if(['kitchenBin','outdoorBin'].includes(object.model))
        this.updateBin(object.id,object.slots[0].approaches)
    }
  }
  updateBin(id,approaches=[]) {
    for(const p of this.binEntries.get(id)??[]) {
      const b=bucket(this.bins,p);b?.delete(p);if(!b?.size)this.bins.delete(key(p.x,p.z))
    }
    const entries=approaches.map(a=>({...point(a),id}))
    for(const p of entries)add(this.bins,p)
    if(entries.length)this.binEntries.set(id,entries);else this.binEntries.delete(id)
  }
  snapshot() {
    if(this.dirty){this.cached=[...this.items.values()];this.dirty=false}
    return this.cached
  }
  clearReach(island,p,q) {
    const a=siteAt(this.world,p.x,p.z),b=siteAt(this.world,q.x,q.z)
    if(a!==b)return false
    return !a||!curtainSightBlocked(a,[p.x,p.y+.45,p.z],[q.x,q.y+.45,q.z],island.openDoors)
  }
  drop(p,kind=0) {
    if(this.items.size>=litterLimit)return false
    const item={id:this.nextId++,x:p.x,y:p.y+.035,z:p.z,kind}
    this.items.set(item.id,item);add(this.cells,item);this.version++;this.dirty=true
    return true
  }
  collect(item) {
    if(!this.items.delete(item.id))return false
    const cell=bucket(this.cells,item);cell?.delete(item)
    if(!cell?.size)this.cells.delete(key(item.x,item.z))
    this.version++;this.dirty=true;return true
  }
  dispose(island,actor) {
    if(!actor.carriedLitter)return false
    if(!nearest(this.bins,actor.p,1.25,q=>this.clearReach(island,actor.p,q)))return false
    actor.carriedLitter=0;return true
  }
  // Called at completed meals and recreational stops, not while eating.
  waste(island,actor) {
    if(actor.record?.species!=='human')return
    const count=actor.wasteCount??0;actor.wasteCount=count+1
    const clean=traitValue(actor.record,'cleanliness'),roll=npcRandom(actor.seed,actor.id,'waste:'+count)
    actor.carriedLitter=(actor.carriedLitter??0)+1
    if(this.dispose(island,actor))return
    if(clean<50&&roll<.45*(50-clean)/50) {
      const p=actor.seat?.approaches?.[0]?point(actor.seat.approaches[0]):actor.p
      if(this.drop(p,Math.floor(roll*19)%3))actor.carriedLitter--
    }
  }
  // A cleaner checks their immediate work area at a round stop. The caller
  // validates a short walking detour; items across floors/walls are excluded.
  target(island,actor) {
    if(!onCleaningRound(actor))return
    return nearest(this.cells,actor.p,3,q=>this.clearReach(island,actor.p,q))
  }
  // Successful pickups remove actual shared litter, not just play a pose.
  encounter(island,actor,force=false) {
    if(actor.record?.species!=='human'||['carryFurniture','pickupFurniture','putDownFurniture'].includes(actor.p.workPose)||actor.p.lying||actor.p.vehicleId||actor.p.seated)return false
    this.dispose(island,actor)
    const janitor=onCleaningRound(actor)
    if(!janitor&&!force&&traitValue(actor.record,'cleanliness')<90)return false
    const item=nearest(this.cells,actor.p,1.25,q=>this.clearReach(island,actor.p,q))
    if(!item||!this.collect(item))return false
    actor.carriedLitter=(actor.carriedLitter??0)+1
    actor.pickupUntil=island.worldTime()+1.1
    actor.p.pickup=true
    this.dispose(island,actor)
    return true
  }
}
