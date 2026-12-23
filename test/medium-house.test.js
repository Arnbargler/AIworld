import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { ground } from '../client/ground.js'
import { blocksAircraft, doorElevation, doorId, nearbyDoor, siteAt, siteBlocked, walkingHeight } from '../client/buildings.js'
import { mediumHouse1, mediumHouse1Plan } from '../client/assets/buildings/medium-house1.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { compilePlan } from '../client/assets/buildings/kit.js'
import { settings } from '../client/settings.js'

test('double-hung windows are reusable components of X and Z wall runs',()=>{
  const make = (axis,style)=>compilePlan({
    ...mediumHouse1Plan,ceilingLights:[],walls:[{axis,at:3,start:-3,end:3,exterior:true,
      openings:[{kind:'window',center:0,width:1.4,style}]}]
  })
  for (const axis of ['x','z']) {
    const standard = make(axis,'standard'), sash = make(axis,'double-hung')
    assert.deepEqual(sash.walls,standard.walls)
    assert.equal(sash.panes.length,1)
    assert.ok(sash.parts.length>standard.parts.length)
    assert.throws(()=>make(axis,'unknown'),RangeError)
  }
})

test('Medium house 1 is graded, lit and included in village and population counts',()=>{
  assert.equal(settings().mediumHouses1,0)
  const world = generate('Meadow',{spacing:4,bungalows:0,mediumHouses1:2})
  assert.equal(world.mediumHouses1.length,2)
  const [site] = world.mediumHouses1
  assert.equal(siteAt(world,site.x,site.z),site)
  assert.ok(Math.abs(ground(world.heights,site.x+4.2,site.z+3.9)-site.y)<1e-6)
  assert.ok(blocksAircraft(world,site.x,site.y+4,site.z))
  assert.ok(!blocksAircraft(world,site.x,site.y+9,site.z))
  const scene = buildingScene(world)
  assert.equal(scene.root.getObjectByName('medium-house-1').count,2)
  assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith('home-')&&mesh.name!=='television screens').length,4)
  assert.ok(scene.fixtures.some(f=>f.site===site && f.position.y>site.y+6))
  assert.equal(world.population.residences.find(r=>r.building==='mediumHouse1:0').capacity,3)

  const village = generate('Meadow',{
    spacing:4,bungalows:0,cities:2,citySize:2,houses:6,mediumHouses1:1,mediumHouses1PerVillage:true
  })
  assert.equal(village.villages.length,2)
  assert.deepEqual(village.mediumHouses1.map(s=>s.village),[0,1])
})

test('walk through the house, climb to both bedrooms and descend the same stairs',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:0,mediumHouses1:1})
  const [site] = island.world.mediumHouses1
  site.amenities=[] // authored staircase and room traversal, without generated props
  const id = joinGround(island), p = island.members.get(id).p
  const upper = doorElevation(mediumHouse1.doors[2])
  Object.assign(p,{x:site.x,z:site.z+4.9,y:site.y})
  const use = ()=>island.command(id,{revision:1,type:'interact'})
  function move(key,steps) {
    for (let i=0;i<steps;i++) {
      if (i%24===0) island.command(id,{revision:1,type:'input',keys:[key],yaw:0,pitch:0})
      const y = p.y
      island.advance()
      assert.ok(Math.abs(y-p.y)<.19,'abrupt height change at '+JSON.stringify([p.x-site.x,p.z-site.z,p.y-site.y]))
    }
  }
  function at(x,z,height) {
    const error = Math.hypot(p.x-site.x-x,p.z-site.z-z,p.y-site.y-height)
    assert.ok(error<.07,JSON.stringify([p.x-site.x,p.z-site.z,p.y-site.y]))
  }
  use()
  move('KeyW',70)
  move('KeyD',66)
  move('KeyW',67)
  assert.equal(nearbyDoor(island.world,p).id,doorId(site,1))
  use()
  move('KeyW',39)
  at(2.75,-2.43,.0625)
  move('KeyS',106)
  move('KeyA',82)
  at(-.667,1.983,.0625)
  move('KeyW',112)
  at(-.667,-2.683,(upper+.0625)/2)
  move('KeyD',32)
  move('KeyS',104)
  at(.667,1.65,upper)
  move('KeyD',50)
  assert.equal(nearbyDoor(island.world,p).id,doorId(site,3))
  use()
  move('KeyW',62)
  at(2.75,-.933,upper)
  move('KeyS',62)
  move('KeyA',132)
  assert.equal(nearbyDoor(island.world,p).id,doorId(site,2))
  use()
  move('KeyW',62)
  at(-2.75,-.933,upper)
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[0,1,3,2].map(i=>doorId(site,i)))
  move('KeyS',62)
  move('KeyD',82)
  move('KeyW',104)
  at(.667,-2.683,(upper+.0625)/2)
  move('KeyA',32)
  move('KeyS',112)
  at(-.667,1.983,.0625)
  assert.ok(siteBlocked(site,0,1.02,upper))
  assert.equal(walkingHeight(site,-3.5,-2,upper),upper)

  const scene = buildingScene(island.world)
  scene.sync(island.snapshot().openDoors)
  const door = scene.root.getObjectByName('front-door'), matrix = new T.Matrix4()
  door.getMatrixAt(2,matrix)
  assert.ok(Math.abs(matrix.elements[13]-site.y-upper)<1e-5)
})
