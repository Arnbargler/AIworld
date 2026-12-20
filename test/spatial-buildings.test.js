import { smallHouseKeys } from '../client/assets/buildings/small-house-specs.js'
import { apartmentVariantTypes,variantBedCounts } from '../client/assets/buildings/apartment-specs.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { buildingScene } from '../client/assets/buildings/render.js'
import { batchTriangles } from '../client/assets/buildings/spatial.js'
import { apartmentDoors,apartmentCircuit } from '../client/assets/buildings/apartments.js'
import { buildingCircuit,porchCircuit } from '../client/assets/buildings/light-switch.js'
import { doorId } from '../client/buildings.js'
import { generate } from '../world.js'

function site(type,id,x,z,yaw=0) {return {type,id,x,y:7,z,turn:0,yaw}}
const empty=()=>({bungalows:[],apartments:[],prisons:[]})
function camera(x,y,z,tx,ty,tz) {
  const c=new T.PerspectiveCamera(72,16/9,.08,1800)
  c.position.set(x,y,z)
  c.lookAt(tx,ty,tz)
  c.updateMatrixWorld(true)
  return c
}
const frustum=c=>new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))

// Compare rendered instance values keyed by the shared material/geometry
// payload, not by transient chunk indices or Object3D IDs.
function records(scene) {
  const items=[]
  scene.root.traverseVisible(mesh=>{
    if(!mesh.isInstancedMesh) return
    const fields=Object.entries(mesh.geometry.attributes).filter(([,attr])=>attr.isInstancedBufferAttribute)
    for(let i=0;i<mesh.count;i++) items.push(JSON.stringify([
      mesh.name,mesh.material.uuid,mesh.geometry.attributes.position.uuid,mesh.castShadow,mesh.receiveShadow,
      [...mesh.instanceMatrix.array.subarray(i*16,i*16+16)],
      fields.map(([name,attr])=>[name,...attr.array.subarray(i*attr.itemSize,(i+1)*attr.itemSize)])
    ]))
  })
  return items.sort()
}

test('spatial variants reuse vertex buffers and materials; instance poses and circuits survive toggles',()=>{
  // Max apartment inventory (50 Urban + 50 Rural) ensures the sliding
  // doors AND individually powered patio panes exceed the split threshold.
  const apartments=Array.from({length:100},(_,i)=>site('apartments1',i,-245+i%10*25,-225+Math.floor(i/10)*25,i%4*Math.PI/2))
  const houses=Array.from({length:12},(_,i)=>site('house',i,20+i*21,70,i*.31))
  const scene=buildingScene({...empty(),apartments,houses},{value:0})
  const original=scene.root.children.slice(),before=records(scene)
  const boxes=scene.occluders,lamps=scene.fixtures
  assert.equal(scene.setSpatial(true),true)
  assert.deepEqual(records(scene),before)
  assert.equal(scene.occluders,boxes)
  assert.equal(scene.fixtures,lamps)
  const group=scene.root.getObjectByName('spatial-building-batches')
  const chunks=group.children
  assert.ok(chunks.some(mesh=>mesh.name==='apartments1'))
  assert.ok(chunks.some(mesh=>mesh.name==='patio-glass'))
  assert.ok(chunks.some(mesh=>mesh.name==='windows'))
  assert.ok(chunks.some(mesh=>mesh.name==='home-bed/domesticBed1/undefined'))
  for(const mesh of chunks) {
    const source=original.find(s=>s.name===mesh.name&&s.material===mesh.material)
    assert.ok(source)
    assert.equal(mesh.geometry.attributes.position,source.geometry.attributes.position)
    assert.equal(mesh.geometry.attributes.color,source.geometry.attributes.color)
    assert.ok(mesh.castShadow===source.castShadow&&mesh.receiveShadow===source.receiveShadow)
    for(const [key,attr] of Object.entries(mesh.geometry.attributes)) {
      if(attr.isInstancedBufferAttribute) {
        assert.notEqual(attr,source.geometry.attributes[key])
        assert.equal(attr.count,mesh.count)
      } else assert.equal(attr,source.geometry.attributes[key])
    }
  }
  const doors=chunks.filter(mesh=>mesh.name==='patio-door')
  for(const mesh of doors) mesh.computeBoundingSphere()
  const versions=doors.map(mesh=>mesh.instanceMatrix.version)
  const slider=apartmentDoors.findIndex(d=>d.slide)
  const ids=[doorId(apartments[0],slider),doorId(apartments.at(-1),0),doorId(houses[0],0)]
  assert.equal(scene.sync(ids),true)
  assert.ok(doors.some((mesh,i)=>mesh.instanceMatrix.version>versions[i]&&mesh.boundingSphere===null),'changed sliding leaf invalidates local bounds')
  assert.ok(doors.some((mesh,i)=>mesh.instanceMatrix.version===versions[i]&&mesh.boundingSphere!==null),'unaffected chunks retain buffers and bounds')
  const off=new Set([apartmentCircuit(apartments[0],1),apartmentCircuit(apartments[99],10),buildingCircuit(houses[0]),porchCircuit(houses[1])])
  scene.syncLights(off)
  const changed=records(scene)
  assert.notDeepEqual(changed,before)
  assert.equal(scene.setSpatial(false),true)
  assert.deepEqual(records(scene),changed)
  assert.equal(scene.sync([]),true)
  scene.syncLights(new Set())
  assert.deepEqual(records(scene),before)
  assert.equal(scene.setSpatial(true),true)
  assert.equal(scene.root.getObjectByName(group.name),group,'reuse chunks, not a new scene')
  assert.deepEqual(records(scene),before,'changes while disabled reach local buffers on re-enable')
  assert.equal(scene.setSpatial(true),false)
  assert.equal(scene.sync([]),false)
})

