import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { staticMatrixCache } from '../client/static-matrices.js'
import { gpuBufferWrites } from '../client/gpu-buffer-writes.js'
import { npcGeometryLod } from '../client/npc-geometry-lod.js'
import { npcVisibility,npcEnvelope } from '../client/npc-visibility.js'
import { createNpcModel } from '../client/npcs.js'
import { occluder,doorOccluder } from '../client/light-occlusion.js'
import { remotePlayers } from '../client/shared.js'
import { distantGaitFilter } from '../client/npc-distant-interpolation.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { doorId } from '../client/buildings.js'
import { buildingCircuit,porchCircuit } from '../client/assets/buildings/light-switch.js'

function camera(x=0,y=1.5,z=5,tx=0,ty=1,tz=-6) {
  const c=new T.PerspectiveCamera(72,1.5,.08,1800)
  c.position.set(x,y,z);c.lookAt(tx,ty,tz);c.updateMatrixWorld(true)
  return c
}
const frustum=c=>new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))

test('static transform caching preserves world matrices, newly attached LOD variants, dynamic transforms and restoration',()=>{
  const scene=new T.Scene(),root=new T.Group(),child=new T.Group(),cache=staticMatrixCache()
  root.position.set(11,2,-6);root.rotation.y=.5;child.position.set(3,2,4)
  root.add(child);scene.add(root);cache.register(root)
  const dynamic=new T.Group();scene.add(dynamic)
  scene.updateMatrixWorld(true)
  const original=child.matrixWorld.clone(),local=child.matrix.clone()
  cache.setEnabled(true)
  assert.deepEqual(cache.stats(),{objects:2,roots:1})
  assert.equal(child.matrixAutoUpdate,false);assert.equal(child.matrixWorldAutoUpdate,false)
  dynamic.position.x=5;scene.updateMatrixWorld(true)
  assert.ok(original.equals(child.matrixWorld)&&local.equals(child.matrix))
  assert.equal(dynamic.matrixWorld.elements[12],5)
  const variant=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial())
  variant.position.set(1,4,7);child.add(variant)
  const expected=child.matrixWorld.clone().multiply(variant.matrix)
  assert.equal(variant.matrixAutoUpdate,false)
  assert.ok(variant.matrixWorld.equals(expected))
  assert.equal(cache.stats().objects,3)
  variant.removeFromParent();scene.add(variant)
  variant.position.x=20;scene.updateMatrixWorld(true)
  assert.equal(variant.matrixAutoUpdate,true);assert.equal(variant.matrixWorld.elements[12],20)
  cache.setEnabled(false)
  assert.equal(child.matrixWorldAutoUpdate,true)
  child.position.x+=2;scene.updateMatrixWorld(true)
  assert.ok(!original.equals(child.matrixWorld))
  cache.dispose()
  assert.deepEqual(cache.stats(),{objects:0,roots:0})
})

test('guarded hidden NPC bounds save queries on movement, revoke on camera/door changes and never hide a visible body or resized label',()=>{
  const site={x:0,y:0,z:0}
  const door=doorOccluder({x:-3,z:0,width:6,height:5},site,0,0,'wide-door',0)
  const wall=occluder({position:[0,2.5,0],scale:[12,5,.24]},site)
  const guarded=npcVisibility([door]),reference=npcVisibility([door]),c=camera()
  const envelope=npcEnvelope(createNpcModel('male1'))
  const label=new T.Sprite(),other=new T.Sprite()
  label.scale.set(1.4,.6,1);label.center.y=0
  other.scale.copy(label.scale);other.center.copy(label.center)
  const p={x:0,y:0,z:-6,lying:{height:.6,yaw:0}}
  let hits=0
  for(let i=0;i<10;i++) {
    p.x=i*.025;label.position.set(p.x,1.15,p.z);other.position.copy(label.position)
    guarded.begin(c,true);reference.begin(c,false)
    assert.deepEqual(guarded.classify(p,envelope,label),reference.classify(p,envelope,other))
    hits+=guarded.stats().guards
  }
  assert.ok(hits>0,'moving hidden bounds should reuse a proof')
  guarded.syncDoors(['wide-door']);reference.syncDoors(['wide-door'])
  guarded.begin(c,true);reference.begin(c,false)
  assert.deepEqual(guarded.classify(p,envelope,label),reference.classify(p,envelope,other))
  assert.equal(guarded.stats().guards,0)
  c.position.set(0,1.5,-4);c.lookAt(0,1,-6)
  guarded.begin(c,true);reference.begin(c,false)
  assert.equal(guarded.classify(p,envelope,label).body,'visible')
  assert.deepEqual(guarded.classify(p,envelope,label),reference.classify(p,envelope,other))
  const walls=npcVisibility([wall]),normal=npcVisibility([wall]),eye=camera()
  walls.begin(eye,true);normal.begin(eye)
  label.position.set(0,1.15,-6);other.position.copy(label.position)
  p.x=0
  walls.classify(p,envelope,label);normal.classify(p,envelope,other)
  label.scale.y=10;other.scale.y=10
  assert.deepEqual(walls.classify(p,envelope,label),normal.classify(p,envelope,other))
  assert.equal(walls.classify(p,envelope,label).label,'visible','resized tag invalidates old result')
  p.x=30;label.position.x=30;other.position.x=30
  assert.deepEqual(walls.classify(p,envelope,label),normal.classify(p,envelope,other))
})

