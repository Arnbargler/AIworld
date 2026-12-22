import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { WebGLRenderList } from 'three/src/renderers/webgl/WebGLRenderLists.js'
import { staticMatrixCache } from '../client/static-matrices.js'
import { opaqueSortCache } from '../client/opaque-sort-cache.js'
import { remotePlayers } from '../client/shared.js'
import { roamingCharacter } from '../client/npcs.js'
import { npcGeometryLod } from '../client/npc-geometry-lod.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { mixedBufferBudget } from '../client/assets/buildings/mixed-batching.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { buildingCircuit,porchCircuit } from '../client/assets/buildings/light-switch.js'
import { apartmentCircuit } from '../client/assets/buildings/apartments.js'
import { curtainSiteId } from '../client/assets/buildings/curtains.js'
import { nightLighting } from '../client/night-lighting.js'
import { doorId } from '../client/buildings.js'

function camera(x=0,y=350,z=330,tx=0,ty=0,tz=-60) {
  const c=new T.PerspectiveCamera(72,1920/993,.08,1800)
  c.position.set(x,y,z);c.lookAt(tx,ty,tz);c.updateMatrixWorld(true)
  return c
}
const frustum=c=>new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))

test('static traversal skips immutable descendants but not dynamic nodes, handles lazy and reparented variants, restores original traversal',()=>{
  const scene=new T.Scene(),root=new T.Group(),child=new T.Group(),dynamic=new T.Group()
  root.position.set(4,1,2);child.position.x=2;root.add(child);scene.add(root,dynamic)
  const cache=staticMatrixCache(),native=child.updateMatrixWorld
  let visits=0
  child.updateMatrixWorld=function(force){visits++;return native.call(this,force)}
  cache.register(root)
  cache.begin(true,false);scene.updateMatrixWorld(true)
  const expected=child.matrixWorld.clone()
  assert.equal(visits,1)
  cache.begin(false,true);scene.updateMatrixWorld(true)
  assert.equal(visits,1)
  assert.deepEqual(cache.traversalStats(),{roots:1,nodes:1})
  assert.ok(expected.equals(child.matrixWorld))
  dynamic.position.set(3,4,5);scene.updateMatrixWorld(true)
  assert.equal(dynamic.matrixWorld.elements[12],3)
  const lazy=new T.Group();lazy.position.z=5;child.add(lazy)
  scene.updateMatrixWorld(true)
  assert.equal(lazy.matrixWorld.elements[14],7)
  assert.equal(cache.traversalStats().nodes,4)
  dynamic.add(lazy);scene.updateMatrixWorld(true)
  assert.ok(lazy.matrixAutoUpdate)
  assert.equal(lazy.matrixWorld.elements[14],10)
  cache.begin(true,false);scene.updateMatrixWorld(true)
  assert.equal(visits,2)
  cache.begin(false,true);scene.position.x=10;scene.updateMatrixWorld(true)
  assert.equal(child.matrixWorld.elements[12],16,'changed ancestor falls back to ordinary updates')
  cache.dispose()
  assert.equal(child.matrixAutoUpdate,true)
})

