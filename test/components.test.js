import test from 'node:test'
import assert from 'node:assert/strict'
import { components } from '../client/assets/buildings/components.js'
import { assembleModules, compilePlan } from '../client/assets/buildings/kit.js'
import { bungalowPlan } from '../client/assets/buildings/bungalow.js'
import { model } from '../client/assets/models.js'
import { doorHit } from '../client/buildings.js'

test('catalogue defaults compile and a finish swap preserves geometry',()=>{
  for (const make of Object.values(components)) {
    const mesh = model('component',0,make().parts)
    assert.ok(mesh.attributes.position.count>0)
    assert.ok(mesh.attributes.position.array.every(Number.isFinite))
  }
  const wall = finish=>components.retainingWall({finish})
  const a = wall('buff-brick'), b = wall('blue-siding')
  assert.deepEqual(a.walls,b.walls)
  const attrs = item=>model('wall',0,item.parts).attributes
  assert.deepEqual(attrs(a).position.array,attrs(b).position.array)
  assert.notDeepEqual(attrs(a).surface.array,attrs(b).surface.array)
  assert.throws(()=>components.column({finish:'missing'}),RangeError)
  assert.throws(()=>components.column({width:-1}),RangeError)
})

test('quarter turns rotate collision, walkable slope and render parts together',()=>{
  const data = [{name:'ramp',turn:1,x:10,z:5},{name:'retainingWall',turn:3,x:1,z:2}]
  const scene = assembleModules(JSON.parse(JSON.stringify(data)),components)
  assert.equal(scene.elevation(12,5,0),.2)
  assert.equal(scene.elevation(12,7,0),0)
  assert.equal(scene.walls[0].hz,2)
  assert.equal(scene.walls[0].hx,.175)
  const mesh = model('ramp',0,[scene.parts[0]])
  const pos = mesh.attributes.position
  for (const x of [10,14]) {
    const end = Array.from({length:pos.count},(_,i)=>i).filter(i=>Math.abs(pos.getX(i)-x)<.001)
    assert.ok(end.length && end.every(i=>Math.abs(pos.getY(i)-scene.elevation(x,5,0))<.001))
  }
  assert.throws(()=>assembleModules([{name:'beam',turn:4}],components),RangeError)
})

test('side wall door and rotated slider collide at the rendered pose',()=>{
  const panel = kind=>compilePlan({...bungalowPlan,roof:null,walls:[
    {axis:'z',at:2,start:-3,end:3,openings:[{kind,width:1.6,center:0}]}
  ]})
  const d = panel('door').doors[0]
  assert.ok(doorHit(2,0,false,.3,d))
  assert.ok(!doorHit(2,0,true,.3,d))
  const slider = assembleModules([{name:'wall',turn:2}],{wall:panel('sliding')}).doors[0]
  assert.ok(doorHit(slider.x,0,false,.3,slider))
  assert.ok(!doorHit(slider.x,0,true,.3,slider))
  assert.ok(doorHit(slider.x,-1.6,true,.3,slider))
})
