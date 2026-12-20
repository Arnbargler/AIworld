import { settings } from '../client/settings.js'
import { catalogue } from '../client/assets/catalogue.js'
import { waterSurface } from '../client/water.js'
import { scenery } from '../client/assets/models.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { ground, terrainBuffers, edge, grid } from '../client/ground.js'
import { player, step } from '../client/movement.js'
import { gradeBuildingTerrain } from '../grading.js'

const world = generate('Meadow')
test('seed reproduces serializable world and changes geography',()=>{
  assert.deepEqual(JSON.parse(JSON.stringify(world)),generate('Meadow'))
  assert.notDeepEqual(world.heights,generate('Other').heights)
})

test('kilometre bounds, dry clear spawn, lakes and valid scenery',()=>{
  for (const seed of ['Meadow','123','🍁','hill']) {
    const {spawn,heights,props,water} = generate(seed,{houses:1,cars:1})
    assert.equal(heights.length,501**2)
    assert.ok(heights.every(Number.isFinite))
    assert.ok(heights.some(h=>h<water))
    assert.ok(spawn.y>water)
    assert.equal(spawn.y,ground(heights,spawn.x,spawn.z))
    assert.ok(props.every(p=>Object.hasOwn(catalogue,p.type)))
    assert.ok(props.every(p=>p.type!=='fence'&&p.type!=='streetlight'))
    for (const p of props) {
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.z))+p.radius<=edge)
      assert.equal(p.y,ground(heights,p.x,p.z))
      assert.ok(p.y>water && Math.hypot(spawn.x-p.x,spawn.z-p.z)>p.radius+0.3)
    }
  }
})

for (const spacing of [1,2,4]) test('ground matches ray hits on both triangles at '+spacing+' m',()=>{
  const {heights} = generate('Meadow',{spacing})
  const {positions,indices} = terrainBuffers(heights)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(positions,3))
  geometry.setIndex(new T.BufferAttribute(indices,1))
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
  const fixture={...world,props:[],bungalows:[],spawn:{x:0,z:32,y:ground(world.heights,0,32)}}
  const p = player(fixture)
  const keys = new Set(['KeyW'])
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
  assert.ok(Math.abs(p.z-27)<1e-6)
  assert.equal(p.y,ground(world.heights,p.x,p.z))
  keys.add('ShiftLeft')
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
  assert.ok(Math.abs(p.z-17)<1e-6)
  keys.clear()
  const start = p.y
  step(p,fixture,keys,true)
  const velocity = p.vy
  step(p,fixture,keys,true)
  assert.ok(p.y>start && p.vy<velocity)
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
  assert.ok(p.grounded)
  assert.equal(p.y,start)
})

test('solid props and world edges stop sprinting',()=>{
  const fixture = {...world,bungalows:[],spawn:{x:0,y:0,z:32},heights:world.heights.map(()=>0),props:[{x:0,z:28,radius:1}]}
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
  const fixture={...world,bungalows:[],spawn:{x:0,z:32,y:ground(world.heights,0,32)},props:[
    {x:0,z:31,radius:0},
    {x:1,z:29,radius:.09,halfLength:1.5}
  ]}
  const p=player(fixture)
  const keys = new Set(['KeyW'])
  for(let i=0;i<120;i++) step(p,fixture,keys,false)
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
  const fixture = {...world,props:[],bungalows:[]}
  const p = player(fixture)
  const keys = new Set(['KeyW','ShiftLeft'])
  for (let i=0;i<7000;i++) step(p,fixture,keys,false)
  assert.ok(p.z < -300 && p.z > -edge)
  assert.ok(p.y>=world.water-1.15 && p.y<world.water)
  const coast = p.z
  for (let i=0;i<240;i++) step(p,fixture,new Set(['KeyS']),false)
  assert.ok(p.z>coast+9)
})

test('generation accepts slider strings and rejects malformed settings safely',()=>{
  assert.deepEqual(settings({houses:'0',cars:'25'}),settings({houses:0,cars:25}))
  assert.deepEqual(settings({walkers:100}),settings())
  for (const value of [null,false,'',[],[10],{toString:null},101,-1,1.5])
    assert.throws(()=>settings({cars:value}),RangeError)
  assert.throws(()=>settings([]),RangeError)
})

