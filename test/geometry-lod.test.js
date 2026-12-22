import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { buildingScene } from '../client/assets/buildings/render.js'
import { buildingPartLevels } from '../client/assets/buildings/geometry-lod.js'
import { apartmentCircuit,apartmentModel } from '../client/assets/buildings/apartments.js'
import { buildingCircuit,porchCircuit } from '../client/assets/buildings/light-switch.js'
import { shellParts,interiorPlan } from '../client/assets/buildings/interior-plan.js'
import { finish } from '../client/assets/buildings/finishes.js'
import { npcGeometryLod,npcLodTriangles } from '../client/npc-geometry-lod.js'
import { roamingCharacter } from '../client/npcs.js'
import { terrainLodIndices,terrainGeometryLod } from '../client/terrain-geometry-lod.js'
import { terrainBuffers } from '../client/ground.js'

function camera(x,y,z,tx=0,ty=0,tz=0) {
  const c=new T.PerspectiveCamera(72,1920/993,.08,1800)
  c.position.set(x,y,z);c.lookAt(tx,ty,tz);c.updateMatrixWorld(true)
  return c
}
const frustum=c=>new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))
const site=(type,id,x,z,yaw=0)=>({type,id,x,y:7,z,turn:0,yaw})
const triangles=geometry=>(geometry.index?.count??geometry.attributes.position.count)/3

test('geometry tiers retain every light emitter, lamp and structural blocker',()=>{
  const parts=shellParts(apartmentModel(),'apartments1'),plan=interiorPlan(parts,'apartments1')
  const [full,medium,far]=buildingPartLevels(parts,plan)
  assert.equal(full,null)
  assert.ok(far.length<medium.length&&medium.length<parts.length)
  for(const [i,p] of parts.entries()) if(p.blocksLight||p.lamp||finish(p.color).pattern==='lamp'||(p.face&&finish(p.face.finish).pattern==='lamp')) {
    assert.ok(medium.includes(i));assert.ok(far.includes(i))
  }
})

test('city helicopter building LOD lowers geometry and preserves lamp state, glass, occlusion, full-detail and spatial fallback',()=>{
  const houses=Array.from({length:300},(_,id)=>site('house',id,(id%20)*24-228,Math.floor(id/20)*24-168,id%4*Math.PI/2))
  const apartments=Array.from({length:50},(_,id)=>site('apartments1',id,(id%10)*48-216,Math.floor(id/10)*70-140,id%2*Math.PI/2))
  const scene=buildingScene({bungalows:[],apartments,prisons:[],houses},{value:1})
  const c=camera(-87.4,130,233.9,-25,0,-80)
  const original=scene.stats(frustum(c)),fixtures=scene.fixtures.slice(),occluders=scene.occluders.slice()
  const apartment=scene.root.children.find(m=>m.name==='apartments1')
  const windowMeshes=scene.root.children.filter(m=>['windows','closed-curtains','patio-glass'].includes(m.name))
  const windowState=windowMeshes.map(m=>[m,m.geometry,m.instanceMatrix])
  scene.selectGeometry(c,true,false,993,false)
  const optimized=scene.stats(frustum(c)),stats=scene.geometryLodStats()
  assert.equal(stats.near+stats.medium+stats.far,350)
  assert.ok(stats.far>0&&stats.skipped>0)
  assert.ok(optimized.triangles<original.triangles*.85)
  assert.deepEqual(scene.fixtures,fixtures);assert.deepEqual(scene.occluders,occluders)
  for(const [m,geometry,matrix] of windowState) {
    assert.equal(m.visible,true);assert.equal(m.geometry,geometry);assert.equal(m.instanceMatrix,matrix)
  }
  const off=new Set([apartmentCircuit(apartments[0],1),buildingCircuit(houses[0]),porchCircuit(houses[1])])
  scene.syncLights(off)
  scene.selectGeometry(c,true,false,993,false)
  const variants=scene.root.getObjectByName('building-geometry-lod')
  const matrix=new T.Matrix4()
  for(const mesh of variants.children.filter(m=>m.visible)) {
    const source=scene.root.children.find(m=>m.name===mesh.name.split('/geometry-lod-')[0])
    assert.equal(source.visible,false);assert.equal(mesh.material,source.material)
    assert.equal(mesh.geometry.attributes.position,source.geometry.attributes.position)
    for(let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,matrix)
      const originalIndex=Array.from({length:source.count},(_,j)=>j).find(j=>source.instanceMatrix.array[j*16+12]===matrix.elements[12]&&source.instanceMatrix.array[j*16+13]===matrix.elements[13]&&source.instanceMatrix.array[j*16+14]===matrix.elements[14])
      for(const name of ['circuitPower','circuitMask','porchPower'])if(mesh.geometry.attributes[name])
        assert.equal(mesh.geometry.attributes[name].getX(i),source.geometry.attributes[name].getX(originalIndex))
    }
  }
  // Preserve exact shadow casters during a directional shadow map update.
  scene.selectGeometry(c,true,false,993,true)
  assert.equal(variants.visible,false)
  assert.deepEqual(scene.stats(frustum(c)),original)
  scene.selectGeometry(c,true,true,993,false)
  assert.ok(scene.geometryLodStats().skipped>0)
  assert.equal(scene.interiorStats().hidden,0)
  c.position.set(apartments[0].x,apartments[0].y+1,apartments[0].z);c.updateMatrixWorld(true)
  scene.selectGeometry(c,true,false,993,false)
  const full=variants.children.find(m=>m.visible&&m.name==='apartments1/geometry-lod-0')
  assert.ok(full&&triangles(full.geometry)===triangles(apartment.geometry))
  scene.setSpatial(true);scene.selectSpatial(c);scene.selectGeometry(c,true,false,993,false)
  scene.selectGeometry(c,false,true,993,false)
  scene.selectGeometry(c,false,false,993,false);scene.setSpatial(false)
  assert.equal(apartment.visible,true);assert.equal(variants.visible,false)
  assert.equal(apartment.geometry.attributes.circuitMask.getX(0),1022)
  console.log('Helicopter building triangles:',original.triangles,'→',optimized.triangles,'calls:',original.visible,'→',optimized.visible)
})

