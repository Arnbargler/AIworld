import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCrosswalks,crossingPoint,crossingLocal,roadIndex,waitingEdge,crossingCorner,crossingDepth } from '../crosswalks.js'
import { outdoorRoute,worldPoint } from '../navigation.js'
import { generate } from '../world.js'
import { npcTraits,jaywalkChance,crossingPolicy } from '../npc-personality.js'
import { Traffic,carContains,carsOverlap } from '../traffic.js'
import { JunctionStops,overlapsCrosswalk } from '../junction-stops.js'
import { sidewalkWidth } from '../client/settings.js'
import { buildTrafficNetwork } from '../traffic-network.js'
import { NearbyResidents } from '../npc-nearby.js'
import { insideBuilding,shelteredFromTraffic,siteInteractions } from '../client/buildings.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { Fleet } from '../vehicles.js'
import { trafficInspectorPanel } from '../client/traffic-inspector.js'
import { villageRoads } from '../client/assets/roads.js'
import { ground } from '../client/ground.js'
import { inRoadPolygon,nearRoadPolygon } from '../client/road-corners.js'
import { compileCity,emptyBlueprint } from '../client/city-blueprint.js'

const road=(x,z,length,angle=0)=>({x,z,length,angle})
const flat=()=>{
  const w=generate('Meadow',{spacing:4,cities:0,lakes:0,houses:0,bungalows:0,population:0})
  w.heights.fill(18);w.levels.fill(0);w.props=[];w.dirtPaths=[]
  w.villages=[{y:18,paths:[],roads:[road(-30,0,60),road(30,0,60),road(0,-30,60,Math.PI/2),road(0,30,60,Math.PI/2)]}]
  generateCrosswalks(w.villages)
  return w
}
const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
const record=(id,scofflaw)=>({id,species:'human',traits:{scofflaw}})
function approach(traffic,back=0){
  const d=traffic.drivers[0],lane=traffic.graph.lanes.find(l=>l.toKey==='0,0'&&l.d[0]<-.99&&l.turns.length)
  assert.ok(lane)
  d.lane=lane;d.turning=false;d.distance=lane.length-back;d.chooseTurn()
  d.publish();d.cell=traffic.grid.set(d.car,d.cell)
  return d
}
test('only actual junction arms get corner-aligned crosswalks, batched into road geometry',()=>{
  const v={y:18,paths:[],roads:[road(-30,0,60),road(30,0,60),road(0,-30,60,Math.PI/2),road(0,30,60,Math.PI/2)]}
  generateCrosswalks([v])
  assert.equal(v.crosswalks.filter(c=>c.kind==='junction').length,4)
  assert.equal(v.crosswalks.length,4)
  assert.equal(crossingDepth,sidewalkWidth)
  for(const c of v.crosswalks)assert.ok(Math.abs(Math.hypot(c.x,c.z)-crossingCorner)<1e-6)
  const long={y:18,roads:[road(0,0,200)]};generateCrosswalks([long]);assert.equal(long.crosswalks.length,0)
  const index=roadIndex([v])
  for(const c of v.crosswalks) {
    assert.ok(index.at(c))
    for(const sign of [-1,1]){
      const p=crossingPoint(c,0,sign*waitingEdge)
      assert.ok(index.at(p,true))
      assert.equal(index.at(p),undefined)
    }
  }
  const snapshot=structuredClone(v.crosswalks);generateCrosswalks([v]);assert.deepEqual(v.crosswalks,snapshot)
  const geometry=villageRoads([v]).geometry
  assert.ok(geometry.attributes.position.array.every(Number.isFinite))
  const plain=villageRoads([{...v,crosswalks:[]}]).geometry
  assert.ok(geometry.index.count>plain.index.count)
  const design=emptyBlueprint()
  design.roads=[{id:'main',kind:'straight',points:[{x:-80,z:0},{x:80,z:0}]},
    {id:'side',kind:'straight',points:[{x:0,z:-50},{x:0,z:50}]}]
  const compiled=compileCity(design,{x:0,z:0,hx:200,hz:200})
  const manual={roads:compiled.roads,roadJoins:compiled.roadJoins,y:18}
  generateCrosswalks([manual]);assert.equal(manual.crosswalks.length,4)
  const manualIndex=roadIndex([manual])
  for(const c of manual.crosswalks){
    assert.ok(Math.hypot(c.x,c.z)>crossingCorner&&Math.hypot(c.x,c.z)<=crossingCorner+4)
    for(const sign of [-1,1]){
      const p=crossingPoint(c,0,sign*waitingEdge)
      assert.ok(manualIndex.at(p,true))
      assert.ok(!manualIndex.onPavement(p),'waiting area lies beyond widened asphalt')
    }
  }
  design.roads[1].points.pop();design.roads[1].points.push({x:0,z:0})
  const tee=compileCity(design,{x:0,z:0,hx:200,hz:200})
  tee.y=18;generateCrosswalks([tee]);assert.equal(tee.crosswalks.length,3)
  const bend=emptyBlueprint()
  bend.roads=[{id:'curve',kind:'curve',points:[{x:-80,z:0},{x:0,z:0},{x:0,z:80}]}]
  const curved=compileCity(bend,{x:0,z:0,hx:200,hz:200})
  curved.y=18;generateCrosswalks([curved]);assert.equal(curved.crosswalks.length,0)
  const ring=emptyBlueprint()
  ring.roads=[{id:'ring',kind:'turnaround',points:[{x:0,z:0},{x:40,z:0}]}]
  const turnaround=compileCity(ring,{x:0,z:0,hx:200,hz:200})
  turnaround.y=18;generateCrosswalks([turnaround]);assert.equal(turnaround.crosswalks.length,0)
})
test('procedural wonky streets get only genuine junction markings clear of actual road edges',()=>{
  const w=generate('Meadow',{spacing:4,cities:1,citySize:7,cityShape:65,layoutRandomness:71,culDeSacs:6,smallHouses:60,population:0})
  const crossings=w.villages.flatMap(v=>v.crosswalks)
  const joins=w.villages.flatMap(v=>v.roadJoins??[])
  assert.ok(joins.some(j=>j.chamfer))
  const surface=roadIndex(w.villages)
  for(const v of w.villages)for(const j of v.roadJoins??[]){
    const p=j.asphalt.reduce((q,p)=>[q[0]+p[0]/j.asphalt.length,q[1]+p[1]/j.asphalt.length],[0,0])
    assert.ok(inRoadPolygon(p,j.asphalt)&&surface.onPavement({x:p[0],y:v.y,z:p[1]}))
    for(const [x,z] of j.outer)assert.ok(Math.abs(ground(w.heights,x,z)-v.y)<1e-5,'added corner is graded')
    assert.ok(v.lamps.every(l=>!nearRoadPolygon([l.x,l.z],j.outer,.35)))
  }
  assert.ok(crossings.length>10)
  assert.ok(crossings.some(c=>c.kind==='junction'))
  assert.ok(crossings.every(c=>c.kind==='junction'))
  for(const c of crossings){
    const [x,z]=c.junction.split(',').map(s=>Number(s)/1e4)
    assert.ok(Math.hypot(c.x-x,c.z-z)<=crossingCorner+4+.001)
    const roads=w.villages.find(v=>v.crosswalks.includes(c)).roads
    const arms=roads.filter(r=>[-1,1].some(sign=>Math.hypot(x-r.x-sign*Math.cos(r.angle)*r.length/2,z-r.z-sign*Math.sin(r.angle)*r.length/2)<.001))
    assert.ok(arms.length>=3&&arms.every(r=>!r.turnaround))
  }
  const index=roadIndex(w.villages)
  for(const c of crossings){
    assert.ok(index.at(c))
    for(const side of [-1,1]){
      const p=crossingPoint(c,0,side*waitingEdge)
      assert.ok(index.at(p,true))
      assert.equal(index.at(p),undefined)
    }
  }
})
test('marked routes prefer the stripe but a scofflaw can select the old shorter route',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3)
  assert.ok(c)
  const start={x:c.x+9,y:18,z:-4},end={x:c.x+9,y:18,z:4}
  const normal=outdoorRoute(w,start,end,true),jay=outdoorRoute(w,start,end,true,{jaywalk:true})
  assert.ok(normal&&jay)
  const middle=route=>{
    for(let i=1;i<route.length;i++){
      const a=route[i-1],b=route[i]
      if(a.z<=0&&b.z>=0&&b.z!==a.z)return a.x+(b.x-a.x)*(-a.z)/(b.z-a.z)
    }
  }
  assert.ok(Math.abs(middle(normal)-c.x)<c.depth/2+.5,JSON.stringify(normal))
  assert.ok(Math.abs(middle(jay)-start.x)<1,JSON.stringify(jay))
  assert.equal(npcTraits('seed','person').scofflaw,npcTraits('seed','person').scofflaw)
  assert.ok(jaywalkChance(record('a',100))>jaywalkChance(record('a',50))*5)
  const counts=value=>Array.from({length:2000},(_,i)=>crossingPolicy('seed',record('a'+i,value),start,end).jaywalk).filter(Boolean).length
  assert.ok(counts(100)>counts(50)*5)
  assert.ok(counts(100)<750&&counts(0)<35)
})

