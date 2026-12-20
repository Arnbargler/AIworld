import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { npcPoseRate,npcPoseSampler } from '../client/npc-animation-lod.js'
import { roamingCharacter } from '../client/npcs.js'

const start={x:0,y:0,z:0,yaw:0,pitch:0,phase:1.2,forward:2}
const eye=d=>({x:d,y:1,z:0})

test('distance tiers use three dimensions and sample full, 30, 15 or 8 Hz at 240 FPS',()=>{
  for(const [distance,rate] of [[0,0],[14.99,0],[15,30],[39.99,30],[40,15],[79.99,15],[80,8],[180,8]]) {
    assert.equal(npcPoseRate(start,eye(distance)),rate)
    const sampler=npcPoseSampler('human-2')
    let updates=0
    for(let i=0;i<240*3;i++) if(sampler.due(start,eye(distance),i/240)) updates++
    assert.ok(Math.abs(updates-(rate||240)*3)<=1,`rate ${rate}: ${updates}`)
  }
  assert.equal(npcPoseRate(start,{x:0,y:101,z:0}),8,'vertical distance matters')
  assert.equal(npcPoseRate(start,null),0,'A/B off')
})

test('sampling is distributed, with immediate updates after distance, visibility, movement and interaction transitions',()=>{
  const far=eye(100),samplers=Array.from({length:200},(_,i)=>npcPoseSampler('human-'+i))
  samplers.forEach(s=>s.due(start,far,0))
  const updates=Array.from({length:30},(_,i)=>samplers.filter(s=>s.due(start,far,(i+1)/240)).length)
  assert.equal(updates.reduce((a,b)=>a+b,0),200)
  assert.ok(Math.max(...updates)<30,'stagger sequential resident IDs across frames')
  const sampler=npcPoseSampler('test')
  assert.ok(sampler.due(start,far,0))
  const t=.00001
  assert.equal(sampler.due(start,far,t),false)
  const idle={...start,forward:0}
  assert.ok(sampler.due(idle,far,t))
  const seated={...idle,seated:{yaw:1,height:.5}}
  assert.ok(sampler.due(seated,far,t))
  assert.equal(sampler.due(seated,far,t),false)
  const bed={...idle,lying:{yaw:1,height:.8}}
  assert.ok(sampler.due(bed,far,t))
  assert.ok(sampler.due({...bed,lying:{yaw:1,height:1}},far,t))
  assert.ok(sampler.due(start,far,t))
  const point={...start,point:{weight:.5,target:[3,1,0]}}
  assert.ok(sampler.due(point,far,t))
  assert.ok(sampler.due(point,far,t))
  assert.ok(sampler.due(start,far,t),'point ending is immediate')
  assert.ok(sampler.due(start,eye(30),t),'rate changes immediately')
  assert.ok(sampler.due(start,null,t),'off restores full rate')
  assert.ok(sampler.due(start,far,t),'re-enable refreshes pose')
  sampler.reset()
  assert.ok(sampler.due(start,far,t),'visibility return or model rebuild')
  assert.ok(sampler.due(start,far,900),'no catch-up burst')
  assert.equal(sampler.due(start,far,900),false)
})

test('batched and individual meshes hold joints but keep smooth roots, labels and flat shadows; interactions and toggles refresh immediately',()=>{
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})}
  try {
    for(const batched of [true,false]) {
      const actor=roamingCharacter({id:'test',model:'male1',name:'Test Resident'},batched)
      const rig=actor.root.children.find(o=>o.isGroup),label=actor.root.children.find(o=>o.isSprite)
      const arm=rig.getObjectByName('leftShoulder'),head=rig.getObjectByName('head')
      let shadow
      rig.traverse(o=>{if(o.isMesh&&o.material.transparent) shadow=o})
      const far=eye(100)
      assert.equal(actor.update(start,false,0,undefined,far),'visible')
      assert.equal(actor.poseUpdated,true)
      const original=arm.quaternion.clone(),version=shadow.geometry.attributes.position.version
      const moved={...start,x:.02,y:.03,z:.04,yaw:.3,phase:2.8,pitch:.1}
      actor.update(moved,false,.00001,undefined,far)
      assert.equal(actor.poseUpdated,false)
      assert.ok(original.equals(arm.quaternion))
      assert.deepEqual(rig.position.toArray(),[moved.x,moved.y,moved.z])
      assert.equal(rig.rotation.y,moved.yaw)
      assert.deepEqual(label.position.toArray(),[moved.x,moved.y+2.05,moved.z])
      assert.equal(shadow.geometry.attributes.position.version,version,'cached flat contact shadow')
      rig.updateMatrixWorld(true)
      assert.deepEqual(shadow.getWorldPosition(new T.Vector3()).toArray(),[moved.x,moved.y+.016,moved.z])
      actor.update(moved,false,.14,undefined,far)
      assert.equal(actor.poseUpdated,true)
      assert.ok(!original.equals(arm.quaternion))
      const sit={...moved,seated:{yaw:1,height:.46}}
      actor.update(sit,false,.14001,undefined,far)
      assert.ok(actor.poseUpdated&&!shadow.visible)
      assert.equal(rig.rotation.y,1)
      const lie={...moved,lying:{yaw:2,height:1}}
      actor.update(lie,false,.14002,undefined,far)
      assert.ok(actor.poseUpdated&&!shadow.visible)
      assert.equal(rig.rotation.y,2+Math.PI)
      actor.update(moved,false,.14003,undefined,far)
      assert.ok(actor.poseUpdated&&shadow.visible)
      const hidden={classify:()=>({body:'occluded',label:'visible'})}
      actor.update(moved,false,.14004,hidden,far)
      assert.equal(actor.poseUpdated,false)
      actor.update(moved,false,.14005,undefined,far)
      assert.equal(actor.poseUpdated,true,'re-attach uses current pose')
      actor.update({...moved,pitch:.7},false,.14006)
      assert.equal(actor.poseUpdated,true,'toggle off')
      assert.ok(Math.abs(head.rotation.x-.7*.47)<1e-8)
      actor.setBatching(!batched)
      actor.update(moved,false,.14007,undefined,far)
      assert.equal(actor.poseUpdated,true,'new mesh gets a pose immediately')
      actor.dispose()
    }
  } finally {
    if(old===undefined) delete globalThis.document
    else globalThis.document=old
  }
})
