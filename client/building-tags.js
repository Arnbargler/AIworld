import * as T from 'three'
import { lowRiseSites } from './assets/buildings/low-rise-sites.js'
import { lowRiseDesigns } from './assets/buildings/low-rise-designs.js'
import { apartmentModel,slab } from './assets/buildings/apartments.js'
import { bungalow,bungalowPlan } from './assets/buildings/bungalow.js'
import { prison,prisonLift } from './assets/buildings/prison.js'
import { modelTop } from './assets/buildings/collision.js'
import { worldTag,worldTagTexture } from './world-tags.js'

const roofHeights=new Map()
const nearRange=25,showRange=220,retainRange=240
const nearCone=Math.tan(65*Math.PI/180),farCone=Math.tan(35*Math.PI/180)
const maxVisible=4,maxCached=12,refreshMs=100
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
  const types={...lowRiseSites,apartments1:{key:'apartments',footprint:[11,11.8,8.3]},
    bungalow:{key:'bungalows',footprint:[bungalowPlan.width/2+1,bungalowPlan.depth/2+1,bungalowPlan.depth/2+1]},
    prison:{key:'prisons',footprint:[16,12,12]}}
  return Object.entries(types).flatMap(([type,design])=>(world[design.key]??[]).map(site=>{
    const id=type+':'+site.id,address=site.address??id,people=residents.get(id)??[]
    const height=labelHeight(type)-.65,[halfWidth,front,back]=design.footprint
    // A conservative rotated-building envelope (including the roof). A
    // sphere is invariant under lot yaw and cheap to test from an aircraft.
    const bounds=new T.Sphere(new T.Vector3(site.x,site.y+height/2,site.z),
      Math.hypot(halfWidth,Math.max(front,back),height/2))
    return {id,address,bounds,lines:[address,people.length+' resident'+(people.length===1?'':'s'),...people],
      position:{x:site.x,y:site.y+labelHeight(type),z:site.z}}
  }))
}

// Building labels have their own generous viewing policy. Aim at the
// building volume, not the much smaller floating roof label.
function targetScore(record,eye,direction,frustum) {
  const {center,radius}=record.bounds
  const dx=center.x-eye.x,dy=center.y-eye.y,dz=center.z-eye.z
  const d2=dx*dx+dy*dy+dz*dz,dist=Math.sqrt(d2),near=Math.max(0,dist-radius)
  if(near>showRange) return Infinity
  const dot=dx*direction.x+dy*direction.y+dz*direction.z
  if(dot<=0) return Infinity
  const lateral=Math.sqrt(Math.max(0,d2-dot*dot))
  if(lateral>radius+dot*(near<=nearRange?nearCone:farCone)||!frustum.intersectsSphere(record.bounds)) return Infinity
  return Math.atan2(lateral,dot)+near*.0015
}

// The normal anchor stays above the roof. At street level a tall building's
// roof may be outside the frame; pin its label to the visible edge instead.
// Keep angular text size legible from the aircraft and cap it near the eye.
function labelLayout(record,camera,eye,direction,point,screen) {
  const {position,bounds,lines}=record,ratio=(48*lines.length+16)/512
  point.set(position.x,position.y,position.z)
  let depth=(point.x-eye.x)*direction.x+(point.y-eye.y)*direction.y+(point.z-eye.z)*direction.z
  let fallback=depth<=camera.near+.1
  if(fallback){
    point.copy(bounds.center)
    depth=(point.x-eye.x)*direction.x+(point.y-eye.y)*direction.y+(point.z-eye.z)*direction.z
    if(depth<camera.near+.2){
      depth=camera.near+.2
      point.copy(eye).addScaledVector(direction,depth)
    }
  }
  screen.copy(point).project(camera)
  const px=camera.projectionMatrix.elements[0],py=camera.projectionMatrix.elements[5]
  const width=Math.min(Math.max(4.1,depth*.33),1.65*depth/px,1.05*depth/(ratio*py))
  const halfX=width*px/(2*depth),height=width*ratio*py/depth
  const x=T.MathUtils.clamp(screen.x,-.96+halfX,.96-halfX)
  const y=T.MathUtils.clamp(screen.y,-.96,.96-height)
  if(fallback||Math.abs(x-screen.x)>1e-6||Math.abs(y-screen.y)>1e-6){
    fallback=true
    screen.x=x;screen.y=y
    point.copy(screen).unproject(camera)
  }
  return {width,height:width*ratio,fallback,box:[x-halfX,y,x+halfX,y+height]}
}

const overlaps=(a,b)=>a[0]<b[2]+.025&&a[2]>b[0]-.025&&a[1]<b[3]+.025&&a[3]>b[1]-.025

export function buildingTags(world,makeTag=worldTag,makeTexture=worldTagTexture,now=()=>performance.now()) {
  const root=new T.Group(),records=buildingTagRecords(world),loaded=new Map()
  const eye=new T.Vector3(),direction=new T.Vector3(),point=new T.Vector3(),screen=new T.Vector3()
  const frustum=new T.Frustum(),matrix=new T.Matrix4()
  let selected=[],nextRefresh=0
  root.name='Building resident labels'
  function release(id) {
    const tag=loaded.get(id)
    if(!tag) return
    tag.material.map?.dispose();tag.material.dispose()
    tag.removeFromParent();loaded.delete(id)
  }
  function clear() {
    for(const id of loaded.keys()) release(id)
    selected=[];nextRefresh=0
  }
  return {root,update(camera,enabled,overhead=false) {
    if(!enabled||overhead) {if(loaded.size||selected.length) clear();else nextRefresh=0;return}
    camera.updateMatrixWorld(true)
    camera.getWorldPosition(eye);camera.getWorldDirection(direction)
    const time=now()
    if(time>=nextRefresh){
      nextRefresh=time+refreshMs
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      const candidates=[]
      for(const record of records){
        if(loaded.has(record.id)&&eye.distanceTo(record.bounds.center)-record.bounds.radius>retainRange) release(record.id)
        const score=targetScore(record,eye,direction,frustum)
        if(Number.isFinite(score)) candidates.push({record,score})
      }
      candidates.sort((a,b)=>a.score-b.score)
      selected=candidates.slice(0,maxVisible).map(c=>c.record)
    }
    for(const tag of loaded.values()) tag.visible=false
    const boxes=[]
    for(const record of selected){
      // Selection runs at 10 Hz; avoid displaying a label behind the eye
      // during a rapid turn between selection updates.
      if(direction.dot(point.copy(record.bounds.center).sub(eye))<=0) continue
      const layout=labelLayout(record,camera,eye,direction,point,screen)
      if(boxes.some(box=>overlaps(box,layout.box))) continue
      boxes.push(layout.box)
      let label=loaded.get(record.id)
      if(!label){
        label=makeTag({name:record.address,lines:record.lines,width:layout.width,deferTexture:true})
        label.center.y=0
        label.material.map=makeTexture(record.lines,512);label.material.needsUpdate=true
        root.add(label)
      } else loaded.delete(record.id)
      // Map insertion order is a tiny LRU; cap retained textures even if the
      // player spends time looking over a very dense city at flight height.
      loaded.set(record.id,label)
      label.visible=true
      label.position.copy(point)
      label.scale.set(layout.width,layout.height,1)
      label.material.depthTest=!layout.fallback
    }
    for(const [id,label] of loaded){
      if(loaded.size<=maxCached) break
      if(!label.visible) release(id)
    }
  },dispose:clear}
}
