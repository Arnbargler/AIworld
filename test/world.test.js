import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { ground, terrainBuffers, edge } from '../client/ground.js'
import { player, step } from '../client/movement.js'

const world = generate('Meadow')
test('seed reproduces serializable world and changes geography',()=>{
  assert.deepEqual(JSON.parse(JSON.stringify(world)),generate('Meadow'))
  assert.notDeepEqual(world.heights,generate('Other').heights)
})

test('kilometre bounds, dry clear spawn, lakes and valid scenery',()=>{
  for (const seed of ['Meadow','123','🍁','hill']) {
    const {spawn,heights,props,water} = generate(seed)
    assert.equal(heights.length,251**2)
    assert.ok(heights.every(Number.isFinite))
    assert.ok(heights.some(h=>h<water))
    assert.ok(spawn.y>water)
    assert.equal(spawn.y,ground(heights,spawn.x,spawn.z))
    assert.deepEqual(new Set(props.map(p=>p.type)),new Set(['tree','rock']))
    for (const p of props) {
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.z))+p.radius<=edge)
      assert.equal(p.y,ground(heights,p.x,p.z))
      assert.ok(p.y>water && Math.hypot(spawn.x-p.x,spawn.z-p.z)>p.radius+0.3)
    }
  }
})

test('ground matches ray hits on both rendered triangles and boundary',()=>{
  const {positions,indices} = terrainBuffers(world.heights)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setIndex(indices)
  const mesh = new T.Mesh(geometry)
  geometry.computeBoundingBox()
  assert.equal(geometry.boundingBox.min.x,-500)
  assert.equal(geometry.boundingBox.max.z,500)
  for (const [x,z] of [[-500,-500],[500,500],[500,-322],[1,1],[3,3],[-193.7,215.4],[32,45]]) {
    const ray = new T.Raycaster(new T.Vector3(x,100,z),new T.Vector3(0,-1,0))
    const [hit] = ray.intersectObject(mesh)
    assert.ok(Math.abs(hit.point.y-ground(world.heights,x,z))<1e-6)
  }
})

test('walk follows slopes, sprint doubles distance, jumps land and cannot repeat midair',()=>{
  const p = player(world)
  const keys = new Set(['KeyW'])
  for(let i=0;i<120;i++) step(p,world,keys,false)
  assert.ok(Math.abs(p.z-27)<1e-6)
  assert.equal(p.y,ground(world.heights,p.x,p.z))
  keys.add('ShiftLeft')
  for(let i=0;i<120;i++) step(p,world,keys,false)
  assert.ok(Math.abs(p.z-17)<1e-6)
  keys.clear()
  const start = p.y
  step(p,world,keys,true)
  const velocity = p.vy
  step(p,world,keys,true)
  assert.ok(p.y>start && p.vy<velocity)
  for(let i=0;i<120;i++) step(p,world,keys,false)
  assert.ok(p.grounded)
  assert.equal(p.y,start)
})

test('solid props and world edges stop sprinting',()=>{
  const fixture = {...world,props:[{x:0,z:28,radius:1}]}
  const p = player(fixture)
  const keys = new Set(['KeyW','ShiftLeft'])
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
  assert.equal(p.z,29.3)
  p.z = -499
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
  assert.equal(p.z,-499.7)
})
