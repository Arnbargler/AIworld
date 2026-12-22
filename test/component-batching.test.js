import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as T from 'three'
import { buildingScene } from '../client/assets/buildings/render.js'
import { buildingComponentBatches } from '../client/assets/buildings/component-batching.js'
import { spatialBuildingBatches } from '../client/assets/buildings/spatial.js'
import { buildingCircuit,porchCircuit } from '../client/assets/buildings/light-switch.js'
import { apartmentCircuit } from '../client/assets/buildings/apartments.js'
import { curtainSiteId } from '../client/assets/buildings/curtains.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { doorId } from '../client/buildings.js'
import { nightLighting } from '../client/night-lighting.js'

function camera(x,y,z,tx=0,ty=0,tz=0) {
  const c=new T.PerspectiveCamera(72,1920/993,.08,1800)
  c.position.set(x,y,z);c.lookAt(tx,ty,tz);c.updateMatrixWorld(true)
  return c
}
const frustum=c=>new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))
const site=(type,id,x,z)=>({type,id,x,y:7,z,turn:id%4,yaw:id%4*Math.PI/2})
function city() {
  const world={seed:'batch-audit',bungalows:[],apartments:[],prisons:[]}
  let n=0
  for(const [type,{key}] of [['apartments1',{key:'apartments'}],['bungalow',{key:'bungalows'}],['prison',{key:'prisons'}],...Object.entries(lowRiseSites)]) {
    const num=type.startsWith('house')?15:type.startsWith('apartments')?5:2
    world[key]=Array.from({length:num},(_,id)=>{const j=n++;return site(type,id,(j%20)*25-250,Math.floor(j/20)*28-200)})
  }
  return world
}
function geometryKey(geometry) {
  const h=createHash('sha256')
  for(const [name,attr] of Object.entries(geometry.attributes).sort(([a],[b])=>a.localeCompare(b))) {
    if(attr.isInstancedBufferAttribute)continue
    h.update(name)
    h.update(Buffer.from(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength))
  }
  const index=geometry.index
  if(index)h.update(Buffer.from(index.array.buffer,index.array.byteOffset,index.array.byteLength))
  return h.digest('hex')
}
// Compare every component instance including nonvisible-by-frustum ones and
// zero-scale closed signs/fridge lights. Ignore only the transient pool IDs.
function records(root,componentOnly=false) {
  const all=[]
  root.traverseVisible(m=>{
    if(!m.isInstancedMesh)return
    if(componentOnly&&!m.userData.componentBatch&&!m.userData.componentPool)return
    const material=m.material.toJSON();delete material.uuid
    const key=JSON.stringify([m.name.replace('/component-batch',''),geometryKey(m.geometry),material,
      m.material.customProgramCacheKey(),m.castShadow,m.receiveShadow,m.renderOrder,m.layers.mask])
    const fields=Object.entries(m.geometry.attributes).filter(([,a])=>a.isInstancedBufferAttribute)
    for(let i=0;i<m.count;i++)all.push(key+JSON.stringify([
      [...m.instanceMatrix.array.subarray(i*16,i*16+16)],
      fields.map(([name,a])=>[name,...a.array.subarray(i*a.itemSize,(i+1)*a.itemSize)])
    ]))
  })
  return all.sort()
}