const walker=(x,z,y=18,extra={})=>({record:{species:'human'},p:{x,z,y,grounded:true,...extra}})
test('20 metre stop zones refresh with the resident grid, excluding non-pedestrians and other floors',()=>{
  const points=[{id:1,x:0,y:18,z:0},{id:2,x:35,y:18,z:0}]
  const stops=new JunctionStops(points),nearby=new NearbyResidents()
  const a=walker(20,0)
  nearby.refresh([a]);stops.refresh(nearby,true)
  assert.deepEqual([...stops.active].sort(),[1,2])
  a.p.x=20.001;stops.refresh(nearby,true)
  assert.equal(stops.active.size,2,'uses existing 10 Hz grid revision')
  nearby.refresh([a]);stops.refresh(nearby,true)
  assert.deepEqual([...stops.active],[2])
  nearby.refresh([walker(0,0,21),walker(0,0,18,{seated:true}),walker(0,0,18,{vehicleId:9}),
    {...walker(0,0),record:{species:'cat'}},walker(0,0,18,{lying:true}),walker(0,0,18,{grounded:false})])
  stops.refresh(nearby,true);assert.equal(stops.active.size,0);assert.equal(stops.scans,3)
})

test('only enclosed shells exclude outdoor stop candidates, not neighboring lots',()=>{
  const house={id:1,type:'house',x:0,y:18,z:0,yaw:Math.PI/3}
  const office={id:2,type:'officeBuilding2',x:40,y:18,z:0,turn:1}
  const world={houses:[house],officeBuildings2:[office],
    pocketParks:[{id:3,type:'pocketPark',x:80,y:18,z:0}],
    apartments:[{id:4,type:'apartments1',x:110,y:18,z:0}],
    prisons:[{id:5,type:'prison',x:150,y:18,z:0}]}
  const local=(site,x,z,y=18.065)=>{
    const angle=site.yaw??(site.turn??0)*Math.PI/2
    return walker(site.x+x*Math.cos(angle)+z*Math.sin(angle),site.z-x*Math.sin(angle)+z*Math.cos(angle),y).p
  }
  assert.ok(insideBuilding(world,local(house,0,3.95)),'rotated house interior')
  assert.ok(!insideBuilding(world,local(house,0,4.05)),'outside house door, still on lot')
  assert.ok(!insideBuilding(world,local(house,2.6,6)),'driveway')
  assert.ok(insideBuilding(world,local(office,-8,0)),'offset office shell')
  assert.ok(!insideBuilding(world,local(office,7.75,0)),'same office lot, parking outdoors')
  assert.ok(!insideBuilding(world,walker(80,0).p),'open park')
  assert.ok(insideBuilding(world,walker(110,0).p),'apartment interior')
  assert.ok(!insideBuilding(world,walker(110,9).p),'outside apartment entrance')
  assert.ok(!insideBuilding(world,walker(150,0).p),'prison court')
  assert.ok(insideBuilding(world,walker(156,3).p),'prison stair enclosure')
})

