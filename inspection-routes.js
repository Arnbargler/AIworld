import { siteAt,siteInteractions } from './client/buildings.js'
import { localWalkRoute,homeExit } from './navigation.js'
import { inspectionRadius,inspectionLookSeconds } from './npc-inspection.js'

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const length=route=>route.slice(1).reduce((n,p,i)=>n+distance(p,route[i]),0)
const point=([x,y,z])=>({x,y,z})
function reverse(route) {
  return [...route].reverse().map((p,i)=>{
    const q={...p};delete q.door
    if(i&&route[route.length-i].door!==undefined) q.door=route[route.length-i].door
    return q
  })
}
const concatenate=(a,b)=>[...a,...b.slice(1)]
const nameOf=model=>model.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()

// A local tour visits unique physical objects (not each seat on a bench).
// Its own residential egress gives it safe annotated door passages to
// adjoining rooms; it never invents paths through another unit's doors.
export function inspectionPlanner(world,residents) {
  const people=new Map(residents.map(r=>[r.record.id,r]))
  const objectsBySite=new WeakMap(),exits=new Map()
  return ({residentId,start,speed,seconds,openDoors=[],task,minutes})=>{
    const resident=people.get(residentId),site=siteAt(world,start.x,start.z)
    if(!resident||!site||site!==resident.site||!(speed>0)||seconds<20) return
    if(objectsBySite.get(site)?.version!==(site.furnitureVersion??0))objectsBySite.set(site,{version:site.furnitureVersion??0,objects:siteInteractions(site)})
    const opened=new Set(openDoors)
    // Plan against both current and closed door poses for ordinary local
    // connectors. Actual door crossing uses the pre-existing door markers.
    const local=(a,b)=>{
      if(distance(a,b)<1e-5) return [a,b]
      const path=localWalkRoute(world,a,b,opened,true)
      if(!path) return
      return [a,...path]
    }
    if(!exits.has(residentId)) exits.set(residentId,homeExit(resident)??[])
    const origins=[[start]]
    const exit=exits.get(residentId)
    if(exit.length&&distance(exit[0],start)<.15) {
      for(let i=1;i<exit.length;i++) {
        if(siteAt(world,exit[i].x,exit[i].z)!==site)break
        // Specific domestic tasks can follow the existing stair/door route
        // to a different floor; incidental tours remain local.
        if(!task&&(Math.abs(exit[i].y-start.y)>.2||distance(start,exit[i])>inspectionRadius))break
        if(task||exit[i].door!==undefined)origins.push([start,...exit.slice(1,i+1)])
      }
    }
    const dwell=task?minutes*4:inspectionLookSeconds
    if(task==='sweep') {
      // A nearby collision-checked floor segment; no furniture required.
      for(const [dx,dz] of [[1.4,0],[-1.4,0],[0,1.4],[0,-1.4],[0,0]]) {
        const p={x:start.x+dx,y:start.y,z:start.z+dz}
        if(siteAt(world,p.x,p.z)!==site) continue
        const route=local(start,p)
        if(!route) continue
        const back=reverse(route),cost=2*length(route)/(speed*.4)+dwell+4
        if(cost<=seconds) return {stops:[{route,back,seconds:cost,anchor:[p.x,p.y+1,p.z-1],label:'floor',task}]}
      }
      return
    }
    const candidates=objectsBySite.get(site).objects.filter(o=>(!o.residenceId||o.residenceId===resident.home.id)&&
      (!task||(task==='straighten'?o.slots.some(s=>s.actions.includes('sit')&&!s.actions.includes('exercise')):
        o.model===(task==='window'?'curtain':task==='television'?'television':'refrigerator'))))
      .map(object=>({object,slots:object.slots.flatMap(slot=>slot.approaches
        .map(point).filter(p=>task||Math.abs(p.y-start.y)<=.2&&distance(p,start)<=inspectionRadius)
        .map(p=>({slot,p}))).sort((a,b)=>distance(a.p,start)-distance(b.p,start))}))
      .filter(o=>o.slots.length).sort((a,b)=>distance(a.slots[0].p,start)-distance(b.slots[0].p,start))
    const stops=[]
    let current=start,back=[start],elapsed=0
    // A bounded set of nearby targets; stop sooner if the next activity
    // is due. Only the worker searches paths, once per tour.
    for(const {object,slots} of candidates.slice(0,20)) {
      let chosen
      for(const {slot,p} of slots.slice(0,8)) {
        const direct=local(current,p)
        if(direct) {
          const home=local(p,start)??concatenate(reverse(direct),back)
          chosen={slot,route:direct,back:home};break
        }
        // Try a reachable approach via our own original home exit.
        for(const origin of origins) {
          const leg=local(origin.at(-1),p)
          if(!leg) continue
          const outbound=concatenate(origin,leg)
          chosen={slot,route:concatenate(back,outbound),back:reverse(outbound)}
          break
        }
        if(chosen) break
      }
      if(!chosen) continue
      const walk=length(chosen.route)/speed,returnTime=length(chosen.back)/speed
      const cost=walk+dwell+returnTime+4
      if(elapsed+cost>seconds) continue
      elapsed+=walk+dwell
      stops.push({route:chosen.route,back:chosen.back,seconds:cost,anchor:chosen.slot.anchor,
        label:nameOf(object.model),target:object.id,slot:chosen.slot.id,curtain:object.model==='curtain',
        ...(object.legacyDoorId!==undefined?{door:object.legacyDoorId}:object.model==='refrigerator'?{refrigerator:true}:{}),...(task?{task}:{})})
      if(task)break
      current=chosen.route.at(-1);back=chosen.back
    }
    return stops.length?{stops}:null
  }
}
