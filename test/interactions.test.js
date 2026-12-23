import test from 'node:test'
import assert from 'node:assert/strict'
import { furniture } from '../client/assets/buildings/furniture.js'
import { assembly,assembleModules } from '../client/assets/buildings/kit.js'
import { interactionObject,interactionActions,placeInteractions } from '../client/assets/buildings/interaction-kit.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { apartmentDoors,slab,rise } from '../client/assets/buildings/apartments.js'
import { hospitalRise } from '../client/assets/buildings/hospital.js'
import { siteInteractions,worldInteractions,siteBlocked,localPoint,doorId } from '../client/buildings.js'

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`)
const vec=(actual,expected)=>actual.forEach((v,i)=>close(v,expected[i]))
const site=(type,id=0,options={})=>({type,id,x:0,y:0,z:0,turn:0,...options})

test('all 34 catalogue models publish independent serializable action slots',()=>{
  assert.equal(Object.keys(furniture).length,34)
  for (const [name,make] of Object.entries(furniture)) {
    const [object]=make().interactions
    assert.equal(object.model,name)
    assert.ok(object.slots.length>0)
    assert.deepEqual(JSON.parse(JSON.stringify(object)),object)
    for (const s of object.slots) {
      assert.ok(s.actions.every(a=>interactionActions.includes(a)))
      assert.ok(s.approaches.every(p=>p[1]===0))
      close(Math.hypot(...s.facing),1)
    }
    const another=make().interactions[0]
    object.slots[0].anchor[0]=999
    object.initialState.powered=true
    assert.notEqual(another.slots[0].anchor[0],999)
    assert.notEqual(another.initialState.powered,true)
  }
  for(const name of ['bench','waitingBench','backlessBench']) {
    const slots=furniture[name]().interactions[0].slots
    assert.equal(slots.length,3)
    assert.ok(slots.every(s=>s.actions.includes('sit')))
    for(const [i,a] of slots.entries()) for(const b of slots.slice(i+1))
      assert.ok(Math.hypot(a.anchor[0]-b.anchor[0],a.anchor[2]-b.anchor[2])>=.7,name)
    const dimension=name==='backlessBench'?'depth':'width'
    assert.equal(furniture[name]({[dimension]:1.85}).interactions[0].slots.length,2)
    assert.equal(furniture[name]({[dimension]:1.1}).interactions[0].slots.length,1)
    assert.equal(furniture[name]({[dimension]:2.1}).interactions[0].slots.length,3)
  }
  assert.equal(furniture.diningBooth().interactions[0].slots.length,4)
  for(const name of ['bed','domesticBed1','domesticBed2','domesticBed3','domesticBed4'])
    assert.ok(furniture[name]().interactions[0].slots[0].actions.includes('sleep'))
  assert.ok(!furniture.examBed().interactions[0].slots[0].actions.includes('sleep'))
  assert.deepEqual(furniture.computerTerminal().interactions[0].initialState,{powered:false})
  assert.deepEqual(furniture.refrigerator().interactions[0].initialState,{open:false})
})

test('resizing, mounting, nesting and arbitrary site yaw preserve anchors and facing',()=>{
  const chair=furniture.chair({width:.84,height:1.56,depth:.84})
  const s=chair.interactions[0].slots[0]
  vec(s.anchor,[0,.9,0])
  vec(s.approaches[0],[0,0,-.87])
  const terminal=furniture.computerTerminal({baseY:1.11,height:.98})
  close(terminal.interactions[0].slots[0].anchor[1],1.75)
  assert.ok(terminal.interactions[0].slots[0].approaches.every(p=>p[1]===0))
  const nested=assembleModules([{name:'chair',id:'seat',x:2,z:1,turn:1}],{chair})
  const room=assembleModules([{name:'nested',id:'room',x:3,z:4,turn:3}],{nested})
  const item=room.interactions[0]
  assert.equal(item.id,'room/seat/chair')
  vec(item.slots[0].anchor,[2,.9,6])
  vec(item.slots[0].facing,[0,0,-1])
  const turned=placeInteractions(room.interactions,{x:10,y:3,z:20,yaw:Math.PI/4,prefix:'building'})
  const [u,h,v]=item.slots[0].anchor
  vec(turned[0].slots[0].anchor,[10+(u+v)*Math.SQRT1_2,3+h,20+(v-u)*Math.SQRT1_2])
  vec(turned[0].slots[0].facing,[-Math.SQRT1_2,0,-Math.SQRT1_2])
  assert.equal(turned[0].id,'building/room/seat/chair')
})

test('explicit placement namespaces survive relocation and assembly ordering; duplicates fail',()=>{
  const a={name:'chair',id:'lobby-seat',x:1}, b={name:'chair',id:'desk-seat',x:4}
  const first=assembleModules([a,b],furniture)
  const second=assembleModules([{...b,z:2},{...a,x:3}],furniture)
  assert.deepEqual(first.interactions.map(o=>o.id).sort(),second.interactions.map(o=>o.id).sort())
  assert.throws(()=>assembleModules([a,{...a,x:3}],furniture),/Duplicate interaction ID/)
  const automatic=assembleModules([{name:'chair',x:1},{name:'chair',x:4}],furniture)
  assert.equal(new Set(automatic.interactions.map(o=>o.id)).size,2)
})

test('all existing building models expose unique interaction IDs and collision-clear approach points',()=>{
  const types=[...Object.keys(lowRiseDesigns),'bungalow','apartments1','prison']
  const counts={busStop:3,fireStation:12,officeBuilding1:115,officeBuilding2:126,officeBuilding3:126,church:16,pocketPark:7,gym:17,house:2,house2:2,house3:2,house4:2,house5:3,house6:4,house7:3,house8:4,mediumHouse1:2,mediumHouse3:4,mediumHouse4:4,mediumHouse5:5,mediumHouse6:5,bungalow:2,apartments1:10,apartments2:17,apartments3:6,apartments4:5,apartments5:5,apartments6:9,pub:5,burgerWorld:16,fastFood2:11,fastFood3:11,familyRestaurant1:27,familyRestaurant2:37,convenienceStore:13,school:25,highSchool:27,homelessShelter:32,furnitureStore:34,policeStation:10,hospital:22,prison:7}
  const world={}
  for(const type of types) {
    const b=site(type,0,{x:12,y:6,z:-9,yaw:.63})
    const objects=siteInteractions(b)
    const furniture=objects.filter(o=>o.model!=='door' && o.model!=='lightSwitch' && o.model!=='curtain')
    assert.equal(furniture.length,counts[type]??0,type)
    assert.equal(objects.some(o=>o.model==='door'),!lowRiseDesigns[type]?.plan.outdoor,type)
    assert.equal(new Set(objects.map(o=>o.id)).size,objects.length,type)
    for(const o of objects) {
      assert.ok(o.id.startsWith(type+'/0/'))
      for(const s of o.slots) {
        if(o.model!=='curtain') assert.ok(s.approaches.length,o.id+'/'+s.id)
        close(Math.hypot(...s.facing),1)
        for(const [x,y,z] of s.approaches) {
          const q=localPoint(b,x,z)
          assert.ok(!siteBlocked(b,q.x,q.z,y-b.y,undefined,.3),o.id+'/'+s.id)
        }
      }
    }
    // Querying twice, moving the same site or generating another copy
    // does not mutate shared templates or alias object IDs.
    assert.deepEqual(siteInteractions(b),objects)
    const moved=siteInteractions({...b,x:100,turn:3,yaw:undefined})
    assert.deepEqual(moved.map(o=>o.id),objects.map(o=>o.id))
    const twin=siteInteractions({...b,id:1})
    assert.ok(twin.every(o=>!objects.some(p=>p.id===o.id)))
    const key=lowRiseSites[type]?.key??({bungalow:'bungalows',apartments1:'apartments',prison:'prisons'})[type]
    world[key]=[b,{...b,id:1}]
  }
  const all=[...worldInteractions(world)]
  assert.equal(new Set(all.map(o=>o.id)).size,all.length)
  assert.equal(all.filter(o=>o.model!=='door' && o.model!=='lightSwitch' && o.model!=='curtain').length,2*Object.values(counts).reduce((n,v)=>n+v,0))
})

test('ward furniture and apartment doors keep separate storey elevations',()=>{
  const b=site('hospital',7,{y:20})
  const beds=siteInteractions(b).filter(o=>o.model==='bed')
  assert.equal(beds.length,6)
  for(const level of [1,2,3]) {
    const ward=beds.filter(o=>o.id.includes('/floor-'+level+'/'))
    assert.equal(ward.length,2)
    const floor=b.y+level*hospitalRise+.0625
    for(const o of ward) {
      close(o.slots[0].anchor[1],floor+.7925)
      assert.ok(o.slots[0].approaches.every(p=>Math.abs(p[1]-floor)<1e-8))
    }
  }
  const a=site('apartments1',2,{y:7})
  const doors=siteInteractions(a).filter(o=>o.model==='door')
  assert.equal(doors.length,apartmentDoors.length)
  doors.forEach((o,i)=>{
    assert.equal(o.legacyDoorId,doorId(a,i))
    close(o.slots[0].anchor[1],a.y+slab+apartmentDoors[i].level*rise+1.2)
  })
})

test('custom future switches can declare actions without furniture-specific code',()=>{
  const switchModule=assembly()
  switchModule.interactions.push(interactionObject('switch','lightSwitch',[{
    id:'toggle',pose:'standing',actions:['turnOn','turnOff'],
    anchor:[0,1.2,0],facing:[0,0,1],approaches:[[0,0,.65]]
  }],{powered:false}))
  const room=assembleModules([{name:'switch',id:'hall-light',x:2,z:3,turn:2}],{switch:switchModule})
  const o=room.interactions[0]
  assert.equal(o.id,'hall-light/switch')
  vec(o.slots[0].anchor,[2,1.2,3])
  vec(o.slots[0].approaches[0],[2,0,2.35])
  vec(o.slots[0].facing,[0,0,-1])
  assert.deepEqual(o.initialState,{powered:false})
  assert.throws(()=>interactionObject('bad','switch',[{...o.slots[0],actions:['bogus']}]),RangeError)
})
