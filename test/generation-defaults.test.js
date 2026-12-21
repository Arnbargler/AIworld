import test from 'node:test'
import assert from 'node:assert/strict'
import { generateDefaults } from '../client/generation.js'
import { settings,requestedResidentialBeds,categoryKeys,ruralKey,perVillageKey,citySpan,maxCitySize } from '../client/settings.js'

test('Generate startup and Defaults share the specified city preset, with 477 urban buildings and 1048 requested beds',()=>{
  const config=settings(generateDefaults)
  assert.deepEqual([config.cities,config.citySize],[1,10])
  assert.equal(citySpan(1,435),96)
  assert.equal(citySpan(10,435),783)
  assert.deepEqual(categoryKeys.map(key=>[key,config[key],config[ruralKey(key)],config[perVillageKey(key)]]),[
    ['smallHouses',369,20,false],['mediumHouses',32,8,false],['smallApartments',15,0,false],
    ['restaurants',8,0,true],['schools',8,0,true],['hospitals',4,0,true],
    ['policeStations',3,0,true],['furnitureStores',1,0,true],['prisons',0,1,false],['churches',21,3,true],['officeBuildings',2,0,true],['recreation',14,0,false]
  ])
  assert.equal(categoryKeys.reduce((sum,key)=>sum+config[key]*(config[perVillageKey(key)]?config.cities:1),0),477)
  assert.deepEqual(requestedResidentialBeds(config),{singles:0,doubles:0,smallSpaces:778,mediumSpaces:120,apartmentSpaces:150,spaces:1048})
  assert.equal(config.population,1000)
  assert.equal(config.cars,58)
  assert.deepEqual([config.hills,config.mountains,config.roughness,config.spacing,config.island,config.coast,config.lakes,config.lakeSize],[15,35,10,2,435,100,1,1])
  assert.deepEqual([config.forest,config.pine,config.oak,config.birch,config['dead-tree'],config.rocks,config.plants],[60,100,100,100,100,35,100])
  assert.deepEqual([config.density,config.layoutRandomness,config.cityShape],[65,71,65])
  assert.ok(!Object.hasOwn(config,'roadRatio'))
  assert.equal(config.culDeSacs,7)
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
  assert.deepEqual(requestedJobCapacity(settings(generateDefaults)),{jobs:321,students:80,maxJobs:387})
  assert.deepEqual(requestedJobCapacity(settings({...generateDefaults,cities:0})),{jobs:23,students:0})
  assert.deepEqual(requestedJobCapacity(settings({...generateDefaults,cities:2})),{jobs:605,students:160,maxJobs:695})
  assert.deepEqual(jobCapacity(workplaceRoles.hospital),{jobs:9,students:0})
  assert.deepEqual(jobCapacity(workplaceRoles.school),{jobs:3,students:10})
})

test('city count constrains diameter consistently for UI and server',()=>{
  for(const [count,max] of [[0,10],[1,10],[2,5],[4,4],[7,3],[12,2],[20,1]]) {
    assert.equal(maxCitySize(count),max)
    assert.equal(settings({cities:count,citySize:10}).citySize,max)
  }
  assert.equal(settings({cities:2,citySize:3}).citySize,3)
})