test('opaque sorting reuses only an exactly valid stable native permutation; membership, depth, material and custom sorts are safe',()=>{
  const cache=opaqueSortCache(),native=WebGLRenderList(),optimized=WebGLRenderList(),renderer={renderLists:{get:()=>optimized}}
  const a=new T.MeshStandardMaterial(),b=new T.MeshStandardMaterial(),glass=new T.MeshStandardMaterial({transparent:true})
  const transmission=new T.MeshPhysicalMaterial({transmission:1})
  const geometry=new T.BoxGeometry()
  const objects=Array.from({length:12},(_,i)=>new T.Mesh(geometry,i%4===0?glass:i%5===0?transmission:i%2?a:b))
  const read=list=>[list.opaque,list.transparent,list.transmissive].map(entries=>entries.map(i=>[i.id,i.material.id,i.groupOrder,i.renderOrder,i.z,i.group]))
  function draw(order,depth,custom,enabled=true) {
    cache.begin(renderer,{},enabled)
    for(const l of [native,optimized]) {
      l.init()
      order.forEach(i=>l.push(objects[i],geometry,objects[i].material,i%3,depth(i),null))
      // Identical comparator keys still need original stable tie order.
      l.push(objects[1],geometry,objects[1].material,1,depth(1),{start:0})
      l.sort(custom,null);l.finish()
    }
    assert.deepEqual(read(optimized),read(native))
  }
  const order=objects.map((_,i)=>i).reverse()
  draw(order,i=>i)
  assert.equal(cache.stats().sorts,1)
  draw(order,i=>i+.01)
  assert.equal(cache.stats().hits,1)
  draw(order,i=>-i)
  draw(order.slice(1),i=>i)
  draw(order,i=>0)
  draw(order.slice().reverse(),i=>0)
  objects[2].material=a;objects[2].renderOrder=-5
  draw(order,i=>i)
  draw(order,i=>i,(a,b)=>b.id-a.id)
  assert.equal(cache.stats().hits,0)
  draw(order,i=>i,undefined,false)
  cache.dispose()
})

const bed={target:'home',slot:1,yaw:0,height:.6}
const standing={id:'sleeper',x:0,y:0,z:0,yaw:0,pitch:0,grounded:true,state:'Walking'}
test('settled lying track skips interpolation but flushes gait damping before wake, relocation and off toggle',()=>{
  const baseline=remotePlayers(),cached=remotePlayers(),counts={}
  const update=p=>{baseline.update([p]);cached.update([p])}
  const dt=1/120
  let skipped=0
  function frame(check=true,enabled=true) {
    const a=baseline.sample(1,dt)[0],b=cached.sample(1,dt,undefined,counts,undefined,enabled)[0]
    for(const key of ['x','y','z','yaw','pitch','phase'])assert.equal(a[key],b[key],key)
    if(check)for(const key of ['forward','side','air'])assert.ok(Math.abs(a[key]-b[key])<1e-10,key+': '+a[key]+' vs '+b[key])
    assert.equal(a.state,b.state)
    skipped+=counts.sleepReused
    return b
  }
  update(standing);frame()
  update({...standing,z:-1});frame()
  const sleep={...standing,z:-1,lying:bed,state:'Sleeping'}
  update(sleep);frame(false);update(sleep)
  for(let i=0;i<120;i++)frame(false)
  assert.ok(skipped>=119)
  update({...sleep,state:'Hospital patient'});assert.equal(frame(false).state,'Hospital patient')
  frame(true,false)
  update(sleep);frame(false);update(sleep);frame(false)
  update({...standing,z:-2});frame()
  update({...sleep,y:8});frame(false)
  assert.equal(counts.sleepReused,0)
  console.log('Sleeping track reuses:',skipped)
})

test('sleeping full rigs retain exact joint transforms and refresh at visibility, pose, or option transitions',()=>{
  const actor=roamingCharacter({id:'s',name:'Sleeper',model:'male1',species:'human'})
  const p={...standing,lying:bed},drop=()=> 'drop'
  const draw=(value,cache=true,visibility)=>actor.update(value,false,0,visibility,null,drop,undefined,standing,true,undefined,cache)
  assert.equal(draw(p),'visible')
  const rig=actor.root.children.find(o=>o.isGroup)
  rig.updateMatrixWorld(true)
  const matrices=()=>{const out=[];rig.traverse(o=>out.push(o.matrixWorld.toArray()));return out}
  const original=matrices()
  for(let i=0;i<12;i++) {
    draw(p);assert.ok(actor.sleepPoseReused);assert.equal(actor.poseUpdated,false)
    rig.updateMatrixWorld(true);assert.deepEqual(matrices(),original)
  }
  draw({...p,lying:{...bed,height:.7}});assert.ok(actor.poseUpdated)
  draw(p);draw(p,false);assert.ok(actor.poseUpdated&&!actor.sleepPoseReused)
  draw(p);draw(p,true,{classify:()=>({body:'occluded',label:'occluded'})})
  draw(p);assert.ok(actor.poseUpdated)
  draw(standing);assert.ok(actor.poseUpdated)
  actor.dispose()
})

