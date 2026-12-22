import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { shadowNormals } from '../client/shadow-normals.js'
import { cachedSunPass,flightShadowRegion } from '../client/sun-shadow.js'
import { model } from '../client/assets/models.js'
import { part } from '../client/assets/shapes.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { mixedBuildingBatches,mixedBufferBudget } from '../client/assets/buildings/mixed-batching.js'
import { spatialBuildingBatches } from '../client/assets/buildings/spatial.js'
import { configureSunShadows,daylightRig } from '../client/night-lighting.js'
import { villageRoads } from '../client/assets/roads.js'
import { dirtPathMesh } from '../client/assets/dirt-paths.js'
import { terrainBuffers,grid } from '../client/ground.js'
import { terrainTiles } from '../client/detail.js'
import { terrainGeometryLod } from '../client/terrain-geometry-lod.js'
import { daySeconds } from '../client/day-cycle.js'

function camera(x=0,y=130,z=180) {
  const c=new T.PerspectiveCamera(72,1920/993,.08,1800)
  c.position.set(x,y,z);c.lookAt(0,0,0);c.updateMatrixWorld(true)
  return c
}
const site=(type,id,x,z)=>({type,id,x,y:7,z,turn:0,yaw:0})
function checkNormals(g) {
  const {position,normal}=g.attributes
  assert.equal(normal.count,position.count)
  assert.ok(normal.array instanceof Int8Array&&normal.normalized)
  const n=new T.Vector3()
  for(let i=0;i<normal.count;i++) {
    const l=n.fromBufferAttribute(normal,i).length()
    assert.ok(l>.98&&l<1.02,'finite, nonzero normal for shadowmap_vertex')
  }
}
test('flat-shaded shadow receivers have packed normals without changing positions, indices, face colors or visible flat shading',()=>{
  const g=model('test',0,[part('box',0xffddcc,2,3,5,0,0,0),part('gable',0xbbaa99,2,2,3,0,2,0)])
  checkNormals(g)
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),n=new T.Vector3(),normal=g.attributes.normal
  for(let i=0;i<g.attributes.position.count;i+=3) {
    a.fromBufferAttribute(g.attributes.position,i);b.fromBufferAttribute(g.attributes.position,i+1);c.fromBufferAttribute(g.attributes.position,i+2)
    n.crossVectors(b.sub(a),c.sub(a)).normalize()
    if(n.lengthSq()>.5)assert.ok(n.dot(new T.Vector3().fromBufferAttribute(normal,i))>.98)
  }
  const heights=new Float32Array(257*257).fill(7),{positions,indices}=terrainBuffers(heights)
  const groundGeometry=new T.BufferGeometry()
  groundGeometry.setAttribute('position',new T.BufferAttribute(positions,3))
  groundGeometry.setIndex(new T.BufferAttribute(indices,1))
  const geometryBefore=groundGeometry.attributes.position.array.slice()
  shadowNormals(groundGeometry)
  checkNormals(groundGeometry)
  assert.deepEqual(groundGeometry.attributes.position.array,geometryBefore)
  const land=new T.Mesh(groundGeometry,new T.MeshStandardMaterial({flatShading:true}))
  for(const m of terrainTiles(land,heights).children)assert.equal(m.geometry.attributes.normal,groundGeometry.attributes.normal)
  const lod=terrainGeometryLod(land,heights);lod.select(camera(),true,993)
  for(const m of lod.root.children)assert.equal(m.geometry.attributes.normal,groundGeometry.attributes.normal)
  const roads=villageRoads([{y:7,roads:[{x:0,z:0,length:20,angle:0}],paths:[]}])
  const dirt=dirtPathMesh([{points:[[-10,0],[10,0]]}],heights)
  for(const mesh of [roads,dirt]) {
    assert.ok(mesh.receiveShadow&&mesh.material.flatShading)
    checkNormals(mesh.geometry)
  }
})
test('full building shadow casters are isolated from the visible LOD and restored even if the depth pass fails',()=>{
  const world={seed:'sun-test',bungalows:[],apartments:[],prisons:[],
    houses:Array.from({length:20},(_,i)=>site('house',i,(i%5)*30-60,Math.floor(i/5)*30-60))}
  const homes=buildingScene(world,{value:1}),scene=new T.Scene(),sun=new T.DirectionalLight(),eye=camera()
  configureSunShadows(sun);scene.add(homes.root,sun,sun.target)
  const originals=homes.root.children.filter(m=>m.castShadow)
  for(const m of originals)checkNormals(m.geometry)
  homes.setSpatial(true);homes.selectSpatial(eye);homes.selectGeometry(eye,true,false,993,false)
  homes.selectComponents(eye,true,true)
  assert.ok(homes.geometryLodStats().skipped>0)
  const visible=()=>{const out=[];homes.root.traverseVisible(m=>{if(m.isMesh)out.push(m)});return out}
  const before=visible(),lodStats=homes.geometryLodStats(),pass=cachedSunPass(),initial=new T.WebGLRenderTarget(4,4)
  let target=initial,calls=0
  const renderer={
    getRenderTarget:()=>target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    setRenderTarget:t=>{target=t},
    render(s,c) {
      assert.equal(s,scene);assert.notEqual(c,eye);assert.equal(target.width,1)
      assert.deepEqual(visible(),originals)
      const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))
      c.updateMatrixWorld(true)
      frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse))
      for(const mesh of originals)assert.equal(frustum.intersectsObject(mesh),false,'offscreen color camera draws no architecture')
      calls++;sun.shadow.needsUpdate=false
    }
  }
  assert.equal(pass.refresh(renderer,scene,eye,sun,homes.withShadowCasters),true)
  assert.equal(pass.refresh(renderer,scene,eye,sun,homes.withShadowCasters),false)
  assert.equal(calls,1);assert.equal(target,initial)
  assert.deepEqual(visible(),before);assert.deepEqual(homes.geometryLodStats(),lodStats)
  assert.throws(()=>homes.withShadowCasters(()=>{throw Error('failed shadow pass')}),/failed shadow pass/)
  assert.deepEqual(visible(),before)
  sun.castShadow=false;sun.shadow.needsUpdate=true
  assert.equal(pass.refresh(renderer,scene,eye,sun,homes.withShadowCasters),false)
  assert.equal(pass.stats().refreshes,1)
  homes.disposeMixed();pass.dispose();initial.dispose()
})
test('aerial sun coverage broadens with altitude, follows the view and snaps the light-plane position to texels',()=>{
  const c=camera(),terrain=()=>10,p={x:0,y:130,z:0}
  const region=flightShadowRegion(c,p,terrain)
  assert.equal(region.width,520)
  assert.ok(region.anchor.z<0&&region.anchor.y===10)
  assert.equal(flightShadowRegion(c,{...p,y:30},terrain).width,130)
  assert.equal(flightShadowRegion(c,{...p,y:240},terrain).width,1040)
  assert.equal(flightShadowRegion(c,{...p,y:154},terrain,520).width,520,'hysteresis above 140m')
  c.position.set(0,130,0);c.lookAt(0,0,0);c.updateMatrixWorld(true)
  assert.ok(Math.abs(flightShadowRegion(c,p,terrain).anchor.z)<.1)
  const scene=new T.Scene(),sun=new T.DirectionalLight(),fill=new T.HemisphereLight()
  scene.background=new T.Color();scene.add(sun,sun.target)
  const water={material:{uniforms:{sunDirection:{value:new T.Vector3()},sunVisibility:{},daylight:{},skyTint:{value:new T.Color()},hazeColor:{value:new T.Color()}}}}
  configureSunShadows(sun)
  const update=daylightRig(scene,new T.FogExp2(),sun,fill,water,{value:0},{update(){}})
  update(daySeconds/2,p,true,region.anchor,region.width,2048)
  assert.equal(sun.shadow.camera.right-sun.shadow.camera.left,520)
  assert.ok(sun.target.position.distanceTo(new T.Vector3(region.anchor.x,region.anchor.y,region.anchor.z))<.2)
  const normal=sun.position.clone().sub(sun.target.position).normalize(),right=new T.Vector3(0,1,0).cross(normal).normalize()
  const texel=520/2048,offset=sun.target.position.dot(right)/texel
  assert.ok(Math.abs(offset-Math.round(offset))<1e-9)
  scene.updateMatrixWorld(true);sun.shadow.updateMatrices(sun)
  const f=sun.shadow.getFrustum()
  for(const dx of [-100,0,100])assert.ok(f.containsPoint(new T.Vector3(region.anchor.x+dx,10,region.anchor.z)))
  const old=sun.target.position.clone()
  sun.shadow.needsUpdate=false
  update(daySeconds/2,p,true,{...region.anchor,x:region.anchor.x+5},520,2048)
  assert.equal(sun.shadow.needsUpdate,false);assert.ok(sun.target.position.equals(old))
  update(daySeconds/2,p,true,region.anchor,130,1024)
  assert.equal(sun.shadow.camera.right-sun.shadow.camera.left,130);assert.ok(sun.shadow.needsUpdate)
})
test('mixed component batching transforms packed shadow normals with rotated and scaled instances, including dirty updates',()=>{
  const root=new T.Group(),material=new T.MeshStandardMaterial({flatShading:true,vertexColors:true})
  const sources=[1,2].map((size,i)=>{
    const m=new T.InstancedMesh(model('test',0,[part('box',0xffffff,size,1,2,0,0,0)]),material,1)
    m.userData.componentBatch='test';m.castShadow=m.receiveShadow=true
    m.setMatrixAt(0,new T.Matrix4().makeRotationY(.63+i*.22).scale(new T.Vector3(1,2,1)).setPosition(i*4,0,0))
    root.add(m);return m
  })
  const mixed=mixedBuildingBatches(root,spatialBuildingBatches(root)),eye=camera()
  const check=()=>{
    mixed.select(eye,true)
    const mesh=root.getObjectByName('mixed-building-batches').children[0]
    assert.ok(mesh.visible&&mixed.stats().saved===1&&mixed.stats().bytes<=mixedBufferBudget)
    const matrix=new T.Matrix4(),normalMatrix=new T.Matrix3(),a=new T.Vector3(),b=new T.Vector3()
    let offset=0
    for(const source of sources) {
      source.getMatrixAt(0,matrix);normalMatrix.getNormalMatrix(matrix)
      for(let i=0;i<source.geometry.attributes.normal.count;i++) {
        a.fromBufferAttribute(source.geometry.attributes.normal,i).applyNormalMatrix(normalMatrix)
        b.fromBufferAttribute(mesh.geometry.attributes.normal,offset++)
        assert.ok(a.distanceTo(b)<.012,'world-space packed normal preserved within quantization')
      }
    }
  }
  check()
  sources[1].setMatrixAt(0,new T.Matrix4().makeRotationY(1.97).setPosition(4,0,0));sources[1].instanceMatrix.needsUpdate=true
  check();assert.ok(mixed.stats().vertices>0);mixed.dispose()
})
