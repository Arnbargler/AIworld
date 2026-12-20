import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { residentHomes } from '../resident-homes.js'
import { localPoint,siteBlocked,siteInteractions,doorId,walkingHeight,nearbyDoor } from '../client/buildings.js'
import { apartments2,apartments2Units,apartments2Rise,apartments2Lift,apartments2Storeys,apartments2StairRoutes } from '../client/assets/buildings/apartments2.js'
import { apartmentCircuit,apartmentResidenceId } from '../client/assets/buildings/apartments.js'
import { homeBeds } from '../client/assets/buildings/residential-beds.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { homeExit } from '../navigation.js'
import { player,step } from '../client/movement.js'
import { aimedInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { requestedResidentialBeds } from '../client/settings.js'

const site=(id=0,yaw=.61)=>({type:'apartments2',id,x:35+id*30,y:7,z:-42,turn:0,yaw})
const empty={bungalows:[],apartments:[],prisons:[]}
const switches=b=>siteInteractions(b).filter(o=>o.model==='lightSwitch')
const at=(o,point=o.slots[0].approaches[0])=>{
  const [x,y,z]=point,[ax,ay,az]=o.slots[0].anchor
  const p={x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true}
  for(let i=0;i<10;i++) p.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-p.pitch)))
  return p
}

test('Apartments 2 has five double-bed units above the ground lobby and each side has a complete exit route',()=>{
  const b=site(),objects=siteInteractions(b),open=new Set(apartments2.doors.map((_,i)=>doorId(b,i)))
  assert.equal(apartments2.doors.length,6)
  assert.deepEqual(apartments2Units.map(u=>u.number),[201,301,401,501,601])
  assert.equal(homeBeds(b).length,5)
  assert.equal(objects.filter(o=>o.model==='bench'&&o.slots[0].anchor[1]<b.y+apartments2Rise).length,2)
  assert.equal(apartments2StairRoutes.length,5)
  for(const o of objects.filter(o=>o.model.startsWith('domesticDouble'))) {
    const unit=apartments2Units.find(u=>u.number===o.unit)
    assert.equal(o.residenceId,apartmentResidenceId(b,unit.index))
    for(const s of o.slots) {
      const [x,y,z]=s.exit
      assert.equal(y,b.y+apartments2Lift+unit.level*apartments2Rise)
      const route=homeExit({site:b,home:{unit:o.unit},foot:{x,y,z}})
      assert.ok(route?.length>20)
      assert.ok(Math.hypot(route[0].x-x,route[0].z-z)<1e-7)
      assert.deepEqual(route.filter(p=>p.door).map(p=>p.door),[doorId(b,unit.index),doorId(b,0)])
      assert.equal(route.at(-1).y,b.y)
      for(const p of route) {
        const q=localPoint(b,p.x,p.z),h=p.y-b.y
        assert.ok(!siteBlocked(b,q.x,q.z,h,open,.3),o.id+' '+JSON.stringify(p))
        if(apartments2Storeys.contains(q.x,q.z)) assert.ok(Math.abs(walkingHeight(b,q.x,q.z,h)-h)<.18)
      }
    }
  }
})

test('each stairwell lamp is attached to the rear wall and each upper living room has two private benches',()=>{
  const building=site(),objects=siteInteractions(building)
  const back=-5.75,wallFace=back+.08
  for(let level=0;level<6;level++) {
    const y=apartments2Lift+level*apartments2Rise+2.95
    const frame=apartments2.parts.find(p=>p.interior&&p.color===0x294a41&&
      Math.abs(p.position[1]-y)<1e-8&&Math.abs(p.position[2]-(wallFace+.04))<1e-8&&p.position[0]===-4)
    assert.ok(frame,'stairwell backplate on floor '+level)
    assert.ok(Math.abs(frame.position[2]-frame.scale[2]/2-wallFace)<1e-8)
    const lamp=apartments2.parts.find(p=>p.lamp?.kind==='room'&&
      Math.abs(p.position[1]-y)<1e-8&&p.position[0]===-4)
    assert.ok(lamp&&Math.abs(lamp.position[2]-lamp.scale[2]/2-(frame.position[2]+frame.scale[2]/2))<1e-8)
  }
  assert.ok(!objects.some(o=>o.model==='chair'))
  for(const unit of apartments2Units) {
    const benches=objects.filter(o=>o.model==='bench'&&o.residenceId===apartmentResidenceId(building,unit.index))
    assert.equal(benches.length,2)
    assert.equal(benches.flatMap(o=>o.slots).length,4)
    assert.ok(benches.flatMap(o=>o.slots).every(s=>s.approaches.length))
  }
  assert.equal(objects.filter(o=>o.model==='bench'&&!o.residenceId).length,2)
})

