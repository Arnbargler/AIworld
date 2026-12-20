import * as T from 'three'
import { lowRiseSites } from './assets/buildings/low-rise-sites.js'
import { lowRiseDesigns } from './assets/buildings/low-rise-designs.js'
import { apartmentModel,slab } from './assets/buildings/apartments.js'
import { bungalow } from './assets/buildings/bungalow.js'
import { prison,prisonLift } from './assets/buildings/prison.js'
import { modelTop } from './assets/buildings/collision.js'
import { worldTag,worldTagTexture } from './world-tags.js'
import { npcNameTagView } from './npc-name-tags.js'

const roofHeights=new Map()
function labelHeight(type) {
  if(!roofHeights.has(type)) {
    const model=lowRiseDesigns[type]?.model??(type==='apartments1'?apartmentModel():type==='prison'?prison:bungalow)
    const lift=type==='apartments1'?slab:type==='prison'?prisonLift:0
    roofHeights.set(type,modelTop(model)+lift+.65)
  }
  return roofHeights.get(type)
}

// The generated roster is authoritative, including residents outside of
// the client's NPC stream. No extra server traffic or per-tick occupancy scan.
export function buildingTagRecords(world) {
  const homes=new Map((world.population?.residences??[]).map(h=>[h.id,h]))
  const jobs=new Map((world.population?.jobs??[]).map(j=>[j.id,j]))
  const residents=new Map()
  for(const npc of world.population?.npcs??[]) {
    const home=homes.get(npc.home?.id)
    if(!home) continue
    const job=jobs.get(npc.job?.id),occupation=job?
      job.role+(npc.job.shift?' ('+npc.job.shift+')':''):'Unemployed'
    const list=residents.get(home.building)??[]
    list.push(npc.name+' · '+occupation)
    residents.set(home.building,list)
  }
  const types={...lowRiseSites,apartments1:{key:'apartments'},
    bungalow:{key:'bungalows'},prison:{key:'prisons'}}
  return Object.entries(types).flatMap(([type,design])=>(world[design.key]??[]).map(site=>{
    const id=type+':'+site.id,address=site.address??id,people=residents.get(id)??[]
    return {id,address,lines:[address,people.length+' resident'+(people.length===1?'':'s'),...people],
      position:{x:site.x,y:site.y+labelHeight(type),z:site.z}}
  }))
}

// Optional developer overlay. The exact NPC distance/gaze rule is shared;
// depth testing, frustum clipping and overhead suppression work as for NPCs.
// Only create and retain textures near the eye, even on a thousand-lot map.
export function buildingTags(world,makeTag=worldTag,makeTexture=worldTagTexture) {
  const root=new T.Group(),records=buildingTagRecords(world),loaded=new Map()
  root.name='Building resident labels'
  function release(id) {
    const tag=loaded.get(id)
    if(!tag) return
    tag.material.map?.dispose();tag.material.dispose()
    tag.removeFromParent();loaded.delete(id)
  }
  function clear() {for(const id of loaded.keys()) release(id)}
  return {root,update(camera,enabled,overhead=false) {
    if(!enabled||overhead) {if(loaded.size) clear();return}
    const mode=npcNameTagView(camera)
    for(const record of records) {
      const visibility=mode(record.position),tag=loaded.get(record.id)
      if(visibility==='drop') {release(record.id);continue}
      if(tag) {tag.visible=visibility==='show';continue}
      if(visibility!=='show') continue
      const label=makeTag({name:record.address,lines:record.lines,width:4.1,deferTexture:true})
      label.material.map=makeTexture(record.lines,512);label.material.needsUpdate=true
      label.scale.y=4.1*(48*record.lines.length+16)/512
      label.position.set(record.position.x,record.position.y,record.position.z)
      root.add(label);loaded.set(record.id,label)
    }
  },dispose:clear}
}
