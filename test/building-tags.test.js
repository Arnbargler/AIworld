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
test('building tags use avatar distance and gaze, lazily allocate and release textures',()=>{
  let created=0,disposed=0
  const tags=buildingTags(world,()=>new T.Sprite(new T.SpriteMaterial({depthWrite:false})),()=>{
    created++
    const texture=new T.Texture()
    texture.addEventListener('dispose',()=>disposed++)
    return texture
  })
  const camera=new T.PerspectiveCamera(),{position:p}=buildingTagRecords(world)[0]
  function look(distance,gaze=true) {
    camera.position.set(p.x,p.y,p.z+distance)
    camera.lookAt(p.x,p.y,p.z+(gaze?0:100))
    camera.updateMatrixWorld(true)
  }
  look(12,false);tags.update(camera,false);assert.equal(created,0)
  tags.update(camera,true);assert.equal(created,1)
  look(22,false);tags.update(camera,true);assert.equal(tags.root.children[0].visible,false)
  look(22,true);tags.update(camera,true);assert.equal(tags.root.children[0].visible,true)
  look(31,true);tags.update(camera,true);assert.equal(tags.root.children[0].visible,false)
  look(36,true);tags.update(camera,true);assert.equal(disposed,1)
  look(12);tags.update(camera,true);assert.equal(created,2)
  tags.update(camera,true,true);assert.equal(disposed,2)
  assert.equal(tags.root.children.length,0)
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
