import * as T from 'three'
import { finish } from './finishes.js'
import { focalPixels,distanceTier } from '../../geometry-lod.js'

// Preserve every emitter, emissive face, light-blocking wall/slab, and
// exterior opening. Windows, curtains, doors and powered living fixtures
// are separate authoritative batches and are never replaced by LOD.
function emissive(p) {return p.lamp||finish(p.color).pattern==='lamp'||(p.face&&finish(p.face.finish).pattern==='lamp')}
export function buildingPartLevels(parts,plan) {
  const interior=new Set(plan.groups.flat())
  const medium=[],far=[]
  for(const [i,p] of parts.entries()) {
    const lit=emissive(p)
    const structural=p.blocksLight
    const inside=interior.has(i)
    const dims=[...p.scale].sort((a,b)=>a-b)
    const tiny=dims[2]<=.45||(dims[0]<=.12&&dims[1]<=.16&&dims[2]<=2)
    if(lit||structural||!inside)medium.push(i)
    if(lit||structural||(!inside&&!tiny))far.push(i)
  }
  return [null,medium,far]
}
const triangles=g=>(g.index?.count??g.attributes.position.count)/3
function geometryFor(source,parts,authored,far=false) {
  if(parts&&parts.length===0)return null
  const geometry=new T.BufferGeometry()
  for(const [name,attr] of Object.entries(source.attributes))
    if(!attr.isInstancedBufferAttribute)geometry.setAttribute(name,attr)
  if(parts) {
    const vertices=[]
    for(const i of parts) {
      let [start,count]=source.userData.partRanges[i]
      // At far screen sizes thin, nonstructural opaque box trim uses
      // just its two broad faces. Preserve their exact position/color;
      // the subpixel edge faces need not be submitted. Never flatten
      // lamps, glass, structural blockers or anything with a face finish.
      const p=authored?.[i]
      if(far&&p?.shape==='box'&&count===36&&!p.blocksLight&&!p.face&&!emissive(p)&&finish(p.color).pattern!=='glass') {
        const ordered=p.scale.map((size,axis)=>({size,axis})).sort((a,b)=>a.size-b.size)
        if(ordered[0].size<=.16&&ordered[0].size<=ordered[1].size*.7) {
          start+=ordered[0].axis*12;count=12
        }
      }
      for(let v=start;v<start+count;v++)vertices.push(v)
    }
    geometry.setIndex(vertices)
  } else geometry.setIndex(source.index)
  // Conservative full-model bounds also make switching tiers stable.
  if(!source.boundingSphere)source.computeBoundingSphere()
  geometry.boundingSphere=source.boundingSphere
  return geometry
}
function variant(source,geometry,parent,tier) {
  if(!geometry)return null
  const mesh=new T.InstancedMesh(geometry,source.material,source.count)
  mesh.name=source.name+'/geometry-lod-'+tier
  mesh.receiveShadow=source.receiveShadow
  mesh.castShadow=source.castShadow
  mesh.renderOrder=source.renderOrder
  mesh.layers.mask=source.layers.mask
  const copies=[[source.instanceMatrix,mesh.instanceMatrix]]
  function copy(attr) {
    const dest=new T.InstancedBufferAttribute(new attr.array.constructor(source.count*attr.itemSize),attr.itemSize,attr.normalized,attr.meshPerAttribute)
    copies.push([attr,dest]);return dest
  }
  for(const [name,attr] of Object.entries(source.geometry.attributes))
    if(attr.isInstancedBufferAttribute)geometry.setAttribute(name,copy(attr))
  if(source.instanceColor)mesh.instanceColor=copy(source.instanceColor)
  mesh.visible=false;parent.add(mesh)
  return {mesh,copies,versions:[],indices:[],triangles:triangles(geometry)}
}
function compact(v,indices) {
  const changed=indices.length!==v.indices.length||indices.some((id,i)=>id!==v.indices[i])
  if(!changed&&v.copies.every(([s],i)=>s.version===v.versions[i]))return
  for(const [i,[from,to]] of v.copies.entries()) {
    if(!changed&&from.version===v.versions[i])continue
    const n=from.itemSize
    for(let j=0;j<indices.length;j++)to.array.set(from.array.subarray(indices[j]*n,(indices[j]+1)*n),j*n)
    to.needsUpdate=true
    if(i===0){v.mesh.boundingSphere=null;v.mesh.boundingBox=null}
  }
  v.mesh.count=indices.length
  v.indices=indices
  v.versions=v.copies.map(([s])=>s.version)
}
export function buildingGeometryLod(root,sources,spatial) {
  let batches,parent,active=false,lastEye=new T.Vector3(Infinity,0,0),lastFocal=0
  let result={near:0,medium:0,far:0,skipped:0}
  function setup() {
    parent=new T.Group();parent.name='building-geometry-lod';root.add(parent)
    batches=sources.map(({source,parts,plan})=>{
      const bed=!parts
      const levels=bed?[null,[],[]]:buildingPartLevels(parts,plan)
      const geos=levels.map((level,i)=>geometryFor(source.geometry,level,parts,i===2))
      const matrix=new T.Matrix4(),bounds=[]
      for(let i=0;i<source.count;i++) {
        source.getMatrixAt(i,matrix)
        bounds.push(source.geometry.boundingSphere.clone().applyMatrix4(matrix))
      }
      return {source,bed,geos,bounds,tiers:[],groups:[[],[],[]],variants:[],base:triangles(source.geometry)}
    })
  }
  function restore() {
    if(!active)return
    active=false;parent.visible=false
    spatial.suppress(new Set())
    result={near:0,medium:0,far:0,skipped:0}
  }
  return {
    select(camera,enabled,height,shadowRefresh=false) {
      if(!enabled||!camera.isPerspectiveCamera||shadowRefresh){restore();return}
      if(!batches)setup()
      const focal=focalPixels(camera,height),eye=camera.position
      const moved=!active||!eye.equals(lastEye)||focal!==lastFocal
      active=true;parent.visible=true
      if(moved){lastEye.copy(eye);lastFocal=focal}
      const suppressed=new Set()
      let near=0,medium=0,far=0,skipped=0
      for(const batch of batches) {
        const {source,bed,geos,bounds,tiers,variants,base}=batch
        if(moved) {
          batch.groups=[[],[],[]]
          for(const [i,b] of bounds.entries()) {
            const distance=Math.max(0,eye.distanceTo(b.center)-b.radius)
            const tier=distanceTier(distance,focal,tiers[i],15,7,25)
            tiers[i]=tier;batch.groups[tier].push(i)
          }
        }
        const groups=batch.groups
        const saved=groups.reduce((sum,ids,i)=>sum+ids.length*(base-(geos[i]?triangles(geos[i]):0)),0)
        const calls=groups.filter((ids,i)=>ids.length&&geos[i]).length
        const use=saved>0&&saved>=1024*Math.max(0,calls-1)
        if(!bed) {
          near+=use?groups[0].length:source.count
          if(use){medium+=groups[1].length;far+=groups[2].length}
        }
        if(use){suppressed.add(source);skipped+=saved}
        for(let i=0;i<3;i++) {
          if(use&&groups[i].length&&geos[i]) {
            variants[i]??=variant(source,geos[i],parent,i)
            compact(variants[i],groups[i]);variants[i].mesh.visible=true
          } else if(variants[i])variants[i].mesh.visible=false
        }
      }
      spatial.suppress(suppressed)
      result={near,medium,far,skipped}
    },
    stats:()=>result,visitGeometries(visit) {
      for(const batch of batches??[])for(const geometry of batch.geos)if(geometry)visit(geometry)
    }
  }
}