test('sleeping simple-body cache writes exactly the original Float32 instance payload and handles changed membership, beds and wake',()=>{
  const full=npcGeometryLod(3),cache=npcGeometryLod(3),view=camera(),a={model:'male1',species:'human',id:'a'},b={...a,id:'b'}
  const rest={...standing,lying:bed}
  function frame(poses,sites,on=true) {
    for(const [batch,enabled] of [[full,false],[cache,on]]) {
      batch.begin(view,900,true,undefined,undefined,enabled)
      for(let i=0;i<poses.length;i++)assert.ok(batch.add(poses[i],sites[i]))
      batch.end()
    }
    assert.deepEqual(cache.mesh.instanceMatrix.array,full.mesh.instanceMatrix.array)
    assert.deepEqual(cache.mesh.instanceColor.array,full.mesh.instanceColor.array)
  }
  frame([rest,{...rest,x:3}],[a,b])
  frame([rest,{...rest,x:3}],[a,b]);assert.equal(cache.sleepReused(),2)
  frame([{...rest,x:3}],[b]);assert.equal(cache.sleepReused(),1)
  frame([{...rest,x:3,lying:{...bed,yaw:1}}],[b]);assert.equal(cache.sleepReused(),0)
  frame([standing],[a]);assert.equal(cache.sleepReused(),0)
  frame([rest],[a],false);assert.equal(cache.sleepReused(),0)
})

const site=(type,id,x,z)=>({type,id,x,y:7,z,turn:id%4,yaw:id%4*Math.PI/2})
function city() {
  const world={seed:'mixed-batch-audit',bungalows:[],apartments:[],prisons:[]}
  let n=0
  for(const [type,{key}] of [['apartments1',{key:'apartments'}],['bungalow',{key:'bungalows'}],['prison',{key:'prisons'}],...Object.entries(lowRiseSites)]) {
    const num=type.startsWith('house')?15:type.startsWith('apartments')?5:2
    world[key]=Array.from({length:num},(_,id)=>{const j=n++;return site(type,id,(j%20)*25-250,Math.floor(j/20)*28-200)})
  }
  return world
}
// A complete per-triangle comparison for the components, using their exact
// Float32 world positions and unchanged source attribute values.
function triangles(root) {
  const all=[],matrix=new T.Matrix4(),point=new T.Vector3()
  root.traverseVisible(m=>{
    if(!m.userData.componentBatch&&!m.userData.componentPool&&!m.userData.mixedBuildingBatch)return
    const g=m.geometry,attrs=Object.keys(g.attributes).filter(k=>k!=='normal').sort(),mat=m.material.toJSON();delete mat.uuid
    const key=JSON.stringify([m.material.customProgramCacheKey(),mat,m.castShadow,m.receiveShadow,m.renderOrder,m.layers.mask])
    for(let i=0;i<(m.isInstancedMesh?m.count:1);i++) {
      if(m.isInstancedMesh)m.getMatrixAt(i,matrix)
      for(let j=0;j<g.attributes.position.count;j+=3) {
        let record=key
        for(let v=j;v<j+3;v++)for(const name of attrs) {
          const attr=g.attributes[name]
          point.fromBufferAttribute(attr,v)
          if(m.isInstancedMesh&&name==='position')point.applyMatrix4(matrix)
          record+='|'+point.toArray().map(Math.fround).join(',')
        }
        all.push(record)
      }
    }
  })
  return all.sort()
}
test('mixed opaque components save additional building draws with full and LOD representations, bounded memory and exact total triangles',()=>{
  const homes=buildingScene(city(),{value:1}),c=camera(),f=frustum(c)
  const before=homes.stats(f)
  homes.selectComponents(c,true)
  const phase1=homes.stats(f)
  homes.selectComponents(c,true,true)
  const both=homes.stats(f),stats=homes.mixedStats()
  assert.ok(both.visible<phase1.visible,JSON.stringify(stats))
  assert.equal(both.triangles,before.triangles)
  assert.equal(both.total,before.total)
  assert.ok(stats.bytes<=mixedBufferBudget)
  homes.selectComponents(c,true,true)
  assert.equal(homes.mixedStats().vertices,0)
  homes.selectComponents(c,false,true)
  assert.equal(homes.stats(f).triangles,before.triangles)
  homes.selectComponents(c,false,false)
  assert.deepEqual(homes.stats(f),before)
  assert.equal(homes.root.getObjectByName('mixed-building-batches'),undefined)
  homes.setSpatial(true);homes.selectSpatial(c)
  homes.selectGeometry(c,true,false,993,false)
  homes.selectComponents(c,true)
  const withLod=homes.stats(f)
  homes.selectComponents(c,true,true)
  assert.equal(homes.stats(f).triangles,withLod.triangles)
  homes.selectComponents(c,true,false)
  assert.deepEqual(homes.stats(f),withLod)
  console.log('Mixed building draws:',before.visible,'→',phase1.visible,'→',both.visible,'triangles',both.triangles,'extra bytes',stats.bytes)
})

