import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { apartmentVariantTypes,apartmentVariants,variantUnits,variantBedCounts,variantRise,variantLift } from '../client/assets/buildings/apartment-specs.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { siteInteractions,localPoint,siteBlocked,walkingHeight,doorId } from '../client/buildings.js'
import { homeExit } from '../navigation.js'
import { apartmentCircuit } from '../client/assets/buildings/apartments.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { residentHomes } from '../resident-homes.js'
import { lightRegion } from '../lighting-occupancy.js'
import { requestedResidentialBeds } from '../client/settings.js'

test('four new apartment designs have real beds, private circuits and accessible stairs on every floor',()=>{
  const unique=new Set()
  for(const type of apartmentVariantTypes) {
    const spec=apartmentVariants[type],design=lowRiseDesigns[type],units=variantUnits(type)
    assert.ok(spec.levels>=3&&spec.levels<=7)
    assert.equal(design.stairRoutes.length,spec.levels-1)
    const site={type,id:0,x:22,y:8,z:-15,yaw:.71}
    const objects=siteInteractions(site)
    const open=new Set(design.model.doors.map((d,i)=>doorId(site,i)))
    for(const id of open) {assert.ok(!unique.has(id));unique.add(id)}
    const beds=objects.filter(o=>o.model.startsWith('domestic'))
    const capacity=beds.reduce((n,b)=>n+b.slots.length,0)
    const {singles,doubles}=variantBedCounts(type)
    assert.ok(capacity>=8)
    assert.equal(capacity,singles+2*doubles)
    assert.equal(objects.filter(o=>o.model==='lightSwitch').length,units.length)
    for(const bed of beds) {
      const unit=units.find(u=>u.number===bed.unit)
      const region=lightRegion(site,unit.number)
      for(const {exit:[x,y,z]} of bed.slots) {
        assert.equal(y,site.y+variantLift+unit.level*variantRise)
        assert.ok(region.contains({x,y,z}))
        const route=homeExit({site,home:{unit:unit.number},foot:{x,y,z}})
        assert.ok(route?.length>=4,bed.id)
        assert.equal(route.filter(p=>p.door).length,2)
        assert.equal(route.at(-1).y,site.y)
        assert.ok(route.filter(p=>p.stair).length>=unit.level*20)
        for(const p of route) {
          const q=localPoint(site,p.x,p.z),h=p.y-site.y
          assert.ok(!siteBlocked(site,q.x,q.z,h,open,.3),type+' '+JSON.stringify(p))
          if(design.storeys.contains(q.x,q.z)) assert.ok(Math.abs(walkingHeight(site,q.x,q.z,h)-h)<.19)
        }
      }
    }
  }
})

test('all variants generate in cities and rural lots, assign residents and share batches',()=>{
  const counts=Object.fromEntries(apartmentVariantTypes.map(type=>[type,1]))
  const options={spacing:4,lakes:0,cities:1,citySize:3,bungalows:0,population:100,...counts,
    ...Object.fromEntries(apartmentVariantTypes.map(type=>[type+'Rural',1]))}
  const w=generate('Meadow',options),beds=requestedResidentialBeds(w.config).spaces
  const residents=residentHomes(w)
  assert.equal(beds,80)
  assert.equal(residents.length,beds)
  for(const type of apartmentVariantTypes) {
    assert.equal(w[type].length,2)
    assert.equal(w[type].filter(site=>site.village!==undefined).length,1)
    assert.ok(w[type].every(site=>site.address.includes('Apartments '+type.slice(-1))))
    assert.ok(residents.filter(r=>r.site.type===type).every(r=>homeExit(r)))
  }
  const rendered=buildingScene(w,{value:0})
  for(const type of apartmentVariantTypes) {
    const shell=rendered.root.getObjectByName(type)
    assert.equal(shell.count,2)
    assert.ok(shell.geometry.attributes.circuitMask)
  }
  for(const type of apartmentVariantTypes) {
    const shell=rendered.root.getObjectByName(type),mask=shell.geometry.attributes.circuitMask
    const all=2**variantUnits(type).length-1
    rendered.syncLights(new Set([apartmentCircuit(w[type][0],1)]))
    assert.equal(mask.getX(w[type][0].id),all-1)
    assert.equal(mask.getX(w[type][1].id),all)
  }
})