test('secure prison yard guards never close nearby junctions; pedestrians outside the gate still do',()=>{
  for(const yaw of [0,Math.PI/3]){
    const site={id:5,type:'prison',x:0,y:18,z:0,yaw},world={prisons:[site]}
    const junction={id:1,...worldPoint(site,0,0,15)}
    const stops=new JunctionStops([junction],world),nearby=new NearbyResidents()
    const guard={...walker(0,0),id:'guard',record:{species:'human',name:'Yard Guard'},state:'At assigned workplace'}
    // Test actual authored outdoor guard station approaches, not only the court centre.
    const posts=siteInteractions(site).filter(o=>o.model==='guardPost').flatMap(o=>o.slots.flatMap(s=>s.approaches))
    assert.ok(posts.length>=3)
    for(const [x,y,z] of posts){
      guard.p={x,y,z,grounded:true}
      assert.ok(shelteredFromTraffic(world,guard.p),'guard station lies within secure perimeter')
      nearby.refresh([guard]);stops.refresh(nearby)
      assert.equal(stops.active.size,0)
    }
    const move=(x,z)=>{guard.p={...worldPoint(site,x,.065,z),grounded:true}
      nearby.refresh([guard]);stops.refresh(nearby)}
    move(0,11.4)
    assert.equal(stops.active.size,0,'still within the recessed gate')
    move(0,11.8)
    assert.equal(stops.active.size,1,'public side of gate')
    assert.equal(stops.witnesses.get(1).actor,guard)
    move(0,11.4)
    assert.equal(stops.witnesses.size,0)
    move(16.1,9)
    assert.equal(stops.active.size,1,'outside perimeter, ordinary public pedestrian')
  }
})

