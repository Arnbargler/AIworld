import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { settings,buildingCategories,categoryControls } from '../client/settings.js'
import { ground } from '../client/ground.js'
import { furniture } from '../client/assets/buildings/furniture.js'
import { furnitureStore,furnitureStorePlan,showroomDisplays,showroomReserve } from '../client/assets/buildings/furniture-store.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { blocksAircraft,doorId,localPoint,nearbyDoor,siteAt,siteBlocked } from '../client/buildings.js'
import { showroomTags } from '../client/showroom-tags.js'

const localWorld=(site,x,z)=>{
  const a=site.yaw??site.turn*Math.PI/2
  return [site.x+x*Math.cos(a)+z*Math.sin(a),site.z-x*Math.sin(a)+z*Math.cos(a)]
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`)

test('the showroom displays each furniture factory once with stable catalogue IDs and spare bays',()=>{
  const ids=showroomDisplays.map(item=>item.id)
  assert.deepEqual([...ids].sort(),Object.keys(furniture).sort())
  assert.equal(new Set(ids).size,ids.length)
  assert.equal(showroomReserve.length,14)
  const site={type:'furnitureStore',id:0}
  for (const item of showroomDisplays) {
    assert.ok(item.name && item.category && item.labelY>0)
    assert.ok(item.labelY+.8<furnitureStorePlan.height)
    assert.ok(Math.abs(item.x)<13 && Math.abs(item.z)<9)
    if (item.bounds.length) assert.ok(siteBlocked(site,item.x,item.z,0),item.id)
  }
  for (const bay of showroomReserve) {
    for(const x of [bay.x-bay.width/2,bay.x,bay.x+bay.width/2])
      for(const z of [bay.z-bay.depth/2,bay.z,bay.z+bay.depth/2])
        assert.ok(!siteBlocked(site,x,z,0),'reserve bay obstructed')
  }
  for (let z=-8.5;z<8.5;z+=.25) assert.ok(!siteBlocked(site,0,z,0),'main aisle blocked')
  // Three roof teeth, each built with panes and triangular side closures.
  assert.equal(furnitureStore.parts.filter(p=>p.shape==='shed-gable').length,6)
  assert.equal(furnitureStore.panes.filter(p=>p.position[1]>furnitureStorePlan.height).length,3)
})

test('the oversized store has level rural and urban pads, a separate category and shared batches',()=>{
  assert.equal(settings().furnitureStores,0)
  assert.equal(categoryControls.furnitureStores[2],5)
  assert.deepEqual(buildingCategories.furnitureStores.models,['furnitureStores'])
  assert.throws(()=>settings({furnitureStoresRural:6}),RangeError)
  for (const spacing of [1,2,4]) {
    const w=generate('Meadow',{spacing,smallHouses:0,furnitureStoresRural:1})
    const [site]=w.furnitureStores
    assert.ok(site)
    for (const x of [-13.3,13.3]) for (const z of [-9.25,10.5]) {
      const point=localWorld(site,x,z)
      close(ground(w.heights,...point),site.y)
      assert.equal(siteAt(w,...point),site)
    }
    const scene=buildingScene(w)
    assert.equal(scene.root.children.length,9)
    assert.ok(scene.root.getObjectByName('refrigerator doors').count>=1)
    assert.equal(scene.root.getObjectByName('business CLOSED').count,1)
    assert.equal(scene.root.getObjectByName('furniture-store').count,1)
    assert.ok(scene.fixtures.some(f=>f.site===site && f.kind==='room'))
    assert.ok(blocksAircraft(w,site.x,site.y+3,site.z))
    assert.ok(!blocksAircraft(w,site.x,site.y+9,site.z))
  }
  const options={spacing:4,lakes:0,cities:2,citySize:2,smallHouses:4,smallHousesPerVillage:true,
    furnitureStores:1,furnitureStoresPerVillage:true,furnitureStoresRural:2,hospitalsRural:1}
  const w=generate('Meadow',options)
  assert.equal(w.furnitureStores.length,4)
  assert.deepEqual(w.furnitureStores,generate('Meadow',options).furnitureStores)
  for (const site of w.furnitureStores) {
    for (const x of [-13.3,13.3]) for (const z of [-9.25,10.5])
      close(ground(w.heights,...localWorld(site,x,z)),site.y)
    if (site.village===undefined) {
      for (const b of w.hospitals) assert.ok(Math.max(Math.abs(b.x-site.x),Math.abs(b.z-site.z))>=32)
      continue
    }
    const v=w.villages[site.village],{entryX,doorZ}=lowRiseSites.furnitureStore
    assert.ok(v.paths.some(p=>{
      const q=localPoint(site,p.x,p.z)
      return Math.abs(q.x-entryX)<.001 && Math.abs(q.z-p.length/2-doorZ)<.001
    }))
    const [x,z]=localWorld(site,entryX,doorZ+1)
    assert.equal(nearbyDoor(w,{x,y:site.y,z}).id,doorId(site,0))
  }
})

test('a player can enter the showroom, walk its central aisle and cross the bed/office aisle',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,bungalows:0,furnitureStores:1})
  const w=island.world,[site]=w.furnitureStores,id=joinGround(island),p=island.members.get(id).p
  assert.equal(site.turn,0)
  Object.assign(p,{x:site.x,z:site.z+10.2,y:site.y,yaw:0})
  assert.equal(nearbyDoor(w,p).id,doorId(site,0))
  assert.ok(siteBlocked(site,0,9,0))
  island.command(id,{type:'interact',revision:1})
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[doorId(site,0)])
  const scene=buildingScene(w)
  assert.ok(scene.sync(island.snapshot().openDoors))
  function walkTo(x,z) {
    for(const [axis,target] of [['x',x+site.x],['z',z+site.z]]) {
      const delta=target-p[axis],key=axis==='x'?(delta>0?'KeyD':'KeyA'):(delta>0?'KeyS':'KeyW')
      for(let i=0;i<Math.round(Math.abs(delta)*24);i++) {
        if(i%24===0) island.command(id,{revision:1,type:'input',keys:[key],yaw:0,pitch:0})
        island.advance()
      }
    }
    assert.ok(Math.hypot(p.x-site.x-x,p.z-site.z-z)<.08,'blocked at '+[p.x-site.x,p.z-site.z])
  }
  walkTo(0,-8)
  close(p.y-site.y,.0625)
  walkTo(0,-5.1)
  walkTo(-11,-5.1)
  walkTo(11,-5.1)
  walkTo(0,-5.1)
  walkTo(0,10.2)
})

test('one reusable set of floating tags follows the occupied store and hides outside or in map view',()=>{
  const a={type:'furnitureStore',id:0,x:40,y:4,z:60,turn:1}
  const b={type:'furnitureStore',id:1,x:-40,y:9,z:-60,yaw:.65}
  const world={furnitureStores:[a,b]}
  const made=[]
  const tags=showroomTags(world,data=>{made.push(data);return new T.Object3D()})
  assert.equal(made.length,showroomDisplays.length)
  assert.equal(tags.root.children.length,showroomDisplays.length)
  assert.equal(tags.root.visible,false)
  for (const site of [a,b]) {
    tags.update({x:site.x,y:site.y+.0625,z:site.z})
    assert.equal(tags.root.visible,true)
    tags.root.updateMatrixWorld(true)
    for (const [i,tag] of tags.root.children.entries()) {
      const data=showroomDisplays[i],expected=localWorld(site,data.x,data.z)
      const pos=tag.getWorldPosition(new T.Vector3())
      assert.equal(tag.userData.catalogueId,data.id)
      assert.deepEqual(made[i].lines,[data.name,data.category])
      close(pos.x,expected[0])
      close(pos.z,expected[1])
      close(pos.y,site.y+data.labelY)
    }
    tags.update({x:site.x,y:site.y+.0625,z:site.z},true)
    assert.equal(tags.root.visible,false)
    const [x,z]=localWorld(site,0,9.8)
    tags.update({x,y:site.y,z})
    assert.equal(tags.root.visible,false)
    tags.update({x:site.x,y:site.y+10,z:site.z})
    assert.equal(tags.root.visible,false)
  }
  assert.equal(made.length,showroomDisplays.length)
})
