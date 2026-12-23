import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { ground } from '../client/ground.js'
import { settings,buildingCategories } from '../client/settings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { hospital,hospitalPlan,hospitalLevels,hospitalRise } from '../client/assets/buildings/hospital.js'
import { blocksAircraft,doorId,siteAt,siteBlocked,localPoint,nearbyDoor,walkingHeight } from '../client/buildings.js'

const localWorld=(site,x,z)=>{
  const a=site.yaw??site.turn*Math.PI/2
  return [site.x+x*Math.cos(a)+z*Math.sin(a),site.z-x*Math.sin(a)+z*Math.cos(a)]
}

test('hospital has a separate configurable category, level lots, a lit high H and staff jobs, not patient jobs',()=>{
  assert.equal(settings().hospitals,0)
  assert.throws(()=>settings({hospitals:6}),RangeError)
  assert.deepEqual(buildingCategories.hospitals.models,['hospitals'])
  for (const spacing of [1,2,4]) {
    const w=generate('Meadow',{spacing,bungalows:0,hospitals:1})
    const [site]=w.hospitals
    assert.ok(site)
    const scene=buildingScene(w)
    assert.equal(scene.root.getObjectByName('hospital').count,1)
    assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith("home-")).length,4)
    const lamps=scene.fixtures.filter(f=>f.site===site && f.kind==='sign')
    assert.equal(lamps.length,3)
    assert.ok(lamps.every(f=>f.color===0x248dff && f.position.y>site.y+hospitalLevels*hospitalRise))
    assert.ok(scene.fixtures.some(f=>f.site===site && f.kind==='room' && f.position.y>site.y+10))
    for(const x of [-hospitalPlan.width/2,hospitalPlan.width/2]) for(const z of [-8,8]){
      const point=localWorld(site,x,z)
      assert.ok(Math.abs(ground(w.heights,...point)-site.y)<1e-6)
      assert.equal(siteAt(w,...point),site)
    }
    const [tx,tz]=localWorld(site,6,-2)
    assert.ok(blocksAircraft(w,tx,site.y+11,tz))
    assert.ok(!blocksAircraft(w,tx,site.y+20,tz))
    const [ex,ez]=localWorld(site,12.7,5)
    assert.equal(nearbyDoor(w,{x:ex,y:site.y,z:ez}).id,doorId(site,3))
    assert.ok(siteBlocked(site,11.75,5,0))
    assert.ok(!siteBlocked(site,11.75,5,0,new Set([doorId(site,3)])))
    assert.deepEqual(w.population.jobs.filter(j=>j.building==='hospital:0').map(j=>[j.role,j.capacity]),
      [['Doctor',2],['Nurse',4],['Receptionist',2],['Janitor',1]])
  }

  const w=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:6,hospitals:1,hospitalsPerVillage:true,hospitalsRural:1})
  assert.equal(w.hospitals.length,2)
  const urban=w.hospitals.find(s=>s.village!==undefined)
  assert.ok(urban)
  const {entryX,doorZ}=lowRiseSites.hospital
  assert.ok(w.villages[urban.village].paths.some(p=>{
    const q=localPoint(urban,p.x,p.z)
    return Math.abs(q.x-entryX)<.001 && Math.abs(q.z-p.length/2-doorZ)<.001
  }))
  assert.equal(w.population.jobs.filter(j=>j.building==='hospital:'+urban.id).length,4)
  assert.equal(w.population.npcs.filter(n=>n.job?.id.startsWith('hospital:'+urban.id+':')).length,9)
})

