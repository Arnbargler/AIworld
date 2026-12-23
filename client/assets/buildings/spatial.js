import * as T from 'three'

// A city block's worth of instances is a reasonable first granularity.
// Small/cheap batches remain global: extra submissions can cost more than
// the vertices they would save, especially for individual beds/door leaves.
export const buildingCellWidth=128
export const minBatchTriangles=8192
export function batchTriangles(mesh) {
  return (mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3*(mesh.isInstancedMesh?mesh.count:1)
}

// Copies only the per-instance values. Vertex/index buffers and the original
// material (including the world-lamp shader and its uniforms) are shared.
function localAttribute(source,count) {
  const attr=new T.InstancedBufferAttribute(new source.array.constructor(count*source.itemSize),
    source.itemSize,source.normalized,source.meshPerAttribute)
  attr.setUsage(source.usage)
  return attr
}
function localGeometry(source,count) {
  const instanced=Object.entries(source.attributes).filter(([,attr])=>attr.isInstancedBufferAttribute)
  if(!instanced.length) return source
  const geometry=new T.BufferGeometry()
  for(const [name,attr] of Object.entries(source.attributes))
    geometry.setAttribute(name,attr.isInstancedBufferAttribute?localAttribute(attr,count):attr)
  geometry.setIndex(source.index)
  geometry.groups=source.groups.map(group=>({...group}))
  geometry.setDrawRange(source.drawRange.start,source.drawRange.count)
  if(!source.boundingSphere) source.computeBoundingSphere()
  geometry.boundingSphere=source.boundingSphere
  return geometry
}

// Detect actual edits before uploading or invalidating a local bounds cache.
// Source versions let unchanged batches skip even the per-instance compare.
function copySlots(source,target,indices,force=false) {
  const n=source.itemSize,a=source.array,b=target.array
  let changed=force
  for(let i=0;i<indices.length;i++) {
    const start=indices[i]*n,end=i*n
    for(let j=0;j<n;j++) if(b[end+j]!==a[start+j]) {
      b[end+j]=a[start+j]
      changed=true
    }
  }
  if(changed) target.needsUpdate=true
  return changed
}
function split(source,group) {
  if(source.userData.movableFurniture||!source.isInstancedMesh||source.count<2||batchTriangles(source)<minBatchTriangles) return null
  const matrix=source.instanceMatrix.array
  const cells=new Map()
  for(let i=0;i<source.count;i++) {
    const key=Math.floor(matrix[i*16+12]/buildingCellWidth)+'/'+Math.floor(matrix[i*16+14]/buildingCellWidth)
    if(!cells.has(key)) cells.set(key,[])
    cells.get(key).push(i)
  }
  if(cells.size<2) return null
  const chunks=[]
  for(const [cell,indices] of cells) {
    const mesh=new T.InstancedMesh(localGeometry(source.geometry,indices.length),source.material,indices.length)
    mesh.name=source.name
    mesh.userData.buildingCell=cell
    mesh.castShadow=source.castShadow
    mesh.receiveShadow=source.receiveShadow
    mesh.renderOrder=source.renderOrder
    mesh.frustumCulled=source.frustumCulled
    mesh.layers.mask=source.layers.mask
    if(source.instanceColor) mesh.instanceColor=localAttribute(source.instanceColor,indices.length)
    const attrs=[[source.instanceMatrix,mesh.instanceMatrix,true]]
    if(source.instanceColor) attrs.push([source.instanceColor,mesh.instanceColor,false])
    for(const [key,attr] of Object.entries(source.geometry.attributes))
      if(attr.isInstancedBufferAttribute) attrs.push([attr,mesh.geometry.attributes[key],false])
    // Batch membership is fixed on first enable. Door opening cannot move
    // a building out of its cell; actual mesh bounds still follow each pose.
    const copies=attrs.map(([from,to,transform])=>({from,to,transform,version:-1}))
    chunks.push({mesh,indices,copies})
    group.add(mesh)
  }
  return {source,chunks,triangles:batchTriangles(source)}
}

function sync(batches) {
  for(const {chunks} of batches) for(const {mesh,indices,copies} of chunks) for(const copy of copies) {
    const {from,to,transform,version}=copy
    if(version===from.version) continue
    if(copySlots(from,to,indices,version===-1)&&transform) {
      mesh.boundingSphere=null
      mesh.boundingBox=null
    }
    copy.version=from.version
  }
}

// The original design batches remain the authoritative render buffers. This
// allows the A/B switch without regenerating a world or making a second set
// of lamp/door metadata. Only the active variant participates in rendering;
// Three does its own frustum test for each camera AND for shadow cameras.
export function spatialBuildingBatches(root) {
  let group,batches,active=false,lastSelection=-Infinity,representationRevision=0
  const view=new T.Frustum(),projection=new T.Matrix4()
  let suppressed=new Set()
  const suppressions=new Map(),bySource=new Map()
  function show(batch,local) {
    if(batch.local!==local)representationRevision++
    batch.local=local
    const hidden=suppressed.has(batch.source)
    batch.source.visible=!hidden&&!local
    for(const {mesh} of batch.chunks) mesh.visible=!hidden&&local
  }
  return {
    setEnabled(enabled) {
      if(enabled===active) return false
      if(enabled&&!group) {
        group=new T.Group()
        group.name='spatial-building-batches'
        batches=root.children.map(source=>split(source,group)).filter(Boolean)
        for(const batch of batches)bySource.set(batch.source,batch)
        root.add(group)
      }
      active=enabled
      representationRevision++
      lastSelection=-Infinity
      if(group) {
        if(enabled) sync(batches)
        group.visible=enabled
        for(const batch of batches) show(batch,enabled)
      }
      return !!batches?.length
    },
    sync() { if(active) sync(batches) },
    // Several independent alternative representations can be active. A
    // geometry-LOD/visibility restore must not re-enable pooled components.
    suppress(next,owner='geometry') {
      suppressions.set(owner,next)
      const combined=new Set()
      for(const set of suppressions.values())for(const source of set)combined.add(source)
      const changed=new Set([...suppressed,...combined].filter(mesh=>suppressed.has(mesh)!==combined.has(mesh)))
      suppressed=combined
      for(const source of changed) {
        const batch=bySource.get(source)
        if(batch) show(batch,active&&batch.local)
        else source.visible=!suppressed.has(source)
      }
    },
    // Current choice ignoring other optimizers' suppression, for exact
    // camera-frustum comparisons with another equivalent representation.
    representationRevision:()=>representationRevision,
    representation(source) {
      const batch=bySource.get(source)
      return active&&batch?.local?batch.chunks.map(chunk=>chunk.mesh):[source]
    },
    // Re-evaluate only the representation, never visibility of individual
    // buildings. Broad views can use the original batch rather than issue
    // many local draws for nearly the same triangle count. A slightly stale
    // choice can cost performance but cannot remove geometry or shadows.
    select(camera,now=performance.now()) {
      if(!active||!batches.length||now-lastSelection<100) return
      lastSelection=now
      camera.updateMatrixWorld(true)
      view.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      for(const batch of batches) {
        let calls=0,triangles=0
        for(const {mesh} of batch.chunks) if(view.intersectsObject(mesh)) {
          calls++
          triangles+=batchTriangles(mesh)
        }
        show(batch,calls<=1||batch.triangles-triangles>=minBatchTriangles*(calls-1))
      }
    },
    stats(frustum) {
      let triangles=0,batches=0,visible=0,total=0
      root.traverseVisible(mesh=>{
        if(!mesh.isInstancedMesh&&!mesh.userData.mixedBuildingBatch) return
        batches++
        total+=batchTriangles(mesh)
        if(mesh.frustumCulled&&!frustum.intersectsObject(mesh)) return
        visible++
        triangles+=batchTriangles(mesh)
      })
      return {triangles,visible,batches,total}
    }
  }
}
