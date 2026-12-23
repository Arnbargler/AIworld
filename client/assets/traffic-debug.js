import * as T from 'three'

// Generated only when requested in B; two static line batches, not a
// separate mesh or draw call for each street or intersection.
export function trafficDebug(preview){
  const root=new T.Group()
  for(const [points,color] of [[preview.lanes,0x55faff],[preview.turns,0xffbb42]]){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
    root.add(new T.LineSegments(geometry,new T.LineBasicMaterial({color})))
  }
  // Large unobtrusive debug beacon, visible from the chopper and top map.
  const marker=new T.InstancedMesh(new T.ConeGeometry(.9,2,4),new T.MeshBasicMaterial({color:0xfff24a,depthTest:false}),50)
  const matrix=new T.Matrix4();marker.count=0;marker.frustumCulled=false
  marker.renderOrder=100
  root.add(marker)
  return {root,update(states){
    let i=0
    for(const car of Array.isArray(states)?states:states?[states]:[]){
      if(car.type!=='car'||i>=50)continue
      marker.setMatrixAt(i++,matrix.makeRotationZ(Math.PI).setPosition(car.x,car.y+4.1,car.z))
    }
    marker.count=i;marker.instanceMatrix.needsUpdate=true
  }}
}
