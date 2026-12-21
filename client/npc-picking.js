import * as T from 'three'

// This runs only on explicit clicks. Rays use the actual rendered camera,
// respect hidden rigs, and do not require a new per-frame interaction scan.
export function pickResident(camera,x,y,targets,occlusion,eligible=()=>true) {
  camera.updateMatrixWorld(true)
  const ray=new T.Raycaster()
  ray.setFromCamera(new T.Vector2(x,y),camera)
  ray.far=35
  const at=new T.Vector3(),box=new T.Box3()
  let best
  function consider(id,hit) {
    if(hit.distance>ray.far||hit.distance<(camera.near??0)||best&&hit.distance>=best.distance)return
    // An exact target point rather than a full-character visibility proof:
    // partial visibility through windows doesn't authorize clicks on walls.
    box.setFromCenterAndSize(hit.point,new T.Vector3(.001,.001,.001))
    if(occlusion?.blocker(ray.ray.origin,box))return
    best={id,distance:hit.distance}
  }
  for(const {id,body,shadow,tag,bounds} of targets) {
    if(!eligible(id))continue
    if(body&&(!bounds||(ray.ray.intersectBox(bounds,at)&&at.distanceTo(ray.ray.origin)<=ray.far))) {
      body.traverseVisible(mesh=>{
        if(!mesh.isMesh||mesh===shadow)return
        for(const hit of ray.intersectObject(mesh,false))consider(id,hit)
      })
    }
    if(tag?.visible)for(const hit of ray.intersectObject(tag,false))consider(id,hit)
  }
  return best??null
}
