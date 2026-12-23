import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { blocksAircraft, doorId, localPoint, nearbyDoor, siteAt, siteBlocked } from '../client/buildings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { burgerWorld } from '../client/assets/buildings/burger-world.js'
import { ground } from '../client/ground.js'
import { settings } from '../client/settings.js'

test('Burger World grades its sign and shell onto the same dry lot',()=>{
  assert.equal(settings().burgerWorlds,0)
  assert.throws(()=>settings({burgerWorlds:21}),RangeError)
  const world = generate('Meadow',{spacing:4,bungalows:0,burgerWorlds:3})
  assert.equal(world.burgerWorlds.length,3)
  const [first] = world.burgerWorlds
  const angle = first.turn*Math.PI/2
  const point = (x,z)=>[first.x+x*Math.cos(angle)+z*Math.sin(angle),first.z-x*Math.sin(angle)+z*Math.cos(angle)]
  for (const [x,z] of [[-7,-6],[7,6],[7.9,8.2]]) {
    const location = point(x,z)
    assert.ok(Math.abs(ground(world.heights,...location)-first.y)<1e-6)
    assert.equal(siteAt(world,...location),first)
  }
  assert.ok(siteBlocked(first,7.9,8.2,0))
  const [x,z] = point(7.9,8.2)
  assert.ok(blocksAircraft(world,x,first.y+6,z))
  assert.ok(!blocksAircraft(world,x,first.y+9,z))
  const scene = buildingScene(world)
  assert.equal(scene.root.getObjectByName('burger-world').count,3)
  assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith("home-")).length,8)
  assert.equal(scene.root.getObjectByName('refrigerator doors').count,3)
  assert.equal(scene.root.getObjectByName('business OPEN').count,3)
})

test('restaurant door syncs for guests and the kitchen is walkable around the counter',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:0,burgerWorlds:1})
  const [site] = island.world.burgerWorlds
  const id = joinGround(island), p = island.members.get(id).p
  Object.assign(p,{x:site.x,y:site.y,z:site.z+7.2})
  const step = (key,n)=>{
    for (let i=0;i<n;i++) {
      if (i%24===0) island.command(id,{revision:1,type:'input',keys:[key],pitch:0,yaw:0})
      island.advance()
    }
  }
  step('KeyW',40)
  assert.ok(p.z>site.z+6)
  assert.equal(nearbyDoor(island.world,p).id,doorId(site,0))
  island.command(id,{type:'interact',revision:1})
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[doorId(site,0)])
  step('KeyW',195)
  assert.ok(p.z>site.z-1.1 && p.z<site.z)
  assert.ok(Math.abs(p.y-site.y-.0625)<1e-6)
  step('KeyD',104)
  step('KeyW',79)
  assert.ok(p.x>site.x+3.5 && p.x<site.x+5)
  assert.ok(p.z<site.z-3.4)
  assert.ok(Math.abs(p.y-site.y-.0625)<1e-6)
})

test('village restaurant paths meet the entrance and the sign stays back from the curb',()=>{
  const world = generate('Meadow',{spacing:4,bungalows:0,cities:1,citySize:2,houses:6,burgerWorlds:2})
  assert.equal(world.burgerWorlds.length,2)
  for (const site of world.burgerWorlds) {
    const village = world.villages[site.village]
    const path = village.paths.find(path=>{
      const q = localPoint(site,path.x,path.z)
      return Math.abs(q.x)<.001 && Math.abs(q.z-path.length/2-burgerWorld.doors[0].z)<.001
    })
    assert.ok(path)
    assert.ok(path.length/2+localPoint(site,path.x,path.z).z>8.2+.3)
  }
})