test('synthetic multi-design city pools identical components with exactly the same triangles, transforms, material and lights',()=>{
  const world=city(),scene=buildingScene(world,{value:1}),c=camera(0,350,330,0,0,-60)
  const before=scene.stats(frustum(c)),original=records(scene.root)
  const lights=scene.fixtures.slice(),occluders=scene.occluders.slice()
  scene.selectComponents(c,true)
  const after=scene.stats(frustum(c)),stats=scene.componentStats()
  assert.ok(stats.saved>=50,'expect substantial reduction in broad view: '+JSON.stringify(stats))
  assert.equal(after.triangles,before.triangles)
  assert.equal(after.total,before.total)
  assert.equal(before.visible-after.visible,stats.saved)
  assert.deepEqual(records(scene.root),original)
  assert.deepEqual(scene.fixtures,lights);assert.deepEqual(scene.occluders,occluders)
  const pools=scene.root.getObjectByName('building-component-batches')
  assert.ok(pools.children.some(m=>m.visible&&m.name==='refrigerator doors/component-batch'))
  for(const pooled of pools.children) {
    const source=scene.root.children.find(m=>m.geometry===pooled.geometry&&m.material===pooled.material)
    assert.ok(source,'reuse exact material and vertex buffers, including the lamp shader')
  }
  scene.selectComponents(c,false)
  assert.deepEqual(scene.stats(frustum(c)),before)
  assert.deepEqual(records(scene.root),original)
  scene.selectComponents(c,true)
  assert.equal(scene.root.getObjectByName(pools.name),pools,'reuse variant on re-enable')
  console.log('202 buildings: camera-only batches',before.visible,'→',after.visible,'triangles',before.triangles,'→',after.triangles,'component stats',stats)
})

test('open doors, fridge lights, business signs, apartment/porch circuits and curtain changes remain independent with pooling enabled',()=>{
  const world={seed:'component-light-state',bungalows:[],apartments:[site('apartments1',0,0,0)],prisons:[],
    houses:[site('house',0,12,0)],houses2:[site('house2',0,-12,0)],pubs:[site('pub',0,0,-30)],
    burgerWorlds:[site('burgerWorld',0,30,0)],apartments2:[site('apartments2',0,-30,0)]}
  const lamp={value:1},scene=buildingScene(world,lamp),lighting=nightLighting(scene.fixtures,lamp,scene.occluders)
  try {
    lighting.apply(scene.root)
    const c=camera(0,140,100),poolGroup=()=>scene.root.getObjectByName('building-component-batches')
    const initial=records(scene.root)
    scene.selectComponents(c,true)
    assert.ok(scene.componentStats().saved>0)
    assert.deepEqual(records(scene.root),initial)
    const fridges=scene.fixtures.filter(f=>f.fixtureSwitch).map(f=>f.fixtureSwitch)
    assert.ok(fridges.length>=2)
    const doors=[doorId(world.houses[0],0),doorId(world.pubs[0],0)]
    const signs=[doorId(world.pubs[0],0)]
    scene.sync(doors)
    scene.syncLiving([fridges[0]],signs);lighting.syncFridges([fridges[0]])
    const off=new Set([apartmentCircuit(world.apartments[0],1),buildingCircuit(world.houses[0]),porchCircuit(world.houses[0])])
    scene.syncLights(off);lighting.syncLights(off)
    scene.syncCurtains([[curtainSiteId(world.houses[0]),[0,0,0,0]]])
    scene.selectComponents(c,true)
    const changed=records(scene.root)
    assert.notDeepEqual(changed,initial)
    const fridge=poolGroup().children.find(m=>m.visible&&m.name==='refrigerator interior light/component-batch')
    assert.ok(fridge)
    const matrix=new T.Matrix4()
    const on=Array.from({length:fridge.count},(_,i)=>{fridge.getMatrixAt(i,matrix);return matrix.determinant()>0}).filter(Boolean).length
    assert.equal(on,1,'only the occupied/open fridge lamp is shown')
    scene.selectComponents(c,false)
    assert.deepEqual(records(scene.root),changed)
    scene.sync([]);scene.syncLiving([],[]);lighting.syncFridges([])
    scene.syncLights(new Set());lighting.syncLights(new Set())
    // Capture new state while disabled; switching back must not resurrect
    // old fridge/door/sign poses or stale light circuits.
    const cleared=records(scene.root)
    scene.selectComponents(c,true)
    assert.deepEqual(records(scene.root),cleared)
    fridge.getMatrixAt(0,matrix)
    assert.ok(Array.from({length:fridge.count},(_,i)=>{fridge.getMatrixAt(i,matrix);return matrix.determinant()}).every(d=>d===0))
    const versions=poolGroup().children.map(m=>m.instanceMatrix.version)
    scene.selectComponents(c,true)
    assert.deepEqual(poolGroup().children.map(m=>m.instanceMatrix.version),versions,'stationary unchanged frame does not re-upload')
  } finally {lighting.dispose()}
})