test('generated Apartments 2 buildings house real residents with distinct bed slots, stable addresses and gender-safe sharing',()=>{
  const w=generate('Meadow',{spacing:4,lakes:0,bungalows:0,apartments2:1,population:100})
  assert.equal(w.apartments2.length,1)
  const [b]=w.apartments2
  assert.match(b.address,/Apartments 2 #1/)
  assert.equal(b.beds.length,5)
  const homes=w.population.residences.filter(h=>h.building==='apartments2:0')
  assert.equal(homes.length,5)
  for(const h of homes) assert.equal(h.capacity,2)
  const residents=residentHomes(w).filter(r=>r.site===b)
  assert.equal(residents.length,10)
  for(const h of homes) assert.deepEqual(residents.filter(r=>r.home.id===h.id).map(r=>r.record.gender).sort(),['female','male'])
  for(const r of residents) assert.ok(homeExit(r))
  assert.equal(requestedResidentialBeds({cities:1,smallApartments:20}).spaces,200)
})

test('each new apartment has its own reachable switch, correct circuit mask and common lighting',()=>{
  const [a,b]=[site(0),site(1)],w={...empty,apartments2:[a,b]}
  const scene=buildingScene(w,{value:0}),shell=scene.root.getObjectByName('apartments2'),glass=scene.root.getObjectByName('windows')
  assert.ok(shell&&glass)
  for(const mesh of [shell,glass]) {
    assert.deepEqual([...new Set(mesh.geometry.attributes.circuitUnit.array)].sort((a,b)=>a-b),[0,1,2,3,4,5])
    assert.deepEqual([...mesh.geometry.attributes.circuitMask.array],[31,31])
  }
  for(const home of [a,b]) {
    const objects=switches(home)
    assert.deepEqual(objects.map(o=>o.unit),apartments2Units.map(u=>u.number))
    for(const [i,o] of objects.entries()) {
      assert.equal(o.circuit,apartmentCircuit(home,i+1))
      assert.equal(aimedInteraction(w,at(o))?.object.id,o.id)
      assert.equal(scene.fixtures.filter(f=>f.site===home&&f.circuit===o.circuit).length,3)
    }
    assert.ok(scene.fixtures.some(f=>f.site===home&&f.circuit===null&&f.alwaysOn))
  }
  scene.syncLights(new Set([apartmentCircuit(a,2),apartmentCircuit(b,5)]))
  assert.deepEqual([...shell.geometry.attributes.circuitMask.array],[29,15])
  assert.deepEqual([...glass.geometry.attributes.circuitMask.array],[29,15])
  scene.sync([doorId(a,0),doorId(b,5)])
  const island=new Island()
  island.build('Meadow',{spacing:4,apartments2:1,bungalows:0})
  const [building]=island.world.apartments2,id=joinGround(island),p=island.members.get(id).p
  const [sw,other]=switches(building)
  Object.assign(p,at(sw))
  island.command(id,{revision:1,type:'action',target:sw.id,slot:'toggle',action:'turnOff'})
  assert.deepEqual(island.snapshot().offLights,[sw.circuit])
  Object.assign(p,at(other))
  island.command(id,{revision:1,type:'action',target:other.id,slot:'toggle',action:'turnOff'})
  joinGround(island)
  assert.deepEqual(new Set(island.snapshot().offLights),new Set([sw.circuit,other.circuit]))
  const door=siteInteractions(building).find(o=>o.model==='door'&&o.legacyDoorId===doorId(building,5))
  Object.assign(p,at(door))
  assert.equal(nearbyDoor(island.world,p)?.id,door.legacyDoorId)
})

test('players can walk from the lobby to the sixth storey and back without abrupt jumps or floor penetration',()=>{
  const w=generate('Meadow',{spacing:4,lakes:0,bungalows:0,apartments2:1,population:0})
  const [b]=w.apartments2
  assert.equal(b.turn,0)
  const p=player(w),open=new Set(apartments2.doors.map((_,i)=>doorId(b,i)))
  Object.assign(p,{x:b.x+.2,y:b.y,z:b.z+7.35,yaw:0,grounded:true})
  const walk=(x,z)=>{
    for(const [axis,target] of [['x',b.x+x],['z',b.z+z]]) {
      const delta=target-p[axis],key=axis==='x'?(delta>0?'KeyD':'KeyA'):(delta>0?'KeyS':'KeyW')
      for(let i=0;i<Math.round(Math.abs(delta)*24);i++) {
        const previous=p.y
        step(p,w,new Set([key]),false,open)
        assert.ok(Math.abs(previous-p.y)<.19,'stair height jump '+JSON.stringify([p.x-b.x,p.y-b.y,p.z-b.z]))
      }
    }
    assert.ok(Math.hypot(p.x-b.x-x,p.z-b.z-z)<.08,'blocked '+JSON.stringify([p.x-b.x,p.y-b.y,p.z-b.z]))
  }
  const floor=level=>assert.ok(Math.abs(p.y-b.y-apartments2Lift-level*apartments2Rise)<1e-6)
  walk(.2,1.1);floor(0)
  for(let level=1;level<=5;level++) {
    walk(-5,1.1);walk(-5,-5.05);floor(level-.5)
    walk(-3,-5.05);walk(-3,1.1);floor(level)
  }
  walk(-3,3.1);walk(-1.15,3.1);floor(5)
  walk(-3,3.1);walk(-3,1.1)
  for(let level=5;level>0;level--) {
    walk(-3,-5.05);floor(level-.5)
    walk(-5,-5.05);walk(-5,1.1);floor(level-1)
    if(level>1) walk(-3,1.1)
  }
  walk(.2,1.1);walk(.2,7.35)
  assert.ok(Math.abs(p.y-b.y)<1e-6)
})
