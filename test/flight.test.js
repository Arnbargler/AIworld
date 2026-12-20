import { parkAircraft } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { blocksAircraft, landingHeight, doorId } from '../client/buildings.js'
import { assembleModules } from '../client/assets/buildings/kit.js'
import { flightGeometry } from '../client/assets/buildings/collision.js'
import { prisonLift, yardModules } from '../client/assets/buildings/prison.js'
import { tick } from '../client/movement.js'

test('two riders fly from spawn into the prison, exit, reboard and take off',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4,prisons:1})
  const pilot = island.join(), passenger = island.join()
  const aircraft = parkAircraft(island,pilot), yard = island.world.prisons[0]
  const use = id=>island.command(id,{revision:1,type:'interact'})
  const dx = aircraft.x-yard.x+6, dz = aircraft.z-yard.z+4
  const yaw = Math.atan2(dx,dz)
  function fly(steps,keys) {
    for (let i=0;i<steps;i++) {
      if (i%24===0) island.command(pilot,{revision:1,type:'input',keys,yaw,pitch:0})
      island.advance()
    }
  }
  Object.assign(island.members.get(passenger).p,{x:aircraft.x+2.5,y:aircraft.y,z:aircraft.z})
  use(passenger)
  assert.equal(aircraft.passenger,passenger)
  fly(330,['Space'])
  fly(Math.round(Math.hypot(dx,dz)/(32*tick)),['KeyW'])
  fly(200,[])
  fly(450,['ShiftLeft'])
  assert.ok(Math.hypot(aircraft.x-yard.x+6,aircraft.z-yard.z+4)<.2)
  assert.equal(aircraft.y,yard.y+prisonLift)
  assert.ok(aircraft.grounded)
  use(passenger)
  use(pilot)
  for (const p of island.snapshot().players) {
    assert.equal(p.vehicleId,null)
    assert.equal(p.y,aircraft.y)
    assert.ok(p.grounded)
  }
  use(pilot)
  use(passenger)
  fly(130,['Space'])
  assert.equal(aircraft.passenger,passenger)
  assert.ok(!aircraft.grounded && aircraft.y>yard.y+8)
})

test('flight clearance follows rotated walls, wires, gate, checkpoint, deck and mast',()=>{
  for (const turn of [0,1,2,3]) {
    const site = {id:0,type:'prison',x:32,y:11,z:40,turn}
    const world = {prisons:[site]}
    const angle = turn*Math.PI/2, c = Math.cos(angle), s = Math.sin(angle)
    const x = (u,v)=>site.x+c*u+s*v, z = (u,v)=>site.z-s*u+c*v
    const hit = (u,v,h,open)=>blocksAircraft(world,x(u,v),site.y+prisonLift+h,z(u,v),open)
    assert.equal(landingHeight(world,x(-6,-4),z(-6,-4),site.y),site.y+prisonLift)
    for (let i=0;i<=180;i++) assert.equal(hit(-6,-4,i/10),false)
    assert.ok(hit(-16,0,5.2))
    assert.equal(hit(-16,0,5.4),false)
    assert.ok(hit(-13,0,0),'main rotor reaches the wall before the skids')
    assert.ok(hit(0,11.52,0))
    assert.ok(hit(0,11.52,0,new Set([doorId(site,0)])),'the open gate is too narrow for the rotor')
    assert.ok(hit(6,9,1))
    assert.ok(hit(6,6,13))
    assert.ok(hit(3,2,16))
    assert.equal(hit(3,2,17),false)
    assert.equal(hit(-1,0,0),false,'clear beneath the edge of the deck')
    assert.ok(hit(-1,0,9),'rotor cannot rise through the deck')
    assert.ok(hit(-15.75,-11.75,6.6))
  }
})

test('flight bounds move with individual modules, while paint leaves a landing surface clear',()=>{
  const shape = flightGeometry(assembleModules([
    {name:'court'},{name:'floodlight',x:-8,z:2},{name:'checkpoint',x:7,z:-4}
  ],yardModules))
  assert.equal(shape.landing(5,9),0)
  assert.equal(shape.blocks(5,0,9),false)
  assert.equal(shape.landing(20,0),undefined)
  assert.ok(shape.blocks(-8,6,2))
  assert.ok(shape.blocks(7,2,-4))
  assert.equal(shape.blocks(7,4,-4),false)
  assert.equal(shape.blocks(0,2,0),false)
})
