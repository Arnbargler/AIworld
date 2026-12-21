import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { OccupancyLighting,lightRegion,continuousWorkplace } from '../lighting-occupancy.js'
import { buildingCircuit,porchCircuit,ordinaryWorkplaceTypes } from '../client/assets/buildings/light-switch.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { apartmentModel,apartmentUnitsFor,slab,rise } from '../client/assets/buildings/apartments.js'
import { apartments2Lift,apartments2Rise } from '../client/assets/buildings/apartments2.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { nightLighting } from '../client/night-lighting.js'
import { workplaceRoles } from '../workplace-shifts.js'

const site=(type,id=0,x=0,z=0,yaw=0)=>({type,id,x,y:10,z,turn:0,yaw})
const worldPoint=(b,x,z,y=.0625)=>({x:b.x+Math.cos(b.yaw)*x+Math.sin(b.yaw)*z,
  y:b.y+y,z:b.z-Math.sin(b.yaw)*x+Math.cos(b.yaw)*z})
const home=(b,unit=null)=>({id:b.type+':'+b.id+(unit===null?'':':'+unit),unit})
function add(island,residents,id,b,work,position=worldPoint(b,0,0),unit=null,active=true) {
  const residence=home(b,unit)
  const record={id,home:{id:residence.id},...(work?{job:{id:work.id}}:{})}
  residents.push({record,home:residence,site:b})
  const actor={id,record,p:position,opportunities:work?[{activity:'workShift'}]:[]}
  if(active) island.npcActors.set(id,actor)
  return actor
}
function move(island,actor,b,x,z,y) {
  Object.assign(actor.p,worldPoint(b,x,z,y))
  island.lightingOccupancy.update(island,actor)
}
const attach=(island,residents)=>island.lightingOccupancy=new OccupancyLighting(island,residents)

test('first arrival and last physical departure manage home and workplace lights, including lunch, without rerolls',()=>{
  const island=new Island(),b=site('house'),w=site('pub',0,30)
  const job={id:'pub:0:Bartender',building:'pub:0'}
  island.world={seed:'lights',houses:[b],pubs:[w],population:{jobs:[job]}}
  const residents=[],a=add(island,residents,'a',b,job),c=add(island,residents,'b',b,job)
  attach(island,residents)
  const h=buildingCircuit(b),p=porchCircuit(b),shop=buildingCircuit(w)
  assert.ok(!island.offLights.has(h)&&island.offLights.has(shop),'closed workplace at generation')
  move(island,a,b,0,5)
  assert.ok(!island.offLights.has(h),'second occupant is still home')
  move(island,c,b,0,5)
  assert.ok(island.offLights.has(h))
  const porchOff=island.offLights.has(p)
  assert.equal(island.porchSwitchCounts.get(p),1)
  move(island,c,b,0,6)
  assert.equal(island.offLights.has(p),porchOff)
  assert.equal(island.porchSwitchCounts.get(p),1)
  move(island,a,w,0,0)
  assert.ok(!island.offLights.has(shop))
  move(island,c,w,0,0)
  move(island,a,w,0,5)
  assert.ok(!island.offLights.has(shop),'another employee stays at work')
  move(island,c,w,0,5)
  assert.ok(island.offLights.has(shop),'last employee leaves')
  move(island,a,w,0,0)
  assert.ok(!island.offLights.has(shop),'return from lunch')
  move(island,a,b,0,0)
  assert.ok(island.offLights.has(shop)&&!island.offLights.has(h))
  assert.equal(island.porchSwitchCounts.get(p),2)
  move(island,c,b,0,0)
  assert.equal(island.porchSwitchCounts.get(p),2)
})

test('dormant or sleeping residents and visiting players prevent empty-home shutoff',()=>{
  const island=new Island(),b=site('house',0),other=site('house',1,40),third=site('house',2,80)
  island.world={seed:'lights',houses:[b,other,third],population:{jobs:[]}}
  const residents=[],a=add(island,residents,'a',b),sleeper=add(island,residents,'sleeper',b)
  sleeper.p.lying={sleeping:true}
  const c=add(island,residents,'c',other)
  add(island,residents,'dormant',other,null,worldPoint(other,0,0),null,false)
  const d=add(island,residents,'d',third)
  attach(island,residents)
  island.members.set(1,{p:worldPoint(third,0,0)})
  move(island,a,b,0,5)
  move(island,c,other,0,5)
  move(island,d,third,0,5)
  assert.equal(island.offLights.size,0)
  assert.ok(island.canSwitchOffHome(sleeper),'away occupant no longer blocks bedtime')
  island.setLightCircuit(b,buildingCircuit(b),true)
  move(island,a,b,0,0)
  assert.ok(!island.offLights.has(buildingCircuit(b)),'a returning resident can relight a sleeping household')
})