test('shared distant NPC mesh uses only 84 triangles/person; close, selected and sleeping/seat locations remain valid',()=>{
  const lod=npcGeometryLod(10),c=camera(0,130,0)
  const p={x:0,y:0,z:0,yaw:0,forward:1,phase:.5}
  const site={id:'npc',model:'female11',species:'human',appearance:{top:0x445566}}
  lod.begin(c,993,true)
  assert.equal(lod.classify(p,site,0),1)
  assert.ok(lod.add(p,site))
  assert.ok(lod.add({...p,x:12,lying:{height:.5,yaw:0}},site))
  assert.ok(lod.add({...p,x:24,seated:{height:.55,yaw:0}},site))
  lod.end()
  assert.equal(lod.mesh.count*triangles(lod.mesh.geometry),3*npcLodTriangles)
  assert.equal(lod.root.children.length,1)
  assert.ok(lod.mesh.instanceColor)
  lod.begin(c,993,true,site.id)
  assert.equal(lod.classify(p,site,1),0)
  lod.begin(c,993,true,null,p)
  assert.equal(lod.classify(p,site,1),0)
  c.position.y=600;lod.begin(c,993,true)
  assert.equal(lod.classify(p,site,1),2)
  lod.begin(c,993,false);lod.end()
  assert.equal(lod.root.visible,false)
  assert.equal(lod.mesh.count,0)
})

test('roaming NPC skips full pose in lightweight tier and restores current rig and passenger on next frame',()=>{
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})}
  try {
    const site={id:'npc',model:'male1',species:'human',name:'Tester'},p={x:1,y:2,z:3,yaw:0,state:'Walking'}
    const actor=roamingCharacter(site),lod=npcGeometryLod(1),c=camera(0,130,0)
    lod.begin(c,993,true)
    assert.equal(actor.update(p,false,0,undefined,null,()=> 'drop',undefined,undefined,true,lod),'visible')
    assert.equal(actor.geometryTier,1);assert.equal(actor.poseUpdated,false)
    assert.equal(lod.mesh.count,7)
    c.position.set(0,2,10);lod.begin(c,993,true)
    actor.update({...p,x:5},false,.1,undefined,null,()=> 'all',undefined,undefined,true,lod)
    assert.equal(actor.geometryTier,0);assert.equal(actor.poseUpdated,true)
    assert.equal(actor.pickTarget().body.position.x,5)
    c.position.y=130;lod.begin(c,993,true)
    const seat=new T.Group()
    actor.update(p,false,.2,undefined,null,undefined,seat,undefined,true,lod)
    assert.equal(actor.geometryTier,0);assert.equal(seat.children.length,1);assert.equal(lod.mesh.count,0)
    actor.dispose()
  } finally {globalThis.document=old}
})

test('terrain LOD retains every perimeter edge, rejects rough/biome-changing tiles and restores exact near geometry',()=>{
  const size=17,heights=Array.from({length:size*size},(_,i)=>2+(i%size)*.01+Math.floor(i/size)*.02)
  const flat=terrainLodIndices(heights,undefined,0,0,8,8,8)
  assert.equal(flat.length/3,32)
  for(let j=0;j<=8;j++)for(let i=0;i<=8;i++)if(i===0||i===8||j===0||j===8)assert.ok(flat.includes(j*size+i))
  const rough=heights.slice();rough[4*size+4]+=1
  assert.equal(terrainLodIndices(rough,undefined,0,0,8,8,8).length,8*8*6)
  const colors=new Float32Array(size*size*3);colors[4*size*3+4*3]=1
  assert.equal(terrainLodIndices(heights,colors,0,0,8,8,8).length,8*8*6)
  const dense=new Array(129*129).fill(7)
  const {positions,indices}=terrainBuffers(dense),geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(positions,3));geometry.setIndex(new T.BufferAttribute(indices,1))
  const land=new T.Mesh(geometry,new T.MeshBasicMaterial()),lod=terrainGeometryLod(land,dense)
  const c=camera(0,130,0)
  lod.select(c,true,993)
  assert.ok(lod.stats().skipped>0)
  assert.equal(lod.stats().triangles+lod.stats().skipped,indices.length/3)
  c.position.set(0,8,0);lod.select(c,true,993)
  const local=lod.root.children.filter(m=>m.geometry.boundingBox.distanceToPoint(c.position)<45)
  assert.ok(local.length)
  for(const m of local)assert.ok(m.geometry.index.count>=16*16*6)
  lod.select(c,false,993);assert.equal(lod.root.visible,false)
  assert.equal(land.geometry,geometry)
  console.log('Flat terrain far block triangles:',8*8*2,'→',flat.length/3)
})
