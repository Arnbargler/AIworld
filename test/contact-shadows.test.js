import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { roamingCharacter,spawnCharacters,homeCharacters,npcContactShadowRadius } from '../client/npcs.js'
import { configureSunShadows,daylightRig } from '../client/night-lighting.js'
import { daySeconds } from '../client/day-cycle.js'

const start={x:0,y:0,z:0,yaw:0,pitch:0,forward:2,phase:0}
const observer=(x,y=0,z=0)=>({x,y,z})
const records=(model='male1',species='human')=>({id:'npc',npcId:'npc',name:'Resident',model,species})
function mockDocument(t) {
  const previous=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})}
  t.after(()=>{globalThis.document=previous})
}
const stats=()=>({tagsVisible:0,tagTextures:0,contactShadows:0})

test('NPC contact shadows use 15 m three-dimensional player distance, even while the visible rig pose is reused',t=>{
  mockDocument(t)
  assert.equal(npcContactShadowRadius,15)
  for(const batched of [true,false]) {
    const actor=roamingCharacter(records(),batched)
    const camera=observer(100,1)
    function update(p,time,player,seat) {
      actor.update(p,false,time,undefined,camera,undefined,seat,player)
      return actor.contactShadowVisible
    }
    assert.equal(update(start,0,observer(15)),true)
    assert.equal(update(start,.00001,observer(15.01)),false)
    assert.equal(actor.poseUpdated,false,'distance check independent of animation frequency')
    assert.equal(update(start,.00002,observer(0,15.01)),false,'aircraft altitude matters')
    assert.equal(update(start,.00003,observer(0)),true,'restore shadow on the held pose immediately')
    assert.equal(actor.poseUpdated,false)
    actor.update(start,false,.000031,undefined,camera,undefined,undefined,observer(0),false)
    assert.equal(actor.contactShadowVisible,false,'local quality switch suppresses shadow')
    actor.update(start,false,.000032,undefined,camera,undefined,undefined,observer(0),true)
    assert.equal(actor.contactShadowVisible,true,'restore without a new pose')
    const seated={...start,seated:{height:.5,yaw:0}}
    assert.equal(update(seated,.00004,observer(0)),false)
    assert.equal(update(seated,.00005,observer(100)),false)
    assert.equal(update(seated,.00006,observer(0)),false,'seated body must not gain a contact shadow')
    assert.equal(update({...start,lying:{height:.8,yaw:0}},.00007,observer(0)),false)
    assert.equal(update(start,.00008,observer(0),new T.Group()),false,'passenger')
    assert.equal(update(start,.00009,observer(0)),true,'exit aircraft')
    actor.update(start,true,.1,undefined,camera,undefined,undefined,observer(0))
    assert.equal(actor.contactShadowVisible,false)
    actor.dispose()
  }
  for(const [model,species] of [['dog1','dog'],['cat1','cat']]) {
    const actor=roamingCharacter(records(model,species))
    actor.update(start,false,0,undefined,null,undefined,undefined,observer(16))
    assert.equal(actor.contactShadowVisible,false)
    actor.update(start,false,.01,undefined,null,undefined,undefined,observer(12))
    assert.equal(actor.contactShadowVisible,true)
    actor.dispose()
  }
})

test('static and dormant shadows keep original posture and track local player distance without rebaking',t=>{
  mockDocument(t)
  const standing={...start,...records()},sleeping={...standing,npcId:'sleeper',lying:{height:.6,yaw:0}}
  const spawned=spawnCharacters([standing],()=>0)
  const homes=homeCharacters([sleeping],()=>0)
  const check=(group,p,expected,overhead=false)=>{
    const count=stats()
    group.updateTags(()=> 'show',overhead,count,p)
    assert.equal(count.contactShadows,expected)
    if(!overhead)assert.equal([...group.pickTargets()][0].shadow.visible,!!expected)
  }
  check(spawned,observer(15),1)
  check(spawned,observer(16),0)
  check(spawned,observer(14),1)
  check(spawned,observer(0),0,true)
  const count=stats()
  spawned.updateTags(()=> 'drop',false,count,observer(0),false)
  assert.equal(count.contactShadows,0);assert.equal(count.tagsVisible,0);assert.equal(count.tagTextures,0)
  check(spawned,observer(0),1)
  homes.update(observer(0),false)
  check(homes,observer(0),0)
  homes.dispose()
})

test('configured sun shadow projection really covers 130 m rather than the original 10 m',()=>{
  const sun=new T.DirectionalLight()
  const camera=sun.shadow.camera
  assert.equal(camera.right,5)
  configureSunShadows(sun)
  assert.equal(camera.right-camera.left,130)
  for(const [x,y] of [[65,0],[-65,0],[0,65],[0,-65]]) {
    const p=new T.Vector3(x,y,-140).applyMatrix4(camera.projectionMatrix)
    assert.ok(Math.abs(Math.abs(x?p.x:p.y)-1)<1e-9)
  }
  assert.equal(sun.shadow.autoUpdate,false)
  assert.equal(sun.shadow.needsUpdate,true)
  assert.deepEqual(sun.shadow.mapSize.toArray(),[2048,2048])
})

test('daylight shadows anchor to ground under aircraft, refresh on re-enable and remain off at night',()=>{
  const scene=new T.Scene()
  scene.background=new T.Color()
  const mist=new T.FogExp2(0),sun=new T.DirectionalLight(),fill=new T.HemisphereLight()
  const water={material:{uniforms:{sunDirection:{value:new T.Vector3()},sunVisibility:{},daylight:{},skyTint:{value:new T.Color()},hazeColor:{value:new T.Color()}}}}
  configureSunShadows(sun)
  const update=daylightRig(scene,mist,sun,fill,water,{value:0},{update(){}})
  const plane=observer(40,150,30),ground=observer(40,12,30)
  const noon=daySeconds/2
  assert.equal(update(noon,plane,true,ground),'active')
  assert.equal(sun.castShadow,true)
  assert.ok(sun.target.position.distanceTo(new T.Vector3(40,12,30))<.05)
  assert.ok(sun.position.distanceTo(sun.target.position)>139)
  sun.shadow.needsUpdate=false
  assert.equal(update(noon,plane,true,ground),'active')
  assert.equal(sun.shadow.needsUpdate,false,'no repeated refresh while stationary')
  assert.equal(update(noon,plane,false,ground),'off')
  assert.equal(sun.castShadow,false)
  assert.equal(update(noon,plane,true,ground),'active')
  assert.equal(sun.shadow.needsUpdate,true,'turning on refreshes cached map')
  assert.equal(update(daySeconds+150,plane,true,ground),'night/twilight')
  assert.equal(sun.castShadow,false)
  assert.equal(update(noon,observer(80,12,30),true),'active')
  assert.ok(sun.target.position.distanceTo(new T.Vector3(80,12,30))<.05)
})
