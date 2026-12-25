// Authoritative fixed-time signals. All-red is timed independently of
// occupancy; existing reservations are never removed by the phase clock.
import {signalKey} from './client/traffic-signal-layout.js'
export const defaultGreenSeconds=20
export const validGreenSeconds=n=>Number.isInteger(n)&&n>=5&&n<=60
const amberSeconds=3,clearSeconds=1
export const lockMembers=l=>!l?[]:l.extra?[l,l.extra,...(l.more??[])]:[l]
export function turnKind(incoming,outgoing){
  const [x,z]=incoming.d,[u,v]=outgoing.d
  if(x*u+z*v>.85)return 'straight'
  return x*v-z*u>0?'right':'left'
}
export class TrafficSignals{
  constructor(graph,layout=[],hz=20){
    this.hz=hz;this.enabled=true;this.greenSeconds=defaultGreenSeconds
    this.nodes=new Map();this.laneGroups=new Map();this.layout=layout
    this.phases='-'.repeat(layout.length);this.dirty=true
    this.seconds=0;this.occupiedGreens=0;this.crossings=0;this.rightOnRed=0;this.waitSeconds=0;this.concurrentGrants=0;this.ms=0;this.peakMs=0;this.samples=0;this.arbitrationMs=0;this.arbitrationPeakMs=0;this.arbitrationSamples=0
    const byPosition=new Map(layout.map((n,i)=>[signalKey(n.x,n.z)+','+Math.round(n.y*100),{...n,index:i}]))
    for(const n of graph?.junctionPoints??[]){
      const site=byPosition.get(signalKey(n.x,n.z)+','+Math.round(n.y*100))
      if(!site)continue
      const group=site.index%site.groups.length
      const started=-(site.index%5)*hz
      this.nodes.set(n.id,{...site,group,stage:'green',started,deadline:started+this.greenSeconds*hz})
    }
    for(const lane of graph?.lanes??[]){
      const n=this.nodes.get(lane.to)
      if(!n)continue
      let best=-Infinity,group=0
      for(const [i,arms] of n.groups.entries())for(const a of arms){
        const score=-a.x*lane.d[0]-a.z*lane.d[1]
        if(score>best){best=score;group=i}
      }
      this.laneGroups.set(lane.id,group)
    }
    this.publish()
  }
  setEnabled(enabled,step){
    if(this.enabled===enabled)return
    this.enabled=enabled
    // An enable always begins with a fixed all-red interval, even on a live island.
    if(enabled)for(const n of this.nodes.values()){n.stage='allred';n.deadline=step+this.hz}
    this.dirty=true;this.publish()
  }
  setGreen(seconds,step){
    if(!validGreenSeconds(seconds))return false
    if(this.greenSeconds===seconds)return true
    this.greenSeconds=seconds
    for(const n of this.nodes.values())if(n.stage==='green')n.deadline=Math.max(step,n.started==null?step+seconds*this.hz:n.started+seconds*this.hz)
    return true
  }
  active(node){return this.enabled?this.nodes.get(node):undefined}
  // A single compact phase string is reused between transitions.
  publish(){
    if(!this.dirty)return
    const chars=Array(this.layout.length).fill('-')
    if(this.enabled)for(const n of this.nodes.values())chars[n.index]=n.stage==='allred'?'r':(n.group*2+(n.stage==='amber'?1:0)).toString(36)
    this.phases=chars.join('');this.dirty=false
  }
  advance(step,locks,profile){
    if(!this.enabled||!this.nodes.size)return
    const start=profile?performance.now():0
    this.seconds+=1/this.hz
    for(const [id,n] of this.nodes){
      if(step<n.deadline)continue
      if(n.stage==='green'){n.stage='amber';n.deadline=step+amberSeconds*this.hz}
      else if(n.stage==='amber'){n.stage='allred';n.deadline=step+clearSeconds*this.hz}
      else{
        if(locks.has(id))this.occupiedGreens++
        n.group=(n.group+1)%n.groups.length;n.stage='green';n.started=step;n.deadline=step+this.greenSeconds*this.hz
      }
      this.dirty=true
    }
    this.publish()
    if(profile){const elapsed=performance.now()-start;this.ms+=elapsed;this.samples++;this.peakMs=Math.max(this.peakMs,elapsed)}
  }
  admission(n,lane,turn,outgoing,committed,stopped){
    if(committed)return 0
    if(n.stage!=='green')return null
    const kind=turnKind(lane,outgoing)
    if(this.laneGroups.get(lane.id)===n.group)return kind==='left'?2:1
    return kind==='right'&&stopped?3:null
  }
  profileArbitration(ms){
    this.arbitrationMs+=ms;this.arbitrationPeakMs=Math.max(this.arbitrationPeakMs,ms);this.arbitrationSamples++
  }
  stats(){
    return {signalCount:this.nodes.size,signalsActive:this.enabled?this.nodes.size:0,
      signalOccupiedGreens:this.occupiedGreens,signalCrossings:this.crossings,signalThroughput:this.seconds?this.crossings*60/this.seconds:0,
      signalRightOnRed:this.rightOnRed,signalWaitSeconds:this.waitSeconds,signalConcurrentGrants:this.concurrentGrants,
      signalAvgMs:this.samples?this.ms/this.samples:0,signalPeakMs:this.peakMs,signalArbitrationAvgMs:this.arbitrationSamples?this.arbitrationMs/this.arbitrationSamples:0,signalArbitrationPeakMs:this.arbitrationPeakMs}
  }
}
