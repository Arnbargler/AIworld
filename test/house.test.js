import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { ground } from '../client/ground.js'
import { blocksAircraft, doorId, localPoint, nearbyDoor, siteAt, siteBlocked } from '../client/buildings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { catalogue } from '../client/assets/catalogue.js'
import { settings, roadWidth, sidewalkWidth } from '../client/settings.js'
import { houseSites } from '../client/assets/buildings/low-rise-sites.js'

test('compact houses are level, solid, rotatable building sites at all grid spacings',()=>{
  assert.ok(!Object.hasOwn(catalogue,'house'))
  for (const spacing of [1,2,4]) {
    const world = generate('Meadow',{spacing,houses:1000,bungalows:1})
    assert.equal(world.houses.length,1000)
    assert.ok(!world.props.some(p=>p.type==='house'))
    assert.ok(world.houses.some(b=>b.yaw!==undefined && Math.abs(Math.sin(2*b.yaw))>.1))
    for (const site of world.houses) {
      for (const dx of [-4,4]) for (const dz of [-4,4]) {
        assert.equal(ground(world.heights,site.x+dx,site.z+dz),site.y)
        assert.equal(siteAt(world,site.x+dx,site.z+dz),site)
      }
    }
    const site = world.houses[0]
    assert.equal(site.x,24)
    assert.ok(blocksAircraft(world,site.x,site.y+2,site.z))
    assert.ok(!blocksAircraft(world,site.x,site.y+6,site.z))
    assert.ok(siteBlocked(site,0,4,0,new Set([0])))
    assert.ok(!siteBlocked(site,0,4,0,new Set([doorId(site,0)])))
    assert.ok(siteBlocked(site,2.5,4,0,new Set([doorId(site,0)])))
  }
})

test('walk through a shared front door into the main room, bedroom, bathroom and kitchen',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:0,houses:1})
  const id = joinGround(island), p = island.members.get(id).p
  const b = island.world.houses[0]
  // Isolate the authored floor plan and door from randomly installed props.
  // Generated furniture has its own collision-aware route tests.
  b.amenities=[]
  const scene = buildingScene(island.world)
  assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith('home-')&&mesh.name!=='television screens').length,4)
  const move = (key,steps)=>{
    for (let i=0;i<steps;i++) {
      if (i%24===0) island.command(id,{revision:1,type:'input',keys:[key],pitch:0,yaw:0})
      island.advance()
    }
  }
  Object.assign(p,{x:b.x,y:b.y,z:b.z+5})
  move('KeyW',40)
  assert.ok(p.z>b.z+4)
  island.command(id,{type:'interact',revision:1})
  joinGround(island)
  const opened = island.snapshot().openDoors
  assert.deepEqual(opened,[doorId(b,0)])
  assert.ok(scene.sync(opened))
  const doors = scene.root.getObjectByName('front-door')
  assert.ok(Math.abs(doors.instanceMatrix.array[0])<.001)
  move('KeyW',72)
  assert.equal(p.y,b.y+.0625)
  move('KeyA',40)
  move('KeyW',80)
  assert.ok(p.x<b.x-1 && p.z<b.z-1)
  move('KeyS',80)
  move('KeyD',77)
  move('KeyW',80)
  assert.ok(p.x>b.x+1 && p.z<b.z-1)
  move('KeyS',80)
  move('KeyD',28)
  assert.ok(p.x>b.x+2.5 && p.z>b.z+1)
})

test('House2 has its own count, render batches and shared front door',()=>{
  assert.equal(settings().houses2,0)
  assert.throws(()=>settings({houses2:1001}),RangeError)
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:0,houses:1,houses2:1})
  const world = island.world
  const [first] = world.houses, [second] = world.houses2
  second.amenities=[] // scripted straight-line shell traversal
  assert.equal(first.id,second.id)
  assert.notEqual(doorId(first,0),doorId(second,0))
  assert.equal(second.turn,0)
  const scene = buildingScene(world)
  assert.equal(scene.root.getObjectByName('house1').count,1)
  assert.equal(scene.root.getObjectByName('house2').count,1)
  assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith('home-')&&mesh.name!=='television screens').length,8)
  assert.ok(blocksAircraft(world,second.x,second.y+2,second.z))
  assert.ok(!blocksAircraft(world,second.x,second.y+5,second.z))
  const {entryX,doorZ:front} = houseSites.house2
  const id = joinGround(island), p = island.members.get(id).p
  Object.assign(p,{x:second.x+entryX,y:second.y,z:second.z+front+1})
  assert.equal(nearbyDoor(world,p).id,doorId(second,0))
  const step = (key,n)=>{
    for (let i=0;i<n;i++) {
      if (i%24===0) island.command(id,{revision:1,type:'input',keys:[key],pitch:0,yaw:0})
      island.advance()
    }
  }
  step('KeyW',30)
  assert.ok(p.z>second.z+front)
  island.command(id,{type:'interact',revision:1})
  joinGround(island)
  const open = island.snapshot().openDoors
  assert.deepEqual(open,[doorId(second,0)])
  assert.ok(scene.sync(open))
  const leaves = scene.root.children.filter(mesh=>mesh.name==='front-door')
  assert.ok(Math.abs(leaves[0].instanceMatrix.array[0]-1)<.001)
  assert.ok(Math.abs(leaves[1].instanceMatrix.array[0])<.001)
  step('KeyW',133)
  assert.ok(p.z<second.z-1.5 && p.z>second.z-3.4)
  assert.equal(p.y,second.y+.0625)
  step('KeyS',68)
  step('KeyD',103)
  step('KeyW',70)
  assert.ok(p.x>second.x+1.8 && p.x<second.x+3.1 && p.z<second.z-1.5)
  assert.equal(p.y,second.y+.0625)
})

test('both compact houses join villages and paths line up with their entrances',()=>{
  const world = generate('Meadow',{spacing:4,bungalows:0,cities:1,citySize:2,houses:4,houses2:4})
  assert.equal(world.houses.length,4)
  assert.equal(world.houses2.length,4)
  for (const site of [...world.houses,...world.houses2]) {
    const v = world.villages[site.village]
    const {entryX,doorZ:front} = houseSites[site.type]
    const path = v.paths.find(p=>{
      const q = localPoint(site,p.x,p.z)
      return Math.abs(q.x-entryX)<.001 && Math.abs(q.z-p.length/2-front)<.001
    })
    assert.ok(path)
    const x = path.x+Math.sin(site.yaw)*path.length/2
    const z = path.z+Math.cos(site.yaw)*path.length/2
    assert.ok(v.roads.some(road=>{
      const c = Math.cos(road.angle), s = Math.sin(road.angle)
      const across = Math.abs((z-road.z)*c-(x-road.x)*s)
      const along = (x-road.x)*c+(z-road.z)*s
      return Math.abs(across-roadWidth/2-sidewalkWidth)<.001 && Math.abs(along)<road.length/2
    }))
  }
})
