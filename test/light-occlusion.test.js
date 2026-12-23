import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compilePlan,assembleModules } from '../client/assets/buildings/kit.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { blocksSegment,occluder,occlusionLists,doorOccluder } from '../client/light-occlusion.js'
import { lightGrid,lightCellWidth,nightLighting,streetLightPoints,streetLightNear,streetLightFar,outdoorGroundNear,outdoorGroundFar,outdoorGroundMin,streetPointDiameterGain,emitters,placeEmitters } from '../client/night-lighting.js'

import streetlight from '../client/assets/structures/streetlight.js'
import { model } from '../client/assets/models.js'

const V=(x,y,z)=>new T.Vector3(x,y,z)
const site=(type,id=0,x=0,y=0,z=0,yaw=0)=>({type,id,x,y,z,yaw,turn:0})
const empty=()=>({apartments:[],prisons:[],bungalows:[]})
const blocked=(boxes,p,l)=>boxes.some(b=>blocksSegment(b,p,l))

test('wall panels occlude floors and corners, with real window and passage holes after module rotation',()=>{
  const plan={width:8,depth:8,height:3.2,colors:{siding:'ivory',base:'concrete',floor:'oak',plaster:'plaster',trim:'ivory',frame:'steel'},
    walls:[{axis:'x',at:0,start:-4,end:4,openings:[{kind:'window',center:-2,width:1.6},{kind:'passage',center:2,width:1.6}]}]}
  const compiled=compilePlan(plan)
  const assembly=assembleModules([{name:'shell',x:2,z:-1,turn:1}],{shell:compiled})
  const building=site('house',0,87,5,-31,.63)
  const boxes=assembly.parts.filter(p=>p.blocksLight).map(p=>occluder(p,building,building.yaw))
  const transform=p=>p.applyAxisAngle(V(0,1,0),Math.PI/2).add(V(2,0,-1))
    .applyAxisAngle(V(0,1,0),building.yaw).add(V(building.x,building.y,building.z))
  const across=(x,y)=>blocked(boxes,transform(V(x,y,-1)),transform(V(x,y,1)))
  assert.equal(across(0,.07),true,'solid wall meets floor')
  assert.equal(across(0,3.19),true,'solid wall meets ceiling')
  assert.equal(across(-2,1.5),false,'window opening remains transparent')
  assert.equal(across(-2,.3),true,'wall below window')
  assert.equal(across(2,1.5),false,'open passage')
  assert.equal(across(2,2.9),true,'solid header')
  assert.equal(blocked(boxes,transform(V(0,.1,-1)),transform(V(0,2.7,-1))),false)
})

test('apartment lights cannot cross walls or slabs, but still reach their own room',()=>{
  const b=site('apartments1',0,20,7,30,.77),scene=buildingScene({...empty(),apartments:[b]})
  const p=(x,y,z)=>V(x,y,z).applyAxisAngle(V(0,1,0),b.yaw).add(V(b.x,b.y,b.z))
  for(let floor=0;floor<5;floor++) {
    const left=scene.fixtures.find(l=>l.circuitUnit===floor*2+1)
    const right=scene.fixtures.find(l=>l.circuitUnit===floor*2+2)
    const lobby=scene.fixtures.find(l=>!l.circuit&&l.kind==='room'&&Math.abs(l.position.y-b.y-(floor*3.5+3.2))<.1)
    const leftFloor=p(-6.85,.09+floor*3.5,1.8),rightFloor=p(6.85,.09+floor*3.5,1.8)
    assert.ok(!blocked(scene.occluders,leftFloor,left.position))
    assert.ok(!blocked(scene.occluders,rightFloor,right.position))
    assert.ok(blocked(scene.occluders,leftFloor,lobby.position))
    assert.ok(blocked(scene.occluders,rightFloor,lobby.position))
    assert.ok(blocked(scene.occluders,p(-.9,.09+floor*3.5,2),left.position))
    if(floor<4) {
      const above=scene.fixtures.find(l=>l.circuitUnit===floor*2+3)
      assert.ok(blocked(scene.occluders,leftFloor,above.position))
    }
  }
})

test('all registered building designs contribute structural blockers without blocking their own room lamps',()=>{
  const world=empty()
  let x=-350
  for(const [type,{key}] of Object.entries(lowRiseSites)) world[key]=[site(type,0,x+=40,0,0,.37)]
  world.bungalows=[site('bungalow',0,100,0,40,.7)]
  world.apartments=[site('apartments1',0,150,0,40,.4)]
  world.prisons=[site('prison',0,200,0,40,.2)]
  const scene=buildingScene(world)
  for(const b of Object.values(world).flat()) {
    if(lowRiseDesigns[b.type]?.plan.outdoor) {
      assert.ok(!scene.fixtures.some(l=>l.site===b&&l.kind==='room'))
      continue
    }
    assert.ok(scene.occluders.some(o=>o.origin.distanceTo(V(b.x,b.y,b.z))<15),b.type)
    const lamps=scene.fixtures.filter(l=>l.site===b&&l.kind==='room')
    assert.ok(lamps.length,b.type)
    assert.ok(lamps.some(l=>!blocked(scene.occluders,l.position.clone().add(V(0,-.5,0)),l.position)),b.type)
  }
  assert.ok(Object.values(lowRiseDesigns).every(d=>d.plan.outdoor||d.model.parts.some(p=>p.blocksLight)))
})

