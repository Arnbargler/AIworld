// B-only detailed workload samples. Profile a complete fleet tick (rather
// than extrapolating a handful of drivers), once every four traffic ticks.
// Keep a short bounded history so today's rush isn't averaged with last night.
export const trafficProfileStride=4
export const trafficProfileSamples=20
export const trafficPhaseKeys=[
  'stopZones','diagnostics','queues','junctionLocks','junctionRequests','junctionGrants',
  'lifeformLookup','lifeformSweep','stoppedGate','carGrid','carClearance','steering','driverControl','finalSafety','pose','gridUpdate','other'
]
const splitKeys=['movingDrivers','stoppedDrivers']
const countKeys=['movingCount','stoppedCount','fastQueueStops','fastLifeformStops','carCandidates','lifeformCandidates','overlapProbes','steeringProbes']
const round=n=>+n.toFixed(3)

class TrafficSample {
  constructor(step,now){
    this.step=step;this.now=now
    for(const key of [...trafficPhaseKeys,...splitKeys,...countKeys])this[key]=0
  }
  mark(key,start){
    const now=performance.now()
    this[key]+=now-start
    return now
  }
}

export class TrafficProfile {
  samples=[]
  latest=null
  begin(step,now){
    const last=this.samples.at(-1)
    if(last&&step-last.step<trafficProfileStride)return null
    return new TrafficSample(step,now)
  }
  end(sample,elapsed){
    sample.total=elapsed
    // carClearance includes the local grid query at the call site.
    // Report the two costs separately; don't double count.
    sample.carClearance=Math.max(0,sample.carClearance-sample.carGrid)
    sample.other=Math.max(0,elapsed-trafficPhaseKeys.reduce((sum,key)=>sum+sample[key],0))
    this.samples.push(sample)
    if(this.samples.length>trafficProfileSamples)this.samples.shift()
    const count=this.samples.length,first=this.samples[0],span=sample.now-first.now
    const pair=key=>[round(this.samples.reduce((sum,s)=>sum+s[key],0)/count),round(Math.max(...this.samples.map(s=>s[key])))]
    const total=pair('total')
    const hz=span>0?(sample.step-first.step)*1000/span:null
    this.latest={samples:count,stride:trafficProfileStride,capacity:trafficProfileSamples,spanMs:round(span),
      total,hz:hz==null?null:round(hz),estimatedBusyPercent:hz==null?null:round(total[0]*hz/10),
      phases:Object.fromEntries(trafficPhaseKeys.map(key=>[key,pair(key)])),
      drivers:Object.fromEntries(splitKeys.map(key=>[key,pair(key)])),
      counts:Object.fromEntries(countKeys.map(key=>[key,pair(key)[0]]))}
  }
}
