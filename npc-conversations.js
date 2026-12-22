import { personalityProfile,traitValue,npcRandom } from './npc-personality.js'
import { siteAt,curtainSightBlocked } from './client/buildings.js'
import { scheduleClock } from './npc-schedule.js'

export const chatRadius=2.2,chatObserverRadius=24,chatFriendliness=150
const minimumRange=.35,maxPairs=3,scanInterval=.5,startInterval=5
const angleDifference=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
const facing=(a,b)=>Math.atan2(a.p.x-b.p.x,a.p.z-b.p.z)
const eyeHeight=p=>p.seated?p.seated.height+1:1.65
const eye=p=>[p.x,p.y+eyeHeight(p),p.z]
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const observed=(island,a)=>[...island.members.values()].some(m=>m.p&&distance(m.p,a.p)<=chatObserverRadius)
const waiting=a=>a.command?.phase==='waiting'
const able=(a,seconds)=>a?.record?.species==='human'&&a.p?.grounded&&!a.p.lying&&!a.p.vehicleId&&
  !a.p.seated?.exercise&&!a.p.workPose&&!a.work&&(!a.command||(waiting(a)&&seconds<a.command.until))&&!a.override&&!a.elevatorTrip&&
  !a.point&&a.activityId!=='sleepAtHome'&&!/^sleeping/i.test(a.state??'')
const canLook=(a,b)=>!a.p.seated||Math.abs(angleDifference(facing(a,b),a.p.seated.yaw))<=Math.PI*.55
export function conversationEligible(island,a,b,seconds,existing=false) {
  if(!able(a,seconds)||!able(b,seconds)||a===b||(!existing&&(a.conversation||b.conversation||
    seconds<(a.chatAfter??0)||seconds<(b.chatAfter??0)))||
    traitValue(a.record,'friendliness')+traitValue(b.record,'friendliness')<chatFriendliness||
    Math.abs(a.p.y-b.p.y)>.6||distance(a.p,b.p)>chatRadius||distance(a.p,b.p)<minimumRange||
    !canLook(a,b)||!canLook(b,a)||!observed(island,a)||!observed(island,b))return false
  const site=siteAt(island.world,a.p.x,a.p.z),other=siteAt(island.world,b.p.x,b.p.z)
  return site===other&&(!site||!curtainSightBlocked(site,eye(a.p),eye(b.p),island.openDoors))
}

export function dialoguePrompt(island,a,b,seconds) {
  const profile=(actor,speaker)=>{
    const job=island.world.population?.jobs?.find(j=>j.id===actor.record.job?.id)
    return {speaker,name:actor.record.name,occupation:job?.role??actor.record.job?.role??actor.record.jobTitle??'Unemployed',
      workplace:job?.address??actor.record.job?.address??null,activity:actor.state,
      traits:personalityProfile(actor.record),needs:Object.fromEntries(Object.entries(actor.needs??{}).map(([k,v])=>[k,Math.round(v)]))}
  }
  const {local}=scheduleClock(seconds)
  const place=siteAt(island.world,a.p.x,a.p.z)
  return [{role:'system',content:'Write a natural, casual short conversation between two residents of a modern town. Use their traits (0 low, 100 high) and needs (0 satisfied, 100 urgent), roles and activities for tone and subject. Do not enumerate their scores, invent major life events, claim to be an AI, give stage directions, markup, or mention the simulation. Return only valid JSON: {"lines":[{"speaker":"A","text":"..."},{"speaker":"B","text":"..."}]}. Generate 2 to 4 alternating lines, each at most 100 characters, both speakers must talk.'},
    {role:'user',content:JSON.stringify({timeMinutes:local,location:place?.address??'Around town',residents:[profile(a,'A'),profile(b,'B')]})}]
}