test('ground-floor authored indoor interaction approaches across the building catalogue are sheltered',()=>{
  for(const type of [...Object.keys(lowRiseDesigns),'apartments1','bungalow']){
    if(lowRiseDesigns[type]?.plan.outdoor)continue
    const site={id:1,type,x:10,y:18,z:-20,yaw:Math.PI/3}
    const key=lowRiseSites[type]?.key??({apartments1:'apartments',bungalow:'bungalows'})[type]
    assert.ok(key,type)
    const world={[key]:[site]}
    for(const object of siteInteractions(site)){
      if(object.model==='door')continue
      for(const slot of object.slots){
        for(const [x,y,z] of [...slot.approaches,...(slot.exit?[slot.exit]:[])]){
          if(y>site.y+1.5)continue
          assert.ok(shelteredFromTraffic(world,{x,y,z}),type+' '+object.id+' '+[x,y,z])
        }
      }
    }
  }
})

test('bus stop waiting passengers do not close junctions; departing pedestrians still do',()=>{
  for(const yaw of [0,Math.PI/3]) {
    const site={id:0,type:'busStop',x:10,y:18,z:-20,yaw},world={busStops:[site]}
    const junction={id:1,...worldPoint(site,0,0,7)}
    const stops=new JunctionStops([junction],world),nearby=new NearbyResidents()
    const passenger={...walker(0,0),id:'passenger',record:{species:'human',name:'Passenger'},state:'Waiting for bus'}
    for(const object of siteInteractions(site))for(const slot of object.slots)
      for(const [x,y,z] of slot.approaches){
        passenger.p={x,y,z,grounded:true}
        assert.ok(shelteredFromTraffic(world,passenger.p),slot.id)
        assert.ok(!insideBuilding(world,passenger.p),'still outdoors for non-traffic systems')
        nearby.refresh([passenger]);stops.refresh(nearby)
        assert.equal(stops.active.size,0)
      }
    passenger.p={...worldPoint(site,0,.0625,2.3),grounded:true}
    assert.ok(!shelteredFromTraffic(world,passenger.p),'outside paved lot')
    nearby.refresh([passenger]);stops.refresh(nearby)
    assert.equal(stops.active.size,1)
    assert.equal(stops.witnesses.get(1).actor,passenger)
    passenger.p={...worldPoint(site,0,.0625,1.4),grounded:true}
    nearby.refresh([passenger]);stops.refresh(nearby)
    assert.equal(stops.active.size,0)
    assert.equal(stops.witnesses.size,0)
    assert.ok(!shelteredFromTraffic(world,worldPoint(site,0,3,1.4)),'overhead is not a waiting passenger')
  }
})

