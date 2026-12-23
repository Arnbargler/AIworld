import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { npcMonitor } from '../npc-monitor.js'
import { clearRouteTrace,tracePoint,traceRoute } from '../npc-route-trace.js'
import { npcActions } from '../npc-actions.js'
import { sortedResidents } from '../client/npc-roster-panel.js'
import { npcNavigationDebug } from '../client/assets/npc-navigation-debug.js'
import { residentDebug } from '../client/assets/resident-debug.js'
import { trafficDebug } from '../client/assets/traffic-debug.js'
import * as T from 'three'

const point=(x,y,z)=>({x,y,z})
const pos=p=>[p.x,p.y,p.z].map(n=>Math.round(n*100)/100)

test('monitor covers all roster entries including unstreamed, dormant, pets and unhoused; last-name sorting keeps records indexed',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:3,houses:2,pocketParks:3,population:1000})
  const records=island.world.population.npcs,monitor=npcMonitor(island,{roster:true})
  assert.equal(records.length,1002)
  assert.equal(monitor.activities.length,records.length)
  assert.equal(monitor.revision,island.revision)
  const unhoused=records.find(r=>r.species==='human'&&!r.home)
  assert.equal(monitor.activities[records.indexOf(unhoused)],'Unhoused · inactive')
  assert.deepEqual(npcMonitor(island,{selected:unhoused.id}).selected,{id:unhoused.id,activity:'Unhoused · inactive',position:null,path:[],active:false})
  const pet=island.petActors.get('npc:dog1')
  assert.ok(pet)
  const petResult=npcMonitor(island,{selected:pet.id})
  assert.deepEqual(petResult.selected.position,pos(pet.p))
  assert.equal(petResult.selected.activity,'Napping in park')
  assert.deepEqual(petResult.selected.path,[])
  assert.ok(!('activities' in petResult))
  const stats=npcMonitor(island,{stats:pet.id})
  assert.equal(stats.stats.id,pet.id)
  assert.equal(stats.stats.state,'Napping in park')
  assert.equal(stats.stats.active,true)
  assert.ok(!('activities' in stats))
  assert.deepEqual(npcMonitor(island,{stats:unhoused.id}).stats,{id:unhoused.id,active:false,state:'Unhoused · inactive'})
  assert.equal(npcMonitor(island,{selected:'missing'}).selected,null)
  // Full-island positions are opt-in, including pets, inactive but spawned
  // residents, and actors outside any client's interest radius.
  assert.ok(!('positions' in monitor))
  const packed=npcMonitor(island,{positions:true}).positions
  const expected=new Map((island.world.spawnNpcs??[]).map(n=>[n.npcId,n]))
  for(const actor of [...island.npcActors.values(),...island.petActors.values()])expected.set(actor.id,actor.p)
  assert.equal(packed.length,expected.size*4)
  assert.ok(!('activities' in npcMonitor(island,{positions:true})))
  for(let i=0;i<packed.length;i+=4) {
    const p=expected.get(records[packed[i]].id)
    assert.ok(p)
    assert.deepEqual(packed.slice(i+1,i+4),[p.x,p.y,p.z].map(v=>Math.round(v*10)))
  }
  assert.ok(!Array.from({length:packed.length/4},(_,i)=>packed[i*4]).includes(records.indexOf(unhoused)))
  const sorted=sortedResidents(records)
  assert.ok(sorted.slice(0,-2).every(x=>x.record.species==='human'))
  assert.ok(sorted.slice(0,-3).every((x,i)=>x.record.lastName.localeCompare(sorted[i+1].record.lastName,'en')<=0))
  assert.ok(sorted.every(x=>x.record===records[x.index]))
})

