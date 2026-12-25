// Shared local encounter index for active human residents. Rebuild at 10 Hz
// (elapsed 120 Hz base ticks); buckets hold live actor references, not stale poses.
// Future social encounters can use the same query instead of an O(n²) scan.
export const residentCellSize=2
export const vehicleResidentCellSize=8
export const residentRefreshTicks=12
const key=(x,z)=>x*4096+z // island is only 1 km wide
const cell=n=>Math.floor(n/residentCellSize)
// Coarse tiles contain existing fine buckets, not a second set of actors.
const coarseCell=n=>Math.floor(n/(vehicleResidentCellSize/residentCellSize))
const present=a=>a.record?.species==='human'&&a.p?.grounded&&!a.p.vehicleId&&!a.p.lying

export class NearbyResidents {
  cells=new Map()
  vehicleCells=new Map()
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
    this.cells.clear();this.vehicleCells.clear()
    for(const actor of actors) {
      if(!present(actor))continue
      const x=cell(actor.p.x),z=cell(actor.p.z),k=key(x,z)
      let bucket=this.cells.get(k)
      if(!bucket){
        this.cells.set(k,bucket=[])
        const tileKey=key(coarseCell(x),coarseCell(z))
        let tile=this.vehicleCells.get(tileKey)
        if(!tile)this.vehicleCells.set(tileKey,tile=[])
        tile.push({x,z,bucket})
      }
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

  // Vehicle braking-distance queries cover many more cells than social
  // encounters. Skip empty 8 m tiles while preserving the 2 m query's
  // original bounds, live eligibility, distance and result order exactly.
  queryVehicle(actor,range=1,vertical=.6) {
    const p=actor.p,out=[],reach=range+.6,r2=range*range
    const minX=cell(p.x-reach),maxX=cell(p.x+reach)
    const minZ=cell(p.z-reach),maxZ=cell(p.z+reach)
    const buckets=[]
    for(let x=coarseCell(minX);x<=coarseCell(maxX);x++)for(let z=coarseCell(minZ);z<=coarseCell(maxZ);z++){
      const tile=this.vehicleCells.get(key(x,z))
      if(!tile)continue
      for(const entry of tile){
        // Use the fine bucket's position at refresh, not the live actor
        // position, even when an actor crosses a cell between refreshes.
        if(entry.x>=minX&&entry.x<=maxX&&entry.z>=minZ&&entry.z<=maxZ)buckets.push(entry)
      }
    }
    // First obstacle can affect diagnostic and steering choices. Preserve
    // the original x-major/z-minor traversal and actor insertion order.
    if(buckets.length>1)buckets.sort((a,b)=>a.x-b.x||a.z-b.z)
    for(const {bucket} of buckets)for(const other of bucket){
      if(other===actor||!present(other))continue
      const q=other.p,dx=q.x-p.x,dz=q.z-p.z
      if(Math.abs(q.y-p.y)<=vertical&&dx*dx+dz*dz<=r2)out.push(other)
    }
    return out
  }
}