test('settings constrain grid size and can disable trees and rivers',()=>{
  for (const invalid of [{spacing:0},{spacing:3},{lakes:4},{mountains:NaN}])
    assert.throws(()=>generate('Meadow',invalid),RangeError)
  const open = generate('Meadow',{forest:0,lakes:0})
  assert.equal(open.rivers.length,0)
  assert.ok(open.levels.every(y=>y===0))
  assert.ok(!open.props.some(p=>['pine','oak','birch','dead-tree'].includes(p.type)))
  assert.deepEqual(new Set(world.biomes),new Set(['water','rock','forest','highland','wetland','beach','meadow']))
  const low = generate('Meadow',{mountains:0})
  assert.ok(world.heights.reduce((a,b)=>Math.max(a,b))>low.heights.reduce((a,b)=>Math.max(a,b)))
})

test('all grids carry descending channels from springs to sea level',()=>{
  for (const spacing of [1,2,4]) {
    const options = {spacing,roughness:100,island:350,coast:100}
    const w = generate('seed2',options)
    assert.equal(w.heights.length,(1000/spacing+1)**2)
    assert.equal(w.rivers.length,3)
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

test('the animals choose safe dry ground beside a large lake',()=>{
  for (const spacing of [1,2,4]) {
    const island = generate('Meadow',{spacing,island:350,coast:100,lakeSize:5,population:100})
    for (const npc of island.spawnNpcs.filter(n=>n.species!=='human')) {
      assert.equal(npc.y,ground(island.heights,npc.x,npc.z))
      assert.ok(npc.y>ground(island.levels,npc.x,npc.z))
    }
  }
})

test('building grades ease into the original terrain at every grid spacing',()=>{
  for (const spacing of [1,2,4]) {
    const heights = new Array((1000/spacing+1)**2).fill(10)
    gradeBuildingTerrain(heights,new Array(heights.length).fill(0),[
      {x:100,y:20,z:100,hx:4,hz:4,apron:12}
    ])
    assert.equal(ground(heights,104,104),20)
    assert.equal(ground(heights,128,100),10)
    assert.ok(ground(heights,108,108)<ground(heights,108,100))
    const heightsAcross = Array.from({length:24/spacing+1},(_,i)=>ground(heights,104+i*spacing,100))
    const drops = heightsAcross.slice(1).map((y,i)=>heightsAcross[i]-y)
    assert.ok(drops.every(drop=>drop>0 && drop/spacing<.65))
    assert.ok(drops[0]<drops[Math.floor(drops.length/2)]/2)
    assert.ok(drops.at(-1)<drops[Math.floor(drops.length/2)]/2)

    if (spacing===4) {
      const {positions,indices} = terrainBuffers(heights)
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position',new T.BufferAttribute(positions,3))
      geometry.setIndex(new T.BufferAttribute(indices,1))
      const mesh = new T.Mesh(geometry)
      for (const [x,z] of [[109,101],[111,103]]) {
        const ray = new T.Raycaster(new T.Vector3(x,100,z),new T.Vector3(0,-1,0))
        const [hit] = ray.intersectObject(mesh)
        assert.ok(Math.abs(hit.point.y-ground(heights,x,z))<1e-6)
      }
    }
  }
})

test('overlapping grades preserve both flat cores and water samples',()=>{
  const stride = 251
  const heights = new Array(stride**2).fill(16)
  const levels = new Array(heights.length).fill(0)
  const index = (x,z)=>(z+edge)/4*stride+(x+edge)/4
  levels[index(120,148)] = 17
  heights[index(120,144)] = -2
  gradeBuildingTerrain(heights,levels,[
    {x:120,y:20,z:160,hx:4,hz:4,apron:12},
    {x:136,y:12,z:160,hx:4,hz:4,apron:12}
  ])
  assert.equal(ground(heights,124,160),20)
  assert.equal(ground(heights,128,160),16)
  assert.equal(ground(heights,132,160),12)
  assert.equal(heights[index(120,148)],16)
  assert.equal(levels[index(120,148)],17)
  assert.equal(heights[index(120,144)],-2)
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

test('independent scenery controls and summit height',()=>{
  const config = {spacing:4,mountains:65}
  const trees = ['pine','oak','birch','dead-tree']
  const base = generate('Meadow',config)
  assert.equal(base.heights.reduce((a,b)=>Math.max(a,b)),65)
  for (const key of trees) {
    const changed = generate('Meadow',{...config,[key]:0})
    assert.ok(base.props.some(p=>p.type===key))
    assert.deepEqual(changed.props.map(p=>p.type),base.props.filter(p=>p.type!==key).map(p=>p.type))
  }
  const sparse = generate('Meadow',{...config,rocks:0,plants:0})
  assert.ok(sparse.props.every(p=>[...trees,'streetlight','fence'].includes(p.type)))
})

test('hills change inland elevations',()=>{
  const config = {spacing:4,lakes:1,hills:0,roughness:0}
  const flat = generate('Meadow',config)
  const hilly = generate('Meadow',{...config,hills:100})
  assert.notEqual(ground(hilly.heights,0,80),ground(flat.heights,0,80))
})

test('each selected lake has exactly one outlet to open ocean',()=>{
  for (const spacing of [1,2,4]) for (const lakes of [0,1,2,3]) {
    const w = generate('Outlets',{spacing,lakes,island:350,coast:100,roughness:100})
    const {stride} = grid(w.heights)
    assert.equal(w.rivers.length,lakes)
    assert.equal(new Set(w.rivers.map(r=>r.basin)).size,lakes)
    for (const {basin,path,dx,dz} of w.rivers) {
      const surface = w.levels[basin]
      assert.ok(surface>w.water)
      assert.equal(path[0].level,surface)
      assert.equal(path.at(-1).level,w.water)
      const step = dx+dz*stride
      const length = (path[0].index-basin)/step
      assert.ok(length>0 && length<stride)
      for (let j=0;j<=length;j++) {
        const i = basin+j*step
        assert.equal(w.levels[i],surface)
        assert.ok(w.heights[i]<surface)
      }
      let previous = Infinity
      for (const {index,level} of path) {
        assert.ok(level<previous)
        assert.equal(w.levels[index],level)
        assert.ok(w.heights[index]<level)
        previous = level
      }
      const mouth = path.at(-1).index
      assert.ok(w.heights[mouth+step]<w.water)
    }
  }
})

test('seeded lake sites stay inland and stable across grid resolutions',()=>{
  function sites(seed,spacing) {
    const w = generate(seed,{spacing,island:350,coast:100})
    const {stride} = grid(w.heights)
    return w.rivers.map(({basin,path,dx,dz})=>{
      const x = basin%stride*spacing-edge, z = Math.floor(basin/stride)*spacing-edge
      const radius = (path[0].index-basin)/(dx+dz*stride)*spacing+spacing
      assert.ok(Math.hypot(x,z)+radius*1.12+40<=350-90)
      assert.ok(w.levels[basin]>0 && w.heights[basin]<w.levels[basin])
      return [x,z,radius]
    })
  }
  const sitesA = sites('Meadow',4)
  assert.deepEqual(sites('Meadow',1),sitesA)
  assert.notDeepEqual(sites('Other',4),sitesA)
})

test('lake size caps allow larger lakes while preserving dry banks and outlets',()=>{
  for (const lakeSize of [0,6,1.5]) assert.throws(()=>generate('Meadow',{lakeSize}),RangeError)
  const original = generate('Meadow',{spacing:4})
  assert.equal(original.config.lakeSize,1)
  assert.ok(!('rivers' in original.config))
  const sizes = []
  for (const lakeSize of [1,2,3,4,5]) {
    const w = generate('Meadow',{spacing:4,lakeSize})
    assert.equal(w.rivers.length,3)
    const {stride,spacing} = grid(w.heights)
    for (const {basin,path,dx,dz} of w.rivers) {
      const radius = spacing*(1+(path[0].index-basin)/(dx+dz*stride))
      assert.ok(radius<=[60,84,104,120,136][lakeSize-1])
      assert.ok(w.levels[basin]>0)
      assert.equal(path[0].level,w.levels[basin])
      assert.equal(path.at(-1).level,0)
      for (let i=1;i<path.length;i++) assert.ok(path[i].level<path[i-1].level)
      for (let d=0;d<360;d+=5) {
        const r = radius*1.12+24
        const x = basin%stride*spacing-edge+r*Math.cos(d*Math.PI/180)
        const z = Math.floor(basin/stride)*spacing-edge+r*Math.sin(d*Math.PI/180)
        assert.ok(ground(w.heights,x,z)>0)
      }
    }
    sizes.push(w.levels.filter((h,i)=>h>0 && h>w.heights[i]).length)
  }
  assert.ok(sizes.at(-1)>sizes[0])
})