test('native frustum culling drops distant building batches and broad views retain the cheaper global draws',()=>{
  const world=generate('Meadow',{spacing:4,lakes:0,
    cities:1,citySize:8,density:100,smallHouses:300,smallApartments:50,restaurants:4,hospitals:1,
    policeStations:1,prisons:1,schools:1,population:0,island:435,coast:0})
  assert.equal(world.apartments.length+world.apartments2.length+apartmentVariantTypes.reduce((n,type)=>n+world[type].length,0),50)
  assert.equal(world.houses.length+world.houses2.length+world.houses3.length+world.houses4.length+smallHouseKeys.reduce((n,key)=>n+world[key].length,0),300)
  const scene=buildingScene(world,{value:0}),a=world.apartments2[0]
  // Test the compact tower looking down the outer block edge of the mixed city.
  const street=camera(a.x,a.y+2,a.z+1,a.x,a.y+2,a.z-99)
  const wide=new T.OrthographicCamera(-650,650,650,-650,1,1400)
  wide.position.set(0,900,0)
  wide.lookAt(0,0,0)
  wide.updateMatrixWorld(true)
  scene.root.updateMatrixWorld(true)
  const all=records(scene),initial=scene.stats(frustum(street)),wideInitial=scene.stats(frustum(wide))
  scene.setSpatial(true)
  scene.root.updateMatrixWorld(true)
  scene.selectSpatial(street,0)
  const local=scene.stats(frustum(street))
  assert.equal(local.total,initial.total,'no missing geometry')
  assert.ok(local.triangles<initial.triangles*.5,'street-level frustum submits less than half the building triangles')
  assert.deepEqual(records(scene),all,'same geometry available to every camera, including shadow cameras')
  // For a separate frustum representing the light camera, ensure every
  // instance whose transformed source sphere intersects has its mesh bound
  // intersect too. No view-dependent individual instance visibility.
  const light=frustum(camera(a.x+120,a.y+80,a.z+60,a.x,a.y,a.z))
  const transform=new T.Matrix4(),sphere=new T.Sphere()
  scene.root.traverseVisible(mesh=>{
    if(!mesh.isInstancedMesh) return
    if(!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere()
    for(let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,transform)
      sphere.copy(mesh.geometry.boundingSphere).applyMatrix4(transform).applyMatrix4(mesh.matrixWorld)
      if(light.intersectsSphere(sphere)) assert.ok(light.intersectsObject(mesh))
    }
  })
  scene.selectSpatial(wide,150)
  assert.deepEqual(scene.stats(frustum(wide)),wideInitial,'whole-island view falls back to global batches')
  assert.deepEqual(records(scene),all)
  scene.selectSpatial(street,300)
  assert.deepEqual(scene.stats(frustum(street)),local)
  scene.setSpatial(false)
  assert.deepEqual(scene.stats(frustum(street)),initial)
  console.log(`300 houses / 50 apartments, camera-only building triangles: ${initial.triangles} → ${local.triangles}, draws ${initial.visible} → ${local.visible}; wide view ${wideInitial.visible} draws unchanged`)
})

test('a cheap single-site design is not split or duplicated',()=>{
  const scene=buildingScene({...empty(),apartments:[site('apartments1',0,0,0)]})
  const all=records(scene)
  assert.equal(scene.setSpatial(true),false)
  assert.equal(scene.root.getObjectByName('spatial-building-batches').children.length,0)
  assert.deepEqual(records(scene),all)
  assert.ok(scene.root.children.filter(m=>m.isInstancedMesh).reduce((n,m)=>n+batchTriangles(m),0)>0)
})
