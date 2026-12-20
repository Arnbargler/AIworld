import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { buildingTagRecords,buildingTags } from '../client/building-tags.js'
const world={houses:[{type:'house',id:0,x:0,y:0,z:0,turn:0,address:'City 1 · House 1 #1'}],
  population:{residences:[{id:'house:0',building:'house:0'}],jobs:[{id:'hospital:0:Doctor',role:'Doctor'}],
    npcs:[{id:'a',name:'Alice Resident',home:{id:'house:0'},job:{id:'hospital:0:Doctor',shift:'night'}},
      {id:'b',name:'Bob Resident',home:{id:'house:0'},job:null},{id:'c',name:'Visitor',home:null}]}}
test('building tag uses full authoritative home roster and job titles independent of streaming',()=>{
  const [record]=buildingTagRecords(world)
  assert.deepEqual(record.lines,['City 1 · House 1 #1','2 residents','Alice Resident · Doctor (night)','Bob Resident · Unemployed'])
})
function tagHarness(world) {
  let created=0,disposed=0,time=0
  const tags=buildingTags(world,()=>new T.Sprite(new T.SpriteMaterial({depthWrite:false})),()=>{
    created++
    const texture=new T.Texture()
    texture.addEventListener('dispose',()=>disposed++)
    return texture
  },()=>time)
  const camera=new T.PerspectiveCamera(72,16/9,.08,1800)
  function view(x,y,z,tx,ty,tz,enabled=true,overhead=false) {
    camera.position.set(x,y,z)
    camera.lookAt(tx,ty,tz)
    camera.updateMatrixWorld(true)
    time+=101
    tags.update(camera,enabled,overhead)
    return tags.root.children.filter(tag=>tag.visible)
  }
  return {camera,tags,view,get created(){return created},get disposed(){return disposed}}
}

test('building tags target buildings rather than the roof, from a street or a helicopter',()=>{
  const h=tagHarness(world),p=buildingTagRecords(world)[0].position
  assert.equal(h.view(0,1.7,14,0,1.7,0,false).length,0)
  assert.equal(h.created,0)
  let [label]=h.view(0,1.7,14,0,1.7,0)
  assert.ok(label)
  assert.deepEqual(label.position.toArray(),[p.x,p.y,p.z])
  const nearWidth=label.scale.x
  // Gaze misses the roof by considerably more than the old eight degrees.
  assert.equal(h.view(0,1.7,26,14,1.7,0).length,1)
  // 130 m starting flight height: look at ground/building, not label.
  ;[label]=h.view(40,130,35,0,0,0)
  assert.ok(label)
  assert.ok(label.scale.x>nearWidth*4,'text remains readable at altitude')
  assert.equal(h.created,1,'same roof label texture reused across views')
  assert.equal(h.view(0,1.7,40,0,1.7,100).length,0,'looking away')
  assert.equal(h.view(0,1.7,40,0,1.7,0).length,1)
  assert.equal(h.view(0,130,255,0,0,0).length,0,'beyond retention')
  assert.equal(h.disposed,1)
  assert.equal(h.view(0,1.7,14,0,1.7,0).length,1)
  h.view(0,130,40,0,0,0,true,true)
  assert.equal(h.disposed,2)
  assert.equal(h.tags.root.children.length,0)
})

test('tall buildings remain identifiable even when the roof is outside the street-level view',()=>{
  const w={apartments:[{type:'apartments1',id:0,x:0,y:0,z:0,address:'Tall building'}]}
  const h=tagHarness(w),record=buildingTagRecords(w)[0]
  const [label]=h.view(0,1.7,12,0,1.7,0)
  assert.ok(label)
  const roof=new T.Vector3(record.position.x,record.position.y,record.position.z).project(h.camera)
  assert.ok(roof.y>1)
  const actual=label.position.clone().project(h.camera)
  assert.ok(actual.y<1&&actual.y>-1)
  assert.ok(actual.y+label.scale.y*h.camera.projectionMatrix.elements[5]/12<=1)
  assert.equal(label.material.depthTest,false,'edge-clamped label stays legible against facade')
  const [air]=h.view(0,130,40,0,0,0)
  assert.deepEqual(air.position.toArray(),[record.position.x,record.position.y,record.position.z])
  assert.equal(air.material.depthTest,true,'normal roof label still uses depth test')
})

test('dense districts limit overlapping labels and cached textures, and disabling releases all',()=>{
  const houses=Array.from({length:36},(_,i)=>({type:'house',id:i,x:((i%6)-2.5)*14,y:0,z:(Math.floor(i/6)-2.5)*14}))
  const h=tagHarness({houses})
  for(const site of houses){
    const visible=h.view(site.x,130,site.z+25,site.x,0,site.z)
    assert.ok(visible.length>0&&visible.length<=4)
    assert.ok(h.tags.root.children.length<=12)
  }
  assert.ok(h.created>12)
  h.view(0,130,20,0,0,0,false)
  assert.equal(h.created,h.disposed)
})

test('labels float above each authored roof including tall apartments, towers and rotated homes',async()=>{
  const {lowRiseDesigns}=await import('../client/assets/buildings/low-rise-designs.js')
  const {lowRiseSites}=await import('../client/assets/buildings/low-rise-sites.js')
  const {modelTop}=await import('../client/assets/buildings/collision.js')
  const {bungalow}=await import('../client/assets/buildings/bungalow.js')
  const {apartmentModel,slab}=await import('../client/assets/buildings/apartments.js')
  const {prison,prisonLift}=await import('../client/assets/buildings/prison.js')
  const entries=[...Object.entries(lowRiseSites).map(([type,{key}])=>[type,key,lowRiseDesigns[type].model,0]),
    ['apartments1','apartments',apartmentModel(),slab],['bungalow','bungalows',bungalow,0],['prison','prisons',prison,prisonLift]]
  const w=Object.fromEntries(entries.map(([type,key])=>[key,[{type,id:0,x:12,y:4,z:-15,yaw:.7}]]))
  const records=buildingTagRecords(w)
  for(const [type,,model,lift] of entries) {
    const {position}=records.find(r=>r.id===type+':0')
    assert.deepEqual([position.x,position.z],[12,-15])
    assert.ok(Math.abs(position.y-(4+modelTop(model)+lift+.65))<1e-8,type)
  }
})