test('remaining route is authoritative, forward or reverse, with a retreat limit, direct target and no stale stationary route',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:3,houses:2,pubs:1,population:8})
  const actor=[...island.npcActors.values()][0]
  assert.ok(actor)
  const p=actor.p,route=[point(p.x,p.y,p.z),point(p.x+1,p.y,p.z),point(p.x+2,p.y,p.z),point(p.x+2,p.y,p.z+1)]
  const selected=()=>npcMonitor(island,{selected:actor.id}).selected
  traceRoute(actor,route,1)
  assert.deepEqual(selected().path,[pos(p),...route.slice(1).map(pos)])
  traceRoute(actor,route,2,-1,1)
  assert.deepEqual(selected().path,[pos(p),pos(route[2]),pos(route[1])])
  clearRouteTrace(actor)
  tracePoint(actor,route[3])
  assert.deepEqual(selected().path,[pos(p),pos(route[3])])
  clearRouteTrace(actor)
  assert.deepEqual(selected().path,[])
  // Real movement action traces the actual leg, not the resident's original plan.
  delete p.lying;delete p.seated;p.grounded=true
  const result=npcActions.walkRoute.run({island,actor,step:{direction:1,route:'trip',label:'Walking'},bindings:{trip:route},memory:{}})
  assert.equal(result,'running')
  assert.deepEqual(selected().path.slice(1),route.slice(1).map(pos))
  p.seated={target:'test',slot:'test'}
  assert.deepEqual(selected().path,[])
})

test('selected navigation overlay draws updated waypoints and hides the route when stationary or disabled',()=>{
  const debug=npcNavigationDebug()
  const line=debug.root.getObjectByName('Selected NPC route')
  const npc=debug.root.getObjectByName('Selected NPC')
  const path=[[0,0,0],[10,0,10],[20,1,20]]
  debug.sync({id:'test',position:path[0],path})
  debug.update(true,false,new Map()) // regular 3D perspective, not overhead
  assert.equal(debug.root.visible,true)
  assert.equal(npc.scale.x,.22)
  assert.equal(line.visible,true)
  assert.equal(line.geometry.attributes.position.count,3)
  const old=line.geometry
  debug.sync({id:'test',position:path[1],path:[path[1],path[2]]})
  assert.notEqual(line.geometry,old)
  debug.sync({id:'test',position:path[2],path:[]})
  assert.equal(line.visible,false)
  assert.equal(npc.visible,true)
  debug.update(false,true)
  assert.equal(debug.root.visible,false)
  debug.sync(null);debug.update(true,true)
  assert.equal(debug.root.visible,false)
})

test('selected NPC has a fixed-pixel map/world locator and a distant 3D beacon with live and remote tracking',()=>{
  const debug=npcNavigationDebug()
  const map=debug.root.getObjectByName('Selected NPC locator')
  const beacon=debug.root.getObjectByName('Selected NPC beacon')
  const npc=debug.root.getObjectByName('Selected NPC')
  debug.sync({id:'test',path:[],position:[25,10,35]})
  debug.update(true,true,new Map())
  assert.equal(map.visible,true)
  assert.equal(npc.visible,false)
  assert.equal(map.material.sizeAttenuation,false)
  assert.ok(map.material.size>=56)
  assert.equal(beacon.visible,false)
  assert.equal(map.material.depthTest,false)
  assert.ok(map.renderOrder>npc.renderOrder)
  assert.deepEqual(map.position.toArray(),[25,11.2,35])
  const live=new Map([['test',{x:27,y:12,z:37}]])
  debug.update(true,true,live)
  assert.deepEqual(map.position.toArray(),[27,13.2,37])
  debug.update(true,false,live,{x:100,y:130,z:100})
  assert.equal(map.visible,true)
  assert.equal(beacon.visible,true)
  assert.equal(beacon.material.depthTest,false)
  assert.ok(map.material.size>=56)
  assert.ok(Math.abs(map.position.y-14.8)<1e-8)
  assert.deepEqual(beacon.position.toArray(),map.position.toArray())
  assert.equal(npc.visible,true)
  assert.equal(npc.scale.x,.22)
  assert.deepEqual(npc.position.toArray(),[27,13.2,37])
  debug.update(true,false,live,{x:28,y:12,z:37})
  assert.equal(map.visible,true)
  assert.equal(beacon.visible,false)
  assert.ok(map.material.size<=44)
  debug.sync({id:'unhoused',path:[],position:null})
  debug.update(true,true)
  assert.equal(map.visible,false)
  assert.equal(npc.visible,false)
  assert.equal(beacon.visible,false)
  debug.sync(null);debug.update(true,true)
  assert.equal(debug.root.visible,false)
  let disposed=false
  map.material.map.addEventListener('dispose',()=>disposed=true)
  debug.dispose()
  assert.equal(disposed,true)
})

