import * as T from 'three'
import { batchTriangles } from './spatial.js'
import { sameGeometry } from './component-batching.js'

// Phase 2: small differently shaped opaque components with exactly compatible
// shaders and render state. Bake the original instance transforms into one
// nonindexed vertex buffer per group. Keep original per-design authorities,
// and copy positions and shadow normals for changed instances. The surface
// UV/style and vertex colors are unmodified; transparent/circuit attributes never enter.
export const mixedBufferBudget=32*1024*1024
const maxPoolVertices=150000
const empty=()=>({before:0,after:0,saved:0,pools:0,bytes:0,changed:0,vertices:0})
function eligible(mesh) {
  const m=mesh.material,g=mesh.geometry
  return mesh.isInstancedMesh&&mesh.userData.componentBatch&&mesh.count>0&&
    !Array.isArray(m)&&!m.transparent&&m.opacity===1&&m.visible&&
    (m.isMeshBasicMaterial||(m.isMeshStandardMaterial&&m.flatShading))&&m.vertexColors&&
    !mesh.instanceColor&&!g.index&&!g.groups.length&&g.drawRange.start===0&&g.drawRange.count===Infinity&&
    Object.keys(g.morphAttributes).length===0&&
    Object.entries(g.attributes).every(([key,a])=>a.itemSize===3&&!a.isInstancedBufferAttribute&&!a.isInterleavedBufferAttribute&&
      (key==='normal'?a.array instanceof Int8Array&&a.normalized:['position','color','surface'].includes(key)&&a.array instanceof Float32Array&&!a.normalized))&&
    mesh.position.lengthSq()===0&&mesh.quaternion.x===0&&mesh.quaternion.y===0&&mesh.quaternion.z===0&&mesh.quaternion.w===1&&
    mesh.scale.x===1&&mesh.scale.y===1&&mesh.scale.z===1
}
function key(mesh) {
  const m=mesh.material,json=m.toJSON()
  delete json.uuid
  return JSON.stringify([m.customProgramCacheKey(),json,Object.keys(mesh.geometry.attributes).sort(),
    mesh.castShadow,mesh.receiveShadow,mesh.renderOrder,mesh.layers.mask,mesh.frustumCulled])
}
function discover(sources) {
  const result=[]
  let bytes=0
  for(const list of Map.groupBy(sources.filter(eligible),key).values()) {
    // Keep the vertex expansion bounded; do not turn large architecture
    // shells into duplicate city-sized geometry merely to save a draw.
    const attrs=Object.keys(list[0].geometry.attributes)
    let pool=[],vertices=0
    function finish() {
      if(pool.length>=2&&pool.some(s=>!sameGeometry(s.geometry,pool[0].geometry))) {
        const cost=vertices*attrs.reduce((n,key)=>n+(key==='normal'?3:12),0)+pool.reduce((n,s)=>n+s.count*64,0)
        if(bytes+cost<=mixedBufferBudget) {
          result.push({sources:pool,vertices,attrs,bytes:cost,triangles:vertices/3})
          bytes+=cost
        }
      }
      pool=[];vertices=0
    }
    for(const source of list) {
      const count=source.geometry.attributes.position.count*source.count
      if(count>maxPoolVertices)continue
      if(vertices+count>maxPoolVertices)finish()
      pool.push(source);vertices+=count
    }
    finish()
  }
  return result
}
function build(pool,parent) {
  const first=pool.sources[0],geometry=new T.BufferGeometry()
  for(const name of pool.attrs)geometry.setAttribute(name,name==='normal'?
    new T.BufferAttribute(new Int8Array(pool.vertices*3),3,true):new T.BufferAttribute(new Float32Array(pool.vertices*3),3))
  geometry.attributes.normal?.setUsage(T.DynamicDrawUsage)
  geometry.attributes.position.setUsage(T.DynamicDrawUsage)
  const mesh=new T.Mesh(geometry,first.material)
  mesh.name='mixed opaque building components'
  mesh.userData.mixedBuildingBatch=true
  mesh.castShadow=first.castShadow;mesh.receiveShadow=first.receiveShadow
  mesh.layers.mask=first.layers.mask;mesh.renderOrder=first.renderOrder;mesh.frustumCulled=first.frustumCulled
  mesh.visible=false
  let offset=0
  pool.slots=pool.sources.map(source=>{
    const n=source.geometry.attributes.position.count
    const slot={source,start:offset,n,version:-1,matrices:new Float32Array(source.count*16)}
    for(let i=0;i<source.count;i++) {
      for(const name of pool.attrs)if(name!=='position'&&name!=='normal')
        geometry.attributes[name].array.set(source.geometry.attributes[name].array,offset*3)
      offset+=n
    }
    return slot
  })
  parent.add(mesh);pool.mesh=mesh
}
function sync(pool) {
  let changed=0,vertices=0
  const {position,normal}=pool.mesh.geometry.attributes,output=position.array
  const transform=new T.Matrix4(),normalMatrix=new T.Matrix3(),vector=new T.Vector3()
  for(const slot of pool.slots) {
    const {source,n,start,matrices}=slot,attr=source.instanceMatrix
    if(slot.version===attr.version)continue
    const input=source.geometry.attributes.position.array,sourceNormal=source.geometry.attributes.normal
    for(let i=0;i<source.count;i++) {
      const m=i*16
      let dirty=slot.version<0
      if(!dirty)for(let j=0;j<16;j++)if(matrices[m+j]!==attr.array[m+j]){dirty=true;break}
      if(!dirty)continue
      matrices.set(attr.array.subarray(m,m+16),m)
      const a=matrices,j0=(start+i*n)*3
      for(let j=0;j<n*3;j+=3) {
        const x=input[j],y=input[j+1],z=input[j+2],k=j0+j
        output[k]=a[m]*x+a[m+4]*y+a[m+8]*z+a[m+12]
        output[k+1]=a[m+1]*x+a[m+5]*y+a[m+9]*z+a[m+13]
        output[k+2]=a[m+2]*x+a[m+6]*y+a[m+10]*z+a[m+14]
      }
      if(normal) {
        normalMatrix.getNormalMatrix(transform.fromArray(a,m))
        for(let j=0;j<n;j++) {
          vector.fromBufferAttribute(sourceNormal,j).applyNormalMatrix(normalMatrix)
          if(vector.lengthSq()<.5)vector.set(0,1,0)
          normal.setXYZ(start+i*n+j,vector.x,vector.y,vector.z)
        }
      }
      if(slot.version>=0) {
        position.addUpdateRange(j0,n*3)
        normal?.addUpdateRange(j0,n*3)
      }
      changed++;vertices+=n
    }
    slot.version=attr.version
  }
  if(changed) {
    position.needsUpdate=true
    if(normal)normal.needsUpdate=true
    pool.mesh.geometry.boundingSphere=null;pool.mesh.geometry.boundingBox=null
  }
  return {changed,vertices}
}
// Use a merged batch only when all its original/spatial triangles already
// pass the eye frustum and there are >=2 submissions. All instances remain,
// including offscreen shadow casters and zero-scale inactive fixtures. The
// phase-one pool selector excludes only sources selected here.
export function mixedBuildingBatches(root,spatial) {
  const sources=root.children.filter(s=>s.userData.componentBatch)
  let pools,parent,selected=new Set(),stats=empty(),lastView=new T.Matrix4(),lastSpatial=-1,versions=[]
  const view=new T.Frustum(),projection=new T.Matrix4()
  function restore() {
    if(!pools)return
    spatial.suppress(new Set(),'mixed')
    for(const pool of pools)if(pool.mesh)pool.mesh.geometry.dispose()
    parent.removeFromParent();parent=undefined;pools=undefined;selected=new Set();stats=empty()
  }
  return {
    select(camera,enabled) {
      if(!enabled){restore();return selected}
      if(!pools) {
        pools=discover(sources)
        parent=new T.Group();parent.name='mixed-building-batches';root.add(parent)
        lastSpatial=-1
      }
      camera.updateMatrixWorld(true)
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      const revision=spatial.representationRevision()
      if(revision===lastSpatial&&projection.equals(lastView)&&sources.every((s,i)=>s.instanceMatrix.version===versions[i])) {
        stats.changed=stats.vertices=0
        return selected
      }
      lastSpatial=revision;lastView.copy(projection)
      versions=sources.map(s=>s.instanceMatrix.version)
      view.setFromProjectionMatrix(projection)
      const next=new Set()
      stats=empty()
      for(const pool of pools) {
        let calls=0,triangles=0
        for(const source of pool.sources)for(const mesh of spatial.representation(source)) {
          if(mesh.frustumCulled&&!view.intersectsObject(mesh))continue
          calls++;triangles+=batchTriangles(mesh)
        }
        const use=calls>1&&triangles===pool.triangles
        if(use) {
          if(!pool.mesh)build(pool,parent)
          const update=sync(pool)
          pool.mesh.visible=true
          for(const source of pool.sources)next.add(source)
          stats.before+=calls;stats.after+=Number(!pool.mesh.frustumCulled||view.intersectsObject(pool.mesh));stats.pools++
          stats.changed+=update.changed;stats.vertices+=update.vertices
        } else if(pool.mesh)pool.mesh.visible=false
        if(pool.mesh)stats.bytes+=pool.bytes
      }
      stats.saved=stats.before-stats.after
      spatial.suppress(next,'mixed');selected=next
      return selected
    },
    stats:()=>stats,
    dispose:restore
  }
}
