import { npcRandom } from './npc-personality.js'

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
