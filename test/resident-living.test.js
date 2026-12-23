import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseHomeAmenities,siteInteractions,localPoint,siteBlocked,siteRouteBlocked,setFurnitureChoice } from '../client/buildings.js'
import { validatedHomeAmenities } from '../furniture-layout.js'
import { homeExit,localWalkRoute,worldPoint } from '../navigation.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { homeBeds } from '../client/assets/buildings/residential-beds.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { ResidentLitter } from '../resident-litter.js'
import { Island } from '../session.js'
import { curtainPacket } from '../network.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { joinGround } from '../fixtures/players.js'
import { socialSeatOrder } from '../npc-seats.js'
import { noticeNearby } from '../npc-head-tracking.js'
import { npcRandom } from '../npc-personality.js'
import { homeTaskKind } from '../npc-home-tasks.js'

test('every dwelling gets its own bin and independently seeded television ownership',()=>{
  const types=['bungalow','apartments1',...Object.keys(lowRiseDesigns).filter(k=>/house|apartments/i.test(k)&&!k.includes('Shelter'))]
  for(const type of types) {
    const site={type,id:0,x:21,y:5,z:-15,yaw:.37},beds=homeBeds(site)
    if(!beds.length)continue
    const units=new Set(beds.map(b=>b.unit??null))
    const candidates=validatedHomeAmenities(site)
    site.amenities=chooseHomeAmenities(site,()=>0,candidates)
    assert.equal(site.amenities.filter(a=>['television','kitchenBin'].includes(a.kind)).length,units.size*2,type)
    assert.equal(chooseHomeAmenities(site,()=>.5,candidates).filter(a=>['television','kitchenBin'].includes(a.kind)).length,units.size,type)
    for(const unit of units){
      const items=site.amenities.filter(a=>a.unit===unit)
      assert.ok(items.length>=2&&items.length<=3,type+' sparse '+unit)
      assert.equal(items.filter(a=>a.kind==='kitchenBin').length,1)
      assert.ok(items.every(a=>a.slots.length>=1&&a.slots.length<=2))
    }
    // Exercise the maximal approved layout (every optional piece and both
    // reserved footprints), which is more restrictive than any actual home.
    site.amenities=candidates.map(a=>({...a}))
    const open=new Set(siteInteractions(site).filter(o=>o.model==='door').map(o=>o.legacyDoorId))
    const world={[type==='apartments1'?'apartments':type==='bungalow'?'bungalows':lowRiseSites[type].key]:[site]}
    for(const bed of siteInteractions(site).filter(o=>o.model.startsWith('domestic')))for(const slot of bed.slots){
      assert.ok(slot.exit,bed.id)
      const [x,y,z]=slot.exit,foot={x,y,z},resident={site,home:{unit:bed.unit??null},foot}
      const route=homeExit(resident)
      assert.ok(route?.length,bed.id+' egress')
      for(const a of site.amenities.filter(a=>a.unit===(bed.unit??null)))for(const p of a.slots){
        const end=worldPoint(site,...p.approach)
        assert.ok(!siteRouteBlocked(site,...[p.approach[0],p.approach[2],p.y],undefined,.30),type+' '+a.kind+' reserve')
        assert.ok(route.some(q=>Math.abs(q.y-end.y)<.16&&localWalkRoute(world,q,end,open,true)),
          bed.id+' cannot reach '+a.kind)
      }
    }
    for(const a of site.amenities)for(let choice=0;choice<a.slots.length;choice++){
      assert.ok(setFurnitureChoice(site,a,choice))
      assert.ok(siteBlocked(site,a.x,a.z,a.y,undefined,0),type+' '+a.kind+' physical collider')
      const o=siteInteractions(site).find(o=>o.id.endsWith('/'+a.kind+'-'+(a.unit??'home')))
      assert.ok(o?.slots[0].approaches.length,type+' '+a.kind+' live approach')
    }
    site.amenities=chooseHomeAmenities(site,()=>0,candidates)
    const objects=siteInteractions(site).filter(o=>['television','kitchenBin'].includes(o.model))
    assert.equal(new Set(objects.map(o=>o.id)).size,objects.length,type)
    for(const unit of units)for(const model of ['television','kitchenBin']) {
      const o=objects.find(o=>(o.unit??null)===unit&&o.model===model)
      assert.ok(o,type+' '+unit+' '+model)
      const [x,y,z]=o.slots[0].approaches[0],local=localPoint(site,x,z)
      assert.ok(!siteBlocked(site,local.x,local.z,y-site.y,undefined,.29),type+' '+model+' approach')
    }
  }
  const actor={seed:'Meadow',id:'resident:1',record:{home:{television:true},traits:{laziness:100}}}
  assert.ok(Array.from({length:200},(_,i)=>homeTaskKind(actor,i)).filter(x=>x==='television').length>60)
  delete actor.record.home.television
  assert.ok(Array.from({length:50},(_,i)=>homeTaskKind(actor,i)).every(x=>x!=='television'))
})

test('janitors collect actual persistent rubbish and dispose of carried waste at a bin',()=>{
  const park={type:'pocketPark',id:4,x:30,y:3,z:20,turn:0},world={pocketParks:[park]}
  const litter=new ResidentLitter(world),island={world,openDoors:new Set(),worldTime:()=>100}
  const bin=siteInteractions(park).find(o=>o.model==='outdoorBin')
  const [x,y,z]=bin.slots[0].approaches[0]
  const actor={id:'cleaner',record:{species:'human',job:{id:'pocketPark:4:Janitor'},traits:{cleanliness:0}},p:{x,y,z},work:{}}
  assert.ok(litter.drop(actor.p));assert.equal(litter.snapshot().length,1)
  assert.equal(litter.snapshot(),litter.snapshot())
  const item=litter.target(island,actor);assert.ok(item)
  assert.ok(litter.encounter(island,actor));assert.equal(litter.snapshot().length,0)
  assert.equal(actor.carriedLitter,0);assert.equal(actor.p.pickup,true);assert.equal(litter.version,2)
  delete actor.work
  litter.drop(actor.p)
  assert.equal(litter.encounter(island,actor),false)
  assert.equal(litter.snapshot().length,1)
})

