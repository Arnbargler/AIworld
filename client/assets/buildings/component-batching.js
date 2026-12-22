import * as T from 'three'
import { batchTriangles } from './spatial.js'

// Only explicitly registered opaque components are eligible. In particular,
// window/curtain passes and per-instance circuit attributes stay untouched.
// Materials come from the building/living-fixture factories; their cache key
// distinguishes the known shader variants and toJSON covers render state.
function materialKey(mesh) {
  const {material}=mesh
  const data=material.toJSON()
  delete data.uuid
  return JSON.stringify([mesh.userData.componentBatch,material.customProgramCacheKey(),data,
    mesh.castShadow,mesh.receiveShadow,mesh.renderOrder,mesh.layers.mask,mesh.frustumCulled])
}
function sameAttribute(a,b) {
  return !!a===!!b&&(!a||(a.itemSize===b.itemSize&&a.normalized===b.normalized&&
    a.array.constructor===b.array.constructor&&a.array.length===b.array.length&&
    a.array.every((value,i)=>value===b.array[i])))
}
export function sameGeometry(a,b) {
  const keys=Object.keys(a.attributes)
  return keys.length===Object.keys(b.attributes).length&&
    keys.every(key=>sameAttribute(a.attributes[key],b.attributes[key]))&&
    sameAttribute(a.index,b.index)&&
    JSON.stringify(a.groups)===JSON.stringify(b.groups)&&
    a.drawRange.start===b.drawRange.start&&a.drawRange.count===b.drawRange.count
}
function eligible(mesh) {
  return mesh.isInstancedMesh&&mesh.userData.componentBatch&&mesh.count>0&&
    !Array.isArray(mesh.material)&&!mesh.material.transparent&&!mesh.instanceColor&&
    mesh.material.opacity===1&&mesh.geometry.index?.isInstancedBufferAttribute!==true&&
    !Object.values(mesh.geometry.attributes).some(a=>a.isInstancedBufferAttribute||a.isInterleavedBufferAttribute)&&
    Object.keys(mesh.geometry.morphAttributes).length===0&&
    // The factories place all components using instance transforms alone.
    mesh.position.lengthSq()===0&&mesh.quaternion.w===1&&
    mesh.scale.x===1&&mesh.scale.y===1&&mesh.scale.z===1
}
function findPools(sources) {
  const groups=new Map()
  for(const source of sources.filter(eligible)) {
    const key=materialKey(source)
    if(!groups.has(key))groups.set(key,[])
    const candidates=groups.get(key)
    let pool=candidates.find(p=>sameGeometry(p.sources[0].geometry,source.geometry))
    if(!pool){pool={sources:[],triangles:0};candidates.push(pool)}
    pool.sources.push(source)
    pool.triangles+=batchTriangles(source)
  }
  return [...groups.values()].flat().filter(p=>p.sources.length>1)
}
function makePool(pool,parent) {
  const first=pool.sources[0],count=pool.sources.reduce((n,s)=>n+s.count,0)
  const mesh=new T.InstancedMesh(first.geometry,first.material,count)
  mesh.name=first.name+'/component-batch'
  mesh.userData.componentPool=true
  mesh.castShadow=first.castShadow
  mesh.receiveShadow=first.receiveShadow
  mesh.renderOrder=first.renderOrder
  mesh.layers.mask=first.layers.mask
  mesh.frustumCulled=first.frustumCulled
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.visible=false
  parent.add(mesh)
  let offset=0
  pool.slots=pool.sources.map(source=>{
    const slot={source,start:offset,version:-1}
    offset+=source.count*16
    return slot
  })
  pool.mesh=mesh
}
function sync(pool) {
  let dirty=false
  for(const slot of pool.slots) {
    const {source,start}=slot,matrix=source.instanceMatrix
    if(slot.version===matrix.version)continue
    pool.mesh.instanceMatrix.array.set(matrix.array.subarray(0,source.count*16),start)
    slot.version=matrix.version
    dirty=true
  }
  if(dirty) {
    pool.mesh.instanceMatrix.needsUpdate=true
    pool.mesh.boundingSphere=null
    pool.mesh.boundingBox=null
  }
}
const empty=()=>({eligible:0,pools:0,activePools:0,before:0,after:0,saved:0})

// Keep the authoritative per-design meshes and all network IDs. The pooled
// mesh reuses one exact geometry/material and copies only instance matrices.
// Use the pool only when it reduces actual eye-frustum submissions without
// introducing extra triangle work. All slots (including offscreen and zero
// scaled ones) stay present, so any shadow camera sees the exact same scene.
export function buildingComponentBatches(root,spatial) {
  const sources=root.children.filter(mesh=>mesh.userData.componentBatch)
  const view=new T.Frustum(),projection=new T.Matrix4(),lastView=new T.Matrix4()
  let lastSpatial=-1,matched=[],versions=[],lastExcluded=new Set()
  let parent,pools,active=false,result=empty()
  function restore() {
    if(!active)return
    active=false
    parent.visible=false
    spatial.suppress(new Set(),'components')
    result=empty()
  }
  return {
    select(camera,enabled,excluded=new Set()) {
      if(!enabled){restore();return}
      if(!pools) {
        pools=findPools(sources)
        matched=pools.flatMap(pool=>pool.sources)
        parent=new T.Group()
        parent.name='building-component-batches'
        root.add(parent)
      }
      camera.updateMatrixWorld(true)
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      const spatialRevision=spatial.representationRevision()
      if(active&&spatialRevision===lastSpatial&&projection.equals(lastView)&&excluded.size===lastExcluded.size&&[...excluded].every(s=>lastExcluded.has(s))&&
        matched.every((source,i)=>source.instanceMatrix.version===versions[i]))return
      active=true
      parent.visible=true
      lastView.copy(projection)
      lastSpatial=spatialRevision
      lastExcluded=excluded
      versions=matched.map(source=>source.instanceMatrix.version)
      view.setFromProjectionMatrix(projection)
      const suppressed=new Set()
      result=empty()
      result.pools=pools.length
      for(const pool of pools) {
        // Mixed pools take precedence over these identical-component pools.
        // If any member is merged, keep the remaining sources authoritative.
        if(pool.sources.some(source=>excluded.has(source))) {
          if(pool.mesh)pool.mesh.visible=false
          continue
        }
        result.eligible+=pool.sources.length
        let calls=0,triangles=0
        for(const source of pool.sources)for(const mesh of spatial.representation(source)) {
          if(mesh.frustumCulled&&!view.intersectsObject(mesh))continue
          calls++
          triangles+=batchTriangles(mesh)
        }
        result.before+=calls
        // Prefer the current per-design/spatial representation if pooling
        // would add even one triangle to the eye-frustum submissions.
        const use=calls>1&&triangles===pool.triangles
        if(use) {
          if(!pool.mesh)makePool(pool,parent)
          sync(pool)
          pool.mesh.visible=true
          for(const source of pool.sources)suppressed.add(source)
          result.activePools++
          result.after+=Number(!pool.mesh.frustumCulled||view.intersectsObject(pool.mesh))
        } else {
          if(pool.mesh)pool.mesh.visible=false
          result.after+=calls
        }
      }
      spatial.suppress(suppressed,'components')
      result.saved=result.before-result.after
    },
    stats:()=>result
  }
}
