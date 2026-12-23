import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { compilePlan } from '../client/assets/buildings/kit.js'
import { addHomeDriveway } from '../client/assets/buildings/home-driveways.js'
import { bungalowSite } from '../client/assets/buildings/low-rise-sites.js'
import { bungalowPlan, bungalow } from '../client/assets/buildings/bungalow.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { ground } from '../client/ground.js'
import { blockedAt, localPoint } from '../client/buildings.js'

test('the editable plan compiles consistently and rejects overlapping openings',()=>{
  const plan = JSON.parse(JSON.stringify(bungalowPlan))
  assert.deepEqual(addHomeDriveway(compilePlan(plan),bungalowSite),bungalow)
  plan.walls[0].openings[0].center = 0
  assert.throws(()=>compilePlan(plan),RangeError)
  assert.ok(blockedAt(5,6,true))
  assert.ok(!blockedAt(0,6,true))
  for (const x of [-4,0,4]) assert.ok(!blockedAt(x,-1,false))
})

test('bungalows have level pads and shared batches at maximum density',()=>{
  const config = {spacing:4,bungalows:100,houses:1000,cars:100,island:350,coast:100,lakeSize:5}
  const world = generate('hill',config)
  assert.equal(world.bungalows.length,100)
  assert.ok(world.houses.length>=500&&world.houses.length<config.houses,'minimum-radius island cannot fit its former maximum with driveways')
  assert.equal(world.props.filter(p=>p.type==='car').length,config.cars)
  assert.deepEqual(world.bungalows,generate('hill',config).bungalows)
  const scene = buildingScene(world)
  const children = scene.root.children.filter(mesh=>!mesh.name.startsWith('home-')&&mesh.name!=='television screens')
  assert.equal(children.length,8)
  for (const mesh of children) {
    assert.equal(mesh.count,children.indexOf(mesh)<4 ? 100 : world.houses.length)
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
  }
  const doors = scene.root.getObjectByName('front-door')
  const m = new T.Matrix4()
  for (const b of world.bungalows) {
    for (const x of [-9,9]) for (const z of [-9,9])
      assert.equal(ground(world.heights,b.x+x,b.z+z),b.y)
    doors.getMatrixAt(b.id,m)
    const pt = new T.Vector3(.8,0,0).applyMatrix4(m)
    const local = localPoint(b,pt.x,pt.z)
    assert.ok(Math.hypot(local.x,local.z-6)<.0001)
  }
  assert.ok(scene.sync([0]))
  doors.getMatrixAt(0,m)
  const pt = new T.Vector3(.8,0,0).applyMatrix4(m)
  assert.ok(Math.abs(localPoint(world.bungalows[0],pt.x,pt.z).z-5.2)<.0001)
  assert.equal(scene.sync([0]),false)
})

test('players share doors, cannot close them on each other and can walk through rooms',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:1})
  const a = joinGround(island), p = island.members.get(a).p
  const home = island.world.bungalows[0]
  const use = id=>island.command(id,{type:'interact',revision:1})
  const move = (key,n)=>{
    for (let i=0;i<n;i++) {
      if (i%30===0) island.command(a,{revision:1,type:'input',keys:[key],pitch:0,yaw:0})
      island.advance()
    }
  }
  assert.deepEqual(island.snapshot().openDoors,[])
  Object.assign(p,{x:home.x,y:home.y,z:home.z+8})
  move('KeyW',60)
  assert.ok(p.z>home.z+6)
  use(a)
  const guest = joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[0])
  Object.assign(island.members.get(guest).p,{x:home.x,z:home.z+7.5})
  move('KeyW',9)
  use(guest)
  assert.deepEqual(island.snapshot().openDoors,[0])
  move('KeyW',70)
  use(guest)
  assert.deepEqual(island.snapshot().openDoors,[])
  assert.equal(p.y,home.y+.0625)
  move('KeyW',180)
  assert.ok(p.z<home.z-3 && p.z>home.z-6)
  move('KeyD',100)
  assert.ok(p.x<home.x+2 && p.x>home.x+1)
  island.build('Empty',{spacing:4,bungalows:0})
  assert.deepEqual(island.world.bungalows,[])
})

test('the camera shortens its reach at walls and switches to first person in tight spaces',()=>{
  const world = generate('Meadow',{spacing:4,bungalows:1})
  const scene = buildingScene(world)
  const {x,y,z} = world.bungalows[0]
  const eye = new T.Vector3(x+10,y+1.5,z+2)
  assert.equal(scene.limitCamera({x:x+6,y,z:z+2},eye),false)
  assert.ok(eye.x<x+8 && eye.x>x+7)
  eye.x = x+10
  assert.equal(scene.limitCamera({x:x+7.5,y,z:z+2},eye),true)
})
