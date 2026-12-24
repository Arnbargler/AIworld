import test from 'node:test'
import assert from 'node:assert/strict'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { bungalow } from '../client/assets/buildings/bungalow.js'
import { apartmentDoors } from '../client/assets/buildings/apartments.js'
import { prison } from '../client/assets/buildings/prison.js'
import { insideBuilding } from '../client/buildings.js'
import { commandRoute,navigationStep,outdoorRoute,shortReposition,standingPoint,worldPoint } from '../navigation.js'
import { vehicleContains } from '../vehicle-footprint.js'

const designs=[...Object.entries(lowRiseDesigns).map(([type,d])=>
  [type,lowRiseSites[type].key,d.model.doors[0],d.plan.depth/2]),
  ['bungalow','bungalows',bungalow.doors[0]],['apartments1','apartments',apartmentDoors[0]],['prison','prisons',prison.doors[0]]]
function fixture(type,key,yaw) {
  const site={type,id:0,x:0,y:20,z:0,yaw}
  const world={seed:'doorstep',heights:new Float32Array(9).fill(20),levels:new Float32Array(9),
    props:[],villages:[],dirtPaths:[],[key]:[site]}
  return {world,site}
}
function walk(world,route,vehicles=[]) {
  const p={...route[0]},closed=new Set()
  for(const target of route.slice(1)) {
    assert.equal(target.door,undefined,'an exterior route must not invent a door crossing')
    let reached=false
    for(let i=0;i<2000&&!reached;i++){
      reached=navigationStep(world,p,target,.04,closed)
      assert.ok(!insideBuilding(world,p),'stays outside')
      assert.ok(!vehicles.some(v=>vehicleContains(v,p)),'stays clear of vehicles')
    }
    assert.ok(reached,'each leg is physically walkable')
  }
  assert.ok(Math.hypot(p.x-route.at(-1).x,p.z-route.at(-1).z)<1e-6)
}
test('every registered design has a walkable departure and arrival from its close exterior approach, including rotated sites',()=>{
  // Force the long-distance command planner, not its <=18 m local shortcut.
  // .42 m is a legal standing pose but inside many strict outdoor margins.
  let bridged=0
  for(const [type,key,door,front] of designs)for(const yaw of [0,.63]){
    const {world,site}=fixture(type,key,yaw),z=door?.z??front,x=door?door.x+door.width/2:0
    const near=worldPoint(site,x,0,z+.42),end=worldPoint(site,0,0,z+27)
    const start=standingPoint(world,near.x,near.z,near.y,new Set())
    assert.ok(start,type+' valid doorstep')
    if(!outdoorRoute(world,start,end,false))bridged++
    for(const [a,b] of [[start,end],[end,start]]){
      const route=commandRoute(world,null,a,b)
      assert.ok(route?.length>=2,type+' route at '+yaw)
      assert.deepEqual(route[0],a)
      assert.ok(Math.hypot(route.at(-1).x-b.x,route.at(-1).z-b.z)<1e-6)
      walk(world,route)
    }
  }
  assert.ok(bridged>=designs.length,'exercise the actual clearance gap')
})

test('short failed-trip reposition chooses a different physical heading around an obstruction and remembers recent origins',()=>{
  const {world,site}=fixture('familyRestaurant2','familyRestaurant2',0)
  const start=worldPoint(site,0,0,8.42)
  // Forward is the closed restaurant door; a car occupies the opposite leg.
  const vehicles=[{type:'car',x:0,y:20,z:12,yaw:0}]
  const route=shortReposition(world,{start,angle:-Math.PI/2,vehicles})
  assert.ok(route?.length===2)
  assert.deepEqual(route[0],start)
  assert.ok(Math.hypot(route[1].x-start.x,route[1].z-start.z)<=3.00001)
  walk(world,route,vehicles)
  const next=shortReposition(world,{start,angle:-Math.PI/2,vehicles,visited:[route[1]]})
  assert.ok(next?.length===2)
  assert.ok(Math.hypot(next[1].x-route[1].x,next[1].z-route[1].z)>=1)
  walk(world,next,vehicles)
  // A genuinely trapped actor has no legal move; never fake one.
  world.props.push({x:start.x,z:start.z,radius:10})
  // Query indexes are revision-local; use a fresh world for changed static geometry.
  assert.equal(shortReposition({...world},{start,angle:0}),undefined)
})
