import test from 'node:test'
import assert from 'node:assert/strict'
import { generateDefaults } from '../client/generation.js'
import { settings,requestedResidentialBeds,categoryKeys,ruralKey,perVillageKey,citySpan,maxCitySize } from '../client/settings.js'

test('Generate startup and Defaults share the specified city preset, with 302 urban buildings and 1011 requested beds',()=>{
  const config=settings(generateDefaults)
  assert.deepEqual([config.cities,config.citySize],[2,5])
  assert.equal(citySpan(1,435),96)
  assert.equal(citySpan(10,435),783)
  assert.deepEqual(categoryKeys.map(key=>[key,config[key],config[ruralKey(key)],config[perVillageKey(key)]]),[
    ['smallHouses',219,20,false],['mediumHouses',3,8,false],['smallApartments',50,0,false],
    ['restaurants',8,0,true],['schools',3,0,true],['hospitals',2,0,true],
    ['policeStations',1,0,true],['furnitureStores',1,0,true],['prisons',0,1,false],['smallParks',0,0,false],['mediumParks',0,0,false]
  ])
  assert.equal(categoryKeys.reduce((sum,key)=>sum+config[key]*(config[perVillageKey(key)]?2:1),0),302)
  assert.deepEqual(requestedResidentialBeds(config),{singles:0,doubles:0,smallSpaces:478,mediumSpaces:33,apartmentSpaces:500,spaces:1011})
  assert.equal(config.population,1000)
  assert.equal(config.cars,58)
  assert.deepEqual([config.hills,config.mountains,config.roughness,config.spacing,config.island,config.coast,config.lakes,config.lakeSize],[15,35,10,2,435,100,0,1])
  assert.deepEqual([config.forest,config.pine,config.oak,config.birch,config['dead-tree'],config.rocks,config.plants],[60,100,100,100,100,35,100])
  assert.deepEqual([config.density,config.layoutRandomness,config.cityShape],[65,50,65])
  assert.ok(!Object.hasOwn(config,'roadRatio'))
  assert.equal(config.culDeSacs,3)
  assert.equal(settings().culDeSacs,0)
  assert.equal(settings({culDeSacs:'10'}).culDeSacs,10)
  for(const culDeSacs of [-1,11,1.5,true]) assert.throws(()=>settings({culDeSacs}),RangeError)
  assert.equal(settings().cityShape,0,'older API presets keep regular orthogonal streets')
  assert.equal(settings({cityShape:'100'}).cityShape,100)
  for(const cityShape of [-1,101,1.5,true]) assert.throws(()=>settings({cityShape}),RangeError)
  assert.equal(settings().population,20,'legacy server fallback is not the UI preset')
})

test('requested jobs count shifts and per-city workers separately from student places',async()=>{
  const {requestedJobCapacity}=await import('../client/job-capacity.js')
  const {jobCapacity,workplaceRoles}=await import('../workplace-shifts.js')
  assert.deepEqual(requestedJobCapacity(settings(generateDefaults)),{jobs:98,students:60,maxJobs:146})
  assert.deepEqual(requestedJobCapacity(settings({...generateDefaults,cities:0})),{jobs:8,students:0})
  assert.deepEqual(requestedJobCapacity(settings({...generateDefaults,cities:1})),{jobs:53,students:30,maxJobs:77})
  assert.deepEqual(jobCapacity(workplaceRoles.hospital),{jobs:8,students:0})
  assert.deepEqual(jobCapacity(workplaceRoles.school),{jobs:2,students:10})
})

test('city count constrains diameter consistently for UI and server',()=>{
  for(const [count,max] of [[0,10],[1,10],[2,5],[4,4],[7,3],[12,2],[20,1]]) {
    assert.equal(maxCitySize(count),max)
    assert.equal(settings({cities:count,citySize:10}).citySize,max)
  }
  assert.equal(settings({cities:2,citySize:3}).citySize,3)
})
