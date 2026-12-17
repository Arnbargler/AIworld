import { catalogue } from '../client/assets/catalogue.js'
import { waterSurface } from '../client/water.js'
import { scenery } from '../client/assets/models.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { ground, terrainBuffers, edge, grid } from '../client/ground.js'
import { player, step } from '../client/movement.js'

const world = generate('Meadow')
test('seed reproduces serializable world and changes geography',()=>{
  assert.deepEqual(JSON.parse(JSON.stringify(world)),generate('Meadow'))
  assert.notDeepEqual(world.heights,generate('Other').heights)
})

test('kilometre bounds, dry clear spawn, lakes and valid scenery',()=>{
  for (const seed of ['Meadow','123','🍁','hill']) {
    const {spawn,heights,props,water} = generate(seed)
    assert.equal(heights.length,501**2)
    assert.ok(heights.every(Number.isFinite))
    assert.ok(heights.some(h=>h<water))
    assert.ok(spawn.y>water)
    assert.equal(spawn.y,ground(heights,spawn.x,spawn.z))
    assert.deepEqual(new Set(props.map(p=>p.type)),new Set(Object.keys(catalogue)))
    for (const p of props) {
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.z))+p.radius<=edge)
      assert.equal(p.y,ground(heights,p.x,p.z))
      assert.ok(p.y>water && Math.hypot(spawn.x-p.x,spawn.z-p.z)>p.radius+0.3)
    }
  }
})

for (const spacing of [2,4]) test('ground matches ray hits on both triangles at '+spacing+' m',()=>{
  const {heights} = generate('Meadow',{spacing})
  const {positions,indices} = terrainBuffers(heights)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setIndex(indices)
  const mesh = new T.Mesh(geometry)
  geometry.computeBoundingBox()
  assert.equal(geometry.boundingBox.min.x,-500)
  assert.equal(geometry.boundingBox.max.z,500)
  for (const [x,z] of [[-500,-500],[500,500],[500,-322],[1,1],[3,3],[-193.7,215.4],[32,45],[.5,.5],[1.5,1.5]]) {
    const ray = new T.Raycaster(new T.Vector3(x,100,z),new T.Vector3(0,-1,0))
    const [hit] = ray.intersectObject(mesh)
    assert.ok(Math.abs(hit.point.y-ground(heights,x,z))<1e-6)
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
  const fixture = {...world,heights:world.heights.map(()=>0),props:[{x:0,z:28,radius:1}]}
  const p = player(fixture)
  const keys = new Set(['KeyW','ShiftLeft'])
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
  assert.equal(p.z,29.3)
  p.z = -499
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
  assert.equal(p.z,-499.7)
})

test('all catalogue models produce finite instanced geometry and valid placements',()=>{
  const group = scenery(world.props)
  assert.equal(group.children.reduce((n,m)=>n+m.count,0),world.props.length)
  for (const mesh of group.children) {
    assert.ok(mesh.isInstancedMesh)
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite))
    assert.equal(mesh.geometry.attributes.position.count,mesh.geometry.attributes.color.count)
  }
  for (const prop of world.props) {
    const def = catalogue[prop.type]
    assert.ok(prop.size>=def.size[0] && prop.size<=def.size[1])
    assert.equal(prop.radius,prop.size*def.radius)
    assert.ok(prop.y>ground(world.levels,prop.x,prop.z))
  }
})

test('plants allow walking and fence rails block between posts',()=>{
  const p = player({...world,props:[
    {x:0,z:31,radius:0},
    {x:1,z:29,radius:.09,halfLength:1.5}
  ]})
  const keys = new Set(['KeyW'])
  for(let i=0;i<120;i++) step(p,world,keys,false)
  assert.equal(p.z,29.39)
  assert.equal(p.x,0)
})

