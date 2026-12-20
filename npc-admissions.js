// Hospital admissions are an opportunity provider, NOT employment. All
// capacity is derived from installed ward beds. The controller operates
// the same validated movement and furniture actions as any other routine.
import { siteInteractions } from './client/buildings.js'
import { buildingEntry,homeExit,outdoorRoute } from './navigation.js'
import { npcRandom } from './npc-personality.js'
import { overrideReady,requestRoutineOverride } from './npc-overrides.js'

export const admissionInterval=30 // civil minutes
export function hospitalStayMinutes(draw) {
  const [min,max,fraction]=draw<.35?[360,720,draw/.35]:
    draw<.65?[720,1440,(draw-.35)/.30]:
    draw<.90?[1440,4320,(draw-.65)/.25]:[4320,10080,(draw-.90)/.10]
  return Math.min(max,Math.floor(min+(max-min+1)*fraction))
}
export function wardBeds(site) {
  return siteInteractions(site).filter(o=>o.model==='bed').flatMap(o=>o.slots
    .filter(s=>s.pose==='lying'&&s.exit&&s.actions.includes('lieDown')&&s.actions.includes('getUp'))
    .map(s=>({target:o.id,slot:s.id,point:{x:s.exit[0],y:s.exit[1],z:s.exit[2]}})))
}

export function hospitalAdmissions(world,residents) {
  const hospitals=(world.hospitals??[]).map(site=>({site,beds:wardBeds(site),entries:new Map(),next:-Infinity}))
  const byId=new Map(residents.map(r=>[r.record.id,r]))
  const order=(seed,id,key)=>npcRandom(seed,id,key)
  let next=-Infinity
  return {
    capacity:hospitals.reduce((sum,h)=>sum+h.beds.length,0),
    advance(island,minute) {
      if(!hospitals.length||minute<next) return
      // Missed intervals do not accumulate into a mass admission burst.
      const hospital=hospitals.filter(h=>h.next<=minute).sort((a,b)=>a.next-b.next)[0]
      if(!hospital) {next=Math.min(...hospitals.map(h=>h.next));return}
      // Stagger route searches across facilities, at most one per world
      // minute even when many hospitals become eligible simultaneously.
      hospital.next=minute+admissionInterval
      next=Math.max(minute+1,Math.min(...hospitals.map(h=>h.next)))
      const day=Math.floor(minute/1440)
      const candidates=[...island.npcActors.values()].filter(actor=>overrideReady(actor)&&
        // Continuous-coverage shifts cannot lose a team member for days until
        // a general substitute/leave staffing system exists.
        !actor.record.job?.shift&&(actor.overrideHistory?.get('hospital')?.availableAfter??0)<=minute)
        .map(actor=>({actor,resident:byId.get(actor.id)})).filter(c=>c.resident)
      const {site,beds,entries}=hospital
      if(!beds.length) return
      const target=Math.max(1,Math.round(beds.length*(.4+.4*order(world.seed,site.id,'hospital-target:'+day))))
      const free=beds.filter(b=>!island.seatOccupied(b.target,b.slot))
      if(beds.length-free.length>=target) return
      // Prefer local residents, favour those who have never been admitted,
      // but randomize deterministically within each group. Bound expensive
      // route attempts; route failure never fabricates a teleport.
      const eligible=candidates.filter(({actor,resident})=>!actor.override&&
        ((site.village!=null&&resident.site.village===site.village)||Math.hypot(resident.site.x-site.x,resident.site.z-site.z)<160))
        .map(c=>({...c,local:site.village!=null&&c.resident.site.village===site.village,
          count:c.actor.overrideHistory?.get('hospital')?.count??0,
          draw:order(world.seed,c.actor.id,'hospital-candidate:'+site.id+':'+Math.floor(minute/admissionInterval))}))
        .sort((a,b)=>Number(b.local)-Number(a.local)||a.count-b.count||a.draw-b.draw)
      // Resolve at most one new bed entry and four potential commutes per
      // hospital each interval. Failed bed geometry is cached as null.
      const bed=free.find(b=>entries.get(b.target+'/'+b.slot)!==null)
      if(!bed||!eligible.length) return
      const key=bed.target+'/'+bed.slot
      if(!entries.has(key)) entries.set(key,buildingEntry(site,bed.point)??null)
      const entry=entries.get(key)
      if(!entry) return
      for(const {actor,resident,count,local} of eligible.slice(0,4)) {
        const exit=homeExit(resident)
        const outside=exit&&outdoorRoute(world,exit.at(-1),entry[0],local)
        if(!outside) continue
        const durationMinutes=hospitalStayMinutes(order(world.seed,actor.id,'hospital-duration:'+count))
        const cooldownMinutes=1440*(2+Math.floor(order(world.seed,actor.id,'hospital-cooldown:'+count)*3))
        if(requestRoutineOverride(island,actor,{kind:'hospital',status:'Patient',destination:site.address??'Hospital',
          activity:'hospitalStay',bindings:{trip:[...exit,...outside.slice(1),...entry.slice(1)],bed,durationMinutes},
          reservations:[bed],cooldownMinutes})) break
      }
    }
  }
}
