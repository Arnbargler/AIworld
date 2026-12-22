// Optional two-person excursion: pause at a real origin, use the existing
// route worker and interaction actions, and return before resuming routine.
// An LLM suggestion cannot grant access, pick arbitrary coordinates or move actors.
import { traitValue,npcRandom } from './npc-personality.js'
import { socialVenues,socialRange } from './social-routes.js'
import { scheduleClock,secondsAtMinute,recurringWindow } from './npc-schedule.js'
import { npcActions } from './npc-actions.js'
import { satisfyNeed,needDefinitions } from './npc-needs.js'
import { walkingSpeedFor } from './npc-mobility.js'
import { clearApproach } from './client/assets/buildings/interaction-runtime.js'
import { routeTo } from './npc-commands.js'
import { clearRouteTrace } from './npc-route-trace.js'

const maxGroups=3,planTimeout=12,minStay=25,routeBuffer=15
const pose=({x,y,z})=>({x,y,z})
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const at=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z)<1e-5&&Math.abs(p.y-q.y)<.2
const allowedActivity=a=>!a.activity||a.activityId==='goForWalk'||a.activityId==='stayHome'||
  (a.activity.activity.leisure&&['outbound','stay'].includes(a.actionState.phase))
const allowedUnhoused=a=>!a.unhoused||a.unhoused.phase==='resting'||
  (a.unhoused.phase==='walking'&&['park','wander'].includes(a.unhoused.kind))||a.unhoused.phase==='idle'
function free(a) {
  return a.record?.species==='human'&&a.p.grounded&&!a.p.lying&&!a.p.vehicleId&&!a.p.seated?.exercise&&
    !a.command&&!a.override&&!a.work&&!a.p.workPose&&!a.elevatorTrip&&!a.point&&!a.socialOuting&&
    !a.leisurePlanning&&allowedActivity(a)&&allowedUnhoused(a)&&(!a.p.seated||!!a.seat)
}
function deadline(a,seconds) {
  const schedule=a.record.schedule,minute=scheduleClock(seconds).absolute
  let end=seconds+210
  if(schedule) {
    if(schedule.work) {
      const window=recurringWindow(schedule.work,minute)
      if(window.active)return seconds
      end=Math.min(end,secondsAtMinute(window.next)-30)
    }
    const sleep=recurringWindow({depart:schedule.bed,end:schedule.wake<=schedule.bed?schedule.wake+1440:schedule.wake},minute)
    if(sleep.active&&!a.unhoused)return seconds
    if(!a.unhoused)end=Math.min(end,secondsAtMinute(sleep.next)-30)
  }
  if(Number.isFinite(a.activity?.bindings.deadline))end=Math.min(end,a.activity.bindings.deadline)
  return end
}
function originFor(island,a) {
  if(!a.seat)return pose(a.p)
  const exit=a.seat.approaches.find(p=>clearApproach(a.seat.site,p,island.openDoors))
  return exit&&{x:exit[0],y:exit[1],z:exit[2]}
}

// Traits influence suitable offers, not the dialogue eligibility rule.
// Only kinds with real nearby venues and sufficient free time are offered.
export function socialOffers(island,a,b,seconds) {
  if(![a,b].every(p=>free(p)&&deadline(p,seconds)-seconds>=minStay+2*routeBuffer))return []
  const both=(key,n)=>[a,b].every(p=>(p.needs?.[key]??0)>=n)
  const traits=(key,n)=>[a,b].every(p=>traitValue(p.record,key)>=n)
  const preferences=(key,n)=>[a,b].every(p=>(p.record.preferences?.[key]??50)>=n)
  const kinds=[]
  if(both('hunger',55))kinds.push('restaurant')
  if(both('comfort',55))kinds.push('church','park')
  if(traits('sociability',65)&&!both('hunger',55))kinds.push('pub')
  if(traits('athleticism',65)&&[a,b].every(p=>(p.needs?.comfort??0)<70&&(p.needs?.hunger??0)<70))kinds.push('gym')
  if(preferences('visitPark',65)&&!kinds.includes('park'))kinds.push('park')
  return kinds.filter(kind=>socialVenues(island.world,kind,a.p).length)
}
const labelFor={restaurant:'Eating together',church:'Attending church together',park:'Relaxing together',pub:'Visiting the pub together',gym:'Working out together'}