test('closure inspector identifies an actual outdoor trigger with sampled distance and replaces it when the pedestrian leaves',t=>{
  const w=flat(),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages,w)
  const d=approach(traffic,15),nearby=new NearbyResidents()
  const a={...walker(12,12),id:'first',record:{species:'human',name:'First Walker'},state:'Walking to work'}
  const b={...walker(-12,-12),id:'second',record:{species:'human',name:'Second Walker'},state:'Outside'}
  nearby.refresh([a,b])
  for(let i=0;i<200;i++)traffic.step(members,nearby,undefined,undefined,true)
  let n=traffic.inspector(d.id).selected.nodes[0]
  assert.equal(n.reason,'stop');assert.equal(n.blocker.id,'first')
  assert.equal(n.blocker.name,'First Walker');assert.equal(n.blocker.state,'Walking to work')
  assert.deepEqual(n.blocker.position,{x:12,y:18,z:12})
  assert.deepEqual(n.blocker.junctionPosition,{x:0,y:18,z:0})
  assert.equal(n.blocker.junctionDistance,17)
  const element=()=>({children:[],textContent:'',setAttribute(){},
    append(child){this.children.push(child)},replaceChildren(){this.children=[]}})
  const elements=new Map(['traffic-waiters','traffic-detail','traffic-inspector-actions','traffic-map','traffic-clear'].map(id=>[id,element()]))
  const previous=globalThis.document
  globalThis.document={getElementById:id=>elements.get(id),createElement:element}
  t.after(()=>{globalThis.document=previous})
  let located=null
  const panel=trafficInspectorPanel({onSelect(){},onMap(){},onLocateResident:id=>located=id})
  panel.update(traffic.inspector(d.id))
  elements.get('traffic-waiters').children[0].onclick()
  const detail=elements.get('traffic-detail')
  assert.ok(detail.children.some(el=>el.textContent.includes('17.0 m from junction')))
  assert.ok(detail.children.some(el=>el.textContent.includes('Junction centre')))
  detail.children.find(el=>el.textContent==='Locate First Walker').onclick()
  assert.equal(located,'first')

  nearby.refresh([b]);traffic.step(members,nearby,undefined,undefined,true)
  n=traffic.inspector(d.id).selected.nodes[0]
  assert.equal(n.blocker.id,'second')
  panel.update(traffic.inspector(d.id))
  assert.ok(detail.children.some(el=>el.textContent==='Locate Second Walker'))
  assert.ok(!detail.children.some(el=>el.textContent==='Locate First Walker'))
  nearby.refresh([]);traffic.step(members,nearby,undefined,undefined,true)
  assert.equal(traffic.inspector(d.id).selected.nodes[0].blocker,null)
})

