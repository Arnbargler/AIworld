import { npcRandom,traitValue } from './npc-personality.js'
import { siteAt,curtainSightBlocked } from './client/buildings.js'

// Called at the existing staggered encounter event, not the physics rate.
export function noticeNearby(island,actor,seconds) {
  const p=actor.p,curiosity=traitValue(actor.record,'curiosity')
  if(!curiosity||!island.nearbyResidents)return
  const site=siteAt(island.world,p.x,p.z)
  const candidates=island.nearbyResidents.query(actor,5).filter(a=>siteAt(island.world,a.p.x,a.p.z)===site)
    .map(a=>({id:a.id,p:a.p,eye:1.5}))
  if(!site)for(const v of island.fleet?.vehicles??[])if(!v.grounded&&Math.hypot(v.x-p.x,v.z-p.z)<36&&v.y-p.y<70)candidates.unshift({id:'gyro:'+v.id,p:v,eye:0})
  const target=candidates.find(a=>!site||!curtainSightBlocked(site,[p.x,p.y+1.6,p.z],[a.p.x,a.p.y+a.eye,a.p.z],island.openDoors))
  const id=target?.id
  if(id===actor.noticeId)return
  actor.noticeId=id
  if(!target)return
  const count=actor.noticeCount??0;actor.noticeCount=count+1
  if(npcRandom(actor.seed,actor.id,'notice:'+count)>=.65*curiosity/100)return
  p.look=[target.p.x,target.p.y+target.eye,target.p.z]
  actor.noticeUntil=seconds+2.4
}
