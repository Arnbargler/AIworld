import { mediumHouseTypes } from '../client/assets/buildings/medium-house-specs.js'
import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { createNpcActor } from '../npc-controller.js'
import { npcRandom } from '../npc-personality.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { bungalow } from '../client/assets/buildings/bungalow.js'
import { shellParts } from '../client/assets/buildings/interior-plan.js'
import { siteInteractions,siteBlocked,localPoint } from '../client/buildings.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { switchedBuildingTypes,buildingCircuit,buildingSwitch,porchCircuit,porchFollowChance } from '../client/assets/buildings/light-switch.js'
import { aimedInteraction,nearbyInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { nightLighting } from '../client/night-lighting.js'
import { explorer } from '../client/assets/people/explorer.js'
import { createNpcModel } from '../client/npcs.js'
import { remotePlayers } from '../client/shared.js'

const site=(type,id=0,x=0,z=0,yaw=0)=>({type,id,x,y:0,z,turn:0,yaw})
const key=type=>lowRiseSites[type]?.key??({apartments1:'apartments',bungalow:'bungalows',prison:'prisons'})[type]
const at=(object,slot=object.slots[0],point=slot.approaches[0])=>{
  const [x,y,z]=point,[ax,ay,az]=slot.anchor
  const p={x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true}
  // Match the local eye's forward lean when looking down.
  for(let i=0;i<10;i++)
    p.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-p.pitch)))
  return p
}
const switchAt=b=>siteInteractions(b).find(o=>o.model==='lightSwitch')

test('one reachable master switch for every house and ordinary workplace, no switches for public safety buildings',()=>{
  assert.equal(switchedBuildingTypes.length,26)
  for(const type of switchedBuildingTypes) {
    const b=site(type,4,100,200,.37),world={[key(type)]:[b]}
    const switches=siteInteractions(b).filter(o=>o.model==='lightSwitch')
    assert.equal(switches.length,1,type)
    const [object]=switches,p=at(object)
    assert.equal(object.circuit,type+'/4')
    assert.equal(buildingSwitch(type).parts.length,3)
    assert.equal(aimedInteraction(world,p)?.object.id,object.id,type)
    assert.equal(aimedInteraction(world,{...p,yaw:p.yaw+Math.PI}),undefined)
    assert.equal(nearbyInteraction(world,{...p,y:p.y+3.5},object.id,'toggle'),undefined)
    // Moving outside the entry wall is not an authorized approach.
    const [ax,,az]=object.slots[0].anchor
    const outside={...p,x:ax+(ax-p.x),z:az+(az-p.z)}
    assert.equal(nearbyInteraction(world,outside,object.id,'toggle'),undefined)
  }
  assert.equal(buildingSwitch('apartments1'),null)
  assert.equal(buildingCircuit(site('apartments1')),null)
  for(const type of ['hospital','policeStation','prison']) {
    assert.equal(buildingCircuit(site(type)),null)
    assert.equal(switchAt(site(type)),undefined)
  }
})

test('all installed seats can be aimed at from a clear approach',()=>{
  for(const type of ['pub','burgerWorld','fastFood2','fastFood3','familyRestaurant1','familyRestaurant2','school','hospital','policeStation','furnitureStore',...mediumHouseTypes]) {
    const b=site(type,0,50,-20,.6),world={[key(type)]:[b]}
    for(const o of siteInteractions(b)) for(const s of o.slots) {
      if(!s.actions.includes('sit')) continue
      assert.ok(s.approaches.some(p=>{
        const hit=aimedInteraction(world,at(o,s,p))
        return hit?.object.id===o.id && hit.slot.id===s.id
      }),o.id+'/'+s.id)
    }
  }
})