test('Fleet suppresses pedestrian-activated stops indoors and updates on exiting and reentering',()=>{
  const w={...flat(),houses:[{id:1,type:'house',x:12,y:18,z:12}],
    pocketParks:[{id:1,type:'pocketPark',x:-12,y:18,z:12}]}
  const traffic=new Fleet(w,new Set(),buildTrafficNetwork(w.villages)).traffic
  const nearby=new NearbyResidents(),a=walker(12,12,18.065),b=walker(-12,12,18.065)
  nearby.refresh([a]);traffic.step(members,nearby)
  assert.equal(traffic.stats().activeStopJunctions,0,'indoors within 20 m')
  a.p.z=16.01;a.p.x=11.8 // just outside the shell and within 20 m
  assert.ok(Math.hypot(a.p.x,a.p.z)<20)
  traffic.step(members,nearby)
  assert.equal(traffic.stats().activeStopJunctions,0,'no extra polling between grid revisions')
  nearby.refresh([a]);traffic.step(members,nearby)
  assert.equal(traffic.stats().activeStopJunctions,1)
  a.p.z=15.9;nearby.refresh([a]);traffic.step(members,nearby)
  assert.equal(traffic.stats().activeStopJunctions,0,'returning inside clears stop')
  nearby.refresh([a,b]);traffic.step(members,nearby)
  assert.equal(traffic.stats().activeStopJunctions,1,'outdoor park walker still qualifies')
})

test('stop zones follow real road topology even without paint, excluding bends and turnarounds',()=>{
  const w=flat(),v=w.villages[0]
  v.crosswalks=[]
  let graph=buildTrafficNetwork(w.villages)
  assert.equal(graph.junctionPoints.length,1)
  assert.ok(Math.hypot(graph.junctionPoints[0].x,graph.junctionPoints[0].z)<.001)
  v.roads.pop();graph=buildTrafficNetwork(w.villages);assert.equal(graph.junctionPoints.length,1)
  v.roads.pop();assert.equal(buildTrafficNetwork(w.villages).junctionPoints.length,0)
  v.roads.push({...road(0,-30,60,Math.PI/2),turnaround:true})
  assert.equal(buildTrafficNetwork(w.villages).junctionPoints.length,0)
})

test('solo car stays at the bumper-clear line until the LAST nearby pedestrian leaves',()=>{
  const w=flat(),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const d=approach(traffic,20),nearby=new NearbyResidents(),a=walker(12,12),b=walker(-12,-12)
  const run=traffic.position(d).run
  d.car.speed=5;nearby.refresh([a,b])
  for(let i=0;i<240;i++){
    traffic.step(members,nearby,undefined,undefined,true)
    assert.ok(!d.turning&&!d.crossings)
    assert.ok(!carContains(d.car,a.p))
  }
  assert.ok(d.car.speed<=.001)
  assert.ok(Math.abs(run.length-traffic.position(d).s-run.stopMargin)<.011)
  assert.ok(!w.villages[0].crosswalks.some(c=>overlapsCrosswalk(c,d.car)))
  assert.equal(traffic.stats().mandatoryStops,1)
  assert.equal(traffic.stats().activeStopJunctions,1)
  assert.equal(traffic.stats().stopJunctions,1)
  const travelled=d.travelled,wait=traffic.stats().closureWaitSeconds
  nearby.refresh([b])
  for(let i=0;i<200;i++)traffic.step(members,nearby)
  assert.ok(Math.abs(d.travelled-travelled)<1e-7);assert.equal(traffic.stats().mandatoryStops,1)
  assert.ok(traffic.stats().closureWaitSeconds>=wait+9.99)
  nearby.refresh([])
  traffic.step(members,nearby)
  assert.ok(d.travelled>travelled,'no timed release or extra stop required')
  for(let i=0;i<200&&!d.crossings;i++)traffic.step(members,nearby)
  assert.ok(d.crossings);assert.equal(traffic.stats().activeStopJunctions,0)
})

