import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { settings,categoryControls } from '../client/settings.js'
import { requestedJobCapacity } from '../client/job-capacity.js'
import { officeBuilding1,officeBuilding1Storeys,officeStairRoutes,officeCubicle } from '../client/assets/buildings/office-building1.js'
import { officeCenter,officeLevels,officeRise,officeLift,officeParking,officeLot } from '../client/assets/buildings/office-specs.js'
import { steelGlassPanel,solidSteelPanel,steelBeam } from '../client/assets/buildings/steel-panels.js'
import { assembly } from '../client/assets/buildings/kit.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { hasCurtains } from '../client/assets/buildings/curtains.js'
import { modelTop } from '../client/assets/buildings/collision.js'
import { aimedInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { siteAt,siteInteractions,siteBlocked,walkingHeight,doorId } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { worldPoint,workplaceStation,workplaceRoute } from '../navigation.js'
import { npcActions } from '../npc-actions.js'
import { createNpcActor } from '../npc-controller.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { tick } from '../client/movement.js'
import { lightRegion } from '../lighting-occupancy.js'
import { joinGround } from '../fixtures/players.js'

const site=(extras={})=>({type:'officeBuilding1',id:0,x:0,y:3,z:0,turn:0,...extras})
const cfg={spacing:4,lakes:0,cities:1,citySize:5,houses:30,officeBuildings1:1,population:60}

test('reusable glass/steel panels preserve glazing, physical collision, and orientation on placement',()=>{
  const glass=steelGlassPanel({width:2.4,height:3.25})
  assert.equal(glass.panes.length,1)
  assert.ok(glass.panes[0].scale[1]>2.5)
  assert.deepEqual(glass.walls,[{x:0,z:0,hx:1.2,hz:.1}])
  assert.equal(solidSteelPanel().panes.length,0)
  assert.equal(steelBeam().parts.length,1)
  const placed=assembly();placed.add(glass,6,-3,1)
  assert.deepEqual(placed.walls,[{x:6,z:-3,hx:.1,hz:1.2}])
  assert.deepEqual(placed.panes[0].windowFacing.map(v=>v||0),[-1,0])
  assert.throws(()=>steelGlassPanel({width:0}),RangeError)
  assert.equal(officeCubicle().interactions.length,3)
  assert.equal(hasCurtains('officeBuilding1'),false)
})

test('seven storeys, 36 cubicles, eight bays, unique workstations and transparent collision-correct facade',()=>{
  const s=site(),objects=siteInteractions(s)
  assert.equal(officeLevels,7)
  assert.equal(officeBuilding1Storeys.walls.length,7)
  assert.equal(officeStairRoutes.length,6)
  assert.ok(modelTop(officeBuilding1)>22.75&&modelTop(officeBuilding1)<24)
  assert.equal(objects.filter(o=>o.id.includes('/cubicle-')&&o.model==='computerTerminal').length,36)
  assert.equal(officeParking.length,8)
  assert.ok(officeParking.every(p=>p.width>=2.5&&p.depth>=5&&p.x-p.depth/2>officeCenter+7.2))
  const door=officeBuilding1.doors[0],id=doorId(s,0)
  assert.ok(siteBlocked(s,officeCenter,door.z,officeLift,new Set()))
  assert.equal(siteBlocked(s,officeCenter,door.z,officeLift,new Set([id])),false)
  const stations=objects.flatMap(o=>o.slots.filter(slot=>slot.jobRole).map(slot=>({o,slot})))
  assert.equal(stations.length,38)
  assert.equal(new Set(stations.map(({slot})=>slot.jobRole+':'+slot.jobIndex)).size,38)
  for(const {o,slot} of stations) {
    const station=workplaceStation(s,slot.jobRole,slot.jobIndex)
    assert.ok(station,o.id)
    assert.equal(station.target,o.id)
    assert.equal(station.workPose,'computer')
    assert.ok(slot.approaches.some(([x,y,z])=>{
      const [ax,ay,az]=slot.anchor,p={x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true}
      for(let i=0;i<10;i++)p.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-p.pitch)))
      const hit=aimedInteraction({officeBuildings1:[s]},p,new Set())
      return hit?.object.id===o.id&&hit.slot.id===slot.id
    }),o.id+' clickable')
    if(slot.jobRole==='Office worker') {
      const floor=1+Math.floor(slot.jobIndex/6)
      assert.equal(station.pose,'seated')
      assert.equal(station.entry.at(-1).y,s.y+officeLift+floor*officeRise)
      assert.ok(station.entry.some(p=>p.stair))
    }
  }
  for(let level=0;level<officeLevels;level++) {
    const y=officeLift+level*officeRise
    assert.equal(walkingHeight(s,officeCenter,0,y),y)
    assert.equal(walkingHeight(s,7.75,0,y),0,'parking is not an office floor')
    assert.ok(siteBlocked(s,officeCenter+7.2,0,y,new Set()),'glass collision')
  }
  assert.ok(lightRegion(s).contains(worldPoint(s,officeCenter,officeRise*6+officeLift,0)))
  assert.ok(!lightRegion(s).contains(worldPoint(s,7.75,0,0)))
})

