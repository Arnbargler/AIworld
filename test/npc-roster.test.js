import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { settings } from '../client/settings.js'
import { avatarModels,residentRoster } from '../npc-roster.js'
import { createNpcModel,spawnCharacters,roamingCharacter } from '../client/npcs.js'
import { ground } from '../client/ground.js'

const models=Object.values(avatarModels).flat()
const humans=roster=>roster.filter(n=>n.species==='human')
const config={spacing:4,lakes:0,bungalows:0}
const meshParts=rig=>{
  const parts=[]
  rig.root.traverse(o=>{if(o.isMesh&&o!==rig.shadow) parts.push(o)})
  return parts
}
const colors=parts=>parts.map(o=>o.material.color.getHex())
const triangles=parts=>parts.reduce((sum,p)=>sum+(p.geometry.index??p.geometry.attributes.position).count/3,0)

test('population Generate setting accepts zero through 1000 people, defaults to 20 and rejects invalid input',()=>{
  assert.equal(settings().population,20)
  assert.equal(settings({population:'1000'}).population,1000)
  assert.equal(settings({population:0}).population,0)
  for(const value of [-1,1.5,1001,'invalid','1.5',false,null,{}])
    assert.throws(()=>settings({population:value}),RangeError)
})

test('1000 independent residents reuse twenty-two avatar templates with unique IDs, names and seeded palettes',()=>{
  const full=humans(residentRoster('Meadow',1000))
  const again=humans(residentRoster('Meadow',1000))
  const other=humans(residentRoster('Other',1000))
  assert.equal(full.length,1000)
  assert.deepEqual(full,again)
  assert.notDeepEqual(full,other)
  assert.deepEqual(full.map(n=>n.id),other.map(n=>n.id))
  assert.equal(new Set(full.map(n=>n.id)).size,1000)
  assert.equal(new Set(full.map(n=>n.name)).size,1000)
  assert.deepEqual(new Set(full.map(n=>n.model)),new Set(models))
  for(const gender of ['female','male']) {
    const first=full.filter(n=>n.gender===gender).slice(0,11).map(n=>n.model)
    assert.deepEqual(new Set(first),new Set(avatarModels[gender]))
    assert.notDeepEqual(first,other.filter(n=>n.gender===gender).slice(0,11).map(n=>n.model))
    const next=full.filter(n=>n.gender===gender).slice(11,22).map(n=>n.model)
    assert.deepEqual(new Set(next),new Set(first))
  }
  const byId=new Map(full.map(n=>[n.id,n]))
  for(const count of [1,13,20,21,22,23,39,100,999]) {
    const roster=humans(residentRoster('Meadow',count))
    assert.equal(roster.length,count)
    // Growing the population cannot rename or recolour an existing ID.
    for(const resident of roster) assert.deepEqual(resident,byId.get(resident.id))
  }
  for(const model of models) {
    const copies=full.filter(n=>n.model===model)
    assert.ok([45,46].includes(copies.length))
    assert.deepEqual(copies[0].appearance,{})
    assert.equal(new Set(copies.map(n=>JSON.stringify(n.appearance))).size,copies.length)
    assert.ok(new Set(copies.slice(1).map(n=>n.appearance.hair)).size>1)
    assert.ok(new Set(copies.slice(1).map(n=>n.appearance.top)).size>1)
  }
})

test('world population is independent of physical home capacity, including zero and undersupplied housing',()=>{
  const w=generate('Meadow',{...config,population:1000,houses:1,pubs:1})
  const roster=humans(w.population.npcs)
  assert.equal(roster.length,1000)
  assert.equal(w.population.npcs.length,1002)
  assert.equal(roster.filter(n=>n.home).length,2)
  assert.equal(roster.filter(n=>n.home===null).length,998)
  assert.equal(roster.filter(n=>n.job).length,2)
  assert.equal(new Set(roster.map(n=>JSON.stringify(n.preferences))).size,1000)
  assert.equal(w.spawnNpcs.length,4)
  const byId=new Map(w.population.npcs.map(n=>[n.id,n]))
  for(const preview of w.spawnNpcs) {
    const resident=byId.get(preview.npcId)
    assert.ok(resident)
    assert.equal(preview.model,resident.model)
    assert.equal(preview.name,resident.name)
    assert.deepEqual(preview.appearance,resident.appearance)
    if(resident.species==='human') {
      assert.equal(preview.lying.target,resident.home.bed.target)
      assert.equal(preview.lying.slot,resident.home.bed.slot)
    } else assert.equal(preview.y,ground(w.heights,preview.x,preview.z))
    assert.ok(preview.y>ground(w.levels,preview.x,preview.z))
  }
  assert.equal(new Set(w.spawnNpcs.map(n=>n.x+','+n.z)).size,w.spawnNpcs.length)
  assert.deepEqual(generate('Meadow',{...config,population:1000,houses:1,pubs:1}).population,w.population)
  const empty=generate('Meadow',{...config,population:0,houses:1})
  assert.equal(humans(empty.population.npcs).length,0)
  assert.equal(empty.spawnNpcs.length,2)
  assert.ok(empty.population.npcs.every(n=>n.home===null&&n.job===null))
})