test('private apartment doors independently control the assigned unit on all storeys, never the shared lobby',()=>{
  for(const type of ['apartments1','apartments2']) {
    const island=new Island(),b=site(type,0,15,10,.7)
    island.world={seed:'lights',[type==='apartments1'?'apartments':'apartments2']:[b],population:{jobs:[]}}
    const residents=[],units=apartmentUnitsFor(type),actors=units.map((u,i)=>{
      const y=type==='apartments1'?slab+u.level*rise:apartments2Lift+u.level*apartments2Rise
      return {u,y,actor:add(island,residents,'unit-'+i,b,null,worldPoint(b,type==='apartments1'?u.side*6:1,1,y),u.number)}
    })
    attach(island,residents)
    for(const {u,y,actor} of actors) {
      const circuit=lightRegion(b,u.number).circuit
      move(island,actor,b,type==='apartments1'?u.side*3.5:-3,type==='apartments1'?5.35:3.1,y)
      assert.deepEqual([...island.offLights],[circuit])
      move(island,actor,b,type==='apartments1'?u.side*3.5:0,3.65,y)
      assert.equal(island.offLights.size,0)
    }
    assert.equal(island.porchSwitchCounts.size,0)
  }
})

test('ordinary workplaces are switchable, round-the-clock facilities are not; full shift coverage is reusable',()=>{
  for(const type of ['hospital','policeStation','prison']) {
    assert.ok(continuousWorkplace(workplaceRoles[type]))
    assert.equal(buildingCircuit(site(type)),null)
  }
  assert.equal(continuousWorkplace([{shifts:[workplaceRoles.hospital[0].shifts[0]]}]),false)
  for(const type of ordinaryWorkplaceTypes) {
    const b=site(type)
    assert.ok(buildingCircuit(b))
    assert.equal(continuousWorkplace(workplaceRoles[type]),false)
    const design=lowRiseDesigns[type],plan=design.plan,door=design.model.doors[0],x=door.x+door.width/2
    assert.ok(lightRegion(b).contains(worldPoint(b,x,plan.depth/2-.85)))
    assert.ok(!lightRegion(b).contains(worldPoint(b,x,plan.depth/2+.85)))
  }
  // New ordinary workplaces use the actual same fixture table and shell
  // attributes as the already-switchable pub and restaurant.
  const school=site('school'),store=site('furnitureStore',0,40)
  const scene=buildingScene({bungalows:[],apartments:[],prisons:[],schools:[school],furnitureStores:[store]},{value:0})
  const lighting=nightLighting(scene.fixtures,{value:0})
  lighting.apply(scene.root)
  const mesh=scene.root.getObjectByName('school')
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader:'#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>'}
  mesh.material.onBeforeCompile(shader)
  const data=shader.uniforms.lightFixtures.value.image.data,original=data.slice()
  scene.syncLights(new Set(['school/0']));lighting.syncLights(new Set(['school/0']))
  assert.equal(mesh.geometry.attributes.circuitPower.getX(0),0)
  assert.equal(scene.root.getObjectByName('furniture-store').geometry.attributes.circuitPower.getX(0),1)
  scene.fixtures.forEach((lamp,i)=>assert.deepEqual([...data.slice(i*12+8,i*12+11)],
    lamp.site===school?[0,0,0]:[...original.slice(i*12+8,i*12+11)]))
  lighting.dispose()
})

test('apartment foundation and facade trim cannot overlap the finished floor plane',()=>{
  const {parts}=apartmentModel()
  // Compare large horizontal box tops in the floor planes across all storeys.
  // Exclude stair treads whose footprint is separate from the room slabs.
  const surface=parts.filter(p=>p.shape==='box'&&Math.abs(p.tilt??0)<1e-8&&p.scale[0]>=.3&&p.scale[2]>=.3)
  const rect=p=>({x:p.position[0],z:p.position[2],hx:p.scale[0]/2,hz:p.scale[2]/2})
  const overlap=(a,b)=>Math.min(a.x+a.hx,b.x+b.hx)-Math.max(a.x-a.hx,b.x-b.hx)>1e-5&&
    Math.min(a.z+a.hz,b.z+b.hz)-Math.max(a.z-a.hz,b.z-b.hz)>1e-5
  for(let level=0;level<5;level++) {
    const y=level*rise
    const roomSlabs=surface.filter(p=>p.color==='oak'&&p.scale[0]===8&&Math.abs(p.position[1]+p.scale[1]/2-y)<1e-7)
    assert.equal(roomSlabs.length,2)
    for(const room of roomSlabs) for(const p of surface) {
      if(p===room||Math.abs(p.position[1]+p.scale[1]/2-y)>1e-7) continue
      assert.ok(!overlap(rect(room),rect(p)),JSON.stringify({level,room,p}))
    }
  }
})