test('a prior reservation does not authorize entry, even just past the buffered stop line',()=>{
  for(const pastLine of [false,true]){
    const w=flat(),traffic=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
    const nearby=new NearbyResidents(),d=approach(traffic,15),run=traffic.position(d).run
    const remaining=pastLine?(run.stopMargin+run.entryMargin)/2:run.stopMargin+1.5
    d.distance=d.lane.length-remaining;d.publish();d.cell=traffic.grid.set(d.car,d.cell)
    traffic.locks.set(d.lane.to,{d,clearAt:null});d.car.speed=2
    nearby.refresh([walker(12,12)])
    for(let i=0;i<200;i++)traffic.step(members,nearby)
    assert.equal(traffic.stops.completed,1);assert.ok(!d.crossings&&!d.turning)
    assert.ok(d.car.speed<=.001)
    assert.ok(Math.abs(run.length-traffic.position(d).s-Math.min(remaining,run.stopMargin))<.011)
    nearby.refresh([])
    for(let i=0;i<200&&!d.crossings;i++)traffic.step(members,nearby)
    assert.ok(d.crossings)
  }
  // A fresh car should not stop if the person leaves before its approach.
  const w=flat(),second=new Traffic(buildTrafficNetwork(w.villages),1,w.villages)
  const nearby=new NearbyResidents(),e=approach(second,20);e.car.speed=5
  nearby.refresh([walker(12,12)]);second.step(members,nearby);nearby.refresh([])
  for(let i=0;i<200&&!e.crossings;i++)second.step(members,nearby)
  assert.equal(second.stops.completed,0);assert.ok(e.crossings);assert.equal(second.stops.active.size,0)
})

test('every approach stays closed indefinitely, then reserves in arrival order without overlapping',()=>{
  const w=flat(),traffic=new Traffic(buildTrafficNetwork(w.villages),4,w.villages),nearby=new NearbyResidents()
  const lanes=traffic.graph.lanes.filter(l=>l.toKey==='0,0'&&l.turns.length)
  assert.equal(lanes.length,4);assert.equal(traffic.drivers.length,4)
  traffic.drivers.forEach((d,i)=>{
    d.lane=lanes[i];d.turning=false;d.chooseTurn()
    d.distance=d.lane.length-traffic.byLane.get(d.lane.id).run.stopMargin-(1+i*3)
    d.car.speed=2;d.publish()
  })
  traffic.grid.cells.clear()
  for(const d of traffic.drivers)d.cell=traffic.grid.set(d.car)
  nearby.refresh([walker(12,12)])
  const arrivals=[],granted=[]
  for(let i=0;i<400;i++){
    traffic.step(members,nearby)
    for(const d of traffic.drivers){
      if(d.stoppedRun&&!arrivals.includes(d.id))arrivals.push(d.id)
      assert.ok(!d.crossings&&!d.turning)
      for(const other of traffic.drivers)if(other!==d)assert.ok(!carsOverlap(d.car,other.car,0))
    }
  }
  assert.equal(arrivals.length,4)
  assert.equal(traffic.grants,0);assert.equal(traffic.stops.completed,4)
  assert.ok(traffic.drivers.every(d=>d.car.speed<=.001))
  assert.ok(traffic.drivers.every(d=>!w.villages[0].crosswalks.some(c=>overlapsCrosswalk(c,d.car))))
  nearby.refresh([])
  for(let i=0;i<800&&granted.length<4;i++){
    traffic.step(members,nearby)
    for(const d of traffic.drivers){
      if(d.crossings&&!granted.includes(d.id))granted.push(d.id)
      for(const other of traffic.drivers)if(other!==d)assert.ok(!carsOverlap(d.car,other.car,0))
    }
  }
  assert.deepEqual(granted,arrivals)
})

