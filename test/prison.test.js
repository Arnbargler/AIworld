import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { settings } from '../client/settings.js'
import { ground } from '../client/ground.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { assembleModules } from '../client/assets/buildings/kit.js'
import { bungalow } from '../client/assets/buildings/bungalow.js'
import { prison, prisonLift, tower, prisonPlan, yardModules } from '../client/assets/buildings/prison.js'
import { doorId, localPoint, siteBlocked, blocksAircraft } from '../client/buildings.js'

test('five prisons have shared rendering batches and dry level lots clear of other structures',()=>{
  assert.equal(settings().prisons,0)
  for (const prisons of [-1,1.5,6]) assert.throws(()=>settings({prisons}),RangeError)
  const config = {prisons:5,bungalows:100,apartments1:20,houses:1000,cars:100,
    spacing:4,island:350,coast:100,lakeSize:5}
  const world = generate('hill',config)
  assert.equal(world.prisons.length,5)
  assert.deepEqual(world.prisons,generate('hill',config).prisons)
  assert.equal(world.bungalows.length,100)
  assert.equal(world.apartments.length,20)
  assert.ok(world.houses.length>=450&&world.houses.length<config.houses,'driveway pads now need more dry land')
  assert.equal(world.props.filter(p=>p.type==='car').length,100)
  for (const site of world.prisons) {
    for (const x of [-16,16]) for (const z of [-16,16]) {
      assert.equal(ground(world.heights,site.x+x,site.z+z),site.y)
      assert.ok(site.y>ground(world.levels,site.x+x,site.z+z))
    }
    for (const p of world.props) assert.ok(Math.max(Math.abs(p.x-site.x),Math.abs(p.z-site.z))>=19)
    const angle = site.turn*Math.PI/2
    const dx = 6*(Math.cos(angle)+Math.sin(angle))
    const dz = 6*(Math.cos(angle)-Math.sin(angle))
    assert.equal(blocksAircraft(world,site.x-dx,site.y+tower.top,site.z-dz),false)
    assert.ok(blocksAircraft(world,site.x+dx,site.y+tower.top,site.z+dz))
    for (const [x,z] of [[-16,0],[16,0],[0,-12],[-8,12],[14,12]])
      assert.ok(siteBlocked(site,x,z,prisonLift))
  }
  const scene = buildingScene(world)
  const gates = scene.root.getObjectByName('sliding-gate')
  assert.equal(gates.count,5)
  assert.equal(scene.root.getObjectByName('prison').count,5)
  const pose = new T.Matrix4()
  gates.getMatrixAt(0,pose)
  const closed = localPoint(world.prisons[0],pose.elements[12],pose.elements[14])
  scene.sync([doorId(world.prisons[0],0)])
  gates.getMatrixAt(0,pose)
  const open = localPoint(world.prisons[0],pose.elements[12],pose.elements[14])
  assert.ok(Math.abs(open.x-closed.x+5.3)<.001 && Math.abs(open.z-closed.z)<.001)
})

function visit(x,z) {
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:0,prisons:1})
  const id = joinGround(island), p = island.members.get(id).p
  const b = island.world.prisons[0]
  Object.assign(p,{x:b.x+x,y:b.y,z:b.z+z})
  const use = ()=>island.command(id,{type:'interact',revision:1})
  function move(key,metres) {
    for (let i=0;i<Math.round(metres*24);i++) {
      if (i%24===0) island.command(id,{revision:1,type:'input',keys:[key],pitch:0,yaw:0})
      const prev = p.y
      island.advance()
      assert.ok(Math.abs(p.y-prev)<.2,'no abrupt floor changes')
    }
  }
  function at(x,z,h=0) {
    const actual = [p.x-b.x,p.z-b.z,p.y-b.y-prisonLift]
    assert.ok(Math.hypot(actual[0]-x,actual[1]-z,actual[2]-h)<.05,JSON.stringify(actual))
  }
  return {island,b,p,move,use,at}
}

