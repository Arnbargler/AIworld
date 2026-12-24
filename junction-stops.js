// Experimental full junction closures activated by nearby on-foot Sims. Reuse
// the resident index refresh; no per-car scans or timed recovery.
import { crossingLocal,curb } from './crosswalks.js'
import { carLength,carWidth,vehicleLength,vehicleWidth } from './vehicle-footprint.js'
import { lanePose } from './traffic-network.js'
import { shelteredFromTraffic } from './client/buildings.js'

import { defaultPedestrianStopRadius,validPedestrianStopRadius } from './client/settings.js'

const cellSize=20
const cell=n=>Math.floor(n/cellSize),key=(x,z)=>x*4096+z
export class JunctionStops {
  constructor(points=[],world){
    this.world=world;this.radius=defaultPedestrianStopRadius
    this.total=points.length;this.buckets=new Map();this.active=new Set();this.witnesses=new Map()
    this.completed=0;this.waitSeconds=0;this.scans=0;this.ms=0;this.peakMs=0
    for(const p of points){
      const k=key(cell(p.x),cell(p.z))
      if(!this.buckets.has(k))this.buckets.set(k,[])
      this.buckets.get(k).push(p)
    }
  }
  setRadius(radius){
    if(!validPedestrianStopRadius(radius))return false
    if(this.radius!==radius){this.radius=radius;this.source=null}
    return true
  }
  refresh(nearby,profile=false){
    if(!this.radius||!this.total||!nearby?.cells){
      this.active.clear();this.witnesses.clear();this.source=null;return
    }
    if(this.source===nearby&&this.revision===nearby.revision)return
    this.source=nearby;this.revision=nearby.revision
    const start=profile?performance.now():0
    this.active.clear();this.witnesses.clear()
    const radius=this.radius,radius2=radius**2
    for(const bucket of nearby.cells.values())for(const a of bucket){
      const p=a.p
      if(a.record?.species!=='human'||!p.grounded||p.vehicleId||p.seated||p.lying)continue
      const x0=cell(p.x-radius),x1=cell(p.x+radius),z0=cell(p.z-radius),z1=cell(p.z+radius)
      let outdoors
      for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
        const points=this.buckets.get(key(i,j))
        if(!points)continue
        for(const n of points)
          if(!this.active.has(n.id)&&Math.abs(p.y-n.y)<=1.5&&(p.x-n.x)**2+(p.z-n.z)**2<=radius2){
            // Only query buildings once, and only for a Sim who could
            // activate a not-yet-active junction this refresh.
            outdoors??=!shelteredFromTraffic(this.world,p)
            if(outdoors){
              this.active.add(n.id)
              // Keep one actual sampled trigger per closed node. Do not
              // scan additional residents for an already closed node.
              this.witnesses.set(n.id,{actor:a,position:{x:p.x,y:p.y,z:p.z},
                state:a.state,junction:n,distance:Math.hypot(p.x-n.x,p.z-n.z)})
            }
          }
      }
    }
    if(profile){const ms=performance.now()-start;this.scans++;this.ms+=ms;this.peakMs=Math.max(this.peakMs,ms)}
  }
  stats(){
    return {stopRadius:this.radius,stopJunctions:this.total,activeStopJunctions:this.active.size,mandatoryStops:this.completed,closureWaitSeconds:this.waitSeconds,
      stopScanAvgMs:this.ms/Math.max(1,this.scans),stopScanPeakMs:this.peakMs}
  }
}

// Static geometry only: keep bumpers clear of painted crosswalks.
function carBox(c,car){
  if(Math.abs(c.y-car.y)>1.5)return null
  const q=crossingLocal(c,car),dx=-Math.sin(car.yaw),dz=-Math.cos(car.yaw)
  const h=Math.cos(c.angle),s=Math.sin(c.angle),along=dx*h+dz*s,across=-dx*s+dz*h
  return {...q,heading:along,transverse:across,
    length:Math.abs(along)*vehicleLength(car)/2+Math.abs(across)*vehicleWidth(car)/2,
    width:Math.abs(across)*vehicleLength(car)/2+Math.abs(along)*vehicleWidth(car)/2}
}
export function overlapsCrosswalk(c,car){
  const b=carBox(c,car)
  return b&&Math.abs(b.across)<curb+b.width+.15&&Math.abs(b.along)<c.depth/2+b.length+.2
}
// Static, unpadded car/stripe SAT test. Only used to precompute where
// an approaching bumper has physically entered the protected junction.
function occupiesCrosswalk(c,car){
  const b=carBox(c,car)
  if(!b)return false
  const a=b.heading,t=b.transverse
  const depth=c.depth/2
  return Math.abs(b.along)<depth+b.length&&Math.abs(b.across)<curb+b.width&&
    Math.abs(b.along*a+b.across*t)<vehicleLength(car)/2+depth*Math.abs(a)+curb*Math.abs(t)&&
    Math.abs(-b.along*t+b.across*a)<vehicleWidth(car)/2+depth*Math.abs(t)+curb*Math.abs(a)
}
export function approachMargins(run,markedIndex,type="car"){
  const base=Math.min(3.2,run.length*.85)
  if(run.loop)return {stopMargin:base,entryMargin:0}
  const terminal=run.parts.at(-1).lane,marked=markedIndex.junction(terminal.toKey)
  let margin=base,entry=vehicleLength({type})/2
  // Walk backward over the last few metres of the actual continuous
  // lane, including any internal curved connectors. Find the earliest
  // front-bumper conflict and leave an additional clearance buffer.
  const limit=marked.length?Math.min(14,run.length):-1
  for(let d=0;d<=limit;d+=.25){
    const s=run.length-d,part=run.parts.findLast(p=>p.offset<=s)
    const pose={type,...lanePose(part.turn??part.lane,s-part.offset),y:terminal.y}
    if(marked.some(c=>overlapsCrosswalk(c,pose)))margin=Math.max(margin,d+.65)
    if(marked.some(c=>occupiesCrosswalk(c,pose)))entry=Math.max(entry,d)
  }
  // Very short approaches may not have a full car-length of storage.
  // Preserve the existing bounded allowance; normal collision/priority
  // checks still apply, without reversing or forcing a vehicle away.
  const stopMargin=Math.min(run.length*.85,margin)
  // Even on very short approaches, stopping at the line cannot itself
  // count as entry. A mere reservation or passing the buffered line is
  // not permission to enter a closed junction.
  return {stopMargin,entryMargin:Math.max(0,Math.min(entry,stopMargin-.05))}
}
