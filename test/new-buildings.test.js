import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { model } from '../client/assets/models.js'
import { blocksAircraft, doorId, localPoint, nearbyDoor, siteAt, siteBlocked } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { buildingCategories, pickBuilding, settings } from '../client/settings.js'

const types = ['house3','house4','pub']
const worldPoint = (site,x,z)=>{
  const a = site.yaw ?? site.turn*Math.PI/2
  return [site.x+x*Math.cos(a)+z*Math.sin(a),site.z-x*Math.sin(a)+z*Math.cos(a)]
}

test('new designs stay lightweight and are selected by the existing categories',()=>{
  const triangles = type=>{
    const d = lowRiseDesigns[type]
    return [d.model.parts,d.model.panes,d.door].reduce((sum,parts)=>
      sum+model(type,0,parts).attributes.position.count/3,0)
  }
  const baseline = triangles('house')
  for (const type of types) assert.ok(Math.abs(triangles(type)-baseline)<baseline*.15)
  assert.deepEqual(buildingCategories.smallHouses.models,['houses','houses2','houses3','houses4','houses5','houses6','houses7','houses8'])
  assert.deepEqual(buildingCategories.restaurants.models,['burgerWorlds','pubs','fastFood2','fastFood3','familyRestaurant1','familyRestaurant2','convenienceStore'])
  assert.equal(pickBuilding('smallHouses',()=>.3),'houses3')
  assert.equal(pickBuilding('smallHouses',()=>.45),'houses4')
  assert.equal(pickBuilding('restaurants',()=>.25),'pubs')
  assert.throws(()=>settings({houses3:1001}),RangeError)
  assert.throws(()=>settings({houses4:1001}),RangeError)
  assert.throws(()=>settings({pubs:21}),RangeError)
})

test('all three designs have level pads, clear entrances and synchronized doors on Rural lots',()=>{
  for (const type of types) {
    const {key,label,entryX,front,doorZ=front} = lowRiseSites[type]
    const island = new Island()
    island.build('Meadow',{spacing:4,bungalows:0,[key]:1})
    const w = island.world, [site] = w[key]
    assert.ok(site)
    const scene = buildingScene(w)
    assert.equal(scene.root.getObjectByName(label).count,1)
    assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith('home-')&&mesh.name!=='television screens').length,type==='pub'?6:4)
    assert.ok(scene.fixtures.some(f=>f.site===site && f.kind==='room'))
    const {plan} = lowRiseDesigns[type]
    for (const x of [-plan.width/2,plan.width/2]) for (const z of [-plan.depth/2,plan.depth/2]) {
      const point = worldPoint(site,x,z)
      assert.ok(Math.abs(ground(w.heights,...point)-site.y)<1e-6)
      assert.equal(siteAt(w,...point),site)
    }
    assert.ok(blocksAircraft(w,site.x,site.y+2,site.z))
    assert.ok(!blocksAircraft(w,site.x,site.y+7,site.z))
    const id = joinGround(island), p = island.members.get(id).p
    const yaw = site.yaw??site.turn*Math.PI/2
    const [x,z] = worldPoint(site,entryX,doorZ+1.2)
    Object.assign(p,{x,y:site.y,z,yaw})
    assert.equal(nearbyDoor(w,p).id,doorId(site,0))
    assert.ok(siteBlocked(site,entryX,doorZ,0))
    island.command(id,{type:'interact',revision:1})
    joinGround(island)
    assert.deepEqual(island.snapshot().openDoors,[doorId(site,0)])
    assert.ok(scene.sync(island.snapshot().openDoors))
    assert.ok(!siteBlocked(site,entryX,doorZ,0,new Set(island.snapshot().openDoors)))
    for (let i=0;i<65;i++) {
      if (i%24===0) island.command(id,{type:'input',revision:1,keys:['KeyW'],yaw,pitch:0})
      island.advance()
    }
    assert.ok(localPoint(site,p.x,p.z).z<doorZ-1)
    assert.ok(Math.abs(p.y-site.y-.0625)<1e-6)
  }
})

test('Urban entrances rotate with their lots; homes and bartender slots use stable population IDs',()=>{
  const w = generate('Meadow',{spacing:4,lakes:0,bungalows:0,cities:1,citySize:2,houses3:2,houses4:2,pubs:1})
  const ids = new Set()
  for (const type of types) {
    const {key,entryX,front,doorZ=front} = lowRiseSites[type]
    for (const site of w[key]) {
      assert.notEqual(site.village,undefined)
      const v=w.villages[site.village]
      const path=v.paths.find(p=>{
        const q=localPoint(site,p.x,p.z)
        return Math.abs(q.x-entryX)<.001 && Math.abs(q.z-p.length/2-doorZ)<.001
      })
      assert.ok(path)
      const [x,z]=worldPoint(site,entryX,doorZ+.9)
      assert.equal(nearbyDoor(w,{x,y:site.y,z}).id,doorId(site,0))
      assert.ok(!ids.has(doorId(site,0)))
      ids.add(doorId(site,0))
      if(type!=='pub') assert.equal(w.population.residences.find(h=>h.building===type+':'+site.id).capacity,2)
    }
  }
  assert.equal(w.houses3.length,2)
  assert.equal(w.houses4.length,2)
  assert.equal(w.pubs.length,1)
  const job=w.population.jobs.find(j=>j.building==='pub:0')
  assert.equal(job.role,'Bartender')
  assert.equal(job.capacity,2)
  const workers=w.population.npcs.filter(n=>n.job?.id===job.id)
  assert.deepEqual(workers.map(n=>n.job.slot).sort(),[0,1])
  // Front aisle and staff side stay open despite collidable booth and bar fixtures.
  const pub=w.pubs[0]
  assert.ok(siteBlocked(pub,-.95,-1.35,0))
  for (const p of [[0,1],[3.45,-1.35],[3.45,-2.4],[0,-2.4]]) assert.ok(!siteBlocked(pub,...p,0))
})
