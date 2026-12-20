import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { buildingInteriorVisibility } from '../client/assets/buildings/interior-visibility.js'
import { interiorPlan,prepareInteriorPlans,shellParts } from '../client/assets/buildings/interior-plan.js'
import { spatialBuildingBatches } from '../client/assets/buildings/spatial.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { compilePlan } from '../client/assets/buildings/kit.js'
import { apartmentModel,apartmentCircuit } from '../client/assets/buildings/apartments.js'
import { model } from '../client/assets/models.js'
import { part } from '../client/assets/shapes.js'
import { occluder,doorOccluder } from '../client/light-occlusion.js'

const site=(id=0,x=0,z=0,yaw=0)=>({type:'apartments1',id,x,y:0,z,turn:0,yaw})
const V=(x,y,z)=>new T.Vector3(x,y,z)
function camera(x,y,z,tx=x,ty=y,tz=0) {
  const c=new T.PerspectiveCamera(72,1.6,.08,1000)
  c.position.set(x,y,z);c.lookAt(tx,ty,tz);c.updateMatrixWorld(true)
  return c
}
const frustum=c=>new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))
function fixture(sites,boxes) {
  const root=new T.Group()
  const geometry=model('target',0,[part('box','oak',.6,.6,.6,0,0,0)])
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial(),sites.length)
  const power=new T.InstancedBufferAttribute(new Float32Array(sites.length).fill(1),1)
  geometry.setAttribute('circuitPower',power)
  sites.forEach((s,i)=>mesh.setMatrixAt(i,new T.Matrix4().makeRotationY(s.yaw).setPosition(s.x,1.5+s.y,s.z-2)))
  root.add(mesh)
  const spatial=spatialBuildingBatches(root)
  const visibility=buildingInteriorVisibility(root,[{source:mesh,sites}],boxes,spatial)
  return {root,mesh,power,visibility,spatial,variant:()=>root.getObjectByName('building-interior-batches').children[0]}
}

test('window and passage visibility, closed doors, immediate reveal, near clipping and full shadow fallback',()=>{
  const s=site(),wallPlan={width:8,depth:8,height:3.2,colors:{siding:'ivory',base:'concrete',floor:'oak',plaster:'plaster',trim:'ivory',frame:'steel'},walls:[{axis:'x',at:0,start:-4,end:4,openings:[{kind:'window',center:-2,width:1.6},{kind:'door',center:0,width:1.6},{kind:'passage',center:2,width:1.6}]}]}
  const design=compilePlan(wallPlan)
  const boxes=design.parts.filter(p=>p.blocksLight).map(p=>occluder(p,s))
  boxes.push(doorOccluder({x:-.8,z:0,width:1.6,height:2.55},s,0,0,'door',0))
  const {mesh,visibility}=fixture([s],new Map([[s,boxes]]))
  const c=camera(0,1.5,4,0,1.5,-2)
  visibility.select(c,true)
  assert.equal(visibility.stats().hidden,1)
  assert.equal(mesh.visible,false)
  visibility.select(c,true,true)
  assert.equal(mesh.visible,true,'shadow refresh retains complete source')
  visibility.select(c,true)
  assert.equal(mesh.visible,false)
  visibility.syncDoors(['door']);visibility.select(c,true)
  assert.equal(mesh.visible,true,'opened doorway immediately reveals furniture')
  visibility.syncDoors([]);visibility.select(c,true)
  assert.equal(mesh.visible,false)
  c.position.set(0,1.5,.08);c.lookAt(0,1.5,-2)
  visibility.select(c,true)
  assert.equal(mesh.visible,true,'near-clipped door must not hide furniture')
  for(const x of [-2,2]) {
    const target=site(0,x),f=fixture([target],new Map([[target,boxes]]))
    f.visibility.select(camera(x,1.5,5,x,1.5,-2),true)
    assert.equal(f.mesh.visible,true,'glass window and open passage remain visible')
    assert.equal(f.visibility.stats().hidden,0)
  }
})

