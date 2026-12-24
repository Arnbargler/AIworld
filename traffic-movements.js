// Conservative swept rectangles for two simultaneous junction movements.
// The lane controller follows piecewise-straight geometry, so each segment's
// entire translated footprint is one oriented rectangle. Both headings at
// a vertex are represented. Cache by turn and vehicle type; no route search.
import {vehicleLength,vehicleWidth} from './vehicle-footprint.js'

function addSweep(out,path,lo,hi,type){
  const halfLength=vehicleLength({type})/2+.1,halfWidth=vehicleWidth({type})/2+.1
  for(let i=1;i<path.points.length;i++){
    const start=path.distances[i-1],end=path.distances[i]
    const a=Math.max(start,lo),b=Math.min(end,hi)
    if(b<a||end-start<1e-8)continue
    const p=path.points[i-1],q=path.points[i],dx=(q[0]-p[0])/(end-start),dz=(q[1]-p[1])/(end-start)
    const mid=(a+b)/2-start,shift=type==='bus'?.1:0
    const x=p[0]+dx*mid+dz*shift,z=p[1]+dz*mid-dx*shift
    const l=halfLength+(b-a)/2,w=halfWidth
    const rx=Math.abs(dx)*l+Math.abs(dz)*w,rz=Math.abs(dz)*l+Math.abs(dx)*w
    out.push({x,z,dx,dz,l,w,x0:x-rx,x1:x+rx,z0:z-rz,z1:z+rz})
  }
}
function addRun(out,run,lo,hi,type){
  for(const part of run.parts){
    const path=part.turn??part.lane
    if(part.offset>hi)break
    if(part.offset+path.length>=lo)addSweep(out,path,lo-part.offset,hi-part.offset,type)
  }
}
function overlaps(a,b){
  if(a.x1<b.x0||b.x1<a.x0||a.z1<b.z0||b.z1<a.z0)return false
  const x=b.x-a.x,z=b.z-a.z,dot=Math.abs(a.dx*b.dx+a.dz*b.dz),cross=Math.abs(a.dx*b.dz-a.dz*b.dx)
  return Math.abs(x*a.dx+z*a.dz)<=a.l+b.l*dot+b.w*cross&&
    Math.abs(-x*a.dz+z*a.dx)<=a.w+b.l*cross+b.w*dot&&
    Math.abs(x*b.dx+z*b.dz)<=b.l+a.l*dot+a.w*cross&&
    Math.abs(-x*b.dz+z*b.dx)<=b.w+a.l*cross+a.w*dot
}
export class JunctionMovements {
  constructor(byLane){this.byLane=byLane;this.cache=new WeakMap()}
  movement(run,turn,type){
    if(!run||!turn)return null
    let types=this.cache.get(turn)
    if(!types)this.cache.set(turn,types=new Map())
    if(types.has(type))return types.get(type)
    const target=this.byLane.get(turn.to)?.run,clear=vehicleLength({type})/2+.3
    // Do not extend a shared reservation into another junction.
    if(!target||target===run||target.length<clear){types.set(type,null);return null}
    const result={run,turn,type,target,clear,comparisons:new WeakMap()}
    types.set(type,result);return result
  }
  sweep({run,turn,type,target,clear}){
    const margin=type==='bus'?run.busStopMargin:run.stopMargin,boxes=[]
    addRun(boxes,run,Math.max(0,run.length-margin-2.4),run.length,type)
    addSweep(boxes,turn,0,turn.length,type)
    addRun(boxes,target,0,clear,type)
    return boxes
  }
  compatible(a,b){
    const x=this.movement(a.run,a.turn,a.d.car.type),y=this.movement(b.run,b.turn,b.d.car.type)
    if(!x||!y||x===y||x.target===y.target)return false
    if(x.comparisons.has(y))return x.comparisons.get(y)
    const other=this.sweep(y)
    const clear=!this.sweep(x).some(p=>other.some(q=>overlaps(p,q)))
    x.comparisons.set(y,clear);y.comparisons.set(x,clear)
    return clear
  }
}
