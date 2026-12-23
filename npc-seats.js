import { siteAt,siteInteractions } from './client/buildings.js'
import { npcRandom,traitValue } from './npc-personality.js'

// Stable, independently seeded ordering per seating attempt. Never mutate
// the venue catalogue, assigned stations, or reserved hospital/bed slots.
export function seatOrder(seats,seed,id,salt) {
  return seats.map(seat=>({seat,rank:npcRandom(seed,id,salt+':'+seat.target+'/'+seat.slot)}))
    .sort((a,b)=>a.rank-b.rank).map(entry=>entry.seat)
}

export function nextSeatSalt(actor) {
  const count=actor.seatChoices??0
  actor.seatChoices=count+1
  return 'seat-choice:'+count
}

// Existing randomized seat order, then a stable preference for a currently
// seated friend in the same room. No reservations or forced seat changes.
export function socialSeatOrder(island,actor,seats) {
  const order=seatOrder(seats,actor.seed,actor.id,nextSeatSalt(actor))
  const memory=island.conversations?.memory
  if(!memory||!island.nearbyResidents||traitValue(actor.record,'sociability')<30)return order
  const friends=island.nearbyResidents.query(actor,12).filter(other=>{
    const edge=memory.get(actor.id,other.id)
    return other.p.seated&&edge?.conversations>=3&&edge.affection>=65&&edge.trust>=60
  })
  if(!friends.length)return order
  const site=siteAt(island.world,actor.p.x,actor.p.z)
  const anchors=new Map(site?siteInteractions(site).flatMap(o=>o.slots.map(s=>[o.id+'/'+s.id,s.anchor])):[])
  const score=seat=>{
    if(friends.some(f=>f.p.seated.target===seat.target))return 2
    const anchor=anchors.get(seat.target+'/'+seat.slot)
    const p=anchor?{x:anchor[0],y:anchor[1]-.45,z:anchor[2]}:seat.point??seat.route?.at(-1)
    return p&&friends.some(f=>Math.abs(f.p.y-p.y)<.5&&Math.hypot(f.p.x-p.x,f.p.z-p.z)<2.2)?1:0
  }
  return order.sort((a,b)=>score(b)-score(a))
}
