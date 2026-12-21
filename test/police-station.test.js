import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { settings, buildingCategories,categoryControls } from '../client/settings.js'
import { ground } from '../client/ground.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { policeStation,policeStationPlan } from '../client/assets/buildings/police-station.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { compilePlan,windowStyles } from '../client/assets/buildings/kit.js'
import { blocksAircraft,doorId,landingHeight,localPoint,nearbyDoor,siteAt,siteBlocked,walkingHeight } from '../client/buildings.js'

const localWorld=(site,x,z)=>{
  const a=site.yaw??site.turn*Math.PI/2
  return [site.x+x*Math.cos(a)+z*Math.sin(a),site.z-x*Math.sin(a)+z*Math.cos(a)]
}

test('police station category, marked parking and leveled lots on all terrain grids',()=>{
  assert.equal(settings().policeStations,0)
  assert.equal(categoryControls.policeStations[2],5)
  assert.throws(()=>settings({policeStations:6}),RangeError)
  assert.throws(()=>settings({policeStationsRural:6}),RangeError)
  assert.deepEqual(buildingCategories.policeStations.models,['policeStations'])
  const lines=policeStation.parts.filter(p=>p.flight==='paint')
  assert.equal(lines.length,5)
  assert.deepEqual(lines.slice(0,3).map(p=>p.position[0]),[1.5,4.5,7.5])
  assert.ok(lines.slice(0,3).every(p=>p.scale[2]===5.4))
  for (const spacing of [1,2,4]) {
    const w=generate('Meadow',{spacing,smallHouses:0,policeStations:0,policeStationsRural:1})
    const [site]=w.policeStations
    assert.ok(site)
    for (const x of [-9.25,9.25]) for (const z of [-5.75,11.25]) {
      const point=localWorld(site,x,z)
      assert.ok(Math.abs(ground(w.heights,...point)-site.y)<1e-6)
      assert.equal(siteAt(w,...point),site)
    }
    const scene=buildingScene(w)
    assert.equal(scene.root.children.length,5)
    assert.equal(scene.root.getObjectByName('police-station').count,1)
    assert.equal(scene.root.getObjectByName('barred-door').count,1)
    assert.ok(scene.fixtures.some(f=>f.site===site && f.kind==='room'))
    const [px,pz]=localWorld(site,4.5,8.35)
    assert.ok(!siteBlocked(site,4.5,8.35,0))
    assert.equal(walkingHeight(site,4.5,8.35,0),0)
    assert.ok(Math.abs(landingHeight(w,px,pz,site.y)-(site.y+.024))<1e-6)
    assert.ok(blocksAircraft(w,site.x,site.y+1,site.z))
    assert.ok(!blocksAircraft(w,site.x,site.y+8,site.z))
  }
})

test('police jobs and driveways are placed per village with unobstructed bays',()=>{
  const options={spacing:4,lakes:0,cities:2,citySize:2,smallHouses:4,smallHousesPerVillage:true,
    policeStations:1,policeStationsPerVillage:true,policeStationsRural:1}
  const w=generate('Meadow',options)
  assert.equal(w.policeStations.length,3)
  assert.deepEqual(w.policeStations,generate('Meadow',options).policeStations)
  for (const site of w.policeStations) {
    const jobs=w.population.jobs.filter(j=>j.building==='policeStation:'+site.id)
    assert.deepEqual(jobs.map(j=>[j.role,j.capacity]),[['Receptionist',2],['Officer',4]])
    if (site.village===undefined) continue
    const staff=w.population.npcs.filter(n=>jobs.some(j=>j.id===n.job?.id))
    assert.equal(staff.length,6)
    assert.equal(staff.filter(n=>n.job.shift==='day').length,3)
    assert.equal(staff.filter(n=>n.job.shift==='night').length,3)
    const v=w.villages[site.village], {entryX,doorZ,front,driveway}=lowRiseSites.policeStation
    for (const [x,z,surface] of [[entryX,doorZ,undefined],[driveway.x,front,'asphalt']]) {
      assert.ok(v.paths.some(p=>{
        const q=localPoint(site,p.x,p.z)
        return p.surface===surface && Math.abs(q.x-x)<.001 && Math.abs(q.z-p.length/2-z)<.001
      }))
    }
    for (const prop of w.props) {
      const q=localPoint(site,prop.x,prop.z)
      assert.ok(!(q.x>1.5 && q.x<7.5 && q.z>5.65 && q.z<11.05))
    }
    const [x,z]=localWorld(site,entryX,doorZ+.9)
    assert.equal(nearbyDoor(w,{x,y:site.y,z}).id,doorId(site,0))
  }
})

