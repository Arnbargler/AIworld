import { conversationActivity } from './npc-conversations.js'
import { npcSnapshots } from './npc-controller.js'
import { gestures } from './npc-idle-gestures.js'

const activity=actor=>conversationActivity(actor)??(actor.p.gesture?gestures[actor.p.gesture]?.label??actor.state:actor.state)
const inactive=record=>record.species==='human'?(record.home?'Sleeping at home':'Unhoused · inactive'):'Resting'
const actorFor=(island,id)=>island.npcActors.get(id)??island.petActors.get(id)
const coords=p=>[p.x,p.y,p.z].map(n=>Math.round(n*100)/100)
const same=(a,b)=>a.every((n,i)=>n===b[i])

// Read-only, demand-driven monitoring. Names/genders are in the immutable
// world roster. One activity string per roster entry, and at most ONE live
// route, plus an opt-in compact list of global locator coordinates. No
// change to proximity streaming, AI decisions or movement.
export function npcMonitor(island,{roster=false,selected,stats,positions=false}={}) {
  const world=island.world
  if(!world)return null
  const records=world.population.npcs
  const response={revision:island.revision}
  if(roster)response.activities=records.map(record=>{
    const actor=actorFor(island,record.id)
    return actor?activity(actor):inactive(record)
  })
  if(positions) {
    // Flat roster-index/decimetre triples: all spawned actors, including
    // unstreamed residents, sleepers and pets. Never invent a position.
    const spawns=new Map((world.spawnNpcs??[]).map(n=>[n.npcId,n]))
    response.positions=[]
    for(let i=0;i<records.length;i++) {
      const p=actorFor(island,records[i].id)?.p??spawns.get(records[i].id)
      if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(p.z))continue
      response.positions.push(i,Math.round(p.x*10),Math.round(p.y*10),Math.round(p.z*10))
    }
  }
  if(stats) {
    const record=records.find(n=>n.id===stats)
    const actor=record&&actorFor(island,stats)
    const spawn=record&&!actor&&world.spawnNpcs.find(n=>n.npcId===stats)
    response.stats=actor?{...npcSnapshots(new Map([[actor.id,actor]]))[0],walkingSpeed:actor.walkingSpeed,
      ...(actor.conversation?{conversation:{partner:actor.conversation.withName}}:{}),
      ...(actor.socialOuting?{sharedOuting:actor.socialOuting.group.kind}:{}),
      ...(actor.unhoused?{unhousedPhase:actor.unhoused.phase}:{}),active:true}:
      record?{id:stats,active:false,state:inactive(record),...(spawn?{x:spawn.x,y:spawn.y,z:spawn.z,lying:spawn.lying}:{} )}:null
  }
  if(stats&&response.stats&&island.conversations&&records.find(n=>n.id===stats)?.species==='human')
    response.stats.social=island.conversations.memory.inspect(stats)
  if(selected) {
    const record=records.find(n=>n.id===selected)
    if(!record)return {...response,selected:null}
    const actor=actorFor(island,selected)
    const spawn=!actor&&world.spawnNpcs.find(n=>n.npcId===selected)
    const p=actor?.p??spawn,position=p?coords(p):null
    const path=[],trace=actor?.routeTrace
    if(position&&actor&&!p.seated&&!p.lying&&!p.vehicleId) {
      const append=q=>{if(q&&[q.x,q.y,q.z].every(Number.isFinite)) {
        const v=coords(q)
        if(!path.length||!same(v,path.at(-1)))path.push(v)
      }}
      if(trace?.route) {
        append(p)
        const {route,index,direction,limit}=trace
        for(let i=index;i>=0&&i<route.length&&(direction===1?i<=limit:i>=limit);i+=direction)append(route[i])
      } else if(trace?.target) {
        append(p);append(trace.target)
      }
      if(path.length<2)path.length=0
    }
    response.selected={id:selected,activity:actor?activity(actor):inactive(record),position,path,active:!!actor}
  }
  return response
}