export function conversationActivity(actor) {
  return actor.conversation?'Chatting with '+actor.conversation.withName:undefined
}
export class NpcConversations {
  pairs=new Set()
  nextScan=0
  nextStart=0
  started=0
  finished=0
  interrupted=0
  constructor(inference){this.inference=inference}
  stats(){return {...this.inference.stats(),pairs:this.pairs.size,started:this.started,finished:this.finished,interrupted:this.interrupted}}
  end(pair,success=false) {
    if(!this.pairs.delete(pair))return
    if(pair.job.state==='pending')pair.job.cancel()
    for(const [i,a] of pair.actors.entries()) {
      if(a.conversation?.pair!==pair)continue
      delete a.conversation
      delete a.p.chat
      // Retain the original seat and route. Restore facing only when the
      // actor hasn't already started another higher-priority action.
      if((!a.command||waiting(a))&&!a.override&&!a.p.vehicleId&&!a.p.lying) {
        a.p.yaw=pair.original[i].yaw;a.p.pitch=pair.original[i].pitch
      }
      a.chatAfter=pair.last+60+60*npcRandom(a.seed,a.id,'chat:'+this.started)
    }
    if(success)this.finished++;else this.interrupted++
  }
  interrupt(actor){if(actor?.conversation)this.end(actor.conversation.pair)}
  stop(){for(const pair of this.pairs)this.end(pair)}
  advance(island,seconds,dt) {
    for(const pair of this.pairs) {
      pair.last=seconds
      const [a,b]=pair.actors
      if(!able(a,seconds)||!able(b,seconds)||['failed','cancelled'].includes(pair.job.state)||
        seconds-pair.at>53) {this.end(pair);continue}
      if(seconds>=(pair.nextCheck??0)) {
        pair.nextCheck=seconds+.5
        if(!conversationEligible(island,a,b,seconds,true)){this.end(pair);continue}
      }
      let aligned=true
      for(const [actor,other] of [[a,b],[b,a]]) {
        const delta=angleDifference(facing(actor,other),actor.p.yaw)
        actor.p.yaw+=Math.max(-5*dt,Math.min(5*dt,delta))
        actor.p.pitch=Math.atan2(other.p.y+eyeHeight(other.p)-actor.p.y-eyeHeight(actor.p),
          Math.hypot(other.p.x-actor.p.x,other.p.z-actor.p.z))
        if(Math.abs(delta)>.10)aligned=false
      }
      if(!pair.lines&&pair.job.state==='ready'&&aligned&&seconds-pair.at>=.6) {
        pair.lines=pair.job.result;pair.line=0;pair.until=seconds
      }
      if(pair.lines&&seconds>=pair.until) {
        if(pair.line===pair.lines.length){this.end(pair,true);continue}
        const line=pair.lines[pair.line++]
        // Only the active speaker has text. Both poses keep looking at
        // the partner; ordinary network deltas deliver changed lines.
        a.p.chat={with:b.id,text:line.speaker==='A'?line.text:''}
        b.p.chat={with:a.id,text:line.speaker==='B'?line.text:''}
        pair.until=seconds+Math.max(3.5,Math.min(7,1.3+line.text.length/16))
      }
    }
    if(seconds<this.nextScan||seconds<this.nextStart||this.pairs.size>=maxPairs||!this.inference.ready)return
    this.nextScan=seconds+scanInterval
    for(const a of island.npcActors.values()) {
      if(!able(a,seconds)||a.conversation||seconds<(a.chatAfter??0)||traitValue(a.record,'friendliness')<50||!observed(island,a))continue
      const other=island.nearbyResidents.query(a,chatRadius,.6).find(b=>conversationEligible(island,a,b,seconds))
      if(!other)continue
      const job=this.inference.request(dialoguePrompt(island,a,other,seconds))
      if(!job)return
      const pair={actors:[a,other],original:[a,other].map(actor=>({yaw:actor.p.yaw,pitch:actor.p.pitch})),
        at:seconds,last:seconds,job}
      this.pairs.add(pair);this.started++;this.nextStart=seconds+startInterval
      for(const [actor,b] of [[a,other],[other,a]]) {
        actor.conversation={pair,withName:b.record.name}
        actor.p.chat={with:b.id,text:''}
        delete actor.p.gesture
        if(actor.gestureQueue)actor.gestureQueue.length=0
      }
      break
    }
  }
}