test('click commands synchronize isolated light circuits, reject wrong targets, and expire the pointing gesture',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,houses:2,pubs:1,population:0})
  const a=joinGround(island),b=joinGround(island),p=island.members.get(a).p
  const [house,other]=island.world.houses
  assert.ok(house && other)
  const object=switchAt(house),target=switchAt(other)
  Object.assign(p,at(object))
  const action=(id,o,action)=>island.command(id,{revision:1,type:'action',target:o.id,slot:'toggle',action})
  action(a,target,'turnOff')
  assert.deepEqual(island.snapshot().offLights,[])
  action(a,object,'turnOff')
  let snapshot=island.snapshot()
  assert.deepEqual(snapshot.offLights.filter(id=>id!==porchCircuit(house)),[object.circuit])
  assert.deepEqual(snapshot.players.find(p=>p.id===a).point.target,object.slots[0].anchor)
  assert.equal(snapshot.players.find(p=>p.id===b).point,undefined)
  const late=joinGround(island)
  assert.ok(late)
  assert.deepEqual(island.snapshot().offLights,snapshot.offLights)
  for(let i=0;i<85;i++) island.advance()
  assert.equal(island.snapshot().players.find(p=>p.id===a).point,undefined)
  Object.assign(p,at(object))
  action(a,object,'turnOn')
  assert.deepEqual(island.snapshot().offLights.filter(id=>id!==porchCircuit(house)),[])
  island.performAction(a,'turnOff',object.id,'toggle')
  assert.deepEqual(island.snapshot().offLights.filter(id=>id!==porchCircuit(house)),[object.circuit])
  island.build('New',{spacing:4,houses:1,population:0})
  assert.deepEqual(island.snapshot().offLights,[])
  assert.equal(island.porchSwitchCounts.size,0)
})

test('private porch follows actual master transitions with seeded 80% chances, for NPCs and players',()=>{
  const island=new Island(),house=site('house'),other=site('house',1,30),pub=site('pub',0,60)
  island.world={seed:'porch-test',houses:[house,other],pubs:[pub]}
  const object=switchAt(house),porch=porchCircuit(house),master=buildingCircuit(house)
  const actor=createNpcActor({id:'resident',species:'human'},at(object),[],island.world.seed)
  island.npcActors.set(actor.id,actor)
  island.members.set(1,{p:at(object)})
  const attempts=[0,0],successes=[0,0]
  let expectedOff=false
  for(let count=1;count<=1200;count++) {
    const off=count%2===1,verb=off?'turnOff':'turnOn',id=count%4<2?actor.id:1
    if(expectedOff!==off) {
      const index=Number(off)
      attempts[index]++
      if(npcRandom(island.world.seed,porch,'porch-switch:'+count)<.8) {
        expectedOff=off;successes[index]++
      }
    }
    assert.ok(island.performAction(id,verb,object.id,'toggle'))
    assert.equal(island.offLights.has(master),off)
    assert.equal(island.offLights.has(porch),expectedOff)
    assert.equal(island.porchSwitchCounts.get(porch),count)
    // Duplicate commands must never give the porch another chance.
    assert.ok(island.performAction(id,verb,object.id,'toggle'))
    assert.equal(island.offLights.has(porch),expectedOff)
    assert.equal(island.porchSwitchCounts.get(porch),count)
    assert.equal(island.offLights.has(porchCircuit(other)),false)
  }
  assert.equal(porchFollowChance,.8)
  for(let i=0;i<2;i++) {
    assert.ok(attempts[i]>300)
    assert.ok(successes[i]/attempts[i]>.74 && successes[i]/attempts[i]<.86)
  }
  const shopSwitch=switchAt(pub)
  Object.assign(actor.p,at(shopSwitch))
  assert.ok(island.performAction(actor.id,'turnOff',shopSwitch.id,'toggle'))
  assert.equal(porchCircuit(pub),null)
  assert.equal(island.offLights.has(shopSwitch.circuit),true)
  assert.equal(island.porchSwitchCounts.size,1)
})

