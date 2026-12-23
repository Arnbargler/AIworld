import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'
import { settings,categoryControls } from '../client/settings.js'
import { requestedJobCapacity } from '../client/job-capacity.js'
import { fireStation,fireStationPlan } from '../client/assets/buildings/fire-station.js'
import { fireStationLot as lot,fireStationSize as size } from '../client/assets/buildings/fire-station-specs.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { modelTop } from '../client/assets/buildings/collision.js'
import { localPoint,doorId,siteBlocked,nearbyDoor,siteInteractions } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { workplaceStation,navigationStep } from '../navigation.js'
import { blocksSegment } from '../client/light-occlusion.js'

function place(site,x,z){
  const a=site.yaw??(site.turn??0)*Math.PI/2
  return {x:site.x+x*Math.cos(a)+z*Math.sin(a),y:site.y,z:site.z-x*Math.sin(a)+z*Math.cos(a)}
}
const options={spacing:4,lakes:0,cities:1,citySize:4,smallHouses:8,fireStations:1,fireStationsRural:1,population:16}
test('heritage hall is a compact single-bay three-post facility with an independent pedestrian entry and tall clock tower',()=>{
  assert.equal(categoryControls.fireStations[2],5)
  assert.equal(settings().fireStations,0)
  assert.throws(()=>settings({fireStations:6}),RangeError)
  assert.deepEqual(requestedJobCapacity(settings(options)),{jobs:12,students:0})
  assert.deepEqual([fireStationPlan.width,fireStationPlan.depth],[13.6,13])
  assert.equal(fireStation.doors.length,2)
  assert.equal(fireStation.doors.filter(d=>d.leaf==='rollup').length,1)
  assert.equal(fireStation.doors[0].x+fireStation.doors[0].width/2,size.entryX)
  assert.equal(fireStation.doors[1].height,3.95)
  assert.ok(modelTop(fireStation)>16&&modelTop(fireStation)<17)
  const w=generate('Meadow',options)
  assert.equal(w.fireStations.length,2)
  assert.equal(w.fireStations.filter(s=>s.village!==undefined).length,1)
  assert.deepEqual(w.fireStations,generate('Meadow',options).fireStations)
  const scene=buildingScene(w,{value:1})
  assert.equal(scene.root.getObjectByName('fire-station').count,2)
  assert.equal(scene.root.getObjectByName('garage-door').count,2)
  for(const s of w.fireStations) {
    const jobs=w.population.jobs.filter(j=>j.building==='fireStation:'+s.id)
    assert.deepEqual(jobs.map(j=>[j.role,j.capacity]),[['Firefighter',4],['Dispatcher',2]])
    assert.ok(!w.population.residences.some(r=>r.building==='fireStation:'+s.id))
    assert.ok(scene.fixtures.filter(f=>f.site===s).every(f=>f.alwaysOn))
    assert.ok(scene.fixtures.some(f=>f.site===s&&f.kind==='room'))
    for(const x of [-lot.halfWidth,lot.halfWidth])for(const z of [-lot.back,lot.front]){
      const p=place(s,x,z)
      assert.ok(Math.abs(ground(w.heights,p.x,p.z)-s.y)<1e-5)
    }
    if(s.village!==undefined){
      const v=w.villages[s.village]
      assert.ok(v.paths.some(p=>{
        const q=localPoint(s,p.x,p.z)
        return p.surface==='asphalt'&&Math.abs(q.x-lot.driveway.x)<1e-5&&Math.abs(q.z-lot.front-.5)<1e-5&&Math.abs(p.width-lot.driveway.width)<1e-5&&Math.abs(p.length-1)<1e-5
      }))
    }
    // Actual navigation checks a physical out-and-back along the authored
    // passage, around the stationary truck and up to each staffed post.
    for(const [role,count] of [['Firefighter',2],['Dispatcher',1]])for(let i=0;i<count;i++){
      const station=workplaceStation(s,role,i)
      assert.ok(station,role+' '+i)
      const route=station.entry
      const pos={...route[0],grounded:true,vy:0}
      const open=new Set([doorId(s,0)])
      for(const end of [...route.slice(1),...route.slice(0,-1).reverse()]){
        for(let n=0;;n++){
          assert.ok(n<1600,role+' route blocked')
          if(navigationStep(w,pos,end,.1,open))break
        }
      }
    }
  }
})

test('roll-up door is authoritative, obstructed closing is refused, and open geometry and light blockers agree',t=>{
  const island=new Island(()=>0);t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,fireStations:0,fireStationsRural:1,bungalows:0,population:0})
  const w=island.world,[site]=w.fireStations,door=fireStation.doors[1],key=doorId(site,1)
  const id=joinGround(island),p=island.members.get(id).p
  Object.assign(p,place(site,size.bayX,size.Z+.85),{grounded:true})
  const target=nearbyDoor(w,p)
  assert.equal(target.id,key)
  const scene=buildingScene(w,{value:1}),mesh=scene.root.getObjectByName('garage-door')
  const before=mesh.instanceMatrix.array.slice()
  assert.ok(siteBlocked(site,size.bayX,size.Z,0,new Set()))
  assert.ok(island.setDoor(target,true,island.members.get(id)))
  assert.ok(island.snapshot().openDoors.includes(key))
  assert.ok(scene.sync(island.snapshot().openDoors))
  assert.notDeepEqual(mesh.instanceMatrix.array,before)
  assert.ok(!siteBlocked(site,size.bayX,size.Z,0,island.openDoors))
  const mat=new T.Matrix4();mesh.getMatrixAt(0,mat)
  const bottom=new T.Vector3(door.width/2,0,0).applyMatrix4(mat)
  assert.ok(Math.abs(bottom.y-site.y-door.height+door.rollup)<1e-5)
  const shadow=scene.occluders.find(o=>o.doorId===key)
  assert.ok(shadow)
  const a=place(site,size.bayX,size.Z-1),b=place(site,size.bayX,size.Z+1)
  const point=new T.Vector3(a.x,a.y+1.4,a.z),lamp=new T.Vector3(b.x,b.y+1.4,b.z)
  assert.ok(blocksSegment(shadow,point,lamp))
  assert.ok(!blocksSegment(shadow.opened,point,lamp))
  Object.assign(p,place(site,size.bayX,size.Z))
  assert.equal(island.setDoor(target,false,island.members.get(id)),false)
  Object.assign(p,place(site,size.bayX,size.Z+.85))
  assert.ok(island.setDoor(target,false,island.members.get(id)))
  assert.ok(!island.snapshot().openDoors.includes(key))
  assert.ok(scene.sync(island.snapshot().openDoors))
  assert.deepEqual(mesh.instanceMatrix.array,before)
  assert.ok(siteInteractions(site).find(o=>o.legacyDoorId===key))
})