test('distant resident gait samples at 15 Hz while root coordinates and angles exactly match full-rate interpolation',()=>{
  const full=remotePlayers(),reduced=remotePlayers(),counts={}
  const npc={id:'resident',x:0,y:0,z:-135,yaw:0,pitch:0,grounded:true,state:'Walking'}
  const c=camera(0,130,0),eligible=distantGaitFilter(c,{x:0,y:130,z:0},'selected')
  full.update([npc]);reduced.update([npc])
  let sampled=0,reused=0,lastPhase
  for(let i=0;i<120;i++) {
    if(i%4===0) {
      const next={...npc,x:i/60,yaw:i/300,pitch:i/1000}
      full.update([next]);reduced.update([next])
    }
    const alpha=(i%4+1)/4
    const a=full.sample(alpha,1/120)[0],b=reduced.sample(alpha,1/120,()=>true,counts,eligible)[0]
    for(const key of ['x','y','z','yaw','pitch'])assert.equal(b[key],a[key],key+' stays full rate')
    if(lastPhase!==undefined)assert.ok(Math.abs(Math.atan2(Math.sin(b.phase-lastPhase),Math.cos(b.phase-lastPhase)))<.3)
    lastPhase=b.phase
    sampled+=counts.distantSampled;reused+=counts.distantReused
  }
  assert.ok(sampled>=14&&sampled<=17)
  assert.ok(reused>100)
  const rest={...npc,x:2,lying:{height:.5,yaw:0},state:'Sleeping'}
  reduced.update([rest])
  assert.equal(reduced.sample(.5,1/120,()=>true,counts,eligible)[0].state,'Sleeping')
  assert.equal(counts.distantReused,0,'posture changes refresh immediately')
  for(const p of [{...npc,id:'selected'},{...npc,vehicleId:'gyro'},{...npc,point:{weight:1}},{...npc,y:130,z:0}])
    assert.equal(eligible(p,p,p),false)
  console.log('Distant gait on 120 visible frames:',sampled,'samples,',reused,'continuous phase previews')
})

test('Float32 dirty writes skip unchanged buffers, not changed transforms or colors; toggling off restores unconditional updates',()=>{
  const tracker=gpuBufferWrites(),attr=new T.InstancedBufferAttribute(new Float32Array(6),3)
  tracker.setEnabled(true)
  let writer=tracker.writer(attr);writer.write(0,[.1,.2,.3]);assert.equal(writer.flush(),true)
  const version=attr.version
  writer=tracker.writer(attr);writer.write(0,[.1,.2,.3]);assert.equal(writer.flush(),false)
  assert.equal(attr.version,version)
  assert.equal(tracker.stats().avoidedBytes,attr.array.byteLength)
  writer=tracker.writer(attr);writer.write(1,[0,0,1]);assert.equal(writer.flush(),true)
  tracker.setEnabled(false);writer=tracker.writer(attr);writer.write(1,[0,0,1]);assert.equal(writer.flush(),true)
  assert.equal(attr.version,version+2)
})

