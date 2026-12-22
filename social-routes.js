import { siteAt,siteInteractions } from './client/buildings.js'
import { commandRoute,leisureDestinationProviders,nearestDestinations,destinationId } from './navigation.js'

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
export const socialRange=85
const diningModels=new Set(['diningBooth','diningChair'])
const validSeat=(kind,object,slot)=>slot.actions.includes(kind==='gym'?'exercise':'sit')&&
  (!(kind==='restaurant'||kind==='pub')||diningModels.has(object.model))&&(kind!=='church'||object.model==='pew')
export function socialVenues(world,kind,origin) {
  const current=siteAt(world,origin.x,origin.z)
  return nearestDestinations(leisureDestinationProviders.filter(p=>p.kind===kind)
    .flatMap(provider=>(world[provider.key]??[]).filter(site=>site!==current&&distance(site,origin)<=socialRange)
      .map(site=>({site,provider}))),origin)
}

// Worker-only: at most three nearby sites and six approaches per site.
// Each arrival is a different actual furniture slot, not a shared waypoint.
export function socialTrip(world,people,{kind,actors,openDoors=[],maxDistance=socialRange,occupied=[]}) {
  if(actors?.length!==2)return
  const doors=new Set(openDoors),taken=new Set(occupied),origin=actors[0].start
  for(const {site} of socialVenues(world,kind,origin)) {
    const slots=siteInteractions(site).flatMap(object=>object.slots.filter(slot=>
      validSeat(kind,object,slot)&&slot.approaches.length&&!taken.has(object.id+'/'+slot.id))
      .map(slot=>({target:object.id,slot:slot.id,point:{x:slot.approaches[0][0],y:slot.approaches[0][1],z:slot.approaches[0][2]}})))
    const legs=[]
    for(const actor of actors) {
      let leg
      for(const seat of slots.filter(s=>!legs.some(l=>l.seat.target===s.target&&l.seat.slot===s.slot||
        distance(l.route.at(-1),s.point)<.25)).sort((a,b)=>legs.length?
        distance(legs[0].route.at(-1),a.point)-distance(legs[0].route.at(-1),b.point):0).slice(0,3)) {
        const route=commandRoute(world,people.get(actor.residentId),actor.start,seat.point,doors)
        if(!route?.length||Math.hypot(route[0].x-actor.start.x,route[0].z-actor.start.z)>1e-5||
          Math.abs(route[0].y-actor.start.y)>.2||distance(route.at(-1),seat.point)>.15)continue
        const length=route.slice(1).reduce((n,p,i)=>n+distance(p,route[i]),0)
        if(length>maxDistance||length<.1)continue
        // Select two nearby seats where the pair can meaningfully visit together.
        if(legs.length&&distance(legs[0].route.at(-1),seat.point)>6)continue
        leg={route,seat:{target:seat.target,slot:seat.slot},length}
        break
      }
      if(!leg)break
      legs.push(leg)
    }
    if(legs.length===2)return {kind,address:site.address,venueId:destinationId(site),legs}
  }
}
