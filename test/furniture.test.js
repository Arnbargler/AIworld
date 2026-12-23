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
  assert.equal(mesh.attributes.position.count,inventory.parts.reduce((n,p)=>n+(p.shape==='round'?144:36),0))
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
  assert.deepEqual(scene.root.children.filter(mesh=>!mesh.name.startsWith("home-")).map(mesh=>mesh.name),['school','windows','closed-curtains','front-door','business OPEN','business CLOSED'])
  const shell = scene.root.getObjectByName('school')
  assert.ok(shell.isInstancedMesh)
  assert.equal(shell.count,2)
  assert.equal(shell.geometry.groups.length,0)

  const chair = localPoint(site,17.87,6.45)
  const aisle = localPoint(site,17.87,5.2)
  assert.ok(siteBlocked(site,chair.x,chair.z,.0625,undefined,.1))
  assert.ok(!siteBlocked(site,aisle.x,aisle.z,.0625,undefined,.1))
})

test('four domestic beds have distinct low-poly designs with the same centered footprint',()=>{
  const heights=[1.1,.98,1.12,1.02], counts=[120,108,180,120]
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`)
  for (let i=1;i<=4;i++) {
    const name='domesticBed'+i,make=furniture[name],bed=make()
    const geometry=model(name,0,bed.parts)
    geometry.computeBoundingBox()
    const {min,max}=geometry.boundingBox
    assert.equal(geometry.attributes.position.count/3,counts[i-1])
    assert.deepEqual(bed.walls,[{x:0,z:0,hx:.525,hz:1.05}])
    for (const [actual,expected] of [[min.x,-.525],[max.x,.525],[min.z,-1.05],[max.z,1.05],
      [min.y,0],[max.y,heights[i-1]]]) close(actual,expected)
    const coloured=make({finish:0x37598a,frame:'cedar',base:'oak',mattress:0xffffff,pillow:0xeeeeee})
    const colouredGeometry=model(name,0,coloured.parts)
    assert.deepEqual(colouredGeometry.attributes.position.array,geometry.attributes.position.array)
    assert.notDeepEqual(colouredGeometry.attributes.color.array,geometry.attributes.color.array)
    assert.ok(coloured.parts.some(p=>p.color===0x37598a))
    assert.throws(()=>make({width:0}),RangeError)
    assert.throws(()=>make({finish:'unknown'}),RangeError)
  }
  // The original patient bed and exam bed remain in the catalogue.
  assert.equal(furniture.bed().parts.length,6)
  assert.equal(furniture.examBed().parts.length,5)
})

test('resized domestic beds keep their geometric and walking bounds aligned under rotation',()=>{
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`)
  for (let i=1;i<=4;i++) for (const turn of [0,1,2,3]) {
    const name='domesticBed'+i
    const room=assembleModules([{name,x:3,z:-4,turn,options:{width:1.8,height:1.2,depth:2.4}}],furniture)
    const [wall]=room.walls
    const geometry=model(name,0,room.parts)
    geometry.computeBoundingBox()
    const {min,max}=geometry.boundingBox
    close(wall.x,3)
    close(wall.z,-4)
    close(wall.hx,turn%2 ? 1.2 : .9)
    close(wall.hz,turn%2 ? .9 : 1.2)
    close(min.x,wall.x-wall.hx)
    close(max.x,wall.x+wall.hx)
    close(min.z,wall.z-wall.hz)
    close(max.z,wall.z+wall.hz)
    close(min.y,0)
    close(max.y,1.2)
    assert.ok(flightGeometry(room).blocks(wall.x,.1,wall.z))
    assert.ok(!flightGeometry(room).blocks(wall.x,1.21,wall.z))
  }
})
