// Shared shift interruption. No worker-specific scripts, teleportation,
// extra timers, or per-tick pathfinding. The parent work action retains
// its station reservation and resumes at the same approach.
import { lunchWindow,secondsAtMinute } from './npc-schedule.js'
import { satisfyNeed } from './npc-needs.js'
import { npcRandom,activityWeight } from './npc-personality.js'
import { walkingSpeedFor } from './npc-mobility.js'

export function lunchDue(actor,memory,until,minute) {
  if(memory.lunchDone) return false
  if(memory.lunchWindow===undefined) memory.lunchWindow=lunchWindow(actor.record?.schedule,until)??null
  const window=memory.lunchWindow
  if(!window||minute<window.depart) return false
  if(minute>window.end&&!memory.lunchRequested) {memory.lunchDone=true;return false}
  memory.lunchRequested=true
  return true
}

function chooseMeal(actor,options,until) {
  // One preference weight per activity; a separate uniform draw chooses
  // among the up-to-three nearby venues supplied by the route planner.
  const groups=[...Map.groupBy(options,o=>o.kind).values()]
  const weights=groups.map(g=>activityWeight(actor.record,g[0].preference,undefined,50))
  const total=weights.reduce((a,b)=>a+b,0)
  if(total<=0) return
  let draw=npcRandom(actor.seed,actor.id,'lunch:'+until)*total
  const group=groups[weights.findIndex(weight=>(draw-=weight)<0)]??groups.at(-1)
  return group[Math.floor(npcRandom(actor.seed,actor.id,'lunch-venue:'+until)*group.length)]
}

export function beginLunch(context,until,minute) {
  const {island,actor,bindings,memory}=context,window=memory.lunchWindow
  const now=island.worldTime()
  if(memory.lunchRetryAt>now) return false
  // Budget both walking legs, seat search, and a little slack. If the
  // employee arrived late or coverage is unavailable, eat at the station.
  const remaining=secondsAtMinute(until)-now
  if(remaining<20) {memory.lunchDone=true;return false}
  const walkSeconds=o=>o.length/walkingSpeedFor(actor)+12
  const viable=(bindings.meals??[]).filter(o=>remaining>=2*walkSeconds(o)+window.seconds+15)
  const choice=minute<=window.end?chooseMeal(actor,viable,until):null
  let destination=choice
  // An indoor trip within one's own workplace does not leave coverage.
  // Explicit team shifts may only send one coworker away at once.
  if(choice&&!choice.onsite) {
    const permission=island.lunchCoverage(actor,now+2*walkSeconds(choice)+window.seconds+15)
    if(permission==='wait'&&minute<window.end) {
      memory.lunchRetryAt=now+1
      return false
    }
    if(permission!=='allowed') destination=null
  }
  const deadline=secondsAtMinute(until)-(destination?walkSeconds(destination)+15:0)
  memory.break={phase:destination?'leave':'eat',destination,deadline,seconds:window.seconds,action:{}}
  memory.phase='break'
  actor.lunch={destination:destination?.address??'Workplace',offsite:!!destination&&!destination.onsite,phase:destination?'outbound':'eating'}
  if(actor.lunch.offsite) actor.work.away=true
  return true
}

export function runLunch(context,actions) {
  const {island,actor,memory}=context,b=memory.break,d=b.destination,p=actor.p
  const status=label=>{actor.state=label;actor.work.state=label}
  const phase=(next,lunchPhase)=>{
    b.phase=next;b.action={}
    if(lunchPhase) actor.lunch.phase=lunchPhase
    actor.next=null
  }
  const invoke=(name,step={},bindings={})=>actions[name].run({...context,step,bindings,memory:b.action})
  const now=island.worldTime()
  if(b.phase==='leave') {
    status('Leaving workstation for lunch')
    if(p.seated||p.lying) {
      const result=invoke(p.lying?'getUp':'standUp')
      if(result!=='done') return result
    }
    phase('alignOut')
    return 'running'
  }
  if(b.phase==='alignOut'||b.phase==='alignBack') {
    const outbound=b.phase==='alignOut',point=outbound?d.route[0]:d.route.at(-1)
    const label=outbound?'Walking to lunch':'Returning to work'
    status(label)
    const result=invoke('walkTo',{point:'point',label},{point})
    if(result==='done') phase(outbound?'outbound':'return')
    return result==='failed'?'failed':'running'
  }
  if(b.phase==='outbound'||b.phase==='return') {
    const outbound=b.phase==='outbound',label=outbound?'Walking to lunch · '+d.address:'Returning to work'
    status(label)
    const result=invoke('walkRoute',{route:'trip',direction:outbound?1:-1,allowClosed:outbound,label},{trip:d.route})
    if(result==='closed') {b.destination=null;actor.lunch.destination='Workplace';actor.lunch.offsite=false;delete actor.work.away;phase('eat','eating');return 'running'}
    if(result!=='done') return result
    if(outbound) {
      b.seatUntil=Math.min(now+10,b.deadline)
      phase(d.seat?'seat':'eat','eating')
    } else return 'done'
    return 'running'
  }
  if(b.phase==='seat') {
    status('Finding lunch seat · '+d.address)
    // A seat may have been occupied during the commute. Reuse the existing
    // nearby-seat detour, but only allow seats registered by this venue.
    if(now>=b.deadline||now>=b.seatUntil&&!b.action.detour) {phase('eat');return 'running'}
    const result=invoke('sit',{seat:'seat',seats:'seats',range:d.kind==='park'?undefined:20},{seat:d.seat,seats:d.seats})
    if(result==='done'||result==='failed') phase('eat')
    return 'running'
  }
  if(b.phase==='eat') {
    const label=d?'Eating lunch · '+d.address:'Eating lunch at workplace'
    status(label)
    const result=invoke('eat',{seconds:b.seconds,deadline:'deadline'},{deadline:b.deadline})
    if(result!=='done') return result
    if(d?.kind==='park') satisfyNeed(actor,'comfort',(p.seated?45:25)*Math.min(1,Math.max(0,Math.min(b.seconds,b.deadline-b.action.start))/30))
    actor.lunches=(actor.lunches??0)+1
    if(!d) return 'done'
    phase('stand','returning')
    return 'running'
  }
  if(b.phase==='stand') {
    status('Returning to work')
    if(p.seated) {
      const result=invoke('standUp')
      if(result!=='done') return result
    }
    phase('alignBack')
    return 'running'
  }
  return 'failed'
}
