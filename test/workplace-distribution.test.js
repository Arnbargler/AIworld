import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { buildingCategories } from '../client/settings.js'

const separation=sites=>Math.min(...sites.flatMap((a,i)=>sites.slice(i+1)
  .map(b=>Math.hypot(a.x-b.x,a.z-b.z))))

test('city workplaces prefer separate neighbourhoods without losing requested sites',()=>{
  const options={spacing:4,cities:1,citySize:7,cityShape:85,density:100,culDeSacs:5,
    island:435,coast:0,lakes:0,population:0,smallHouses:60,
    schools:3,hospitals:3,policeStations:3,furnitureStores:3,prisons:3,restaurants:8}
  const restaurants=buildingCategories.restaurants,models=restaurants.models
  try {
    restaurants.models=models.filter(type=>type!=='convenienceStore')
  for(const seed of ['Meadow','Bends','School district']) {
    const world=generate(seed,options)
    assert.equal(world.villages.length,1)
    assert.equal(world.villages[0].culDeSacs,5)
    for(const [key,category] of Object.entries(buildingCategories)) {
      if(!category.disperse)continue
      const sites=category.models.flatMap(model=>world[model]).filter(site=>site.village===0)
      assert.equal(sites.length,options[key],key)
      assert.ok(separation(sites)>=45,key+' avoids immediate same-category neighbours')
      if(key==='schools')assert.ok(separation(sites)>=85,'schools serve different neighbourhoods')
      if(key==='restaurants')assert.ok(new Set(sites.map(s=>s.type)).size>1,'mixed restaurants share spacing')
    }
  }
  } finally {restaurants.models=models}
  const mixed=generate('Bends',options)
  assert.ok(mixed.convenienceStore.length>0)
  for(const [key,category] of Object.entries(buildingCategories)) {
    if(!category.disperse)continue
    const sites=category.models.flatMap(model=>mixed[model]).filter(site=>site.village===0)
    assert.equal(sites.length,options[key],key)
    assert.ok(separation(sites)>=45,key+' avoids immediate same-category neighbours in the new catalogue')
    if(key==='schools')assert.ok(separation(sites)>=85,'schools serve different neighbourhoods')
  }
})

test('small towns relax the spacing preference and retain workplaces that fit',()=>{
  const options={spacing:4,cities:1,citySize:1,smallHouses:0,schools:6,schoolsPerVillage:true,
    cityShape:0,density:100,layoutRandomness:0,population:0,coast:0,lakes:0}
  const world=generate('Meadow',options)
  assert.equal(world.villages[0].roads.length,1)
  assert.equal(world.schools.length,6)
  assert.ok(separation(world.schools)<45,'the spacing target is not a hard constraint')
  assert.ok(world.schools.every(s=>s.village===0))
  assert.deepEqual(generate('Meadow',options).schools,world.schools)
})