test('seeded coastlines vary and the full perimeter is submerged',()=>{
  const outlines = []
  for (const seed of ['Meadow','123','🍁','hill']) {
    const {heights,water} = generate(seed)
    for (let n=-edge;n<=edge;n+=world.config.spacing) {
      for (const side of [-edge,edge]) {
        assert.ok(ground(heights,n,side)<water-1.15)
        assert.ok(ground(heights,side,n)<water-1.15)
      }
    }
    const outline = []
    for (let i=0;i<32;i++) {
      const angle = i*Math.PI/16
      let r = edge
      while (r>0 && ground(heights,r*Math.cos(angle),r*Math.sin(angle))<water) r-=world.config.spacing
      outline.push(r)
    }
    assert.ok(Math.max(...outline)-Math.min(...outline)>40)
    outlines.push(outline.join(','))
  }
  assert.equal(new Set(outlines).size,outlines.length)
})

test('walking into the ocean stops in the shallows and permits returning',()=>{
  const fixture = {...world,props:[]}
  const p = player(fixture)
  const keys = new Set(['KeyW','ShiftLeft'])
  for (let i=0;i<7000;i++) step(p,fixture,keys,false)
  assert.ok(p.z < -300 && p.z > -edge)
  assert.ok(p.y>=world.water-1.15 && p.y<world.water)
  const coast = p.z
  for (let i=0;i<240;i++) step(p,fixture,new Set(['KeyS']),false)
  assert.ok(p.z>coast+9)
})

test('settings constrain grid size and can disable trees and rivers',()=>{
  for (const invalid of [{spacing:1},{spacing:3},{rivers:9},{mountains:NaN}])
    assert.throws(()=>generate('Meadow',invalid),RangeError)
  const open = generate('Meadow',{forest:0,rivers:0})
  assert.equal(open.rivers.length,0)
  assert.ok(open.levels.every(y=>y===0))
  assert.ok(!open.props.some(p=>['pine','oak','birch','dead-tree'].includes(p.type)))
  assert.deepEqual(new Set(world.biomes),new Set(['water','rock','forest','highland','wetland','beach','meadow']))
  const low = generate('Meadow',{mountains:0})
  assert.ok(world.heights.reduce((a,b)=>Math.max(a,b))>low.heights.reduce((a,b)=>Math.max(a,b)))
})

test('both grids carry descending channels from springs to sea level',()=>{
  for (const spacing of [2,4]) {
    const options = {spacing,rivers:4,roughness:100,island:350,coast:100}
    const w = generate('seed2',options)
    assert.equal(w.heights.length,(1000/spacing+1)**2)
    assert.equal(w.rivers.length,4)
    assert.deepEqual(w.rivers,generate('seed2',options).rivers)
    for (const {path} of w.rivers) {
      assert.ok(path.length>5)
      assert.equal(path.at(-1).level,w.water)
      let previous = Infinity
      for (const {level,index} of path) {
        assert.ok(level<previous)
        assert.equal(w.levels[index],level)
        assert.ok(w.heights[index]<level)
        assert.equal(w.biomes[index],'water')
        previous = level
      }
    }
  }
})

test('rendered ocean covers the outer ring and channels match generated levels',()=>{
  const mesh = waterSurface(world)
  const {stride,spacing} = grid(world.heights)
  const ray = new T.Raycaster()
  const samples = [[-600,-600,0],[600,-600,0],[-600,600,0],[600,600,0]]
  for (const {path} of world.rivers) {
    const {index,level} = path[Math.floor(path.length/2)]
    samples.push([index%stride*spacing-edge,Math.floor(index/stride)*spacing-edge,level])
  }
  for (const [x,z,level] of samples) {
    ray.set(new T.Vector3(x,200,z),new T.Vector3(0,-1,0))
    const [hit] = ray.intersectObject(mesh)
    assert.ok(Math.abs(hit.point.y-level)<1e-5)
  }
  mesh.geometry.dispose()
  mesh.material.dispose()
})
