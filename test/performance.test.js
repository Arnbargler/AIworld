import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { terrainBuffers } from '../client/ground.js'
import { terrainTiles, sceneryDetail } from '../client/detail.js'
import { extraTrees } from '../client/stress.js'
import { scenery } from '../client/assets/models.js'

const world = generate('Bench',{spacing:4,houses:1000,cars:100})
test('terrain chunks share vertices and preserve every original cell triangle',()=>{
  const {positions,indices} = terrainBuffers(world.heights)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(positions,3))
  geometry.setIndex(new T.BufferAttribute(indices,1))
  const tiles = terrainTiles(new T.Mesh(geometry),world.heights)
  const visited = new Set()
  for (const tile of tiles.children) {
    assert.equal(tile.geometry.attributes.position,geometry.attributes.position)
    const data = tile.geometry.index.array
    for (let i=0;i<data.length;i+=6) {
      const a = data[i], offset = 6*(a-Math.floor(a/251))
      assert.ok(!visited.has(a))
      visited.add(a)
      for (let j=0;j<6;j++) assert.equal(data[i+j],indices[offset+j])
    }
  }
  assert.equal(visited.size,250**2)
})

test('scenery detail reduces triangles and restores instance colors and transforms',()=>{
  const group = scenery(world.props)
  const before = group.children.map(m=>[m.instanceMatrix.array.slice(),m.instanceColor.array.slice()])
  const triangles = ()=>group.children.reduce((n,m)=>n+(m.visible?m.count*m.geometry.attributes.position.count/3:0),0)
  const original = triangles()
  const update = sceneryDetail(group)
  update(world.spawn,true)
  assert.ok(triangles()<original)
  assert.equal(update(world.spawn,true),false)
  update(world.spawn,false)
  assert.equal(triangles(),original)
  before.forEach(([pose,color],i)=>{
    assert.deepEqual(group.children[i].instanceMatrix.array,pose)
    assert.deepEqual(group.children[i].instanceColor.array,color)
  })
})

test('extra trees are repeatable and isolated from the shared island',()=>{
  const before = JSON.stringify(world)
  const trees = extraTrees(world,10000)
  assert.equal(trees.children[0].count,10000)
  assert.deepEqual(trees.children[0].instanceMatrix.array,extraTrees(world,10000).children[0].instanceMatrix.array)
  assert.equal(JSON.stringify(world),before)
})