test('all private-house porch bulbs and their illumination switch independently of the interior',()=>{
  const types=switchedBuildingTypes.filter(type=>porchCircuit(site(type)))
  assert.equal(types.length,14)
  const world={bungalows:[],apartments:[site('apartments1',0,500)],apartments2:[site('apartments2',0,540)],prisons:[],
    pubs:[site('pub',0,580)],burgerWorlds:[site('burgerWorld',0,620)]}
  const homes=types.flatMap((type,i)=>world[key(type)]=[site(type,0,i*50),site(type,1,i*50+25)])
  const scene=buildingScene(world,{value:1}),lighting=nightLighting(scene.fixtures,{value:0})
  lighting.apply(scene.root)
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader:'#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>'}
  scene.root.getObjectByName('house1').material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/circuitUnit > 0.5 \? porchPower : circuitPower/)
  const data=shader.uniforms.lightFixtures.value.image.data,original=data.slice()
  const off=new Set(homes.map(home=>home.id===0?buildingCircuit(home):porchCircuit(home)))
  scene.syncLights(off);lighting.syncLights(off)
  for(const type of types) {
    const shell=scene.root.getObjectByName(lowRiseSites[type]?.label??type)
    const parts=shellParts(type==='bungalow'?bungalow:lowRiseDesigns[type].model,type)
    const {circuitPower,porchPower,circuitUnit}=shell.geometry.attributes
    assert.deepEqual([...circuitPower.array],[0,1],type)
    assert.deepEqual([...porchPower.array],[1,0],type)
    assert.ok(parts.some(p=>p.lamp?.kind==='porch'),type)
    for(const [i,p] of parts.entries()) {
      const [start,count]=shell.geometry.userData.partRanges[i]
      const expected=p.lamp?.kind==='porch'?1:0
      assert.ok(circuitUnit.array.subarray(start,start+count).every(v=>v===expected),type)
    }
    assert.ok(scene.fixtures.some(lamp=>lamp.site.type===type&&lamp.kind==='porch'))
  }
  scene.fixtures.forEach((lamp,i)=>{
    if(types.includes(lamp.site.type)&&!lamp.fixtureSwitch)
      assert.equal(lamp.circuit,lamp.kind==='porch'?porchCircuit(lamp.site):buildingCircuit(lamp.site))
    else assert.ok(!lamp.circuit?.endsWith('/porch'))
    const rgb=data.slice(i*12+8,i*12+11)
    assert.deepEqual([...rgb],off.has(lamp.circuit)?[0,0,0]:[...original.slice(i*12+8,i*12+11)])
  })
  scene.syncLights(new Set());lighting.syncLights(new Set())
  assert.deepEqual(data,original)
  for(const type of types) {
    const shell=scene.root.getObjectByName(lowRiseSites[type]?.label??type)
    assert.deepEqual([...shell.geometry.attributes.porchPower.array],[1,1])
    assert.deepEqual([...shell.geometry.attributes.circuitPower.array],[1,1])
  }
  lighting.dispose()
})

test('seating reserves individual slots, holds position, permits safe exit, and releases on leave',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,pubs:1})
  const a=joinGround(island),b=joinGround(island)
  const site=island.world.pubs[0],object=siteInteractions(site).find(o=>o.model==='diningBooth')
  const [slot,second]=object.slots
  const move=(id,s)=>Object.assign(island.members.get(id).p,at(object,s))
  const click=(id,s)=>island.command(id,{type:'action',revision:1,target:object.id,slot:s.id,action:'sit'})
  move(a,slot);click(a,slot)
  let p=island.members.get(a).p
  assert.equal(p.seated.slot,slot.id)
  assert.equal(p.x,slot.anchor[0])
  assert.equal(p.z,slot.anchor[2])
  move(b,slot);click(b,slot)
  assert.equal(island.members.get(b).p.seated,undefined)
  move(b,second);click(b,second)
  assert.equal(island.members.get(b).p.seated.slot,second.id)
  const snapshot=JSON.parse(JSON.stringify(island.snapshot()))
  for(const [id,seat] of [[a,slot],[b,second]]) {
    const state=snapshot.players.find(player=>player.id===id)
    assert.equal(state.seated.slot,seat.id)
    assert.equal(state.door,undefined)
    assert.equal(state.fixture,undefined)
    assert.equal(state.boardAs,null)
  }
  const pose={...p}
  for(let i=0;i<120;i++) island.advance()
  assert.equal(p.x,pose.x)
  assert.equal(p.z,pose.z)
  island.command(a,{type:'input',revision:1,keys:['KeyW'],yaw:p.yaw,pitch:0})
  assert.equal(p.seated,null)
  const q=localPoint(site,p.x,p.z)
  assert.ok(!siteBlocked(site,q.x,q.z,p.y-site.y,island.openDoors))
  island.leave(b)
  move(a,second);click(a,second)
  assert.equal(p.seated.slot,second.id)
  island.command(a,{type:'action',revision:1,action:'standUp'})
  assert.equal(p.seated,null)
  assert.equal(island.snapshot().players.find(player=>player.id===a).seated,undefined)
})