test('hospital door opens for guests, all ward levels are reachable, and stairs descend safely',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,bungalows:0,hospitals:1})
  const w=island.world,[site]=w.hospitals,id=joinGround(island),p=island.members.get(id).p
  const scene=buildingScene(w)
  assert.equal(site.turn,0)
  Object.assign(p,{x:site.x-1.5,z:site.z+9.25,y:site.y,yaw:0})
  function use(index) {
    assert.equal(nearbyDoor(w,p)?.id,doorId(site,index))
    island.command(id,{revision:1,type:'interact'})
  }
  function walkTo(x,z) {
    for(const [axis,target] of [['x',x+site.x],['z',z+site.z]]){
      const delta=target-p[axis], key=axis==='x'?(delta>0?'KeyD':'KeyA'):(delta>0?'KeyS':'KeyW')
      for(let i=0;i<Math.round(Math.abs(delta)*24);i++){
        if(i%24===0) island.command(id,{revision:1,type:'input',keys:[key],yaw:0,pitch:0})
        const y=p.y
        island.advance()
        assert.ok(Math.abs(y-p.y)<.19,'abrupt height at '+JSON.stringify([p.x-site.x,p.z-site.z,p.y-site.y]))
      }
    }
    assert.ok(Math.hypot(p.x-site.x-x,p.z-site.z-z)<.08,'blocked at '+JSON.stringify([p.x-site.x,p.z-site.z,p.y-site.y]))
  }
  const atFloor=i=>assert.ok(Math.abs(p.y-site.y-(.0625+i*hospitalRise))<1e-6)
  use(0)
  joinGround(island)
  assert.ok(scene.sync(island.snapshot().openDoors))
  walkTo(-1.5,1.2)
  atFloor(0)
  walkTo(-1.5,-.5)
  use(2)
  walkTo(-6,-.5)
  atFloor(0)
  walkTo(-1.5,-.5)
  walkTo(-1.5,1.2)
  for(let i=1;i<hospitalLevels;i++){
    walkTo(5.1,1.2)
    walkTo(5.1,-5.1)
    assert.ok(Math.abs(p.y-site.y-(.0625+(i-.5)*hospitalRise))<1e-6)
    walkTo(6.9,-5.1)
    walkTo(6.9,1.2)
    atFloor(i)
    walkTo(9.85,1.2)
    use(3+i*2)
    walkTo(9.7,1.2)
    walkTo(9.7,-1.2)
    atFloor(i)
    walkTo(9.7,1.2)
    walkTo(6.9,1.2)
  }
  for(let i=hospitalLevels-1;i>0;i--){
    walkTo(6.9,-5.1)
    walkTo(5.1,-5.1)
    walkTo(5.1,1.2)
    atFloor(i-1)
    walkTo(6.9,1.2)
  }
  // Approach the side emergency door from the treatment area.
  walkTo(6.9,5)
  walkTo(10.5,5)
  use(3)
  assert.equal(island.snapshot().openDoors.length,6)
  assert.ok(scene.sync(island.snapshot().openDoors))
  walkTo(12,5)
  assert.equal(hospital.doors.length,10)
  assert.ok(siteBlocked(site,6.9,0,.0625))
  assert.ok(siteBlocked(site,5.1,0,.0625+3*hospitalRise))
  assert.equal(walkingHeight(site,-8,0,.0625+3*hospitalRise),.0625)
})

test('upper patient rooms have closed stairwell junctions, one bed and one medical cart each',()=>{
  const site = {type:'hospital',id:0}
  const covers = (p,x,y,z)=>p.shape==='box' && p.scale[1]===hospitalRise &&
    [x,y,z].every((v,i)=>Math.abs(v-p.position[i])<p.scale[i]/2)
  for (let level=1;level<hospitalLevels;level++) {
    const y=.0625+level*hospitalRise
    for (const x of [4.2,7.8]) for (const z of [.1,.3,.6]) {
      assert.ok(siteBlocked(site,x,z,y,new Set(),0),'wall gap at '+[x,y,z])
      assert.ok(hospital.parts.some(p=>covers(p,x,y+1.5,z)),'mesh gap at '+[x,y,z])
    }
    const pieces = hospital.parts.filter(p=>p.position[1]>y && p.position[1]<y+hospitalRise)
    assert.equal(pieces.filter(p=>p.color==='ivory' && p.scale[0]===1.12 &&
      p.scale[1]===.15 && p.scale[2]===2.22).length,2)
    assert.equal(pieces.filter(p=>p.color===0x61b6aa).length,2)
    for (const x of [1.05,10.7]) assert.ok(siteBlocked(site,x,-4.8,y))
    for (const x of [3.15,8.8]) assert.ok(siteBlocked(site,x,-5.7,y))
    for (const x of [2.1,9.7]) assert.ok(!siteBlocked(site,x,-4.8,y))
  }
})
