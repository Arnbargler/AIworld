// One detached, bounded perception snapshot per new conversation. No route
// requests, full-population scans, additional ticks or client-supplied facts.
import { dayClock,dayLight } from './client/day-cycle.js'
import { siteAt,curtainSightBlocked } from './client/buildings.js'
import { leisureDestinationProviders } from './navigation.js'
import { socialRange } from './social-routes.js'
import { personalityProfile } from './npc-personality.js'
import { npcActivities } from './npc-activities.js'

export const chatAwarenessRadius=12,chatRadius=2.2
export const angleDifference=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
const facing=(a,b)=>Math.atan2(a.p.x-b.p.x,a.p.z-b.p.z)
const eyeHeight=p=>p.seated?(p.seated.height??.5)+1:1.65
export const canLook=(a,b)=>!a.p.seated||Math.abs(angleDifference(facing(a,b),a.p.seated.yaw))<=Math.PI*.55
export function facePartner(a,b,dt) {
  const delta=angleDifference(facing(a,b),a.p.yaw)
  a.p.yaw+=Math.max(-5*dt,Math.min(5*dt,delta))
  a.p.pitch=Math.atan2(b.p.y+eyeHeight(b.p)-a.p.y-eyeHeight(a.p),Math.hypot(b.p.x-a.p.x,b.p.z-a.p.z))
  return Math.abs(delta)<=.10
}
export const conversationAble=(a,seconds)=>a?.record?.species==='human'&&a.p?.grounded&&!a.p.lying&&!a.p.vehicleId&&
  !a.p.seated?.exercise&&!a.p.workPose&&!a.work&&(!a.command||(a.command.phase==='waiting'&&seconds<a.command.until))&&!a.override&&!a.elevatorTrip&&
  !a.point&&!a.socialOuting&&a.activityId!=='sleepAtHome'&&!/^sleeping/i.test(a.state??'')
export function chatSight(island,from,to,range) {
  if(!from||!to||Math.abs(from.y-to.y)>.6||Math.hypot(from.x-to.x,from.y-to.y,from.z-to.z)>range)return false
  const sites=new Set([siteAt(island.world,from.x,from.z),siteAt(island.world,to.x,to.z)])
  return ![...sites].some(site=>site&&curtainSightBlocked(site,eye(from),eye(to),island.openDoors))
}
const maxNamedResidents=5,venuesPerKind=2
export const chatClockText=minute=>[Math.floor(minute%1440/60),Math.floor(minute%60)].map(n=>String(n).padStart(2,'0')).join(':')
const horizontal=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const eye=(p,height=1.65)=>[p.x,p.y+(p.seated?(p.seated.height??.5)+1:height),p.z]