test('every installed standalone bench allows three independent players to sit',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,hospitals:1,policeStations:1,furnitureStores:1})
  const types=new Set(['bench','waitingBench','backlessBench']),seen=new Set()
  for(const site of [...island.world.hospitals,...island.world.policeStations,...island.world.furnitureStores]) {
    for(const object of siteInteractions(site).filter(o=>types.has(o.model))) {
      seen.add(object.model)
      assert.equal(object.slots.length,3)
      const players=object.slots.map(slot=>{
        const id=joinGround(island),p=island.members.get(id).p
        const approach=slot.approaches.find(point=>{
          const hit=aimedInteraction(island.world,at(object,slot,point),island.openDoors)
          return hit?.object.id===object.id&&hit.slot.id===slot.id
        })
        assert.ok(approach,object.id+'/'+slot.id)
        Object.assign(p,at(object,slot,approach))
        island.command(id,{type:'action',revision:island.revision,action:'sit',target:object.id,slot:slot.id})
        assert.equal(p.seated?.slot,slot.id)
        return id
      })
      assert.equal(new Set(island.snapshot().players.filter(p=>p.seated?.target===object.id).map(p=>p.seated.slot)).size,3)
      for(const id of players) island.leave(id)
    }
  }
  assert.deepEqual(seen,types)
})

test('light state updates only the matching instance emissive attributes and fixture table',()=>{
  const world={houses:[site('house',0),site('house',1,30)],apartments:[site('apartments1',0,60)],
    hospitals:[site('hospital',0,90)],policeStations:[site('policeStation',0,120)],bungalows:[],prisons:[]}
  const scene=buildingScene(world,{value:0})
  const shell=scene.root.getObjectByName('house1')
  const power=shell.geometry.attributes.circuitPower
  assert.deepEqual([...power.array],[1,1])
  const lighting=nightLighting(scene.fixtures,{value:0})
  lighting.apply(scene.root)
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader:'#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>'}
  shell.material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/attribute float circuitPower/)
  assert.match(shader.fragmentShader,/vCircuitPower/)
  const data=shader.uniforms.lightFixtures.value.image.data
  const original=data.slice()
  scene.syncLights(new Set(['house/0','apartments1/0/unit-301']))
  lighting.syncLights(new Set(['house/0','apartments1/0/unit-301']))
  assert.deepEqual([...power.array],[0,1])
  for(const mesh of scene.root.children.filter(m=>m.name==='patio-glass')) {
    assert.ok(mesh.material.transparent)
    assert.equal([...mesh.geometry.attributes.circuitPower.array].filter(v=>v===0).length,1)
  }
  scene.fixtures.forEach((lamp,i)=>{
    const rgb=data.slice(i*12+8,i*12+11)
    if(['house/0','apartments1/0/unit-301'].includes(lamp.circuit)) assert.deepEqual([...rgb],[0,0,0])
    else assert.deepEqual(rgb,original.slice(i*12+8,i*12+11))
    if(['hospital','policeStation'].includes(lamp.site.type)) {
      assert.ok(lamp.alwaysOn)
      assert.ok(data[i*12+3]<0)
    }
  })
  scene.syncLights(new Set())
  lighting.syncLights(new Set())
  assert.deepEqual([...power.array],[1,1])
  assert.deepEqual(data,original)
  lighting.dispose()
})

test('shared rigs sit and point the left arm toward a world target, then return to walking',()=>{
  for(const model of [explorer(),createNpcModel('female1'),createNpcModel('male6')]) {
    const p={x:20,y:2,z:10,yaw:.7,pitch:0}
    const target=[19,3.3,9]
    model.pose({...p,point:{target,weight:1}},true,()=>2)
    model.root.updateMatrixWorld(true)
    const left=model.root.getObjectByName('leftShoulder'),right=model.root.getObjectByName('rightShoulder')
    const shoulder=left.getWorldPosition(new T.Vector3())
    const direction=new T.Vector3(0,-1,0).applyQuaternion(left.getWorldQuaternion(new T.Quaternion()))
    assert.ok(direction.dot(new T.Vector3(...target).sub(shoulder).normalize())>.999)
    assert.ok(model.root.getObjectByName('head').visible===false)
    assert.ok(right.rotation.x!==left.rotation.x)
    model.pose({...p,seated:{height:.46,yaw:1.4}},false,()=>2)
    assert.equal(model.root.rotation.y,1.4)
    assert.equal(model.root.getObjectByName('leftKnee').rotation.x,-Math.PI/2)
    assert.equal(model.shadow.visible,false)
    model.pose(p,false,()=>2)
    assert.ok(Math.abs(model.root.getObjectByName('leftKnee').rotation.x)<1e-8)
    assert.ok(model.shadow.visible)
  }
  const tracks=remotePlayers(),p={id:2,x:0,y:0,z:0,yaw:0,pitch:0,grounded:true,seated:{height:.45,yaw:0}}
  tracks.update([p],1)
  assert.deepEqual(tracks.sample(1,.016)[0].seated,p.seated)
})

