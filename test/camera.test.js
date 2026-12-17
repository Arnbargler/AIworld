import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraMotion } from '../client/camera.js'

test('interpolated camera retains live rotation and leaves simulation unchanged',()=>{
  const motion = cameraMotion()
  motion.reset({x:0,y:2,z:8,yaw:0,pitch:0})
  const p = Object.freeze({x:4,y:6,z:0,yaw:2,pitch:1})
  assert.deepEqual(motion.sample(p,.25,.016,{interpolate:true}),{x:1,y:3,z:6,yaw:2,pitch:1})
  assert.deepEqual(motion.sample(p,.25,.016,{interpolate:false}),p)
  motion.reset(p)
  assert.deepEqual(motion.sample(p,0,0,{interpolate:true}),p)
})

test('mouse smoothing is independent of frame rate and resets with a new pose',()=>{
  const p = {x:0,y:0,z:0,yaw:0,pitch:0}
  const options = {smoothing:30,interpolate:true}
  const target = {...p,yaw:1,pitch:-.4}
  const motion = cameraMotion()
  motion.reset(p)
  const once = motion.sample(target,0,.03,options).yaw
  assert.ok(once>0 && once<1)
  motion.reset(p)
  motion.sample(target,0,.015,options)
  assert.ok(Math.abs(once-motion.sample(target,0,.015,options).yaw)<1e-10)
  motion.reset(p)
  assert.deepEqual(motion.sample(p,0,0,options),p)
})