test('mixed geometry retains complete Float32 component triangles, original lamp materials, independent fixtures and door/circuit updates',()=>{
  const world={seed:'mixed-lights',bungalows:[site('bungalow',0,-20,0)],apartments:[site('apartments1',0,0,0)],prisons:[],
    houses:[site('house',0,12,0)],houses2:[site('house2',0,-12,0)],pubs:[site('pub',0,0,-30)],
    burgerWorlds:[site('burgerWorld',0,30,0)],apartments2:[site('apartments2',0,-30,0)]}
  const lamp={value:1},homes=buildingScene(world,lamp),light=nightLighting(homes.fixtures,lamp,homes.occluders)
  try {
    light.apply(homes.root)
    const root=new T.Scene();root.add(homes.root)
    const staticCache=staticMatrixCache();staticCache.register(homes.root);staticCache.begin(true,true)
    const c=camera(),originals=homes.root.children.filter(m=>m.userData.componentBatch)
    const baseline=triangles(homes.root)
    const fixtures=homes.fixtures.slice(),boxes=homes.occluders.slice()
    homes.selectComponents(c,false,true)
    assert.ok(homes.mixedStats().saved>0)
    assert.deepEqual(triangles(homes.root),baseline)
    for(const mesh of homes.root.getObjectByName('mixed-building-batches').children)
      assert.ok(originals.some(m=>m.material===mesh.material),'reuse world-lamp shader materials, not copies')
    const fridges=homes.fixtures.filter(f=>f.fixtureSwitch).map(f=>f.fixtureSwitch)
    const doors=[doorId(world.houses[0],0),doorId(world.pubs[0],0)]
    homes.sync(doors);light.syncDoors(doors)
    homes.syncLiving(fridges.slice(0,1),[doorId(world.pubs[0],0)]);light.syncFridges(fridges.slice(0,1))
    const circuits=new Set([apartmentCircuit(world.apartments[0],1),buildingCircuit(world.houses[0]),porchCircuit(world.houses[0])])
    homes.syncLights(circuits);light.syncLights(circuits)
    homes.syncCurtains([[curtainSiteId(world.houses[0]),[0,0,0,0]]])
    homes.selectComponents(c,false,true)
    const changed=triangles(homes.root)
    assert.ok(homes.mixedStats().vertices>0)
    assert.notDeepEqual(changed,baseline)
    assert.deepEqual(homes.fixtures,fixtures);assert.deepEqual(homes.occluders,boxes)
    homes.selectComponents(c,false,false)
    assert.deepEqual(triangles(homes.root),changed)
    staticCache.dispose()
  } finally {homes.disposeMixed();light.dispose()}
})
