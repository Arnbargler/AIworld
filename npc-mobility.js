// One speed trait per resident. Keep the draw independent of names, jobs,
// preferences, appearance and the generator's terrain/placement streams.
import { npcRandom } from './npc-personality.js'

export const npcSpeed=1.8 // metres per simulation second, at 100%

export function residentWalkingSpeedPercent(seed,id) {
  // 201 equally likely tenths of a percentage point, inclusive endpoints.
  return (850+Math.floor(npcRandom(seed,id,'walking-speed')*201))/10
}

// Manual player-assisted jobs use the shared walking actions, but players
// have no resident speed trait and must retain the previous base speed.
export function walkingSpeedFor(actor) {
  return actor.walkingSpeed??npcSpeed
}