export function chatTime(seconds) {
  const {day,minute,night}=dayClock(seconds)
  const light=dayLight(seconds)
  const dawn=night?light.progress>.5:light.progress<.5
  const period=minute<300?'late night':minute<360?'before dawn':minute<720?'morning':minute<780?'midday':minute<1080?'afternoon':minute<1200?'evening':'night'
  // Match the renderer, not the ambiguous civil-minute number, including
  // the short transition either side of sunrise and sunset.
  const lighting=night?(light.daylight<.15?'Dark night; no sunshine':
    dawn?'Predawn twilight; sun below horizon':'Dusk twilight; sun below horizon'):
    light.daylight<.65?(dawn?'Dawn; dim rising sunlight':'Dusk; fading sunlight'):'Daylight'
  return {day,clock:chatClockText(minute),period,lighting}
}
function visible(island,from,to,height) {
  if(!from||!to||Math.abs(from.y-to.y)>.6||horizontal(from,to)>chatAwarenessRadius)return false
  const sites=new Set([siteAt(island.world,from.x,from.z),siteAt(island.world,to.x,to.z)])
  return ![...sites].some(site=>site&&curtainSightBlocked(site,eye(from),eye(to,height),island.openDoors))
}
function nearbyPeople(island,a,b) {
  const pair=[a,b],inSight=(p,height)=>pair.some(actor=>visible(island,actor.p,p,height))
  const distance=p=>Math.min(...pair.map(actor=>horizontal(actor.p,p)))
  const candidates=new Set(pair.flatMap(actor=>island.nearbyResidents.query(actor,chatAwarenessRadius,.6)))
  const memory=island.conversations?.memory
  const residents=[...candidates].filter(actor=>actor!==a&&actor!==b&&inSight(actor.p))
    .sort((x,y)=>distance(x.p)-distance(y.p))
  const others=[...island.members.values()].filter(m=>!pair.includes(m)&&m.p&&m.p.grounded!==false&&!m.p.vehicleId&&inSight(m.p)).length
  const pets=[...(island.petActors?.values()??[])].filter(actor=>inSight(actor.p,.35))
    .sort((x,y)=>distance(x.p)-distance(y.p))
  return {radiusM:chatAwarenessRadius,otherResidents:residents.length,unnamedPeople:others,
    totalPeopleIncludingSpeakers:residents.length+others+2,
    nearestResidents:residents.slice(0,maxNamedResidents).map(actor=>({...(memory?.knows(a.socialId??a.id,actor.id)&&memory.knows(b.socialId??b.id,actor.id)?{name:actor.record.name}:{person:'Unfamiliar resident'}),
      activity:actor.conversation?'Chatting':actor.state,distanceM:Math.round(distance(actor.p))})),
    petCount:pets.length,pets:pets.slice(0,3).map(actor=>({name:actor.record.name,species:actor.record.species,activity:actor.state}))}
}

function nearbyVenues(world,origin) {
  const groups=new Map()
  // Use the same public leisure catalogue as actual outings, with retail
  // landmarks for conversation only. No invented venues or open hours.
  for(const {key,kind} of [...leisureDestinationProviders,{key:'convenienceStore',kind:'shop'},
    {key:'furnitureStores',kind:'shop'}]) {
    const group=groups.get(kind)??[]
    for(const site of world[key]??[]) {
      const distance=horizontal(origin,site)
      if(distance<=socialRange)group.push({name:site.address??site.type,distance})
    }
    groups.set(kind,group)
  }
  return Object.fromEntries([...groups].map(([kind,group])=>[kind,group.sort((a,b)=>a.distance-b.distance)
    .slice(0,venuesPerKind).map(({name,distance})=>({name,approxDistanceM:Math.round(distance)}))]))
}

export function chatContext(island,a,b,seconds) {
  const origin={x:(a.p.x+b.p.x)/2,z:(a.p.z+b.p.z)/2}
  const site=siteAt(island.world,origin.x,origin.z)
  // A site lookup covers a lot and its surroundings, not necessarily an
  // interior room. Say "at or near" rather than claiming they're indoors.
  return {time:chatTime(seconds),location:site?.address?'At or near '+site.address:'Around town',
    nearby:nearbyPeople(island,a,b),nearbyVenues:nearbyVenues(island.world,origin)}
}

export function conversationProfile(island,actor,speaker) {
    const job=island.world.population?.jobs?.find(j=>j.id===actor.record.job?.id)
    return {speaker,name:actor.record.firstName??actor.record.name.split(' ')[0],occupation:job?.role??actor.record.job?.role??actor.record.jobTitle??'Unemployed',
      workplace:job?.address??actor.record.job?.address??null,activity:actor.state,
      posture:actor.p.seated?'Seated':'Standing',
      ...(Number.isFinite(actor.scheduleNext?.minute)?{nextScheduled:{activity:actor.scheduleNext.label,time:chatClockText(actor.scheduleNext.minute)}}:{}),
      interests:Object.entries(actor.record.preferences??{}).filter(([key,value])=>value>=65&&
        ['visitPub','visitRestaurant','visitPark','visitChurch','visitGym','goForWalk'].includes(key))
        .sort((a,b)=>b[1]-a[1]).slice(0,2).map(([key])=>npcActivities[key].label),
      traits:personalityProfile(actor.record),needs:Object.fromEntries(Object.entries(actor.needs??{}).map(([k,v])=>[k,Math.round(v)]))}
  }
