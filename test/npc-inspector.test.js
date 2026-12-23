import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { pickResident } from '../client/npc-picking.js'
import { residentDetails } from '../client/npc-inspector.js'
import { architectureOcclusion } from '../client/npc-visibility.js'
import { occluder } from '../client/light-occlusion.js'
import { npcTraits } from '../npc-personality.js'

test('resident clicks select the nearest visible human from the actual camera ray',()=>{
  const camera=new T.PerspectiveCamera(70,1,.1,100)
  camera.position.set(0,1.5,0);camera.lookAt(0,1.5,-1)
  function target(id,x,z) {
    const body=new T.Mesh(new T.BoxGeometry(.7,1.8,.5),new T.MeshBasicMaterial())
    body.position.set(x,1.2,z);body.updateMatrixWorld(true)
    return {id,body}
  }
  const near=target('near',0,-3),far=target('far',0,-8),side=target('side',2,-3)
  assert.equal(pickResident(camera,0,0,[far,side,near]).id,'near')
  assert.equal(pickResident(camera,0,0,[near,far],null,id=>id==='far').id,'far')
  assert.equal(pickResident(camera,.95,0,[near,far]),null)
  const wall=occluder({position:[0,1.5,-2],scale:[3,3,.3]},{x:0,y:0,z:0})
  assert.equal(pickResident(camera,0,0,[near,far],architectureOcclusion([wall])),null)
  near.body.visible=false
  assert.equal(pickResident(camera,0,0,[near,far]).id,'far')
  assert.equal(pickResident(camera,0,0,[target('distant',0,-50)]),null)
})

test('inspection exposes immutable traits and current or explicitly stale needs',()=>{
  const record={name:'Alice',traits:npcTraits('seed','a'),job:{id:'job',shift:'night'}}
  const job={role:'Nurse',address:'Hospital 1'},home={address:'House 2'}
  const state={state:'Making rounds',needs:{hunger:70,comfort:20}}
  const live=residentDetails(record,job,home,state,null,true)
  assert.equal(live.traits.length,16)
  assert.equal(Object.fromEntries(live.traits).laziness,record.traits.laziness)
  assert.equal(Object.fromEntries(live.traits).scofflaw,record.traits.scofflaw)
  assert.deepEqual(Object.fromEntries(live.traits),record.traits)
  assert.deepEqual(Object.fromEntries(live.needs),state.needs)
  assert.equal(live.occupation,'Nurse (night)')
  assert.equal(live.status,'Live')
  const stale=residentDetails(record,job,home,null,state,true)
  assert.match(stale.status,/last observed/)
  assert.deepEqual(stale.needs,live.needs)
  assert.equal(residentDetails(record,job,home,null,null,false).needs.length,0)
})

test('click ray hits the original and batched articulated resident body',async()=>{
  const {createNpcModel}=await import('../client/npcs.js')
  const {batchNpcBody}=await import('../client/assets/people/batch.js')
  const {npcEnvelope,npcBodyBounds}=await import('../client/npc-visibility.js')
  const camera=new T.PerspectiveCamera(72,1.5,.08,1000)
  camera.position.set(0,1.5,4);camera.lookAt(0,1.25,0)
  const model=createNpcModel('male1'),envelope=npcEnvelope(model)
  const pose={x:0,y:0,z:0,yaw:0,pitch:0}
  for(const batch of [false,true]) {
    if(batch)batchNpcBody(model)
    model.pose(pose,false,()=>0,0);model.root.updateMatrixWorld(true)
    const target={id:'resident',body:model.root,shadow:model.shadow,bounds:npcBodyBounds(pose,envelope)}
    assert.equal(pickResident(camera,0,0,[target]).id,'resident')
  }
})