test('a vehicle already physically entering the crossing clears while all new approaches wait',()=>{
  for(const turning of [false,true]){
    const w=flat(),traffic=new Traffic(buildTrafficNetwork(w.villages),2,w.villages),nearby=new NearbyResidents()
    const d=approach(traffic,15),run=traffic.position(d).run,e=traffic.drivers[1]
    d.turning=turning
    d.distance=turning?d.next.length/2:d.lane.length-run.entryMargin+.05
    d.car.speed=2;d.publish()
    traffic.locks.set(d.lane.to,{d,clearAt:null})
    e.lane=traffic.graph.lanes.find(l=>l.toKey==='0,0'&&l.id!==d.lane.id&&l.turns.length)
    e.turning=false;e.chooseTurn();e.distance=e.lane.length-15;e.car.speed=2;e.publish()
    traffic.grid.cells.clear();for(const a of traffic.drivers)a.cell=traffic.grid.set(a.car)
    nearby.refresh([walker(12,12)])
    for(let i=0;i<200;i++){
      traffic.step(members,nearby)
      assert.ok(!e.turning&&!e.crossings)
      assert.ok(!carsOverlap(d.car,e.car,0))
    }
    assert.ok(d.crossings,'vehicle already in the junction is free to clear')
    assert.ok(e.car.speed<=.001);assert.equal(traffic.stops.active.size,1)
  }
})
test('a car waiting for a junction reservation stops outside its approach stripe',()=>{
  const w=flat(),c=w.villages[0].crosswalks.find(c=>c.x>3)
  const traffic=new Traffic(buildTrafficNetwork(w.villages),2,w.villages)
  const d=approach(traffic,10),other=traffic.drivers[1]
  traffic.locks.set(d.lane.to,{d:other,clearAt:null})
  traffic.junctions(traffic.queues())
  const run=traffic.byLane.get(d.lane.id).run
  assert.equal(d.junctionFree,Math.max(0,10-run.stopMargin))
  assert.ok(!overlapsCrosswalk(c,d.ahead(d.junctionFree)))
  assert.ok(overlapsCrosswalk(c,d.ahead(10)),'the old lane endpoint itself overlaps the stripe')
})
test('skewed intersection uses an earlier stop line when its sidewalk corner lies further out',()=>{
  const angle=Math.PI/3,u=Math.cos(angle),v=Math.sin(angle)
  const village={y:18,roads:[road(-30,0,60),road(30,0,60),road(-30*u,-30*v,60,angle),road(30*u,30*v,60,angle)]}
  generateCrosswalks([village])
  assert.equal(village.crosswalks.length,4)
  const c=village.crosswalks.find(c=>c.x>3&&Math.abs(c.z)<.01)
  const traffic=new Traffic(buildTrafficNetwork([village]),2,[village]),d=approach(traffic,12)
  const run=traffic.byLane.get(d.lane.id).run
  assert.ok(run.stopMargin>3.2)
  traffic.locks.set(d.lane.to,{d:traffic.drivers[1],clearAt:null})
  traffic.junctions(traffic.queues())
  assert.ok(!overlapsCrosswalk(c,d.ahead(d.junctionFree)))
  assert.ok(overlapsCrosswalk(c,d.ahead(12-3.2)),'original fixed stop margin would block the stripe')
})

test('live radius changes invalidate the cached grid; wider zones find distant cells and zero disables only closures',()=>{
  const points=[{id:1,x:0,y:18,z:0},{id:2,x:49,y:18,z:0}]
  const stops=new JunctionStops(points),nearby=new NearbyResidents()
  nearby.refresh([walker(0,0)]);stops.refresh(nearby)
  assert.deepEqual([...stops.active],[1])
  assert.equal(stops.setRadius(50),true)
  stops.refresh(nearby)
  assert.deepEqual([...stops.active].sort(),[1,2])
  assert.equal(stops.stats().stopRadius,50)
  assert.equal(stops.setRadius(51),false)
  assert.equal(stops.setRadius('20'),false)
  assert.equal(stops.setRadius(0),true)
  stops.refresh(nearby)
  assert.equal(stops.active.size,0)
  assert.equal(stops.witnesses.size,0)
  assert.equal(stops.setRadius(1),true)
  stops.refresh(nearby)
  assert.deepEqual([...stops.active],[1])
})
