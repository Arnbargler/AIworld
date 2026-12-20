import { npcActivities } from './npc-activities.js'

// Independent deterministic values keep names, world placement and existing
// interests stable even when new catalogue entries are added later.
export function npcRandom(seed,id,salt) {
  let hash=2166136261
  for(const c of JSON.stringify([seed,id,salt])) hash=Math.imul(hash^c.codePointAt(0),16777619)
  hash=Math.imul(hash^(hash>>>16),0x85ebca6b)
  hash=Math.imul(hash^(hash>>>13),0xc2b2ae35)
  return ((hash^(hash>>>16))>>>0)/4294967296
}

export function npcPreferences(seed,id,catalogue=npcActivities) {
  return Object.fromEntries(Object.keys(catalogue).filter(activity=>!catalogue[activity].temporary).map(activity=>[
    activity,1+Math.floor(npcRandom(seed,id,'preference:'+activity)*100)
  ]))
}