// Minimal DOM fixture exercises the panel's state and request lifecycle without
// requiring a WebGL browser in the server's Node test environment.
test('roster UI lists every record in surname order, updates statuses in place and requests only the selected path',async t=>{
  const {npcRosterPanel}=await import('../client/npc-roster-panel.js')
  const element=()=>({children:[],attrs:{},dataset:{},style:{},hidden:true,textContent:'',value:'',
    addEventListener(){},contains(){return false},getBoundingClientRect(){return {left:10,bottom:24,width:200,height:100}},
    append(...children){this.children.push(...children)},
    replaceChildren(fragment){this.children=[...fragment.children]},
    setAttribute(key,value){this.attrs[key]=value}
  })
  const selectors=new Map(['grid','filter','count','clear','close','empty','menu','menu-name','menu-close','path','follow','stats'].map(key=>['#npc-roster-'+key,element()]))
  const caption=element(),panel=element()
  panel.querySelector=id=>selectors.get(id)
  const doc={querySelector:()=>caption,createDocumentFragment:element,createElement:element}
  const previous=globalThis.document
  globalThis.document=doc;globalThis.innerWidth=1200;globalThis.innerHeight=800;t.after(()=>{globalThis.document=previous;delete globalThis.innerWidth;delete globalThis.innerHeight})
  const people=[
    {id:'z',species:'human',name:'Abby Zulu',firstName:'Abby',lastName:'Zulu',gender:'female',home:null},
    {id:'a',species:'human',name:'Zed Alpha',firstName:'Zed',lastName:'Alpha',gender:'male',home:{}},
    {id:'dog',species:'dog',name:'Dog1'}
  ]
  const calls=[],routes=[],selections=[],followed=[],inspected=[],positions=[]
  let enabled=false
  const monitor=npcRosterPanel(panel,{
    routeEnabled:()=>enabled,
    onSelect(r){selections.push(r.id);enabled=true},
    onFollow(r){followed.push(r.id)},onStats(r){inspected.push(r.id)},
    onClear(){enabled=false},
    onRoute(r){routes.push(r)},onPositions(p){positions.push(p)},
    read:async url=>{
      const q=new URL(url,'http://localhost').searchParams
      calls.push(q)
      return {ok:true,json:async()=>({revision:9,...(q.has('roster')?{activities:['Unhoused · inactive','Walking to work','Napping in park']}:{}) ,
        ...(q.has('positions')?{positions:[1,10,20,30]}:{}),
        ...(q.has('selected')?{selected:{id:q.get('selected'),activity:'Walking to work',position:[1,2,3],path:[[1,2,3],[4,5,6]]}}:{})})}
    }
  })
  monitor.enter({revision:9,population:{npcs:people},npcActive:[{id:'a'}],petActive:['dog']})
  const grid=selectors.get('#npc-roster-grid'),rows=grid.children
  assert.deepEqual(rows.map(r=>r.children[0].textContent),['Alpha, Zed','Zulu, Abby','Dog1'])
  assert.deepEqual(rows.map(r=>r.dataset.gender),['male','female','animal'])
  await monitor.poll()
  assert.equal(calls.length,0)
  monitor.show()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(panel.hidden,false)
  assert.equal(rows[0].children[1].textContent,'Walking to work')
  assert.equal(calls[0].get('roster'),'1')
  assert.equal(calls[0].has('selected'),false)
  const filter=selectors.get('#npc-roster-filter')
  filter.value='zulu';filter.oninput()
  assert.equal(rows[0].hidden,true)
  assert.equal(rows[1].hidden,false)
  filter.value='';filter.oninput()
  rows[0].onclick()
  assert.equal(monitor.menuOpen,true)
  assert.equal(panel.hidden,false)
  assert.equal(calls.length,1)
  selectors.get('#npc-roster-path').onclick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(selections,['a'])
  assert.equal(panel.hidden,true)
  assert.equal(calls[1].get('selected'),'a')
  assert.equal(calls[1].has('roster'),false)
  assert.equal(routes.at(-1).path.length,2)
  assert.match(caption.textContent,/remaining route/)
  selectors.get('#npc-roster-clear').onclick()
  assert.equal(monitor.selection,null)
  assert.equal(caption.hidden,true)
  await monitor.poll()
  assert.equal(calls.length,2)
  monitor.show(); rows[0].onclick()
  selectors.get('#npc-roster-follow').onclick()
  assert.deepEqual(followed,['a'])
  assert.equal(panel.hidden,true)
  monitor.show();rows[1].onclick()
  assert.equal(selectors.get('#npc-roster-follow').disabled,true)
  selectors.get('#npc-roster-follow').onclick()
  assert.deepEqual(followed,['a'])
  selectors.get('#npc-roster-stats').onclick()
  assert.deepEqual(inspected,['z'])
  assert.equal(panel.hidden,true)
  assert.equal(monitor.locate('missing'),false)
  assert.equal(monitor.locate('a'),true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(monitor.selection,'a')
  await monitor.poll() // previous roster request may have been in flight
  assert.equal(calls.at(-1).get('selected'),'a')
  assert.equal(routes.at(-1).id,'a')
  assert.deepEqual(selections,['a','a'])
  // An independent world-wide overlay, combined with route polling when
  // appropriate. Turning it off while a request is in flight drops that data.
  assert.equal(monitor.togglePositions(),true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.at(-1).get('positions'),'1')
  assert.deepEqual(positions.at(-1),[1,10,20,30])
  assert.equal(monitor.selection,'a')
  monitor.poll(performance.now()+500)
  assert.equal(monitor.togglePositions(),false)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(positions.at(-1),null)
  await monitor.poll(performance.now()+1000)
  assert.equal(calls.at(-1).has('positions'),false)
  monitor.offline()
  assert.equal(positions.at(-1),null)
})

test('all resident beacons use one pink instanced mesh of the same size as traffic, with live local poses and remote positions',()=>{
  const residents=residentDebug([{id:'a'},{id:'b'},{id:'dog'}])
  const cars=trafficDebug({lanes:[],turns:[]},3)
  const pink=residents.root.children[0],yellow=cars.root.children.find(o=>o.isInstancedMesh),matrix=new T.Matrix4()
  assert.equal(residents.root.visible,false)
  assert.equal(pink.material.color.getHex(),0xff51d7)
  assert.deepEqual(pink.geometry.parameters,yellow.geometry.parameters)
  assert.equal(pink.material.depthTest,yellow.material.depthTest)
  cars.update([{type:'car',x:10,y:2,z:3}])
  residents.sync([0,20,20,30,2,100,20,30])
  residents.update(new Map([['a',{x:5,y:6,z:7}]]),0)
  assert.equal(pink.count,2)
  pink.getMatrixAt(0,matrix)
  assert.deepEqual([matrix.elements[12],matrix.elements[13],matrix.elements[14]],[5,Math.fround(10.1),7])
  const carMatrix=new T.Matrix4()
  yellow.getMatrixAt(0,carMatrix);pink.getMatrixAt(1,matrix)
  assert.deepEqual(matrix.elements,carMatrix.elements)
  const version=pink.instanceMatrix.version
  residents.update(new Map([['a',{x:5,y:6,z:7}]]),100)
  assert.equal(pink.instanceMatrix.version,version)
  residents.sync(null);residents.update(new Map(),150)
  assert.equal(residents.root.visible,false);assert.equal(pink.count,0)
})
