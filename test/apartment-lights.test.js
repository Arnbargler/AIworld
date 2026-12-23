import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { siteInteractions,siteBlocked,localPoint,doorId } from '../client/buildings.js'
import { apartmentUnits,apartmentCircuit,apartmentResidenceId,apartmentUnitIndex,apartmentDoors,slab,rise } from '../client/assets/buildings/apartments.js'
import { aimedInteraction,nearbyInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { nightLighting } from '../client/night-lighting.js'

const site=(id,x=0,z=0,yaw=0)=>({type:'apartments1',id,x,y:7,z,turn:0,yaw})
const switches=site=>siteInteractions(site).filter(o=>o.model==='lightSwitch')
const at=(object,point=object.slots[0].approaches[0])=>{
  const [x,y,z]=point,[ax,ay,az]=object.slots[0].anchor
  const p={x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true}
  for(let i=0;i<10;i++)
    p.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-p.pitch)))
  return p
}

test('ten apartment switches match numbered residences and are reachable on their own floors',()=>{
  const b=site(2,100,-100,.61),world={apartments:[b]}
  const objects=switches(b)
  assert.deepEqual(objects.map(o=>o.unit),[101,102,201,202,301,302,401,402,501,502])
  assert.equal(new Set(objects.map(o=>o.id)).size,10)
  assert.equal(new Set(objects.map(o=>o.circuit)).size,10)
  const allOpen=new Set(apartmentDoors.map((_,i)=>doorId(b,i)))
  for(const [i,o] of objects.entries()) {
    const u=apartmentUnits[i],slot=o.slots[0]
    assert.equal(o.residenceId,apartmentResidenceId(b,u.index))
    assert.equal(o.circuit,apartmentCircuit(b,u.index))
    assert.ok(Math.abs(slot.anchor[1]-b.y-slab-u.level*rise-1.26)<1e-6)
    assert.ok(slot.approaches.some(point=>{
      const [x,y,z]=point,q=localPoint(b,x,z)
      return !siteBlocked(b,q.x,q.z,y-b.y,allOpen) &&
        aimedInteraction(world,at(o,point),allOpen)?.object.id===o.id
    }),o.id)
    const p=at(o)
    assert.equal(aimedInteraction(world,p)?.object.id,o.id)
    assert.equal(nearbyInteraction(world,{...p,y:p.y+rise},o.id,'toggle'),undefined)
  }
})

test('apartment circuits remain independent across units, floors, buildings and late joins',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,apartments1:2})
  const [a,b]=island.world.apartments
  assert.ok(a&&b)
  const objects=[...switches(a),...switches(b)]
  const homes=new Set(island.world.population.residences.map(h=>h.id))
  assert.ok(objects.every(o=>homes.has(o.residenceId)))
  const id=joinGround(island),p=island.members.get(id).p
  const action=(object,action)=>island.command(id,{revision:1,type:'action',target:object.id,slot:'toggle',action})
  Object.assign(p,at(objects[0]))
  action(objects[2],'turnOff')
  assert.deepEqual(island.snapshot().offLights,[])
  action(objects[0],'turnOff')
  assert.deepEqual(island.snapshot().offLights,[objects[0].circuit])
  Object.assign(p,at(objects[9]))
  action(objects[9],'turnOff')
  Object.assign(p,at(objects[10]))
  action(objects[10],'turnOff')
  joinGround(island)
  assert.deepEqual(new Set(island.snapshot().offLights),new Set([0,9,10].map(i=>objects[i].circuit)))
  Object.assign(p,at(objects[0]))
  action(objects[0],'turnOn')
  assert.deepEqual(new Set(island.snapshot().offLights),new Set([9,10].map(i=>objects[i].circuit)))
})

test('unit fixtures, static glazing and sliding panes switch independently across the shared glazing passes',()=>{
  const a=site(0),b=site(1,30)
  const scene=buildingScene({apartments:[a,b],bungalows:[],prisons:[]},{value:0})
  const shell=scene.root.getObjectByName('apartments1')
  const glass=scene.root.getObjectByName('windows')
  const patio=scene.root.getObjectByName('patio-glass')
  const closed=scene.root.getObjectByName('closed-curtains')
  assert.equal(closed.geometry,glass.geometry)
  assert.equal(closed.instanceMatrix,glass.instanceMatrix)
  assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith('home-')&&mesh.name!=='television screens').length,6)
  for(const mesh of [shell,glass]) {
    assert.deepEqual([...new Set(mesh.geometry.attributes.circuitUnit.array)].sort((a,b)=>a-b),[0,1,2,3,4,5,6,7,8,9,10])
    assert.deepEqual([...mesh.geometry.attributes.circuitMask.array],[1023,1023])
  }
  assert.equal(patio.material.transparent,true)
  const lighting=nightLighting(scene.fixtures,{value:0})
  lighting.apply(scene.root)
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader:'#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>'}
  shell.material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/attribute float circuitMask/)
  assert.match(shader.vertexShader,/attribute float circuitUnit/)
  assert.match(shader.vertexShader,/circuitUnit < 0.5 \? 1.0/)
  assert.match(shader.fragmentShader,/vCircuitPower/)
  const data=shader.uniforms.lightFixtures.value.image.data,original=data.slice()
  for(const s of [a,b]) {
    for(const u of apartmentUnits)
      assert.equal(scene.fixtures.filter(l=>l.circuit===apartmentCircuit(s,u.index)).length,3)
    assert.equal(scene.fixtures.filter(l=>l.site===s&&!l.circuit&&l.alwaysOn).length,9)
  }
  const off=new Set([apartmentCircuit(a,1),apartmentCircuit(a,6),apartmentCircuit(b,10),'apartments1/0'])
  scene.syncLights(off);lighting.syncLights(off)
  for(const mesh of [shell,glass])
    assert.deepEqual([...mesh.geometry.attributes.circuitMask.array],[1023-1-32,1023-512])
  const units=apartmentDoors.filter(d=>d.slide).map(d=>apartmentUnitIndex(d.level,d.x))
  assert.deepEqual([...patio.geometry.attributes.circuitPower.array],
    [a,b].flatMap(s=>units.map(u=>off.has(apartmentCircuit(s,u))?0:1)))
  scene.fixtures.forEach((lamp,i)=>{
    const rgb=data.slice(i*12+8,i*12+11)
    assert.deepEqual(rgb,off.has(lamp.circuit)?new Float32Array(3):original.slice(i*12+8,i*12+11))
    if(!lamp.circuit) assert.ok(data[i*12+3]<0)
  })
  scene.syncLights(new Set());lighting.syncLights(new Set())
  assert.deepEqual([...shell.geometry.attributes.circuitMask.array],[1023,1023])
  assert.ok(patio.geometry.attributes.circuitPower.array.every(v=>v===1))
  assert.deepEqual(data,original)
  lighting.dispose()
})
