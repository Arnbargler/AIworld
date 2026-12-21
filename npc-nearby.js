// Shared local encounter index for active human residents. Rebuild at 10 Hz
// (elapsed 120 Hz base ticks); buckets hold live actor references, not stale poses.
// Future social encounters can use the same query instead of an O(n²) scan.
export const residentCellSize=2
export const residentRefreshTicks=12
const key=(x,z)=>x*4096+z // island is only 1 km wide
const cell=n=>Math.floor(n/residentCellSize)
const present=a=>a.record?.species==='human'&&a.p?.grounded&&!a.p.vehicleId&&!a.p.lying

export class NearbyResidents {
  cells=new Map()
  revision=0
  tick=0
  elapsedTicks=0
  nextRefreshTick=0

  advance(actors,stepTicks=1) {
    const due=this.elapsedTicks>=this.nextRefreshTick
    if(due)this.nextRefreshTick=(Math.floor(this.elapsedTicks/residentRefreshTicks)+1)*residentRefreshTicks
    this.elapsedTicks+=stepTicks
    this.tick++
    if(this.source!==actors||due) {
      this.source=actors
      this.refresh(actors.values())
    }
  }

  refresh(actors) {
    this.cells.clear()
    for(const actor of actors) {
      if(!present(actor))continue
      const k=key(cell(actor.p.x),cell(actor.p.z))
      let bucket=this.cells.get(k)
      if(!bucket)this.cells.set(k,bucket=[])
      bucket.push(actor)
    }
    this.revision++
  }

  query(actor,range=1,vertical=.6) {
    const p=actor.p,out=[]
    // A walker moves less than .2 m between rebuilds; allow extra cell
    // margin for jogging followers, then check exact LIVE coordinates.
    const reach=range+.6,r2=range*range
    for(let x=cell(p.x-reach);x<=cell(p.x+reach);x++)for(let z=cell(p.z-reach);z<=cell(p.z+reach);z++) {
      const bucket=this.cells.get(key(x,z))
      if(!bucket)continue
      for(const other of bucket) {
        if(other===actor||!present(other))continue
        const q=other.p,dx=q.x-p.x,dz=q.z-p.z
        if(Math.abs(q.y-p.y)<=vertical&&dx*dx+dz*dz<=r2)out.push(other)
      }
    }
    return out
  }
}
