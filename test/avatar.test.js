import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { locomotion } from '../client/avatar.js'
import { explorer } from '../client/assets/people/explorer.js'
import { gyro } from '../client/assets/vehicles/gyro.js'

const start = {x:0,y:0,z:0,pitch:0,yaw:0}

test('stride tracks actual motion, strafing, sprint, stopping and jumping',()=>{
  const gait = locomotion()
  const idle = gait(start,true,0)
  assert.equal(idle.phase,0)
  const walking = gait({...start,z:-.5},true,.1)
  assert.ok(walking.forward>4 && walking.side===0)
  const sprinting = gait({...start,z:-1.5},true,.1)
  assert.ok(sprinting.forward>walking.forward)
  const right = gait({...start,x:.5,z:-1.5},true,.1)
  assert.ok(right.side>4)
  const blocked = gait(right,true,.5)
  assert.equal(blocked.phase,right.phase)
  assert.ok(blocked.side<.01)
  const jump = gait({...right,y:.6},false,.1)
  assert.ok(jump.air>.8)
  assert.ok(gait(right,true,.5).air<.01)
})

test('shared player and walker model stays within 1800 triangles',()=>{
  let triangles = 0
  explorer().root.traverse(({geometry})=>{
    if (geometry) triangles += (geometry.index ?? geometry.attributes.position).count/3
  })
  assert.ok(triangles<=1800, `Explorer uses ${triangles} triangles`)
})

test('explorer stands at ground level with an articulated, finite pose',()=>{
  const model = explorer()
  const gait = locomotion()
  model.pose(gait(start,true,0),false,()=>0,0)
  const bounds = new T.Box3().setFromObject(model.root)
  assert.ok(Math.abs(bounds.min.y)<.001)
  assert.ok(bounds.max.y>1.7 && bounds.max.y<2)
  const knee = model.root.getObjectByName('rightKnee')
  const head = model.root.getObjectByName('head')
  assert.ok(head.visible)
  const previous = knee.rotation.x
  model.pose(gait({...start,z:-.2},true,.04),true,()=>0,1)
  model.root.updateMatrixWorld()
  assert.notEqual(previous,knee.rotation.x)
  assert.equal(head.visible,false)
  model.root.traverse(o=>assert.ok(o.matrixWorld.elements.every(Number.isFinite)))
})

test('open gyro seats hold visible riders and restore walking poses on exit',()=>{
  const craft = gyro()
  let triangles = 0
  craft.root.traverse(obj=>{ if (obj.isMesh) triangles += obj.geometry.index.count/3 })
  assert.ok(triangles<500)
  for (const [role,seat] of Object.entries(craft.seats)) {
    const model = explorer()
    seat.add(model.root)
    model.sit(start,role==='pilot')
    assert.ok(model.root.getObjectByName('head').visible)
    const knee = model.root.getObjectByName('leftKnee')
    const position = knee.getWorldPosition(new T.Vector3())
    assert.ok(position.y>.9 && position.z<-.4)
    assert.equal(Math.sign(position.x),role==='pilot' ? -1 : 1)
    model.root.removeFromParent()
    model.pose(locomotion()(start,true,0),false,()=>0,0)
    assert.ok(knee.getWorldPosition(position).y<.6)
  }
})
