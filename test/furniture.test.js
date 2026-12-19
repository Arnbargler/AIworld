import test from 'node:test'
import assert from 'node:assert/strict'
import { furniture } from '../client/assets/buildings/furniture.js'
import { assembleModules } from '../client/assets/buildings/kit.js'
import { flightGeometry } from '../client/assets/buildings/collision.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { model } from '../client/assets/models.js'
import { localPoint, siteBlocked } from '../client/buildings.js'

test('furniture factories compile with their default dimensions and finishes',()=>{
  const layout = Object.keys(furniture).map(name=>({name}))
  const inventory = assembleModules(layout,furniture)
  assert.ok(Object.values(furniture).every(make=>make().parts.length>0))
  const mesh = model('furniture',0,inventory.parts)
  assert.equal(mesh.attributes.position.count,inventory.parts.length*36)
  assert.ok(mesh.attributes.position.array.every(Number.isFinite))
  assert.throws(()=>furniture.medicalCart({width:0}),RangeError)
  assert.throws(()=>furniture.computerTerminal({baseY:-1}),RangeError)
  assert.throws(()=>furniture.officeChair({finish:'missing'}),RangeError)
  assert.throws(()=>furniture.desk({thickness:.09}),RangeError)
})

test('repeated furniture assemblies rotate their offsets, parts and walking bounds together',()=>{
  const chair = {name:'chair',x:4,z:-3,options:{width:.84,depth:.84,finish:0x28466b}}
  const seat = assembleModules(JSON.parse(JSON.stringify([chair])),furniture)
  const scene = assembleModules([
    {name:'seat',x:10,z:5,turn:1},
    {name:'seat',x:-10,z:-5,turn:3}
  ],{seat})
  assert.deepEqual(scene.walls,[{x:7,z:1,hx:.48,hz:.42},{x:-7,z:-1,hx:.48,hz:.42}])
  assert.deepEqual(scene.parts[1].position,[7.4,.61,1])
  assert.deepEqual(scene.parts[3].position,[-7.4,.61,-1])
  assert.equal(scene.parts[1].yaw,Math.PI/2)
  assert.equal(scene.parts[3].yaw,3*Math.PI/2)
  assert.equal(scene.parts[1].color,0x28466b)
  assert.deepEqual(seat.walls,[{x:4,z:-3,hx:.42,hz:.48}])

  const geometry = model('chair',0,scene.parts.slice(0,2))
  geometry.computeBoundingBox()
  const {min,max} = geometry.boundingBox
  const {x,z,hx,hz} = scene.walls[0]
  assert.ok(Math.abs(max.x-(x+hx))<1e-6)
  assert.ok(Math.abs(min.z-(z-hz))<1e-6)
  assert.ok(Math.abs(max.z-(z+hz))<1e-6)
})

test('aircraft collision follows the rotated furniture mesh and clears it above the fixture',()=>{
  const place = turn=>flightGeometry(assembleModules([
    {name:'bench',x:6,z:8,turn,options:{width:4.9}}
  ],furniture))
  const straight = place(0), rotated = place(1)
  assert.ok(straight.blocks(9.5,.1,8))
  assert.ok(!rotated.blocks(9.5,.1,8))
  assert.ok(!straight.blocks(6,.1,11.5))
  assert.ok(rotated.blocks(6,.1,11.5))
  assert.ok(!rotated.blocks(6,1,8))
})

test('classroom chairs block walking in a rotated school and share the shell batch',()=>{
  const site = {type:'school',id:0,x:20,y:1,z:10,turn:1}
  const world = {schools:[site,{...site,id:1,x:-20,turn:0}],bungalows:[],apartments:[],prisons:[]}
  const scene = buildingScene(world)
  assert.deepEqual(scene.root.children.map(mesh=>mesh.name),['school','windows','front-door'])
  const shell = scene.root.getObjectByName('school')
  assert.ok(shell.isInstancedMesh)
  assert.equal(shell.count,2)
  assert.equal(shell.geometry.groups.length,0)

  const chair = localPoint(site,17.87,6.45)
  const aisle = localPoint(site,17.87,5.2)
  assert.ok(siteBlocked(site,chair.x,chair.z,.0625,undefined,.1))
  assert.ok(!siteBlocked(site,aisle.x,aisle.z,.0625,undefined,.1))
})
