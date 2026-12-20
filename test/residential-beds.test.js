import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { apartmentUnits,apartmentResidenceId,slab,rise } from '../client/assets/buildings/apartments.js'
import { generate } from '../world.js'
import { model } from '../client/assets/models.js'
import { furniture } from '../client/assets/buildings/furniture.js'
import { homeBeds,homeBedModule,homeBedBlocked } from '../client/assets/buildings/residential-beds.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { bungalow,bungalowPlan } from '../client/assets/buildings/bungalow.js'
import { siteInteractions,siteBlocked,localPoint,doorId,walkingHeight } from '../client/buildings.js'
import { gridRoute,homeExit } from '../navigation.js'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`)
const types=['house','house2','house3','house4','mediumHouse1','bungalow']
const keys=['houses','houses2','houses3','houses4','mediumHouses1','bungalows']

test('three double beds share a footprint, customizable bedding and two independent sleep slots',()=>{
  for(const [i,height,triangles] of [[1,1.1,132],[2,.95,84],[3,1.18,156]]) {
    const name='domesticDoubleBed'+i,bed=furniture[name]()
    const g=model(name,0,bed.parts)
    g.computeBoundingBox()
    assert.equal(g.attributes.position.count/3,triangles)
    assert.deepEqual(bed.walls,[{x:0,z:0,hx:.825,hz:1.05}])
    const {min,max}=g.boundingBox
    for(const [actual,expected] of [[min.x,-.825],[max.x,.825],[min.y,0],[max.y,height],[min.z,-1.05],[max.z,1.05]]) close(actual,expected)
    const slots=bed.interactions[0].slots
    assert.equal(slots.length,2)
    assert.notEqual(slots[0].id,slots[1].id)
    assert.ok(slots[0].anchor[0]<0&&slots[1].anchor[0]>0)
    for(const s of slots) {
      assert.deepEqual(s.actions,['lieDown','sleep','getUp'])
      assert.equal(s.pose,'lying')
    }
    const recolored=furniture[name]({finish:0x123456,width:3.3})
    close(recolored.walls[0].hx,1.65)
    close(recolored.interactions[0].slots[0].anchor[0],slots[0].anchor[0]*2)
    assert.ok(recolored.parts.some(p=>p.color===0x123456))
  }
})

test('each residential design has the correct accessible sleeping capacity and clear room approaches',()=>{
  for(const type of types) {
    const site={type,id:0,x:0,y:0,z:0,turn:0}
    const design=lowRiseDesigns[type]
    const beds=homeBeds(site),plan=design?.plan??bungalowPlan
    const objects=siteInteractions(site).filter(o=>o.model.startsWith('domestic'))
    assert.equal(objects.length,beds.length,type)
    assert.equal(objects.flatMap(o=>o.slots).length,types.slice(4).includes(type)?3:2,type)
    for(const bed of beds) {
      assert.ok(homeBedBlocked(site,bed.x,bed.z,bed.level,.3))
      if(bed.level===1) assert.ok(!homeBedBlocked(site,bed.x,bed.z,0,.3))
      const walls=design?.storeys?.walls[bed.level]??(design?.model??bungalow).walls
      for(const w of walls) assert.ok(Math.abs(bed.x-w.x)>=(bed.turn%2?1.05:bed.width/2)+w.hx||
        Math.abs(bed.z-w.z)>=(bed.turn%2?bed.width/2:1.05)+w.hz,type+' overlaps wall')
      const open=new Set((design?.model??bungalow).doors.map((_,i)=>doorId(site,i)))
      const check=([x,z])=>siteBlocked(site,x,z,bed.y,open,.3)?null:walkingHeight(site,x,z,bed.y)
      const start=bed.level===1?[-2.76,1.7]:[0,2]
      const object=objects.find(o=>o.id.endsWith('/'+bed.id))
      for(const slot of object.slots) {
        assert.ok(slot.exit,type+'/'+bed.id+' foot exit')
        const [x,,z]=slot.exit
        assert.ok(gridRoute(start,[x,z],{
          bounds:[-plan.width/2,-plan.depth/2,plan.width/2,plan.depth/2],spacing:.15,check,straight:true
        }),type+'/'+bed.id+'/'+slot.id)
      }
    }
  }
})

test('seeded home furniture varies independently by site, with matching rendered positions and capacity',()=>{
  const options={spacing:4,...Object.fromEntries(keys.map(key=>[key,4])),apartments1:1,population:100}
  const world=generate('Meadow',options),repeat=generate('Meadow',options)
  const records=[...keys,'apartments'].flatMap(key=>world[key].map(site=>({site,beds:homeBeds(site)})))
  for(const key of [...keys,'apartments']) assert.deepEqual(world[key].map(s=>s.beds),repeat[key].map(s=>s.beds))
  assert.ok(world.apartments.every(s=>s.beds.length===10))
  for(const key of keys.slice(0,4)) assert.ok(world[key].every(s=>s.beds[0].model===s.beds[1].model))
  assert.equal(new Set(records.flatMap(r=>r.beds.map(b=>b.model))).size,7)
  assert.ok(new Set(records.flatMap(r=>r.beds.map(b=>b.finish))).size>=5)
  const scene=buildingScene(world)
  const meshes=scene.root.children.filter(m=>m.name.startsWith('home-bed/'))
  assert.equal(meshes.reduce((sum,m)=>sum+m.count,0),records.reduce((sum,r)=>sum+r.beds.length,0))
  const matrix=new T.Matrix4()
  for(const {site,beds} of records) {
    const type=site.type??'bungalow'
    const homes=world.population.residences.filter(r=>r.building===type+':'+site.id)
    assert.equal(homes.reduce((sum,r)=>sum+r.capacity,0),type==='apartments1'?10:types.slice(4).includes(type)?3:2)
    for(const bed of beds) {
      const mesh=meshes.find(m=>m.name==='home-bed/'+bed.model+'/'+bed.finish)
      assert.ok(mesh?.isInstancedMesh)
      assert.ok(homeBedModule(bed).parts.some(p=>p.color===bed.finish))
      const points=Array.from({length:mesh.count},(_,i)=>{
        mesh.getMatrixAt(i,matrix)
        const p=new T.Vector3().setFromMatrixPosition(matrix)
        const local=localPoint(site,p.x,p.z)
        return Math.hypot(local.x-bed.x,p.y-site.y-bed.y,local.z-bed.z)
      })
      assert.ok(points.some(d=>d<1e-4),site.address+'/'+bed.id)
      const object=siteInteractions(site).find(o=>o.id===type+'/'+site.id+'/'+bed.id)
      assert.equal(object.model,bed.model)
      assert.ok(object.slots.every(s=>s.approaches.length && s.exit))
      if(type==='apartments1') assert.ok(homes.some(h=>h.id===object.residenceId))
    }
  }
})

test('one bed per apartment unit, its own floor and residence, foot accessible from the unit entry',()=>{
  const site={type:'apartments1',id:3,x:0,y:0,z:0,turn:0}
  const beds=homeBeds(site),objects=siteInteractions(site).filter(o=>o.model.startsWith('domestic'))
  assert.equal(beds.length,10)
  for(const unit of apartmentUnits) {
    const bed=beds.find(p=>p.unit===unit.number)
    const object=objects.find(o=>o.unit===unit.number)
    const [slot]=object.slots, [x,y,z]=slot.exit
    assert.equal(object.residenceId,apartmentResidenceId(site,unit.index))
    close(y,slab+rise*unit.level)
    assert.ok(siteBlocked(site,bed.x,bed.z,y))
    const check=([x,z])=>siteBlocked(site,x,z,y,undefined,.3)?null:y
    assert.ok(gridRoute([unit.side*3.5,3.5],[x,z],{bounds:[-10,-8,10,8],spacing:.2,check}),
      'unit '+unit.number)
  }
})

test('all three medium-house sleeping slots exit through the proper doors, including rotated sites',()=>{
  for(const type of ['mediumHouse1','bungalow']) for(const yaw of [0,.63,Math.PI/2,Math.PI]) {
    const site={type,id:9,x:23,y:8,z:-13,yaw}
    const beds=siteInteractions(site).filter(o=>o.model.startsWith('domestic'))
    assert.deepEqual(beds.map(b=>b.slots.length),[2,1])
    for(const [i,bed] of beds.entries()) for(const slot of bed.slots) {
      const [x,y,z]=slot.exit
      const route=homeExit({site,home:{},foot:{x,y,z}})
      assert.ok(route,type+'/'+i+'/'+yaw)
      assert.ok(Math.hypot(route[0].x-x,route[0].y-y,route[0].z-z)<1e-5)
      const doors=route.filter(p=>p.door).map(p=>p.door)
      assert.deepEqual(doors,type==='mediumHouse1'?[doorId(site,i===0?2:3),doorId(site,0)]:[doorId(site,0)])
      assert.equal(route.some(p=>p.stair===true),type==='mediumHouse1')
    }
  }
})
