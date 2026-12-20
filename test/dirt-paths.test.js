import test from 'node:test'
import assert from 'node:assert/strict'
import { connectStandaloneBuildings, pathClearance } from '../dirt-paths.js'
import { dirtPathMesh } from '../client/assets/dirt-paths.js'
import { localPoint } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { generate } from '../world.js'

test('standalone entrances connect at 50 metres and distant or village lots keep their orientation',()=>{
  const heights = new Float32Array(251**2).fill(6), levels = new Float32Array(heights.length)
  const a = {id:0,type:'house',x:0,y:6,z:0,turn:2}
  const b = {id:1,type:'house',x:50,y:6,z:0,turn:0}
  const distant = {id:2,type:'house',x:100.01,y:6,z:0,turn:2}
  const inVillage = {id:3,type:'house',x:104,y:6,z:10,turn:2,village:0}
  const buildings = [a,b,distant,inVillage]
  const positions = buildings.map(({x,y,z})=>[x,y,z])
  const [path,...rest] = connectStandaloneBuildings(buildings,[],heights,levels)
  assert.deepEqual(rest,[])
  assert.deepEqual(path,{from:{type:'house',id:0},to:{type:'house',id:1},points:[[4,0],[46,0]]})
  assert.deepEqual(buildings.map(b=>b.turn),[1,3,2,2])
  assert.deepEqual(buildings.map(({x,y,z})=>[x,y,z]),positions)
})

test('shoreline neighbours turn toward a dry approach',()=>{
  const stride = 251
  const heights = new Float32Array(stride**2).fill(6)
  const levels = Float32Array.from(heights,(_,i)=>i%stride*4-500>=8 ? 8 : 0)
  const a = {id:0,type:'house',x:0,y:6,z:0,turn:1}
  const b = {id:1,type:'house',x:0,y:6,z:16,turn:1}
  const paths = connectStandaloneBuildings([a,b],[],heights,levels)
  assert.deepEqual([a.turn,b.turn],[0,2])
  assert.equal(paths.length,1)
  assert.deepEqual(paths[0].points,[[0,4],[0,12]])
})

test('irregular rural clusters face a loop that reaches their doors',()=>{
  const options = {spacing:4,housesRural:36,bungalowsRural:7,island:435,coast:0,lakes:0}
  const w = generate('Meadow',options)
  const clusters = Map.groupBy(w.houses.filter(b=>b.ruralCluster!==undefined),b=>b.ruralCluster)
  assert.ok(clusters.size>1)
  const [ring] = [...clusters.values()].filter(lots=>lots.length>=5)
  assert.ok(ring)
  const ids = new Set(ring.map(b=>b.id))
  const paths = w.dirtPaths.filter(({from,to})=>from.type==='house' && to.type==='house' && ids.has(from.id) && ids.has(to.id))
  assert.equal(paths.length,ring.length)
  const linked = new Set([ring[0].id])
  for (const id of linked) for (const {from,to} of paths) {
    if (from.id===id) linked.add(to.id)
    if (to.id===id) linked.add(from.id)
  }
  assert.equal(linked.size,ring.length)
  const center = ['x','z'].map(axis=>ring.reduce((sum,b)=>sum+b[axis],0)/ring.length)
  const distances = ring.map(b=>Math.hypot(center[0]-b.x,center[1]-b.z))
  assert.ok(Math.max(...distances)-Math.min(...distances)>2)
  assert.ok(ring.filter(b=>Math.abs(Math.sin(2*b.yaw))>.2).length>=3)
  for (const b of ring) {
    const q = localPoint(b,...center)
    assert.ok(q.z>Math.abs(q.x))
    const ends = paths.flatMap(({from,to,points})=>from.id===b.id ? [points[0]] : to.id===b.id ? [points.at(-1)] : [])
    assert.equal(ends.length,2)
    for (const [x,z] of ends) {
      const entrance = localPoint(b,x,z)
      assert.ok(Math.hypot(entrance.x,entrance.z-4)<1e-6)
    }
    const s = Math.sin(b.yaw), c = Math.cos(b.yaw)
    for (const x of [-4,4]) for (const z of [-4,4])
      assert.ok(Math.abs(ground(w.heights,b.x+x*c+z*s,b.z-x*s+z*c)-b.y)<1e-6)
  }
  assert.deepEqual(generate('Meadow',options).dirtPaths,w.dirtPaths)
})

test('the seeded island shares a dirt path network and keeps props and cars off it',()=>{
  const options = {spacing:4,houses:40,houses2:20,cities:1,citySize:1,cars:24,bungalows:0}
  const w = generate('Meadow',options)
  assert.ok(w.dirtPaths.length)
  assert.deepEqual(w.dirtPaths,generate('Meadow',options).dirtPaths)
  assert.deepEqual(w.dirtPaths,JSON.parse(JSON.stringify(w.dirtPaths)))
  const sites = [...w.houses,...w.houses2]
  const siteFor = ({id,type})=>sites.find(site=>site.id===id && site.type===type)
  for (const {from,to,points} of w.dirtPaths) {
    const a = siteFor(from), b = siteFor(to)
    assert.equal(a.village,undefined)
    assert.equal(b.village,undefined)
    assert.ok(Math.hypot(b.x-a.x,b.z-a.z)<=50)
    for (const [x,z] of points) assert.ok(ground(w.heights,x,z)>ground(w.levels,x,z))
  }
  const clear = pathClearance(w.dirtPaths)
  assert.ok(w.props.every(p=>!clear(p.x,p.z,p.radius)))
  assert.equal(w.props.filter(p=>p.type==='car').length,24)
})

test('every rendered dirt path triangle lies on the terrain surface',()=>{
  const stride = 251
  const heights = Float32Array.from({length:stride**2},(_,i)=>8+(i%5)+(Math.floor(i/stride)%3)*2)
  const {geometry} = dirtPathMesh([{points:[[-5.2,.9],[.17,-.67],[8.9,3.2]]}],heights)
  const position = geometry.getAttribute('position')
  const indices = geometry.index.array
  assert.ok(indices.length>18)
  for (let i=0;i<indices.length;i+=3) {
    const a = indices[i], b = indices[i+1], c = indices[i+2]
    const x = (position.getX(a)+position.getX(b)+position.getX(c))/3
    const y = (position.getY(a)+position.getY(b)+position.getY(c))/3
    const z = (position.getZ(a)+position.getZ(b)+position.getZ(c))/3
    assert.ok(Math.abs(y-ground(heights,x,z))<.00001)
  }
})
