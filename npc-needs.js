// Authoritative resident needs. Values increase with deprivation; 0 means
// satisfied, 100 means urgent. Advance in simulated civil minutes, not frames.
import { npcRandom } from './npc-personality.js'

export const needDefinitions={
  hunger:{initial:[25,45],awakePerHour:8,asleepPerHour:3,mealRelief:70},
  comfort:{initial:[15,45],awakePerHour:5,asleepPerHour:-6,restRelief:45}
}
const clamp=n=>Math.max(0,Math.min(100,n))
export function initialNeeds(seed,id) {
  return Object.fromEntries(Object.entries(needDefinitions).map(([key,{initial:[min,max]}])=>
    [key,min+Math.floor(npcRandom(seed,id,'need:'+key)*(max-min+1))]))
}
export function satisfyNeed(actor,key,amount=needDefinitions[key]?.mealRelief) {
  if(!actor.needs||!Object.hasOwn(actor.needs,key)||!Number.isFinite(amount)||amount<=0) return
  actor.needs[key]=clamp(actor.needs[key]-amount)
  actor.needWire=null
}
export function advanceNeeds(actor,minutes) {
  if(!actor.needs||minutes<=0) return
  actor.needWire=null
  for(const [key,definition] of Object.entries(needDefinitions)) {
    if(!Object.hasOwn(actor.needs,key)) continue
    const rate=actor.p.lying?.sleeping?definition.asleepPerHour:definition.awakePerHour
    actor.needs[key]=clamp(actor.needs[key]+minutes*rate/60)
  }
  // Basic meals at home are abstracted until we implement kitchens, food
  // inventory and breakfast/dinner activities. Never eat while sleeping.
  if(!actor.activity&&!actor.socialOuting&&actor.state==='At home'&&actor.needs.hunger>=70&&!actor.p.lying&&!actor.p.seated)
    satisfyNeed(actor,'hunger')
}
export function needsSnapshot(actor) {
  if(!actor.needs) return
  // Five-point bins avoid transmitting tiny fractions on every clock change.
  return actor.needWire??=Object.fromEntries(Object.entries(actor.needs).map(([key,n])=>[key,Math.round(n/5)*5]))
}
