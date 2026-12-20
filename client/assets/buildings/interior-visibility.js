import * as T from 'three'
import { architectureOcclusion } from '../../npc-visibility.js'

// Share baked vertex buffers (including UV finishes and circuit selectors).
// An index limits submissions to the selected whole primitives. Explicit
// bounds must describe only those vertices, not the shared position buffer.
function subset(source,indices) {
  const geometry=new T.BufferGeometry()
  const pos=source.attributes.position,box=new T.Box3(),point=new T.Vector3()
  for(const [name,attr] of Object.entries(source.attributes))
    if(!attr.isInstancedBufferAttribute) geometry.setAttribute(name,attr)
  if(indices) {
    const vertices=[]
    for(const part of indices) {
      const [start,count]=source.userData.partRanges[part]
      for(let i=start;i<start+count;i++) {
        vertices.push(i)
        box.expandByPoint(point.fromBufferAttribute(pos,i))
      }
    }
    geometry.setIndex(vertices)
  } else {
    geometry.setIndex(source.index)
    if(!source.boundingBox) source.computeBoundingBox()
    box.copy(source.boundingBox)
  }
  geometry.boundingBox=box
  geometry.boundingSphere=box.getBoundingSphere(new T.Sphere())
  return geometry
}
function makeGroup(source,sites,parts,exterior,parent,records) {
  const geometry=subset(source.geometry,parts)
  const mesh=new T.InstancedMesh(geometry,source.material,source.count)
  mesh.name=source.name+'/interior-visibility'
  mesh.castShadow=source.castShadow
  mesh.receiveShadow=source.receiveShadow
  mesh.layers.mask=source.layers.mask
  mesh.renderOrder=source.renderOrder
  const copies=[[source.instanceMatrix,mesh.instanceMatrix]]
  for(const [key,attr] of Object.entries(source.geometry.attributes)) {
    if(!attr.isInstancedBufferAttribute) continue
    const copy=new T.InstancedBufferAttribute(new attr.array.constructor(source.count*attr.itemSize),attr.itemSize,attr.normalized)
    geometry.setAttribute(key,copy)
    copies.push([attr,copy])
  }
  if(source.instanceColor) {
    const attr=source.instanceColor
    mesh.instanceColor=new T.InstancedBufferAttribute(new attr.array.constructor(source.count*attr.itemSize),attr.itemSize,attr.normalized)
    copies.push([attr,mesh.instanceColor])
  }
  mesh.visible=false
  parent.add(mesh)
  const group={mesh,source,copies,records:[],hidden:0,offscreen:0,dirty:true,versions:[],triangles:(geometry.index?.count??geometry.attributes.position.count)/3}
  const transform=new T.Matrix4()
  for(let i=0;i<sites.length;i++) {
    const record={group,index:i,site:sites[i]}
    if(!exterior) {
      source.getMatrixAt(i,transform)
      record.bounds=geometry.boundingBox.clone().applyMatrix4(transform)
      records.push(record)
    }
    group.records.push(record)
  }
  return group
}
function compact(group) {
  const {mesh,copies,records}=group
  if(!group.dirty&&copies.every(([from],i)=>group.versions[i]===from.version)) return
  let n=0
  for(const record of records) {
    if(record.offscreen||record.blocker) continue
    const i=record.index
    for(const [from,to] of copies) {
      const size=from.itemSize
      for(let j=0;j<size;j++) to.array[n*size+j]=from.array[i*size+j]
    }
    n++
  }
  mesh.count=n
  for(const [,to] of copies) to.needsUpdate=true
  mesh.boundingSphere=null;mesh.boundingBox=null
  group.versions=copies.map(([from])=>from.version)
  group.dirty=false
}

