import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { spreadCityWorkplaces } from '../city-layout.js'
import { buildingCategories } from '../client/settings.js'

const separation=sites=>Math.min(...sites.flatMap((a,i)=>sites.slice(i+1)
  .map(b=>Math.hypot(a.x-b.x,a.z-b.z))))

test('cities disperse exact non-residential models without losing requested sites',()=>{
  const options={spacing:4,cities:1,citySize:7,cityShape:85,density:100,culDeSacs:5,
    island:435,coast:0,lakes:0,population:0,smallHouses:60,
    schools:10,hospitals:3,policeStations:3,furnitureStores:3,prisons:3,restaurants:24,recreation:12}
  for(const seed of ['Meadow','Bends','School district']) {
    const world=generate(seed,options)
    assert.equal(world.villages.length,1)
    assert.equal(world.villages[0].culDeSacs,5)
    for(const [key,category] of Object.entries(buildingCategories)) {
      if(!category.disperse)continue
      const sites=category.models.flatMap(model=>world[model]).filter(site=>site.village===0)
      assert.equal(sites.length,options[key]??0,key)
      for(const model of category.models) {
        const matching=world[model].filter(site=>site.village===0)
        assert.ok(separation(matching)>=45,model+' avoids immediate same-design neighbours')
      }
      if(key==='restaurants')assert.ok(new Set(sites.map(s=>s.type)).size>1,'mixed restaurants')
    }
  }
})

test('small towns relax the spacing preference and retain workplaces that fit',()=>{
  const options={spacing:4,cities:1,citySize:1,smallHouses:0,schools:6,schoolsPerVillage:true,
    cityShape:0,density:100,layoutRandomness:0,population:0,coast:0,lakes:0}
  const world=generate('Meadow',options)
  assert.equal(world.villages[0].roads.length,1)
  assert.equal(world.schools.length+world.highSchools.length,6)
  assert.ok(separation([...world.schools,...world.highSchools])<45,'the spacing target is not a hard constraint')
  assert.ok([...world.schools,...world.highSchools].every(s=>s.village===0))
  const repeated=generate('Meadow',options)
  assert.deepEqual(repeated.schools,world.schools)
  assert.deepEqual(repeated.highSchools,world.highSchools)
})

test('a shared cul-de-sac is cleared of duplicate schools; unlike restaurants are not moved',()=>{
  const roads=[
    {x:0,z:0,angle:0,length:100,street:0,culDeSac:0,turnaround:true},
    {x:0,z:80,angle:0,length:100,street:1},
    {x:0,z:-80,angle:0,length:100,street:2}
  ]
  const names=['schools','burgerWorlds','fastFood2']
  const designs=Object.fromEntries(names.map(name=>[name,{halfWidth:5,front:4,back:4}]))
  const requests=names.map(name=>({name,gap:1,setback:11}))
  const lot=(name,x,reserved=false)=>({name,x,z:11,angle:0,side:1,setback:11,roadIndex:0,reserved})
  const mixed=[lot('burgerWorlds',-40),lot('fastFood2',-25)]
  const base={roads,pitch:40,seed:77}
  const justMixed={...base,lots:mixed}
  assert.equal(spreadCityWorkplaces(justMixed,requests,designs,()=>true),justMixed)
  const plan={...base,lots:[...mixed,lot('schools',-10,true),lot('schools',10),lot('schools',30)]}
  const repaired=spreadCityWorkplaces(plan,requests,designs,()=>true)
  assert.deepEqual(repaired.lots.slice(0,2),mixed)
  assert.deepEqual(repaired.lots.map(({name,reserved})=>({name,reserved})),
    plan.lots.map(({name,reserved})=>({name,reserved})))
  const schools=repaired.lots.filter(l=>l.name==='schools')
  assert.ok(separation(schools)>=45)
  assert.ok(schools.filter(l=>roads[l.roadIndex].culDeSac===0).length<=1)
  assert.deepEqual(spreadCityWorkplaces(plan,requests,designs,()=>true),repaired)
})

test('standalone rural schools also use separate neighbourhoods when space permits',()=>{
  const w=generate('Meadow',{spacing:4,cities:0,coast:0,lakes:0,population:0,
    smallHouses:0,schools:0,schoolsRural:12})
  assert.equal(w.schools.length+w.highSchools.length,12)
  assert.ok([...w.schools,...w.highSchools].every(s=>s.village===undefined))
  assert.ok(separation([...w.schools,...w.highSchools])>=45)
})

test('filled frontage can exchange a house and school without sacrificing either',()=>{
  const roads=[{x:0,z:0,angle:0,length:100,street:0,culDeSac:0},
    {x:0,z:80,angle:0,length:100,street:1}]
  const names=['schools','houses']
  const designs=Object.fromEntries(names.map(name=>[name,{halfWidth:5,front:4,back:4}]))
  const requests=names.map(name=>({name,gap:1,setback:11}))
  const lot=(name,x,roadIndex,reserved=false)=>({name,x,z:roads[roadIndex].z+11,
    angle:0,side:1,setback:11,roadIndex,reserved})
  const lots=[lot('schools',-25,0,true),lot('schools',-9,0),lot('houses',9,1)]
  const plan={roads,lots,pitch:40,seed:77}
  // The only legal terrain positions are already occupied.
  const accept=l=>lots.some(p=>Math.hypot(p.x-l.x,p.z-l.z)<1e-6)
  const repaired=spreadCityWorkplaces(plan,requests,designs,accept)
  assert.deepEqual(repaired.lots.map(({name,reserved})=>({name,reserved})),
    lots.map(({name,reserved})=>({name,reserved})))
  assert.equal(repaired.lots.filter(l=>l.name==='schools'&&l.roadIndex===0).length,1)
  assert.equal(repaired.lots.find(l=>l.name==='houses').roadIndex,0)
  assert.ok(repaired.lots.every(accept))
})