test('all installed beds can be aimed at from the foot, even on a rotated upper floor',()=>{
  for(const type of ['house','house2','house3','house4','house5','house6','house7','house8','mediumHouse1','bungalow','apartments1','hospital','furnitureStore',...mediumHouseTypes]) {
    const b=site(type,0,100,200,.73),world={[key(type)]:[b]}
    for(const object of siteInteractions(b)) for(const slot of object.slots.filter(s=>s.pose==='lying')) {
      assert.ok(slot.exit,object.id)
      const p=at(object,slot,slot.exit)
      const hit=aimedInteraction(world,p,new Set())
      assert.equal(hit?.object.id,object.id,object.id)
      assert.equal(hit?.slot.id,slot.id,object.id)
      const q=localPoint(b,p.x,p.z)
      assert.equal(siteBlocked(b,q.x,q.z,p.y-b.y,undefined,.3),false,object.id)
    }
  }
})

test('sleep and getUp share authoritative bed occupancy, movement lock and exact foot exits',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,bungalows:0,mediumHouses1:1,apartments1:1,population:0})
  const first=joinGround(island),second=joinGround(island),site=island.world.mediumHouses1[0]
  const object=siteInteractions(site).find(o=>o.model.startsWith('domesticDoubleBed'))
  const [left,right]=object.slots
  const a=island.members.get(first),b=island.members.get(second)
  Object.assign(a.p,at(object,left,left.exit))
  Object.assign(b.p,at(object,left,left.exit))
  const command=(id,slot,action)=>island.command(id,{revision:island.revision,type:'action',target:object.id,slot:slot.id,action})
  command(first,left,'sleep')
  assert.ok(a.p.lying?.sleeping)
  assert.equal(island.seatOccupied(object.id,left.id),true)
  command(second,left,'sleep')
  assert.ok(!b.p.lying)
  Object.assign(b.p,at(object,right,right.exit))
  command(second,right,'sleep')
  assert.ok(b.p.lying?.sleeping)
  const before={x:a.p.x,y:a.p.y,z:a.p.z}
  island.advance()
  assert.deepEqual({x:a.p.x,y:a.p.y,z:a.p.z},before)
  assert.ok(island.snapshot().players.every(p=>p.lying?.sleeping))
  command(first,left,'getUp')
  assert.ok(!a.p.lying)
  for(const [i,k] of ['x','y','z'].entries()) assert.ok(Math.abs(a.p[k]-left.exit[i])<1e-6)
  assert.equal(island.seatOccupied(object.id,left.id),false)
  assert.equal(island.seatOccupied(object.id,right.id),true)
  island.command(second,{revision:island.revision,type:'input',yaw:b.p.yaw,pitch:0,keys:['KeyW']})
  assert.ok(!b.p.lying)
  for(const [i,k] of ['x','y','z'].entries()) assert.ok(Math.abs(b.p[k]-right.exit[i])<1e-6)
})

test('lying pose faces upward toward the headboard, synchronizes and restores the standing rig',()=>{
  const p={id:2,x:20,y:2,z:10,yaw:.7,pitch:0,grounded:true,
    lying:{height:.675,yaw:.7,sleeping:true,target:'test-bed',slot:'bed',approach:[20,2,11.5]}}
  for(const model of [explorer(),createNpcModel('female1'),createNpcModel('male6')]) {
    model.pose(p,false,()=>2)
    model.root.updateMatrixWorld(true)
    const head=model.root.getObjectByName('head')
    const pos=head.getWorldPosition(new T.Vector3())
    const face=new T.Vector3(0,0,-1).applyQuaternion(head.getWorldQuaternion(new T.Quaternion()))
    assert.ok(face.y>.99)
    assert.ok(Math.hypot(pos.x-p.x,pos.z-p.z)>.5)
    assert.ok((pos.x-p.x)*-Math.sin(p.yaw)+(pos.z-p.z)*-Math.cos(p.yaw)>.5)
    assert.equal(model.shadow.visible,false)
    model.pose({...p,lying:null},false,()=>2)
    model.root.updateMatrixWorld(true)
    const upright=new T.Vector3(0,1,0).applyQuaternion(head.getWorldQuaternion(new T.Quaternion()))
    assert.ok(upright.y>.99)
    assert.ok(model.shadow.visible)
  }
  const tracks=remotePlayers()
  tracks.update([p],1)
  assert.deepEqual(tracks.sample(1,.016)[0].lying,p.lying)
})