test('active routines use actual residents; joins and regeneration do not duplicate or reset it',()=>{
  const island=new Island()
  const options={...config,population:100,houses:30,apartments1:1,pubs:1}
  island.build('Meadow',options)
  const {npcFocus:plan,spawnNpcs,population}=island.world
  assert.ok(plan)
  assert.ok(!spawnNpcs.some(n=>n.npcId===plan.id))
  const record=population.npcs.find(n=>n.id===plan.id)
  assert.equal(record.home.id,plan.homeId)
  assert.deepEqual(record.appearance,residentRoster('Meadow',100).find(n=>n.id===plan.id).appearance)
  const actor=island.npcActors.get(record.id)
  assert.ok(actor)
  assert.equal(actor.record,record)
  const original=island.json
  island.join()
  for(let i=0;i<240;i++) island.advance()
  const state=island.snapshot().npcs[0]
  island.join()
  assert.deepEqual(island.snapshot().npcs[0],state)
  assert.equal(island.json,original)
  assert.equal(island.npcActors.size,population.npcs.filter(n=>n.home).length)
  island.build('Meadow',{...options,population:0})
  assert.equal(island.npcActors.size,0)
  assert.equal(island.world.npcFocus,undefined)
  assert.deepEqual(island.snapshot().npcs,[])
})

test('all avatar types accept clothing and hair palette variants with the original geometry and independent materials',()=>{
  const palette={hair:0x64432f,top:0xa05a76,trim:0xe5b9c5,pants:0x536154,shoes:0x51404d}
  for(const model of models) {
    const base=createNpcModel(model),variant=createNpcModel(model,palette)
    const original=meshParts(base),changed=meshParts(variant)
    assert.equal(original.length,changed.length,model)
    assert.equal(triangles(original),triangles(changed),model)
    assert.notDeepEqual(colors(original),colors(changed),model)
    for(const key of Object.keys(palette)) assert.ok(colors(changed).includes(palette[key]),model+'/'+key)
    const head=variant.root.getObjectByName('head')
    const hair=[]
    head.traverse(o=>{if(o.isMesh) hair.push(o.material.color.getHex())})
    assert.ok(hair.includes(palette.hair),model)
    for(let i=0;i<original.length;i++) {
      assert.deepEqual(original[i].geometry.attributes.position.array,changed[i].geometry.attributes.position.array,model)
      assert.notEqual(original[i].material,changed[i].material,model)
    }
    assert.deepEqual(colors(meshParts(createNpcModel(model))),colors(original),model)
  }
})

test('both baked preview and animated resident use the same per-instance colours',()=>{
  // The label helper needs a canvas, not a real WebGL context.
  const old=globalThis.document
  globalThis.document={
    createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})
  }
  try {
    const record=humans(residentRoster('Meadow',40)).find(n=>n.appearance.hair!==undefined)
    assert.ok(record.appearance.hair!==undefined)
    const site={...record,npcId:record.id,x:10,y:1,z:-10,yaw:0}
    const staticView=spawnCharacters([site],()=>1)
    const figure=staticView.root.children.find(o=>o.name===record.name)
    const body=figure.children.find(o=>o.isMesh&&o.material.vertexColors)
    const arr=body.geometry.attributes.color.array
    const contains=color=>{
      const c=new T.Color(color)
      for(let i=0;i<arr.length;i+=3)
        if(Math.abs(arr[i]-c.r)<1e-6&&Math.abs(arr[i+1]-c.g)<1e-6&&Math.abs(arr[i+2]-c.b)<1e-6) return true
      return false
    }
    assert.ok(contains(record.appearance.hair))
    assert.ok(contains(record.appearance.top))
    const running=roamingCharacter(record)
    let batch
    running.root.traverse(o=>{if(o.isSkinnedMesh) batch=o})
    assert.ok(batch)
    const animated=batch.geometry.attributes.color.array
    const animatedColors=new Set()
    for(let i=0;i<animated.length;i+=3)
      animatedColors.add(new T.Color().fromArray(animated,i).getHex())
    assert.ok(animatedColors.has(record.appearance.hair))
    assert.ok(animatedColors.has(record.appearance.top))
  } finally {
    if(old===undefined) delete globalThis.document
    else globalThis.document=old
  }
})
