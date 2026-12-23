// Compact analytic shadows for static architecture and swinging doors.
// Metadata lives on the actual opaque boxes, not the walking colliders
// (which flatten windows and omit headers). No shadow-map render passes.
import * as T from 'three'

const Y=new T.Vector3(0,1,0),Z=new T.Vector3(0,0,1)
export const shadowBias=.012

export function occluder(part,site,yaw=0,lift=0) {
  const origin=new T.Vector3(...part.position).applyAxisAngle(Y,yaw)
    .add(new T.Vector3(site.x,site.y+lift,site.z))
  const half=new T.Vector3(...part.scale).multiplyScalar(.5)
  const rotation=new T.Quaternion().setFromAxisAngle(Y,yaw+(part.yaw??0))
    .multiply(new T.Quaternion().setFromAxisAngle(Z,part.tilt??0))
  const inverse=rotation.clone().invert()
  const bounds=new T.Box3(half.clone().negate(),half.clone())
    .applyMatrix4(new T.Matrix4().compose(origin,rotation,new T.Vector3(1,1,1)))
  return {origin,half,inverse,bounds}
}

export function doorOccluder(door,site,yaw,lift,id,elevation) {
  const turn=(door.turn??0)*Math.PI/2
  if(door.rollup) {
    const pose=(height,bottom)=>occluder({position:[door.x+Math.cos(turn)*door.width/2,elevation+bottom+height/2,door.z-Math.sin(turn)*door.width/2],scale:[door.width,height,.12],yaw:turn},site,yaw,lift)
    const closed=pose(door.height,0),opened=pose(door.rollup,door.height-door.rollup)
    return {...closed,bounds:closed.bounds.clone().union(opened.bounds),opened,doorId:id}
  }
  // Match doorParts and the instance's hinge rotation exactly. Glass and
  // barred doors are intentionally not opaque shadow blockers.
  function pose(angle) {
    return occluder({position:[door.x+Math.cos(angle)*door.width/2,elevation+(door.height+.07)/2,
      door.z-Math.sin(angle)*door.width/2],scale:[door.width,door.height-.07,.09],yaw:angle},site,yaw,lift)
  }
  const closed=pose(turn),opened=door.slide?occluder({position:[door.x+Math.cos(turn)*(door.width/2+door.slide),elevation+door.height/2,door.z-Math.sin(turn)*(door.width/2+door.slide)],scale:[door.width,door.height,.09],yaw:turn},site,yaw,lift):pose(turn+Math.PI/2)
  return {...closed,bounds:closed.bounds.clone().union(opened.bounds),opened,doorId:id}
}

// CPU reference of the shader's exact segment/OBB intersection. Bias
// excludes the receiver's own surface and the lamp endpoint.
export function blocksSegment(box,point,light) {
  const a=point.clone().sub(box.origin).applyQuaternion(box.inverse)
  const b=light.clone().sub(box.origin).applyQuaternion(box.inverse)
  const d=b.sub(a),length=d.length()
  if(length<=2*shadowBias) return false
  let near=shadowBias/length,far=1-near
  for(const k of ['x','y','z']) {
    if(Math.abs(d[k])<1e-6) {
      if(Math.abs(a[k])>box.half[k]) return false
    } else {
      const t1=(-box.half[k]-a[k])/d[k],t2=(box.half[k]-a[k])/d[k]
      near=Math.max(near,Math.min(t1,t2));far=Math.min(far,Math.max(t1,t2))
      if(near>=far) return false
    }
  }
  return near<far
}

// Spatial hash + per-cell/light conservative broad phase. The segment
// from any receiver in a cell to its lamp must lie inside the envelope;
// only boxes intersecting that envelope are candidates for exact testing.
export function occlusionLists(fixtures,grid,boxes,width) {
  const {origin,size,cells}=grid,index=new Map()
  const key=(x,y,z)=>[x,y,z].join('/')
  function visit(bounds,callback) {
    const lo=bounds.min.clone().divideScalar(width).floor()
    const hi=bounds.max.clone().divideScalar(width).floor()
    for(let y=lo.y;y<=hi.y;y++) for(let z=lo.z;z<=hi.z;z++) for(let x=lo.x;x<=hi.x;x++)
      callback(key(x,y,z))
  }
  boxes.forEach(({bounds},id)=>visit(bounds,k=>{
    if(!index.has(k)) index.set(k,[])
    index.get(k).push(id)
  }))
  const nearby=fixtures.map(({position,range,direction,angle})=>{
    const reach=range+shadowBias
    const found=new Set(),bounds=new T.Box3(position.clone().addScalar(-reach),position.clone().addScalar(reach))
    const sphere=new T.Sphere(position,reach)
    visit(bounds,k=>{for(const id of index.get(k)??[]) found.add(id)})
    return [...found].filter(id=>{
      const box=boxes[id].bounds
      if(!box.intersectsSphere(sphere)) return false
      // Reject boxes entirely behind the light or entirely outside its
      // cone. A circumscribed sphere keeps this rejection conservative.
      const delta=box.getCenter(new T.Vector3()).sub(position)
      const radius=box.getSize(new T.Vector3()).length()*.5+shadowBias
      const forward=delta.dot(direction)
      const lateral=Math.sqrt(Math.max(0,delta.lengthSq()-forward*forward))
      return forward+radius>0 && lateral*Math.cos(angle)-forward*Math.sin(angle)<=radius
    })
  })
  const links=[],entries=[]
  cells.forEach((list,cell)=>{
    const x=cell%size.x,y=Math.floor(cell/(size.x*size.z)),z=Math.floor(cell/size.x)%size.z
    const min=new T.Vector3(x,y,z).add(origin).multiplyScalar(width)
    const max=min.clone().addScalar(width)
    for(const fixture of list) {
      const start=links.length
      const envelope=new T.Box3(min.clone().min(fixtures[fixture].position),max.clone().max(fixtures[fixture].position)).expandByScalar(shadowBias)
      for(const id of nearby[fixture]) if(boxes[id].bounds.intersectsBox(envelope)) links.push(id)
      entries.push(fixture,start,links.length-start,0)
    }
  })
  return {entries,links}
}

export function packOccluder(data,id,box) {
  const {origin,half,inverse}=box
  data.set([origin.x,origin.y,origin.z,0,half.x,half.y,half.z,0,
    inverse.x,inverse.y,inverse.z,inverse.w],id*12)
}