test('shared NPC batch skips unchanged matrix/color versions, preserves exact arrays and invalidates bounds when membership changes',()=>{
  const tracker=gpuBufferWrites(),lod=npcGeometryLod(3,tracker),full=npcGeometryLod(3)
  const c=camera(0,130,0),site={id:'test',model:'male1',species:'human',appearance:{top:0x445566}}
  const p={x:1,y:0,z:-3,yaw:.25,phase:0,forward:0}
  tracker.setEnabled(true)
  function frame(batch,pose,count=1) {
    batch.begin(c,993,true)
    for(let i=0;i<count;i++)batch.add({...pose,x:pose.x+i},site)
    batch.end()
  }
  frame(lod,p);frame(full,p)
  lod.mesh.computeBoundingSphere()
  const sphere=lod.mesh.boundingSphere,matrixVersion=lod.mesh.instanceMatrix.version,colorVersion=lod.mesh.instanceColor.version
  frame(lod,p);frame(full,p)
  assert.equal(lod.mesh.instanceMatrix.version,matrixVersion)
  assert.equal(lod.mesh.instanceColor.version,colorVersion)
  assert.equal(lod.mesh.boundingSphere,sphere)
  assert.deepEqual(lod.mesh.instanceMatrix.array,full.mesh.instanceMatrix.array)
  assert.deepEqual(lod.mesh.instanceColor.array,full.mesh.instanceColor.array)
  frame(lod,{...p,x:2});frame(full,{...p,x:2})
  assert.equal(lod.mesh.instanceMatrix.version,matrixVersion+1)
  assert.equal(lod.mesh.instanceColor.version,colorVersion)
  assert.equal(lod.mesh.boundingSphere,null)
  assert.deepEqual(lod.mesh.instanceMatrix.array,full.mesh.instanceMatrix.array)
  frame(lod,p,2);frame(full,p,2);lod.mesh.computeBoundingSphere()
  frame(lod,p,1);frame(full,p,1)
  assert.equal(lod.mesh.count,7);assert.equal(lod.mesh.boundingSphere,null)
  assert.deepEqual(lod.mesh.instanceMatrix.array,full.mesh.instanceMatrix.array)
  console.log('Dirty NPC-buffer requests:',tracker.stats())
})

test('static matrices and dirty door buffers compose with building LOD, component pools and unchanged lighting',()=>{
  const world={seed:'efficiency',bungalows:[],apartments:[],prisons:[],
    houses:[{type:'house',id:0,x:0,y:7,z:0,turn:0}],houses2:[{type:'house2',id:0,x:22,y:7,z:0,turn:0}],pubs:[{type:'pub',id:0,x:-22,y:7,z:0,turn:0}]}
  const tracker=gpuBufferWrites(),scene=buildingScene(world,{value:1},tracker),baseline=buildingScene(world,{value:1})
  const group=new T.Scene(),cache=staticMatrixCache(),c=camera(0,130,100,0,7,0)
  group.add(scene.root);cache.register(scene.root);cache.setEnabled(true)
  const lights=scene.fixtures.slice(),blockers=scene.occluders.slice()
  const original=scene.root.children.filter(m=>m.name==='front-door')
  const versions=original.map(m=>m.instanceMatrix.version)
  tracker.setEnabled(true)
  const open=[doorId(world.houses[0],0)]
  scene.sync(open);baseline.sync(open)
  assert.ok(tracker.stats().skipped>0&&tracker.stats().marked>0)
  assert.ok(original.some((m,i)=>m.instanceMatrix.version===versions[i]))
  const off=new Set([buildingCircuit(world.houses[0]),porchCircuit(world.houses[0])])
  scene.syncLights(off);baseline.syncLights(off)
  const compare=()=>assert.deepEqual(scene.root.children.filter(m=>m.isInstancedMesh).map(m=>[m.name,[...m.instanceMatrix.array],Object.entries(m.geometry.attributes).filter(([,a])=>a.isInstancedBufferAttribute).map(([k,a])=>[k,[...a.array]])]),baseline.root.children.filter(m=>m.isInstancedMesh).map(m=>[m.name,[...m.instanceMatrix.array],Object.entries(m.geometry.attributes).filter(([,a])=>a.isInstancedBufferAttribute).map(([k,a])=>[k,[...a.array]])]))
  compare()
  scene.selectGeometry(c,true,false,993,false)
  scene.selectComponents(c,true)
  const optimized=scene.stats(frustum(c))
  assert.ok(cache.stats().objects>scene.root.children.length)
  assert.deepEqual(scene.fixtures,lights);assert.deepEqual(scene.occluders,blockers)
  group.updateMatrixWorld(true)
  cache.setEnabled(false)
  group.updateMatrixWorld(true)
  assert.deepEqual(scene.stats(frustum(c)),optimized)
  scene.selectGeometry(c,false,false,993,false)
  scene.selectComponents(c,false)
  compare()
  cache.dispose()
})
