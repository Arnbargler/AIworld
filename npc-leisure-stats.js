// Passive F3 observations. No actor state, timers or decisions are changed.
import { siteAt,localPoint,walkingHeight } from './client/buildings.js'
import { jobless } from './npc-leisure.js'

const visits=['visitPark','visitGym','visitChurch','visitRestaurant','visitPub']
export function leisureDiagnostics() {
  let positions=new Map()
  return {
    reset(){positions.clear()},
    sample(island,now) {
      const stats={walking:0,scenery:0,visits:0,atVenue:0,joblessLeisure:0,
        planning:0,noTrip:0,failedChoices:0,idleOutside:0,longestOutside:0,venues:{}}
      const next=new Map()
      for(const a of island.npcActors.values()) {
        const u=a.unhoused,p=a.p,id=a.activityId
        const planning=!!a.leisurePlanning||u?.phase==='planning'&&['wander','park','venue'].includes(u.kind)
        const walk=id==='goForWalk'&&!planning,visit=visits.includes(id)&&!planning
        const scenery=walk&&a.state==='Enjoying the scenery'
        if(planning)stats.planning++
        if(walk)scenery?stats.scenery++:stats.walking++
        if(visit) {
          stats.visits++
          stats.venues[id]=(stats.venues[id]??0)+1
          if(u?.phase==='resting'||a.actionState?.phase==='stay'||p.seated)stats.atVenue++
        }
        if(jobless(a)&&(walk||visit))stats.joblessLeisure++
        if(a.leisureOutcome==='noTrip')stats.noTrip++
        stats.failedChoices+=a.leisureNoTrips??0
        if(p.lying||p.seated||p.vehicleId||!p.grounded)continue
        const site=siteAt(island.world,p.x,p.z)
        if(site&&site.type!=='pocketPark') {
          const q=localPoint(site,p.x,p.z)
          if(walkingHeight(site,q.x,q.z,p.y-site.y)>.075)continue
          // Floor heights may be just 0.0625 m; distinguish the actual
          // authored room from nearby sidewalk/yard, not the site radius.
          if(walkingHeight(site,q.x,q.z,p.y-site.y)===.0625)continue
        }
        if(scenery||u?.phase==='idle'||u?.phase==='resting'&&u.kind==='wander'||
           !a.activity&&!a.command&&!a.override&&!a.socialOuting&&!u&&!planning&&a.state==='Outside')stats.idleOutside++
        const prev=positions.get(a.id)
        const since=prev&&Math.hypot(p.x-prev.x,p.y-prev.y,p.z-prev.z)<.05?prev.since:now
        next.set(a.id,{x:p.x,y:p.y,z:p.z,since})
        stats.longestOutside=Math.max(stats.longestOutside,Math.max(0,now-since))
      }
      positions=next
      return stats
    }
  }
}
