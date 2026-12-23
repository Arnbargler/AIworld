import { noticeNearby } from './npc-head-tracking.js'
import { npcRandom,traitValue,traitRange } from './npc-personality.js'
import { siteAt,curtainSightBlocked } from './client/buildings.js'

export const gestures=Object.freeze({
  watch:{chance:.15,seconds:2,label:'Checking wristwatch'},
  phone:{chance:.10,seconds:6,label:'Looking at phone'},
  stretch:{chance:.05,seconds:4,label:'Stretching',standing:true},
  wave:{chance:.20,seconds:3,label:'Waving'}
})
export const waveCooldownMinutes=720
const radius=5
// Build the local actor grid only when somebody actually tries to wave, and
// at most once per elapsed world second. Check current positions before use.
const grids=new WeakMap()
function nearby(island,actor,seconds) {
  const epoch=Math.floor(seconds)
  let grid=grids.get(island)
  const key=(x,z)=>Math.floor(x/radius)+','+Math.floor(z/radius)
  if(grid?.epoch!==epoch) {
    grid={epoch,cells:new Map()}
    for(const other of island.actors()) {
      if(!other.p||other.record&&other.record.species!=='human')continue
      const k=key(other.p.x,other.p.z)
      if(!grid.cells.has(k))grid.cells.set(k,[])
      grid.cells.get(k).push(other)
    }
    grids.set(island,grid)
  }
  const p=actor.p,site=siteAt(island.world,p.x,p.z)
  let chosen,best=radius
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const other of grid.cells.get(key(p.x+i*radius,p.z+j*radius))??[]) {
    const q=other.p
    if(other===actor||q.lying||q.vehicleId||Math.abs(q.y-p.y)>.5)continue
    const d=Math.hypot(q.x-p.x,q.z-p.z)
    if(d>=best||siteAt(island.world,q.x,q.z)!==site)continue
    if(site&&curtainSightBlocked(site,[p.x,p.y+1.6,p.z],[q.x,q.y+1.6,q.z],island.openDoors))continue
    chosen=other;best=d
  }
  return chosen
}
// This is a cosmetic overlay, never a new routine or seat reservation.
// Independence of the hourly draws is preserved even when two succeed.
export function advanceIdleGestures(island,actor,minute,seconds,stationary) {
  const p=actor.p
  if(p.pickup&&seconds>=actor.pickupUntil)delete p.pickup
  if(p.look&&(seconds>=actor.noticeUntil||actor.command||actor.conversation||p.lying||p.vehicleId||p.workPose))delete p.look
  if(actor.command||actor.conversation||actor.socialOuting) {delete p.gesture;return}
  const idle=stationary&&p.grounded&&!p.vehicleId&&!p.lying&&!p.seated?.exercise&&!p.workPose&&!actor.work&&
    (!actor.activity||p.seated||['Relaxing at home','Outside','Relaxing in park'].includes(actor.state))
  if(p.gesture&&seconds>=actor.gestureUntil)delete p.gesture
  const canWave=p.grounded&&!p.vehicleId&&!p.lying&&!p.seated?.exercise&&!p.workPose&&!actor.work
  if(p.gesture&&(!canWave||(!idle&&p.gesture!=='wave')))delete p.gesture
  if(!idle&&actor.gestureQueue?.length)actor.gestureQueue.length=0
  // Encounter checks are staggered and bounded, including while walking.
  // A failed friendliness roll is not repeated until the encounter changes.
  if(canWave&&!p.gesture) {
    actor.nextWaveCheck??=seconds+2*npcRandom(actor.seed,actor.id,'wave-offset')
    if(seconds>=actor.nextWaveCheck) {
      actor.nextWaveCheck=seconds+2
      noticeNearby(island,actor,seconds)
      const other=traitValue(actor.record,'friendliness')>0?nearby(island,actor,seconds):undefined
      if(other?.id!==actor.waveNearbyId) {
        actor.waveNearbyId=other?.id
        if(other&&(other.waveReceivedUntil??0)<=minute&&
          npcRandom(actor.seed,actor.id,'wave-encounter:'+(actor.waveEncounterCount=(actor.waveEncounterCount??0)+1))<
            gestures.wave.chance*traitValue(actor.record,'friendliness')/100) {
          other.waveReceivedUntil=minute+waveCooldownMinutes
          if(stationary&&!p.seated)p.yaw=Math.atan2(p.x-other.p.x,p.z-other.p.z)
          p.gesture='wave';actor.gestureUntil=seconds+gestures.wave.seconds
        }
      }
    }
  } else if(!canWave)actor.waveNearbyId=undefined
  if(!idle||p.gesture)return
  const offset=actor.gestureOffset??=Math.floor(npcRandom(actor.seed,actor.id,'gesture-offset')*60)
  const hour=Math.floor((minute-offset)/60)
  if(actor.gestureHour!==hour) {
    actor.gestureHour=hour
    actor.gestureQueue=[]
    for(const [name,def] of Object.entries(gestures)) {
      if(name==='wave'||def.standing&&p.seated)continue
      const chance=def.chance*(name==='phone'?traitRange(actor.record,'techAffinity',.25,1.75):
        name==='watch'?traitRange(actor.record,'punctuality',.5,1.5):
        name==='stretch'?traitRange(actor.record,'restlessness',.5,1.5):1)
      if(npcRandom(actor.seed,actor.id,'idle:'+name+':'+hour)<chance)actor.gestureQueue.push(name)
    }
  }
  while(actor.gestureQueue?.length) {
    const name=actor.gestureQueue.shift()
    if(name==='stretch'&&p.seated)continue
    p.gesture=name;actor.gestureUntil=seconds+gestures[name].seconds
    break
  }
}