// The existing global/spatial representation remains available. With this
// option enabled, use a split only when actual saved triangles justify
// the additional calls. A failed/revoked proof always restores geometry.
// Only a bounded number of new searches per frame; previous hidden targets
// are revalidated immediately on every camera or door change.
export function buildingInteriorVisibility(root,sources,siteBoxes,spatial) {
  let variants,selected=false,settled=false,records=[],cursor=0,revision=0,lastRevision=-1,viewRevision=0,open=[]
  let result={hidden:0,offscreen:0,triangles:0,eligible:0}
  const indices=new Map(),projection=new T.Matrix4(),previous=new T.Matrix4()
  const frustum=new T.Frustum(),eye=new T.Vector3()
  function proof(site) {
    if(!indices.has(site)) {
      const index=architectureOcclusion(siteBoxes.get(site)??[])
      index.syncDoors(open)
      indices.set(site,index)
    }
    return indices.get(site)
  }
  function classify(record,offscreen,blocker) {
    const wasHidden=!!(record.blocker||record.offscreen),hidden=!!(offscreen||blocker)
    if(wasHidden!==hidden) {
      record.group.hidden+=hidden?1:-1
      record.group.dirty=true
    }
    if(!!record.offscreen!==offscreen) record.group.offscreen+=offscreen?1:-1
    record.offscreen=offscreen
    record.blocker=blocker
  }
  function setup() {
    const parent=new T.Group()
    parent.name='building-interior-batches'
    root.add(parent)
    variants=sources.map(({source,sites,plan})=>{
      if(plan&&!plan.groups.length) return null
      const groups=[]
      if(plan?.exterior.length) groups.push(makeGroup(source,sites,plan.exterior,true,parent,records))
      for(const parts of plan?.groups??[null]) groups.push(makeGroup(source,sites,parts,false,parent,records))
      return {source,groups}
    }).filter(Boolean)
  }
  function restore() {
    if(!selected) return
    selected=false
    for(const variant of variants??[]) for(const group of variant.groups) group.mesh.visible=false
    spatial.suppress(new Set())
    result={hidden:0,offscreen:0,triangles:0,eligible:records.length}
  }
  return {
    syncDoors(ids) {
      open=[...ids];revision++
      for(const index of indices.values()) index.syncDoors(open)
      // A door transition invalidates previous proofs before the next draw.
    },
    select(camera,enabled,shadowRefresh=false) {
      if(!enabled||!camera.isPerspectiveCamera||shadowRefresh) {restore();return}
      if(!variants) setup()
      selected=true
      camera.updateMatrixWorld(true)
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      const changed=!projection.equals(previous)||revision!==lastRevision
      if(changed) {
        previous.copy(projection);lastRevision=revision;viewRevision++;settled=false
        frustum.setFromProjectionMatrix(projection)
        eye.setFromMatrixPosition(camera.matrixWorld)
        for(const record of records) {
          const offscreen=!frustum.intersectsBox(record.bounds)
          const blocker=!offscreen&&record.blocker&&proof(record.site).stillBlocked(eye,record.bounds,record.blocker,frustum.planes[5])?record.blocker:false
          classify(record,offscreen,blocker)
        }
      }
      // Discover additional occluded groups incrementally; never speculate
      // about visibility while a search is pending. Frustum exclusion is
      // exact for the camera, and is kept separate from opaque proofs.
      let searches=0,visited=0
      while(!settled&&visited<records.length&&searches<96) {
        const record=records[cursor++%records.length]
        visited++
        if(record.blocker||record.offscreen||record.checked===viewRevision) continue
        searches++
        // Keep a cached negative answer only for exactly the same view.
        record.checked=viewRevision
        classify(record,false,proof(record.site).blocker(eye,record.bounds,null,frustum.planes[5]))
      }
      if(visited===records.length) settled=true
      const suppressed=new Set()
      let hidden=0,offscreen=0,triangles=0
      for(const {source,groups} of variants) {
        const saved=groups.reduce((sum,g)=>sum+g.hidden*g.triangles,0)
        const calls=groups.filter(g=>g.records.length>g.hidden).length
        const use=saved>0&&saved>=1024*Math.max(0,calls-1)
        if(use) {
          suppressed.add(source)
          triangles+=saved
          hidden+=groups.reduce((sum,g)=>sum+g.hidden-g.offscreen,0)
          offscreen+=groups.reduce((sum,g)=>sum+g.offscreen,0)
        }
        for(const group of groups) {
          group.mesh.visible=use&&group.records.length>group.hidden
          if(group.mesh.visible) compact(group)
        }
      }
      spatial.suppress(suppressed)
      result={hidden,offscreen,triangles,eligible:records.length}
    },
    stats:()=>result
  }
}
