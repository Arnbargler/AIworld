import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { ground } from '../client/ground.js'
import { localPoint } from '../client/buildings.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { houseSites,lowRiseSites,bungalowSite } from '../client/assets/buildings/low-rise-sites.js'
import { bungalow } from '../client/assets/buildings/bungalow.js'
import { mediumHouseTypes } from '../client/assets/buildings/medium-house-specs.js'
import { roadWidth,sidewalkWidth } from '../client/settings.js'
import { emptyBlueprint,compileCity,snapBuilding } from '../client/city-blueprint.js'

const types=[...Object.keys(houseSites),'mediumHouse1','bungalow',...mediumHouseTypes]
const definition=type=>type==='bungalow'?bungalowSite:lowRiseSites[type]
const model=type=>type==='bungalow'?bungalow:lowRiseDesigns[type].model
const close=(a,b)=>Math.abs(a-b)<1e-5
const worldPoint=(site,x,z)=>{
  const yaw=site.yaw??(site.turn??0)*Math.PI/2,c=Math.cos(yaw),s=Math.sin(yaw)
  return [site.x+c*x+s*z,site.z-s*x+c*z]
}
test('every small and medium house has one full car driveway beside its separate front entrance',()=>{
  assert.equal(types.length,14)
  for(const type of types) {
    const d=definition(type),parking=d.homeParking
    assert.ok(parking.width>=2.7&&parking.length>=4.5,type)
    assert.ok(Math.abs(parking.x)+parking.width/2<=d.halfWidth,type)
    assert.ok(Math.abs(parking.x-d.entryX)>parking.width/2+1.55/2,type)
    assert.ok(close(parking.z+parking.length/2,d.front),type)
    const parts=model(type).parts.filter(p=>p.color==='asphalt'&&p.flight==='landing')
    assert.equal(parts.length,1,type)
    assert.deepEqual(parts[0].position,[parking.x,0,parking.z])
    assert.deepEqual(parts[0].scale,[parking.width,.06,parking.length])
    assert.ok(close(model(type).doors[0].z,type==='bungalow'?6:d.doorZ),type)
  }
})
test('procedural urban and rural homes have level clear driveways, with urban access joined to sidewalks',()=>{
  const counts=Object.fromEntries(types.map(type=>[definition(type).key,1]))
  const rural=Object.fromEntries(types.map(type=>[definition(type).key+'Rural',1]))
  for(const spacing of [1,2,4]) {
    const w=generate('Meadow',{spacing,lakes:0,cities:1,citySize:4,...counts,...rural,population:0})
    for(const type of types) {
      const d=definition(type),p=d.homeParking,sites=w[d.key]
      assert.equal(sites.length,2,type)
      for(const site of sites) {
        for(const x of [p.x-p.width/2,p.x,p.x+p.width/2]) for(const z of [p.z-p.length/2,p.z,p.z+p.length/2]) {
          const [u,v]=worldPoint(site,x,z)
          assert.ok(close(ground(w.heights,u,v),site.y),type+' '+spacing+' '+JSON.stringify({site:site.id,x,z,y:ground(w.heights,u,v),expected:site.y}))
        }
        if(site.village===undefined) {
          assert.ok(!w.props.some(prop=>{
            const q=localPoint(site,prop.x,prop.z)
            return Math.abs(q.x-p.x)<p.width/2+prop.radius&&Math.abs(q.z-p.z)<p.length/2+prop.radius
          }),type)
          continue
        }
        const village=w.villages[site.village]
        const drive=village.paths.find(path=>{
          const q=localPoint(site,path.x,path.z)
          return path.surface==='asphalt'&&close(q.x,p.x)&&close(q.z-path.length/2,d.front)
        })
        assert.ok(drive,type)
        assert.equal(drive.width,p.width)
        assert.ok(drive.length>=.5-1e-5&&drive.length<=1+1e-5,type+' '+drive.length)
        const [x,z]=worldPoint(site,p.x,d.front+drive.length)
        assert.ok(village.roads.some(r=>{
          const u=x-r.x,v=z-r.z,c=Math.cos(r.angle),s=Math.sin(r.angle)
          return close(Math.abs(-s*u+c*v),roadWidth/2+sidewalkWidth)&&Math.abs(c*u+s*v)<=r.length/2+1e-5
        }),type)
      }
    }
  }
})
test('manual editor snaps every house with a pedestrian approach and separate driveway',()=>{
  const pad={x:0,z:0,hx:200,hz:200},blueprint=emptyBlueprint()
  blueprint.roads=[{id:'road',kind:'straight',points:[{x:-180,z:0},{x:180,z:0}]}]
  const {roads}=compileCity(blueprint,pad)
  for(const [i,type] of types.entries()) {
    const site={id:'home'+i,...snapBuilding(type,{x:-150+i*22,z:18},roads)}
    blueprint.buildings.push(site)
  }
  const scene=compileCity(blueprint,pad)
  for(const b of scene.buildings) {
    assert.equal(b.paths.length,2,b.site.model)
    const d=definition(b.site.model),drive=b.paths[1]
    assert.equal(drive.surface,'asphalt')
    assert.equal(drive.width,d.homeParking.width)
    assert.ok(close(drive.length,.5),b.site.model+' '+drive.length)
    const q=localPoint(b.site,drive.x,drive.z)
    assert.ok(close(q.x,d.homeParking.x)&&close(q.z-drive.length/2,d.front))
  }
})

test('compact rural plots stay level across the full parking bay in a constrained high-count island',()=>{
  const w=generate('hill',{spacing:4,bungalows:100,houses:1000,cars:100,island:350,coast:100,lakeSize:5})
  assert.ok(w.houses.length>=500&&w.houses.length<1000)
  const p=houseSites.house.homeParking
  for(const site of w.houses) {
    for(const x of [p.x-p.width/2,p.x+p.width/2]) for(const z of [p.z-p.length/2,p.z+p.length/2]) {
      const [u,v]=worldPoint(site,x,z)
      assert.ok(close(ground(w.heights,u,v),site.y),JSON.stringify({u,v,site:site.id}))
    }
  }
})

test('wonky streets and low density still keep home driveways within one metre of the sidewalk',()=>{
  const counts=Object.fromEntries(types.map(type=>[definition(type).key,4]))
  const w=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:7,cityShape:100,
    density:10,layoutRandomness:100,culDeSacs:7,...counts,population:0})
  let checked=0
  for(const type of types) {
    const d=definition(type),p=d.homeParking
    for(const site of w[d.key]) {
      if(site.village===undefined)continue
      const drive=w.villages[site.village].paths.find(path=>{
        const q=localPoint(site,path.x,path.z)
        return path.surface==='asphalt'&&close(q.x,p.x)&&close(q.z-path.length/2,d.front)
      })
      assert.ok(drive,type)
      assert.ok(drive.length>=.5-1e-5&&drive.length<=1+1e-5,type+' '+drive.length)
      checked++
    }
  }
  assert.ok(checked>=40,'exercise a substantial number of fitted street frontages: '+checked)
})