test('light candidate lists conservatively retain occluders and skip distant architecture',()=>{
  const scene=buildingScene({...empty(),apartments:[site('apartments1'),site('apartments1',1,100,4,50,.3)]})
  const fixtures=scene.fixtures.slice(0,39),grid=lightGrid(fixtures)
  const {entries,links}=occlusionLists(fixtures,grid,scene.occluders,lightCellWidth)
  let offset=0,checked=0
  const entryByCell=new Map()
  grid.cells.forEach((list,c)=>{entryByCell.set(c,offset);offset+=list.length})
  for(const [i,lamp] of fixtures.entries()) {
    for(let dx=-4;dx<=4;dx+=1.3) for(let dz=-4;dz<=4;dz+=1.1) {
      const point=lamp.position.clone().add(V(dx,-2.6,dz))
      const delta=point.clone().sub(lamp.position),length=delta.length()
      if(length>=lamp.range||delta.normalize().dot(lamp.direction)<=Math.cos(lamp.angle)) continue
      const {x,y,z}=point.clone().divideScalar(lightCellWidth).floor().sub(grid.origin)
      const c=(y*grid.size.z+z)*grid.size.x+x
      const entry=(entryByCell.get(c)+grid.cells[c].indexOf(i))*4
      assert.equal(entries[entry],i)
      const candidates=links.slice(entries[entry+1],entries[entry+1]+entries[entry+2]).map(id=>scene.occluders[id])
      assert.ok(candidates.every(b=>b.origin.x<50))
      assert.equal(blocked(candidates,point,lamp.position),blocked(scene.occluders,point,lamp.position))
      checked++
    }
  }
  assert.ok(checked>300)
})

test('closed doors occlude, open doors move their blocker, and only door texture changes',()=>{
  const d={x:-.8,z:0,width:1.6,height:2.55},b=site('house')
  const box=doorOccluder(d,b,0,0,'door-0',0)
  const point=V(0,1,-1),lamp={position:V(0,2,1),direction:V(0,-1,-1).normalize(),range:5.4,angle:1.25,power:48,color:0xffffff}
  assert.ok(blocksSegment(box,point,lamp.position))
  assert.ok(!blocksSegment(box.opened,point,lamp.position))
  const lighting=nightLighting([lamp],{value:1},[box])
  const mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial())
  lighting.apply(mesh)
  const shader={uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <common>\n#include <opaque_fragment>'}
  mesh.material.onBeforeCompile(shader)
  assert.match(shader.fragmentShader,/shadowBlocked\(point \+ normal/)
  const quality=shader.uniforms.worldLampQuality
  assert.equal(quality.value,2)
  lighting.setQuality(1);assert.equal(quality.value,1)
  lighting.setQuality(0);assert.equal(quality.value,0)
  assert.match(shader.fragmentShader,/worldLampQuality == 0\) return vec3\(0.0\)/)
  assert.match(shader.fragmentShader,/worldLampQuality == 2 && entry.z > 0/)
  lighting.setQuality(2);assert.equal(quality.value,2)
  const texture=shader.uniforms.lightBlockers.value,closed=texture.image.data.slice(),version=texture.version
  lighting.syncDoors(['door-0'])
  assert.notDeepEqual(texture.image.data,closed)
  assert.ok(texture.version>version)
  const openedVersion=texture.version
  lighting.syncDoors(['door-0'])
  assert.equal(texture.version,openedVersion)
  lighting.syncDoors([])
  assert.deepEqual(texture.image.data,closed)
  lighting.dispose()
})