test('ribbon window has three recessed panes visually and a solid collision boundary',()=>{
  assert.equal(windowStyles.ribbon.columns,3)
  const shell=compilePlan({...policeStationPlan,walls:[{axis:'x',at:0,start:-3,end:3,exterior:true,
    openings:[{kind:'window',center:0,width:3,style:'ribbon'}]}],ceilingLights:[]})
  const {bottom,top}=windowStyles.ribbon
  const mullions=shell.parts.filter(p=>Math.abs(p.scale[1]-(top-bottom))<1e-8 && p.scale[2]===.12)
  assert.deepEqual(mullions.map(p=>p.position[0]),[-1.5,-.5,.5,1.5])
  assert.equal(shell.panes.length,1)
  assert.ok(shell.walls.some(w=>Math.abs(w.x)<w.hx && Math.abs(w.z)<w.hz))
})

test('players can enter the station and holding cell only through the synchronized doors',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,bungalows:0,policeStations:1})
  const w=island.world,[site]=w.policeStations,id=joinGround(island),p=island.members.get(id).p
  const scene=buildingScene(w),barred=scene.root.getObjectByName('barred-door')
  assert.equal(site.turn,0)
  Object.assign(p,{x:site.x-6,z:site.z+6.8,y:site.y,yaw:0})
  function use(index) {
    assert.equal(nearbyDoor(w,p)?.id,doorId(site,index))
    island.command(id,{revision:1,type:'interact'})
    assert.ok(scene.sync(island.snapshot().openDoors))
  }
  function walkTo(x,z) {
    for (const [axis,target] of [['x',x+site.x],['z',z+site.z]]) {
      const delta=target-p[axis],key=axis==='x'?(delta>0?'KeyD':'KeyA'):(delta>0?'KeyS':'KeyW')
      for (let i=0;i<Math.round(Math.abs(delta)*24);i++) {
        if(i%24===0) island.command(id,{revision:1,type:'input',keys:[key],yaw:0,pitch:0})
        island.advance()
      }
    }
    assert.ok(Math.hypot(p.x-site.x-x,p.z-site.z-z)<.08,'blocked at '+[p.x-site.x,p.z-site.z])
  }
  use(0)
  walkTo(-6,2.15)
  walkTo(-4.05,2.15)
  use(1)
  walkTo(-.5,2.15)
  walkTo(-.5,-.25)
  walkTo(6.85,-.25)
  const leaf=barred.instanceMatrix.array.slice()
  assert.ok(siteBlocked(site,6.85,-1.55,0))
  assert.ok(siteBlocked(site,5.2,-1.55,0))
  assert.ok(siteBlocked(site,8.5,-1.55,0))
  assert.ok(siteBlocked(site,4.7,-3,0))
  use(2)
  assert.notDeepEqual(barred.instanceMatrix.array,leaf)
  assert.ok(!siteBlocked(site,6.85,-1.55,0,new Set(island.snapshot().openDoors)))
  assert.ok(siteBlocked(site,5.2,-1.55,0,new Set(island.snapshot().openDoors)))
  walkTo(6.85,-3.85)
  assert.equal(p.y-site.y,.0625)
  walkTo(6.85,-.25)
  use(2)
  assert.deepEqual(barred.instanceMatrix.array,leaf)
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[doorId(site,0),doorId(site,1)])
})
