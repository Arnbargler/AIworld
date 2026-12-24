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

// Stable public names are part of the resident record schema. Adding a trait
// never changes another trait, a preference, a name or the terrain seed.
export const personalityTraits=Object.freeze([
  'cleanliness','sociability','friendliness','curiosity','athleticism',
  'industriousness','punctuality','privacy','restlessness','techAffinity',
  'adventurousness','frugality','religious','chattiness','laziness','scofflaw'
])
export function npcTraits(seed,id) {
  return Object.fromEntries(personalityTraits.map(name=>[name,(name==='chattiness'?10:0)+Math.floor(npcRandom(seed,id,
    name==='friendliness'?'friendliness':'trait:'+name)*(name==='chattiness'?81:101))]))
}

// Records from older saves, synthetic tests and player-controlled actors
// have neutral traits. Read old fields only when the new record lacks them.
export function traitValue(record,name) {
  const value=record?.traits?.[name]??(name==='friendliness'?record?.friendliness:
    name==='privacy'&&typeof record?.curtainsClosed==='boolean'?(record.curtainsClosed?100:0):undefined)
  return Number.isFinite(value)?Math.max(name==='chattiness'?10:0,Math.min(name==='chattiness'?90:100,value)):50
}
export function traitRange(record,name,low,high) {
  return low+(high-low)*traitValue(record,name)/100
}
// A detached, JSON-safe profile for a future AI controller (including older
// records). Live actors and their authoritative record are not exposed.
export function personalityProfile(record) {
  return Object.fromEntries(personalityTraits.map(name=>[name,traitValue(record,name)]))
}
export function prefersClosedCurtains(record) { return traitValue(record,'privacy')>=50 }
// Optional activity definitions can declare any number of [low,high] trait
// multipliers. Required routines never consult this function.
export function activityWeight(record,id,catalogue=npcActivities,fallback=0) {
  let weight=record?.preferences?.[id]??fallback
  if(!Number.isFinite(weight)||weight<=0) return 0
  for(const [name,[low,high]] of Object.entries(catalogue[id]?.traitWeights??{}))
    weight*=traitRange(record,name,low,high)
  return weight
}

// A separate seeded draw, per ordered trip. Rare even at neutral; a high
// scofflaw occasionally takes the cheaper unmarked-road option. No rule
// breaks are applied to security, doors or jobs by this helper.
export const jaywalkChance=record=>.005+.30*(traitValue(record,'scofflaw')/100)**3
export function crossingPolicy(seed,record,start,end,salt=''){
  if(!record||record.species!=='human')return {}
  return {jaywalk:npcRandom(seed,record.id,['jaywalk',start.x,start.z,end.x,end.z,salt])<jaywalkChance(record)}
}

// Signal violations are rarer than shortcut jaywalking. A high scofflaw
// score is necessary, not sufficient: impatience or adventurousness must
// also be high. Punctuality adds a little urgency but never enables this
// by itself. The caller samples only once per junction encounter.
export function redLightViolationChance(record){
  const law=traitValue(record,'scofflaw'),rest=traitValue(record,'restlessness'),risk=traitValue(record,'adventurousness')
  if(law<75||(rest<65&&risk<70))return 0
  return (.06+.24*((law-75)/25)**2)*(.4+.5*Math.max(rest,risk)/100+.1*traitValue(record,'punctuality')/100)
}