test('street projection fades to zero, outdoor ground light dims, and indoor lamp kinds remain unchanged',()=>{
  const kinds=['street','room','porch','flood','sign','signal','fridge',undefined]
  const expectedTags=[1,0,2,2,2,2,0,0]
  const fixtures=kinds.map((kind,i)=>({kind,position:V(i*50,4,0),direction:V(0,-1,0),range:6,power:40,color:0xffedce,angle:1}))
  const level={value:1},lighting=nightLighting(fixtures,level)
  const material=new T.MeshStandardMaterial(),mesh=new T.Mesh(new T.BoxGeometry(),material)
  lighting.apply(mesh)
  const shader={uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <common>\n#include <opaque_fragment>'}
  material.onBeforeCompile(shader)
  const entries=shader.uniforms.lightLists.value.image.data,grid=lightGrid(fixtures)
  let offset=0
  grid.cells.forEach(list=>{for(const id of list){
    assert.equal(entries[offset],id);assert.equal(entries[offset+3],expectedTags[id]);offset+=4
  }})
  assert.equal(streetLightNear,35);assert.equal(streetLightFar,80)
  assert.match(shader.fragmentShader,/if \(entry.w == 1\)/)
  assert.match(shader.fragmentShader,/positionRange.xyz - cameraPosition/)
  assert.match(shader.fragmentShader,/viewDistanceSquared >= 6400.0\) continue;/)
  assert.match(shader.fragmentShader,/1.0 - smoothstep\(35.0, 80.0, sqrt\(viewDistanceSquared\)\)/)
  assert.ok(shader.fragmentShader.indexOf('viewDistanceSquared >=')<shader.fragmentShader.indexOf('shadowBlocked(point + normal'))
  assert.match(shader.fragmentShader,/light.rgb \* enabled \* surfaceStrength/)
  assert.equal(outdoorGroundNear,25);assert.equal(outdoorGroundFar,100);assert.equal(outdoorGroundMin,.1)
  assert.match(shader.fragmentShader,/float groundFacing = smoothstep\(0.25, 0.80, normal.y\)/)
  assert.match(shader.fragmentShader,/else if \(entry.w == 2 && groundFacing > 0.0\)/)
  assert.match(shader.fragmentShader,/groundFade = smoothstep\(25.0, 100.0, viewDistance\)/)
  assert.match(shader.fragmentShader,/surfaceStrength = mix\(1.0, 0.10, groundFacing \* groundFade\)/)
  lighting.dispose()
  const points=streetLightPoints(fixtures,level)
  assert.ok(points.isPoints);assert.equal(points.geometry.attributes.position.count,1)
  assert.equal(points.material.depthTest,true);assert.equal(points.material.depthWrite,false)
  assert.equal(points.material.sizeAttenuation,false)
  assert.equal(points.material.size,6)
  assert.equal(points.material.color.getHex(),0xffe4a0)
  assert.equal(points.material.fog,false)
  assert.equal(points.material.toneMapped,false)
  assert.equal(points.castShadow,false)
  const pointShader={uniforms:{},vertexShader:T.ShaderLib.points.vertexShader,fragmentShader:T.ShaderLib.points.fragmentShader}
  points.material.onBeforeCompile(pointShader)
  assert.equal(pointShader.uniforms.streetLampLevel,level)
  assert.match(pointShader.vertexShader,/smoothstep\(10.0, 25.0, length\(mvPosition.xyz\)\)/)
  assert.ok(Math.abs(streetPointDiameterGain**2-2)<1e-12)
  assert.match(pointShader.vertexShader,/gl_PointSize = size \* mix\(1.0, 1.41421356,\s*smoothstep\(25.0, 60.0, length\(mvPosition.xyz\)\)\)/)
  assert.equal((pointShader.vertexShader.match(/gl_PointSize =/g)??[]).length,1,'actual Three.js shader has exactly one point-size assignment')
  assert.match(pointShader.fragmentShader,/vec3\(1.0, 0.97, 0.82\)/)
  assert.match(pointShader.fragmentShader,/streetLampLevel \* vStreetPointFade/)
  assert.equal(streetLightPoints(fixtures.slice(1),level),null)
  assert.equal(streetLightPoints(fixtures,{value:0}).visible,false)
  points.geometry.dispose();points.material.dispose()
})

test('distant lamp points clear the real streetlight housing at any yaw or prop scale',()=>{
  const geom=model('streetlight',0)
  geom.computeBoundingBox()
  const lamps=emitters(streetlight.parts)
  for(const size of [.75,1,1.25])for(const angle of [0,.7,Math.PI]) {
    const site={x:9,y:15,z:-23,size,angle}
    const fixtures=placeEmitters(lamps,site,angle,0,size)
    const points=streetLightPoints(fixtures,{value:1})
    const pos=points.geometry.attributes.position
    // The previous +.28 m position was actually inside the steel cap.
    const top=site.y+geom.boundingBox.max.y*size
    assert.ok(pos.getY(0)>top+.05*size)
    assert.ok(pos.getY(0)<top+.3*size)
    assert.ok(Math.abs(pos.getX(0)-fixtures[0].position.x)<1e-5)
    assert.ok(Math.abs(pos.getZ(0)-fixtures[0].position.z)<1e-5)
    points.geometry.dispose();points.material.dispose()
  }
  geom.dispose()
})