test('TVs synchronize authoritative power state and instanced screen without repeated wire payloads',t=>{
  const island=new Island(()=>0);t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:0,bungalows:0,apartments2:3,population:0})
  const site=island.world.apartments2.find(s=>s.amenities.some(a=>a.kind==='television'))
  assert.ok(site)
  const object=siteInteractions(site).find(o=>o.model==='television')
  const slot=object.slots[0],[x,y,z]=slot.approaches[0]
  const id=joinGround(island),actor=island.members.get(id)
  Object.assign(actor.p,{x,y,z,grounded:true,vehicleId:null})
  const scene=buildingScene(island.world,{value:0}),screen=scene.root.getObjectByName('television screens')
  const before=screen.instanceMatrix.array.slice(),peer={}
  assert.deepEqual(curtainPacket(island.snapshot(),peer).televisions,[])
  assert.ok(!('televisions' in curtainPacket(island.snapshot(),peer)))
  assert.ok(island.performAction(id,'turnOn',object.id,slot.id))
  const on=curtainPacket(island.snapshot(),peer)
  assert.deepEqual(on.televisions,[object.id])
  scene.syncLiving(on.openFridges,on.lockedEntrances,on.televisions)
  assert.notDeepEqual(screen.instanceMatrix.array,before)
  assert.ok(island.performAction(id,'turnOff',object.id,slot.id))
  scene.syncLiving([],[],[])
  assert.deepEqual(screen.instanceMatrix.array,before)
  island.litter.drop(actor.p)
  assert.equal(curtainPacket(island.snapshot(),peer).litter.length,1)
  assert.ok(!('litter' in curtainPacket(island.snapshot(),peer)))
  assert.equal(curtainPacket(island.snapshot(),{}).litter.length,1)
})

test('friends prefer the same furniture and curiosity changes head target without changing body yaw',()=>{
  const site={type:'pocketPark',id:0,x:0,y:0,z:0,turn:0},world={pocketParks:[site]}
  const benches=siteInteractions(site).filter(o=>o.slots.some(s=>s.actions.includes('sit')))
  const seats=benches.flatMap(o=>o.slots.filter(s=>s.actions.includes('sit')).map(s=>({target:o.id,slot:s.id})))
  const anchor=benches[0].slots[0].anchor
  const friend={id:'friend',p:{x:anchor[0],y:anchor[1]-.45,z:anchor[2],seated:{target:benches[0].id}}}
  const actor={id:'resident',seed:'Meadow',p:{x:friend.p.x+1,y:friend.p.y,z:friend.p.z,yaw:0},record:{traits:{curiosity:100,sociability:100}}}
  const island={world,openDoors:new Set(),conversations:{memory:{get:()=>({conversations:4,affection:80,trust:70})}},nearbyResidents:{query:()=>[friend]}}
  assert.equal(socialSeatOrder(island,actor,seats)[0].target,benches[0].id)
  actor.noticeCount=Array.from({length:100},(_,i)=>i).find(i=>npcRandom(actor.seed,actor.id,'notice:'+i)<.65)
  noticeNearby(island,actor,10)
  assert.equal(actor.p.yaw,0);assert.ok(actor.p.look);assert.equal(actor.noticeUntil,12.4)
})

test('a working janitor takes an actual walking detour to collect rubbish and returns to their base',async t=>{
  const {workplaceStation,localWalkRoute}=await import('../navigation.js')
  const {createNpcActor}=await import('../npc-controller.js')
  const {npcActions}=await import('../npc-actions.js')
  const island=new Island(()=>0);t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:0,bungalows:0,pubs:1,population:0})
  const site=island.world.pubs[0],station=workplaceStation(site,'Janitor',0)
  assert.ok(site.amenities.some(a=>a.kind==='kitchenBin'))
  const start=station.point,actor=createNpcActor({id:'cleaner',species:'human',job:{id:'pub:0:Janitor'},traits:{cleanliness:0}},start,[],'Meadow')
  island.npcActors.set(actor.id,actor);assert.ok(island.reserveWork(actor,station))
  const candidates=Array.from({length:16},(_,i)=>({x:start.x+2*Math.cos(i*Math.PI/8),y:start.y,z:start.z+2*Math.sin(i*Math.PI/8)}))
  const point=candidates.find(p=>island.litter.clearReach(island,start,p)&&localWalkRoute(island.world,start,p,island.openDoors)?.length)
  assert.ok(point);island.litter.drop(point)
  const memory={},step={station:'station'},bindings={station}
  let moved=false
  for(let i=0;i<120*60;i++) {
    assert.equal(npcActions.doWork.run({island,actor,step,bindings,memory}),'running')
    moved||=Math.hypot(actor.p.x-start.x,actor.p.z-start.z)>.5
    if(moved&&!memory.cleaning&&island.litter.snapshot().length===0)break
  }
  assert.ok(moved);assert.equal(island.litter.snapshot().length,0)
  assert.ok(Math.hypot(actor.p.x-start.x,actor.p.z-start.z)<.1)
  assert.equal(actor.carriedLitter,0)
})