test('a shared sliding gate protects the yard, and stairs reach the observation deck in both directions',()=>{
  const {island,b,p,move,use,at} = visit(0,13)
  assert.equal(island.snapshot().players[0].fixture,'gate')
  assert.ok(siteBlocked(b,0,11.52,0))
  use()
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[doorId(b,0)])
  move('KeyW',1.5)
  use()
  assert.equal(island.openDoors.size,1)
  move('KeyW',16.5)
  at(0,-5)
  move('KeyS',14)
  move('KeyD',5)
  at(5,9,.0625)
  move('KeyW',2)
  for (let i=0;i<3;i++) {
    move('KeyW',5)
    at(5,2,3.5*i+1.75)
    move('KeyD',2)
    move('KeyS',5)
    at(7,7,3.5*(i+1))
    if (i<2) move('KeyA',2)
  }
  move('KeyD',2.5)
  move('KeyW',6)
  at(9.5,1,tower.top)
  move('KeyS',6)
  move('KeyA',2.5)
  for (let i=3;i>0;i--) {
    move('KeyW',5)
    move('KeyA',2)
    move('KeyS',5)
    at(5,7,i===1 ? .0625 : 3.5*(i-1))
    if (i>1) move('KeyD',2)
  }
  move('KeyS',2)
  move('KeyA',5)
  at(0,9)
  assert.ok(p.grounded)
})

test('checkpoint access works independently from the sliding gate',()=>{
  const {island,b,move,use,at} = visit(7.2,13)
  use()
  assert.deepEqual(island.snapshot().openDoors,[doorId(b,1)])
  move('KeyW',4)
  at(7.2,9,.0625)
  move('KeyA',7.2)
  at(0,9)
  assert.ok(siteBlocked(b,0,11.52,0,island.openDoors))
})

test('plain placements combine a bungalow with relocated checkpoint and tower modules',()=>{
  const plan = JSON.parse(JSON.stringify(prisonPlan))
  const towerSite = {name:'tower',x:-20}
  const building = assembleModules([towerSite,{name:'checkpoint',x:20,z:4},{name:'bungalow'}],
    {...yardModules,bungalow})
  assert.ok(building.elevation(-21,-2,0)>0)
  assert.equal(building.elevation(20,4,0),.0625)
  assert.ok(building.cameraBlocked(-20,2,1,0))
  assert.equal(building.doors[0].z,7)
  assert.deepEqual(building.doors[1],bungalow.doors[0])
  assert.equal(building.panes.length,yardModules.checkpoint.panes.length+bungalow.panes.length)
  const post = plan.find(p=>p.name==='guardPost')
  post.x = -20
  const relocated = assembleModules([post],yardModules)
  assert.equal(relocated.doors[0].z,12)
  assert.equal(relocated.elevation(-20,9,0),.0625)
  assert.ok(relocated.elevation(-21,4,0)>0)
  assert.equal(prisonPlan.find(p=>p.name==='guardPost').x,6)
})


test('prison gate and all doors can only be opened by NPCs employed at that prison',()=>{
  const island=new Island();island.build('Meadow',{spacing:4,bungalows:0,prisons:1})
  const site=island.world.prisons[0],p={x:site.x,y:site.y,z:site.z}
  const npc=job=>({p,record:{species:'human',job:job?{id:job}:undefined}})
  const guard=npc('prison:'+site.id+':Guard'),visitor=npc('policeStation:0:Officer')
  const otherGuard=npc('prison:'+(site.id+1)+':Guard')
  for(const [index,door] of prison.doors.entries()) {
    const target={site,door,id:doorId(site,index)}
    for(const actor of [npc(),visitor,otherGuard]) {
      assert.equal(island.canOpenDoor(target,actor),false)
      assert.equal(island.setDoor(target,true,actor),false)
      assert.equal(island.setDoor(target,true,actor,true),false,'route rollback cannot bypass prison permission')
    }
    assert.ok(island.setDoor(target,true,guard),'even off-shift a guard can open their own prison')
    assert.ok(island.setDoor(target,false))
    assert.ok(island.setDoor(target,true,{p}),'human sandbox access is unchanged')
    assert.ok(island.setDoor(target,false))
  }
})