export class SocialOutings {
  groups=new Set()
  started=0
  completed=0
  cancelled=0
  start(island,actors,kind,seconds) {
    if(this.groups.size>=maxGroups||!socialOffers(island,...actors,seconds).includes(kind))return false
    const ends=actors.map(a=>deadline(a,seconds)),until=Math.min(...ends)
    const draw=npcRandom(actors[0].seed,actors[0].id,'social-stay:'+this.started)
    const stay=minStay+Math.floor(draw*21)
    const speed=Math.min(...actors.map(walkingSpeedFor))
    const maxDistance=Math.min(socialRange,(until-seconds-stay-2*routeBuffer)*speed/2)
    if(maxDistance<5)return false
    const origins=actors.map(a=>originFor(island,a))
    if(origins.some(p=>!p))return false
    const occupied=[...island.actors()].filter(a=>a.seat).map(a=>a.seat.id+'/'+a.seat.slot)
    const job=island.pathfinding?.request('socialTrip',{kind,actors:actors.map((a,i)=>({residentId:a.id,start:origins[i]})),
      openDoors:[...island.openDoors],occupied,maxDistance})
    if(!job)return false
    const group={actors,kind,job,at:seconds,stay,speed,until,phase:'planning',parts:[]}
    group.parts=actors.map((a,i)=>({group,actor:a,origin:origins[i],originSeat:a.seat&&{target:a.seat.id,slot:a.seat.slot},
      original:{state:a.state,next:a.next,index:a.index,direction:a.direction,yaw:a.p.yaw,pitch:a.p.pitch},
      phase:'planning',memory:{}}))
    for(const part of group.parts)part.actor.socialOuting=part
    this.groups.add(group);this.started++
    return true
  }
  finish(island,part,restore=true) {
    const {actor:a,group:g,original:o}=part
    if(part.recovery?.job)island.pathfinding?.cancel(part.recovery.job)
    if(a.socialOuting!==part)return
    delete a.socialOuting
    part.phase='done'
    if(restore) {
      // The old seat was not reserved while away. Only reoccupy it if
      // still free; the original activity can also continue standing.
      if(part.stood&&part.originSeat&&!a.p.seated)
        island.performAction(a.id,'sit',part.originSeat.target,part.originSeat.slot)
      Object.assign(a,{state:o.state,next:o.next,index:o.index,direction:o.direction})
      a.p.yaw=o.yaw;a.p.pitch=o.pitch
    }
    a.chatAfter=Math.max(a.chatAfter??0,island.worldTime()+60)
    clearRouteTrace(a)
    if(g.parts.every(p=>p.phase==='done')) {
      this.groups.delete(g)
      if(g.success)this.completed++;else this.cancelled++
    }
  }
  returnGroup(island,g,success=false) {
    if(g.phase==='returning')return
    if(g.job?.state==='pending')island.pathfinding?.cancel(g.job)
    g.phase='returning';g.success=success
    for(const part of g.parts)if(part.phase!=='done') {
      // Pending plans leave both original poses intact.
      if(!part.leg){this.finish(island,part);continue}
      part.phase='returning';part.memory={};part.blockedAt=null
    }
  }
  interrupt(island,actor) {
    const part=actor.socialOuting
    if(!part)return
    const group=part.group
    group.success=false
    this.finish(island,part,false)
    this.returnGroup(island,group)
  }
  advance(island,seconds) {
    for(const g of this.groups) {
      if(g.phase==='planning') {
        if(seconds-g.at>planTimeout||g.job.state==='failed'||g.job.state==='cancelled'||g.job.state==='noRoute') {
          this.returnGroup(island,g);continue
        }
        if(g.job.state!=='ready')continue
        const plan=g.job.result
        if(!plan?.legs||seconds+g.stay+2*routeBuffer+2*Math.max(...plan.legs.map(leg=>leg.length))/g.speed>g.until||
          g.parts.some(p=>!originFor(island,p.actor)||!at(originFor(island,p.actor),p.origin)||
            !at(plan.legs[g.parts.indexOf(p)].route[0],p.origin))) {
          this.returnGroup(island,g);continue
        }
        // No seat monopolization during travel. If either departure
        // cannot stand, restore any partner who already stood and cancel.
        let valid=true
        for(const p of g.parts)if(p.actor.seat) {
          if(!island.standUp(p.actor)){valid=false;break}
          p.stood=true
        }
        if(!valid){this.returnGroup(island,g);continue}
        g.phase='outbound';g.address=plan.address
        g.returnAt=g.until-routeBuffer-Math.max(...plan.legs.map(l=>l.length))/g.speed
        g.parts.forEach((p,i)=>{p.leg=plan.legs[i];p.phase='outbound'})
      }
      if(g.phase==='outbound') {
        if(seconds>=g.returnAt-g.stay){this.returnGroup(island,g);continue}
        if(g.parts.every(p=>p.phase==='arrived')) {
          g.phase='visiting';g.visitUntil=seconds+g.stay
        }
      }
      if(g.phase==='visiting'&&seconds>=g.visitUntil) {
        for(const p of g.parts) {
          if(g.kind==='restaurant')satisfyNeed(p.actor,'hunger',needDefinitions.hunger.mealRelief)
          if(['park','church','pub'].includes(g.kind))satisfyNeed(p.actor,'comfort',g.kind==='pub'?20:45)
        }
        this.returnGroup(island,g,true)
      }
    }
  }
  advanceActor(island,a) {
    const p=a.socialOuting
    if(!p)return false
    const g=p.group,now=island.worldTime(),partner=g.actors.find(b=>b!==a).record.name
    if(p.phase==='planning'){a.state='Planning outing with '+partner;return true}
    if(p.phase==='arrived') {
      a.state=g.phase==='visiting'?labelFor[g.kind]+' · '+partner:'Waiting for '+partner
      a.next=null;return true
    }
    if(p.phase==='outbound') {
      const result=npcActions.walkRoute.run({island,actor:a,step:{route:'trip',direction:1,label:'Going to '+g.kind+' with '+partner,speedScale:g.speed/walkingSpeedFor(a),allowClosed:true},
        bindings:{trip:p.leg.route},memory:p.memory})
      if(['Route blocked','Waiting for door'].includes(a.state))p.blockedAt??=now
      else p.blockedAt=null
      if(result==='failed'||result==='closed'||p.blockedAt!=null&&now-p.blockedAt>3) this.returnGroup(island,g)
      else if(result==='done') {
        const seat=p.leg.seat,verb=g.kind==='gym'?'exercise':'sit'
        if(!island.performAction(a.id,verb,seat.target,seat.slot)&&g.kind!=='park') this.returnGroup(island,g)
        else {p.phase='arrived';a.next=null;clearRouteTrace(a)}
      }
      return true
    }
    if(p.phase==='returning') {
      if(a.p.seated&&!island.standUp(a)){a.state='Waiting to stand';return true}
      if(at(a.p,p.origin)){this.finish(island,p);return true}
      const route=p.leg.route
      // Reverse the normal validated outbound path when at its exact
      // endpoint. A partial/blocked trip instead asks for a route back
      // from the real position with the existing bounded retry backoff.
      if(!p.recovery&&(p.memory.index!==undefined||at(a.p,route.at(-1)))) {
        const result=npcActions.walkRoute.run({island,actor:a,step:{route:'trip',direction:-1,label:'Returning after outing'},
          bindings:{trip:route},memory:p.memory})
        if(result==='done'){this.finish(island,p);return true}
        if(['Route blocked','Waiting for door'].includes(a.state))p.blockedAt??=now
        else p.blockedAt=null
        if(result==='running'&&!(p.blockedAt!=null&&now-p.blockedAt>3))return true
      }
      p.recovery??={retryAt:0,memory:{}}
      if(routeTo(island,a,p.recovery,p.origin,now,'Returning after outing',1,false))this.finish(island,p)
      return true
    }
    return false
  }
}