test('Office Buildings category generates urban and rural lots with correct job totals and level parking',()=>{
  const options={...cfg,officeBuildings1Rural:1,population:0,houses:0,bungalows:0}
  assert.equal(categoryControls.officeBuildings[2],20)
  assert.deepEqual(requestedJobCapacity(settings(options)),{jobs:76,students:0})
  const w=generate('Meadow',options)
  assert.equal(w.officeBuildings1.length,2)
  assert.equal(w.officeBuildings1.filter(s=>s.village!==undefined).length,1)
  assert.equal(w.population.jobs.reduce((n,j)=>n+j.capacity,0),76)
  for(const s of w.officeBuildings1) {
    assert.match(s.address,/Office Building 1 #\d+$/)
    for(const {x,z} of officeParking) {
      const p=worldPoint(s,x,0,z)
      assert.equal(siteAt(w,p.x,p.z),s)
      assert.ok(Math.abs(ground(w.heights,p.x,p.z)-s.y)<.08)
    }
    assert.ok(officeLot.halfWidth>=15.5)
  }
  const scene=buildingScene(w,{value:0})
  assert.equal(scene.root.getObjectByName('office-building-1').count,2)
  assert.equal(scene.root.getObjectByName('windows').count,2)
  const slider=scene.root.getObjectByName('patio-door'),pane=scene.root.getObjectByName('patio-glass')
  assert.ok(slider&&pane&&pane.instanceMatrix===slider.instanceMatrix)
  const matrix=new T.Matrix4()
  slider.getMatrixAt(0,matrix)
  const before=matrix.elements.slice()
  scene.sync(new Set([doorId(w.officeBuildings1[0],0)]))
  slider.getMatrixAt(0,matrix)
  assert.notDeepEqual(matrix.elements,before)
})

test('all 38 assigned residents have work routines; an employee walks to the seventh floor, works and walks back',()=>{
  const island=new Island();island.build('Meadow',cfg);joinGround(island)
  try {
    const s=island.world.officeBuildings1[0]
    const workers=island.world.population.npcs.filter(n=>n.job?.id.startsWith('officeBuilding1:'))
    assert.equal(workers.length,38)
    for(const n of workers)assert.ok(island.npcActors.get(n.id)?.opportunities.some(o=>o.activity==='workShift'),n.name)
    const station=workplaceStation(s,'Office worker',35)
    assert.ok(station)
    // Test without other residents physically occupying the staircase.
    const actor=createNpcActor({id:'office-test',job:{id:'officeBuilding1:0:Office worker'},preferences:{}},station.entry[0],[],'Meadow')
    island.npcActors.clear()
    island.npcActors.set(actor.id,actor)
    assert.ok(island.reserveWork(actor,station))
    const walk=direction=>{
      const memory={}
      for(let n=0;n<120*200;n++) {
        const before={...actor.p}
        const result=npcActions.walkRoute.run({island,actor,step:{route:'trip',direction,label:'Walking'},bindings:{trip:station.entry},memory})
        assert.ok(Math.hypot(actor.p.x-before.x,actor.p.z-before.z)<=walkingSpeedFor(actor)*tick+.0001)
        assert.notEqual(result,'failed','step '+memory.index)
        if(result==='done')return
      }
      assert.fail('route did not complete '+direction+' '+memory.index)
    }
    walk(1)
    assert.ok(Math.abs(actor.p.y-s.y-officeLift-officeRise*6)<.05)
    const memory={},bindings={station,until:Infinity}
    const work=()=>npcActions.doWork.run({island,actor,step:{station:'station',until:'until'},bindings,memory})
    assert.equal(work(),'running')
    assert.equal(actor.p.seated.slot,station.slot)
    assert.equal(actor.p.workPose,'computer')
    bindings.until=0
    assert.equal(work(),'done')
    walk(-1)
    assert.ok(Math.abs(actor.p.y-s.y)<.15)
  } finally {island.close()}
})
