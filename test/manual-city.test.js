import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { generate,previewDesignTerrain } from '../world.js'
import { prepareIsland } from '../island-generation.js'
import { Island } from '../session.js'
import { cityDesignRequests } from '../design-http.js'
import { playerIdentity } from '../player-identity.js'
import { emptyBlueprint,compileCity,roadPieces,snapRoadPoint,roadSnapNodes,roadSnapTarget,snapBuilding,snapLamp,cityModels,cityCapacity,modelGroups } from '../client/city-blueprint.js'
import { ground } from '../client/ground.js'
import { buildingSites } from '../addresses.js'
import { residentHomes } from '../resident-homes.js'
import { homeExit,workplaceStation,buildingEntry,outdoorRoute } from '../navigation.js'
import { roadStrip } from '../client/assets/road-surface.js'

const config={spacing:4,lakes:1,island:435,hills:15,mountains:35,roughness:10,cities:1,citySize:5,
  smallHouses:30,smallHousesRural:3,mediumHouses:6,mediumHousesRural:1,restaurants:10,restaurantsRural:0,
  recreation:4,schools:3,schoolsRural:2,churches:2,churchesRural:1,population:8}
const width=300
function fixture(seed='Meadow') {
  const {pad}=previewDesignTerrain(seed,config,width),{x,z}=pad,blueprint=emptyBlueprint()
  const point=(dx,dz)=>({x:x+dx,z:z+dz})
  blueprint.roads.push({id:'main',kind:'straight',points:[point(-110,0),point(110,0)]},
    {id:'cross',kind:'straight',points:[point(0,-100),point(0,100)]},
    {id:'bend',kind:'curve',points:[point(110,0),point(130,0),point(130,35)]},
    {id:'end',kind:'turnaround',points:[point(0,100),point(0,126)]})
  const {roads}=compileCity(blueprint,pad)
  blueprint.buildings.push({id:'h1',...snapBuilding('house',point(-52,13),roads)},
    {id:'h2',...snapBuilding('house2',point(-35,13),roads)},
    {id:'food',...snapBuilding('burgerWorld',point(-50,-15),roads)},
    {id:'school',...snapBuilding('highSchool',point(54,-20),roads)},
    {id:'church',...snapBuilding('church',point(55,24),roads)})
  blueprint.lamps.push({id:'lamp',...snapLamp(point(-83,10),roads)})
  return {pad,blueprint,width}
}
test('manual roads split crossings, connect curves and a turnaround, and keep all authored building models selectable',()=>{
  const {pad,blueprint}=fixture(),scene=compileCity(blueprint,pad)
  assert.equal(scene.roads.filter(r=>r.street==='main').length,2)
  assert.equal(scene.roads.filter(r=>r.street==='cross').length,2)
  assert.equal(scene.roads.filter(r=>r.culDeSac==='end').length,24)
  assert.ok(scene.roads.some(r=>r.startMiter))
  const snapped=snapRoadPoint({x:pad.x-36,z:pad.z+.1},scene.roads)
  assert.ok(Math.abs(snapped.z-pad.z)<1e-7)
  assert.equal(scene.lamps.length,1)
  assert.ok(scene.buildings.every(b=>b.paths.length&&b.paths[0].width===1.55))
  assert.ok(scene.buildings.find(b=>b.site.model==='church').paths.some(p=>p.surface==='asphalt'))
  assert.deepEqual(new Set(modelGroups.flatMap(g=>g.models)),new Set(Object.keys(cityModels)))
  assert.ok(cityCapacity(blueprint).beds>=4)
  assert.equal(cityCapacity(blueprint).students,10)
})
test('road magnet chooses actual endpoints, junctions and centre lines rather than curve subdivisions',()=>{
  const pad={x:0,z:0,hx:200,hz:200},blueprint=emptyBlueprint()
  blueprint.roads=[
    {id:'main',kind:'straight',points:[{x:-100,z:0},{x:100,z:0}]},
    {id:'cross',kind:'straight',points:[{x:0,z:-60},{x:0,z:60}]},
    {id:'curve',kind:'curve',points:[{x:100,z:0},{x:130,z:0},{x:130,z:40}]}
  ]
  const {roads}=compileCity(blueprint,pad)
  const nodes=roadSnapNodes(roads)
  assert.equal(nodes.filter(n=>n.kind==='end').length,4)
  assert.equal(nodes.filter(n=>n.kind==='junction').length,2)
  const near=(p,expected)=>assert.ok(Math.hypot(p.x-expected.x,p.z-expected.z)<1e-6)
  // Even though the centre-line is closer, snap to the junction when nearby.
  let target=roadSnapTarget({x:6,z:2},roads,10)
  assert.equal(target.kind,'junction');near(target.point,{x:0,z:0})
  target=roadSnapTarget({x:-96,z:3},roads,10)
  assert.equal(target.kind,'end');near(target.point,{x:-100,z:0})
  target=roadSnapTarget({x:-39.4,z:7},roads,10)
  assert.equal(target.kind,'centre');near(target.point,{x:-39.4,z:0})
  const piece=roads.filter(r=>r.street==='curve')[6]
  target=roadSnapTarget(piece,roads,.5)
  assert.equal(target.kind,'centre');near(target.point,piece)
  assert.equal(roadSnapTarget({x:-100,z:0},roads,10,'main'),null)
  assert.equal(roadSnapTarget({x:50,z:50},roads,8),null)
  const branch={id:'branch',kind:'straight',points:[roadSnapTarget({x:37,z:5},roads,10).point,{x:37,z:30}]}
  const joined=compileCity({...blueprint,roads:[...blueprint.roads,branch]},pad)
  assert.ok(roadSnapNodes(joined.roads).some(n=>n.kind==='junction'&&Math.hypot(n.point.x-37,n.point.z)<1e-6))
})
test('manual blueprint validation rejects overlaps, missing access, out-of-area items and overlapping roads',()=>{
  const {pad,blueprint}=fixture()
  for(const mutate of [
    b=>b.buildings.push({...b.buildings[0],id:'overlap'}),
    b=>b.buildings.push({id:'off',model:'house',x:pad.x+200,z:pad.z,yaw:0}),
    b=>b.roads.push({id:'dupe',kind:'straight',points:b.roads[0].points}),
    b=>b.lamps.push({id:'blocked',x:pad.x,z:pad.z,angle:0}),
    b=>b.roads=[],
    b=>b.buildings[0].yaw+=Math.PI,
    b=>b.buildings[0].id=b.roads[0].id
  ]){
    const copy=structuredClone(blueprint);mutate(copy)
    assert.throws(()=>compileCity(copy,pad),RangeError)
  }
})
test('all building models can use ordinary straight road frontage with real access paths',()=>{
  const pad={x:0,z:0,hx:200,hz:200},blueprint=emptyBlueprint()
  blueprint.roads.push({id:'road',kind:'straight',points:[{x:-150,z:0},{x:150,z:0}]})
  const scene=compileCity(blueprint,pad)
  for(const model of Object.keys(cityModels)){
    const building={id:'item',...snapBuilding(model,{x:0,z:20},scene.roads)}
    assert.doesNotThrow(()=>compileCity({...blueprint,buildings:[building]},pad),model)
  }
})
test('manual island keeps the preflattened pad, only authored urban sites and lamps, automatic paths and procedural rural lots',()=>{
  const {pad,blueprint}=fixture()
  const world=generate('Meadow',config,undefined,{width,blueprint})
  const city=world.villages[0],sites=[...buildingSites(world)]
  assert.equal(world.villages.length,1)
  assert.equal(city.manual,true)
  assert.deepEqual([city.x,city.y,city.z,city.hx,city.hz],[pad.x,pad.y,pad.z,pad.hx,pad.hz])
  const urban=sites.filter(s=>s.site.village!==undefined)
  assert.deepEqual(new Set(urban.map(s=>s.site.designId)),new Set(blueprint.buildings.map(b=>b.id)))
  assert.equal(urban.find(s=>s.site.designId==='school').type,'highSchool')
  assert.ok(sites.some(s=>s.site.village===undefined))
  assert.equal(city.lamps.length,1)
  assert.equal(world.props.filter(p=>p.type==='streetlight').length,1)
  assert.equal(city.trees.length,0)
  for(const b of urban)assert.equal(b.site.y,pad.y)
  for(const r of city.roads)for(const [x,z] of roadStrip(r,9))assert.ok(Math.abs(ground(world.heights,x,z)-pad.y)<1e-6)
  const resident=residentHomes(world).find(r=>r.site.designId==='h1')
  const exit=homeExit(resident),shop=urban.find(s=>s.site.designId==='food').site
  const work=workplaceStation(shop,'Cook',0)
  const entry=work?.entry??buildingEntry(shop,work.point)
  assert.ok(outdoorRoute(world,exit.at(-1),entry[0],true),'real home-to-restaurant route')
  const procedural=generate('Meadow',config)
  assert.equal(procedural.manualCity,undefined)
  assert.ok(procedural.villages[0].roads.length>0)
  assert.ok([...buildingSites(procedural)].filter(s=>s.site.village!==undefined).length>urban.length)
})
test('manual world generation installs the blueprint and reuses the standard resident and runtime route worker, invalid design retains old world',async t=>{
  const {blueprint}=fixture()
  const island=new Island()
  t.after(()=>island.close())
  const host=island.join()
  assert.equal(await island.requestGeneration('Meadow',config,{width,blueprint}),true)
  assert.ok(island.world.manualCity)
  assert.ok(island.npcActors.size>0)
  assert.equal(island.members.has(host),true)
  const old=island.world,revision=island.revision
  assert.equal(await island.requestGeneration('Meadow',config,{width,blueprint:{...blueprint,roads:[]}}),false)
  assert.equal(island.world,old)
  assert.equal(island.revision,revision)
  assert.match(island.generation.message,/entrance/)
  assert.equal(await island.requestGeneration('Meadow',{spacing:4,population:0}),true)
  assert.equal(island.world.manualCity,undefined)
})
test('design HTTP endpoints are bounded and restricted to the current same-origin host and revision',async t=>{
  const island=new Island(),identity=playerIdentity(),cookie=identity.cookie.split(';')[0]
  const host=island.join(identity.id),guest=island.join('guest')
  const handler=cityDesignRequests(island)
  const server=createServer((req,res)=>handler(req,res,req.url))
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>{island.close();server.closeAllConnections();server.close()})
  const url='http://127.0.0.1:'+server.address().port
  const send=(path,data,headers={})=>fetch(url+path,{method:'POST',headers:{origin:url,cookie,'Content-Type':'application/json',...headers},body:JSON.stringify(data)})
  const base={id:host,revision:0,seed:'Meadow',config,width}
  assert.equal((await send('/design-preview',{...base,id:guest})).status,403)
  assert.equal((await send('/design-preview',{...base,revision:1})).status,403)
  assert.equal((await send('/design-preview',base,{origin:'http://wrong.test'})).status,403)
  assert.equal((await send('/design-preview',base,{cookie:'none=1'})).status,403)
  assert.equal((await send('/design-preview',{...base,width:90})).status,400)
  const preview=await send('/design-preview',base);assert.equal(preview.status,200)
  const {pad,blueprint}=fixture()
  assert.deepEqual((await preview.json()).pad,pad)
  assert.equal((await send('/design-start',{...base,blueprint:{version:99}})).status,400)
  assert.equal((await send('/design-start',{...base,blueprint})).status,202)
  while(island.generationJob)await new Promise(resolve=>setTimeout(resolve,20))
  assert.ok(island.world.manualCity)
})