test('pooling respects exact geometry, material, transparency, circuits and frustum; no extra triangles at street level',()=>{
  const root=new T.Group(),geometry=new T.BoxGeometry(),material=new T.MeshStandardMaterial({color:0x876543})
  function add(x,g=geometry,m=material,key='door') {
    const mesh=new T.InstancedMesh(g,m,1)
    mesh.name=key;mesh.userData.componentBatch=key
    mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(x,0,0))
    root.add(mesh)
    return mesh
  }
  const a=add(-2),b=add(2),far=add(200),differentGeometry=add(0,new T.BoxGeometry(2,1,1))
  const differentMaterial=add(0,geometry,new T.MeshStandardMaterial({color:0x000000}))
  const transparent=add(0,geometry,new T.MeshStandardMaterial({color:0x876543,transparent:true}))
  const circuitGeometry=geometry.clone()
  circuitGeometry.setAttribute('circuitPower',new T.InstancedBufferAttribute(new Float32Array([0]),1))
  const circuit=add(0,circuitGeometry)
  const spatial=spatialBuildingBatches(root),batch=buildingComponentBatches(root,spatial)
  const c=camera(0,5,10)
  batch.select(c,true)
  assert.equal(batch.stats().eligible,3)
  assert.equal(batch.stats().saved,0,'far source would add triangles to this view')
  assert.ok(a.visible&&b.visible&&far.visible)
  c.position.set(100,250,0);c.lookAt(100,0,0);c.updateMatrixWorld(true)
  batch.select(c,true)
  assert.equal(batch.stats().saved,2)
  assert.ok(!a.visible&&!b.visible&&!far.visible)
  assert.ok(differentGeometry.visible&&differentMaterial.visible&&transparent.visible&&circuit.visible)
  // An independent suppression/restore must not bring the old component
  // sources back while their pool is active.
  spatial.suppress(new Set([differentGeometry]))
  assert.equal(differentGeometry.visible,false)
  spatial.suppress(new Set())
  assert.equal(differentGeometry.visible,true)
  assert.equal(a.visible,false)
  batch.select(c,false)
  assert.ok(a.visible&&b.visible&&far.visible)
})

test('component, spatial, geometry LOD and interior experiments compose and restore without duplicated geometry',()=>{
  const scene=buildingScene(city(),{value:1}),c=camera(0,350,330,0,0,-60)
  const before=scene.stats(frustum(c)),original=records(scene.root)
  scene.setSpatial(true);scene.selectSpatial(c)
  scene.selectGeometry(c,true,false,993,false)
  const lodOnly=scene.stats(frustum(c))
  scene.selectComponents(c,true)
  const both=scene.stats(frustum(c))
  const stats=scene.componentStats()
  assert.ok(stats.saved>0)
  assert.equal(both.triangles,lodOnly.triangles)
  assert.equal(lodOnly.visible-both.visible,stats.saved)
  // Sun refresh restores full building shells, but components still contain
  // every exact shadow-casting instance, not only camera-visible instances.
  scene.selectGeometry(c,true,false,993,true)
  scene.selectComponents(c,true)
  assert.ok(scene.componentStats().saved>0)
  const components=scene.root.getObjectByName('building-component-batches')
  assert.ok(components.children.some(m=>m.visible))
  scene.selectGeometry(c,false,true,993,false)
  scene.selectComponents(c,true)
  scene.selectGeometry(c,false,false,993,false)
  scene.setSpatial(false)
  scene.selectComponents(c,false)
  assert.deepEqual(scene.stats(frustum(c)),before)
  assert.deepEqual(records(scene.root),original)
})