test('compacted instance buffers obey current transforms, circuit updates, frustum and floor visibility',()=>{
  const a=site(),b=site(1,5),slab=occluder({position:[0,3,0],scale:[8,.2,8]},a)
  const {mesh,visibility,variant,power}=fixture([a,b],new Map([[a,[slab]],[b,[]]]))
  const c=camera(0,9,0,2,1.5,-2)
  visibility.select(c,true)
  assert.equal(visibility.stats().hidden,1)
  assert.equal(variant().count,1)
  const transform=new T.Matrix4(),expected=new T.Matrix4()
  variant().getMatrixAt(0,transform);mesh.getMatrixAt(1,expected)
  assert.deepEqual(transform.elements,expected.elements)
  power.setX(1,0);power.needsUpdate=true
  visibility.select(c,true)
  assert.equal(variant().geometry.attributes.circuitPower.getX(0),0)
  c.position.set(0,1.5,3);c.lookAt(0,1.5,-2)
  visibility.select(c,true)
  assert.equal(visibility.stats().hidden,0,'same floor visible')
  visibility.select(c,false)
  assert.equal(mesh.visible,true)
  assert.equal(mesh.count,2)
  assert.equal(variant().visible,false)
})

test('worker plan partitions exact authored primitive ranges; apartment beds are culled but full geometry and original circuits return',()=>{
  const sites=Array.from({length:50},(_,id)=>site(id,(id%10)*30,Math.floor(id/10)*30,id%2*Math.PI/2))
  const world={bungalows:[],prisons:[],apartments:sites}
  const parts=shellParts(apartmentModel(),'apartments1'),plan=interiorPlan(parts,'apartments1')
  const groupIndices=[...plan.exterior,...plan.groups.flat()].sort((a,b)=>a-b)
  assert.deepEqual(groupIndices,parts.map((_,i)=>i))
  world.interiorPlans=JSON.parse(JSON.stringify(prepareInteriorPlans(world)))
  assert.deepEqual(world.interiorPlans.apartments1,plan)
  const scene=buildingScene(world),c=camera(0,1.7,14,0,1.7,0)
  const initial=scene.stats(frustum(c))
  for(let i=0;i<25;i++) scene.selectInterior(c,true)
  const optimized=scene.stats(frustum(c)),stats=scene.interiorStats()
  assert.ok(stats.offscreen>0&&stats.triangles>100000)
  assert.ok(optimized.triangles<initial.triangles)
  scene.syncLights(new Set([apartmentCircuit(sites[0],1)]))
  scene.selectInterior(c,true)
  const source=scene.root.children.find(m=>m.name==='apartments1')
  const variant=scene.root.getObjectByName('building-interior-batches')
  const shellGroups=variant.children.filter(m=>m.name.startsWith('apartments1/'))
  assert.ok(shellGroups.some(m=>m.visible))
  for(const m of shellGroups.filter(m=>m.visible)) {
    assert.equal(m.geometry.attributes.position,source.geometry.attributes.position)
    const matrix=new T.Matrix4()
    for(let i=0;i<m.count;i++) {
      m.getMatrixAt(i,matrix)
      const s=sites.find(s=>s.x===matrix.elements[12]&&s.z===matrix.elements[14])
      assert.equal(m.geometry.attributes.circuitMask.getX(i),source.geometry.attributes.circuitMask.getX(s.id))
    }
  }
  scene.setSpatial(true);scene.selectSpatial(c);scene.selectInterior(c,true)
  scene.selectInterior(c,false)
  scene.setSpatial(false)
  assert.deepEqual(scene.stats(frustum(c)),initial)
  assert.equal(source.geometry.attributes.circuitMask.getX(0),1022)
  console.log('50 apartments: building tris',initial.triangles,'→',optimized.triangles,'draws',initial.visible,'→',optimized.visible)
})
