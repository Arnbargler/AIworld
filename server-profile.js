// Opt-in diagnostic windows. Timings are elapsed wall-clock CPU-side work,
// not OS CPU utilization. All update costs are measured; detailed actor
// phases are sampled to limit measurement overhead.
export const profileSampleStride=8
export const stepProfileKeys=['players','needs','admissions','neighbors','routine','walking','steering','gestures','lighting','pets','other']
const updateKeys=['ticks','snapshot','interest','encode','other']
const round=n=>+n.toFixed(3)
function rows(keys) {return Object.fromEntries(keys.map(key=>[key,{sum:0,peak:0}]))}
function add(bucket,values) {
  for(const [key,row] of Object.entries(bucket)) {
    const ms=Math.max(0,values[key]??0)
    row.sum+=ms;row.peak=Math.max(row.peak,ms)
  }
}
function report(bucket,count) {
  return Object.fromEntries(Object.entries(bucket).map(([k,v])=>[k,[round(v.sum/Math.max(1,count)),round(v.peak)]]))
}
export function serverProfile(now) {
  let start,steps,npcSteps,stepTotal,samples,npcSamples,updates,updateTotal,stepRows,updateRows,decisionRows,local,counts,snapshotRows,handoffRows,snapshotCounts
  const reset=time=>{
    start=time;steps=npcSteps=stepTotal=samples=npcSamples=updates=updateTotal=0
    stepRows=rows(stepProfileKeys);updateRows=rows(updateKeys);decisionRows=rows(['selection','action','gate'])
    snapshotRows=rows(['unpack','context','interest','encode','total','roundTrip','delivery'])
    handoffRows=rows(['handoff'])
    snapshotCounts={submitted:0,completed:0,skipped:0,sent:0,discarded:0}
    local={ms:0,calls:0,peak:0};counts={moved:0,stationary:0,sleeping:0,seated:0,restSleep:0,restSeat:0,restLying:0,restGestures:0,decisionCalls:0,decisionDeadline:0,decisionPending:0,decisionStaggered:0}
  }
  reset(now)
  return {
    recordStep(ms,p,npcAdvanced=true) {
      steps++;stepTotal+=ms
      if(npcAdvanced)npcSteps++
      if(!p)return
      samples++
      if(npcAdvanced) {
        npcSamples++
        for(const key of Object.keys(counts))counts[key]+=p[key]??0
      }
      const routine=Math.max(0,(p.controller??0)-(p.movement??0)),walking=Math.max(0,(p.movement??0)-(p.steering??0))
      // These are mutually exclusive subsets of the existing routine row,
      // not extra simulation work or additional movement samples.
      const selection=Math.min(routine,p.decisionSelection??0)
      const gate=Math.min(routine-selection,p.decisionGate??0)
      add(decisionRows,{selection,gate,action:Math.max(0,routine-selection-gate)})
      const values={...p,routine,walking}
      values.other=Math.max(0,ms-stepProfileKeys.filter(k=>k!=='other').reduce((sum,k)=>sum+(values[k]??0),0))
      add(stepRows,values)
    },
    recordUpdate(ms,p,search) {
      updates++;updateTotal+=ms
      p.other=Math.max(0,ms-p.ticks-p.snapshot-p.interest-p.encode)
      add(updateRows,p)
      local.ms+=search.ms;local.calls+=search.calls;local.peak=Math.max(local.peak,search.peak)
    },
    recordSnapshotSubmit(ms) {
      snapshotCounts.submitted++;add(handoffRows,{handoff:ms})
    },
    recordSnapshotSkip() {snapshotCounts.skipped++},
    recordSnapshotResult(worker,{delivery,roundTrip,sent,discarded}) {
      snapshotCounts.completed++;snapshotCounts.sent+=sent;snapshotCounts.discarded+=discarded
      add(snapshotRows,{...worker,delivery,roundTrip})
      // Delivery runs outside the simulation timer, but still occupies the
      // same main thread. Include it in duty and amortized update cost.
      updateTotal+=delivery;add(updateRows,{encode:delivery})
    },
    take(now) {
      const duration=now-start
      if(duration<1000)return
      const result={windowMs:round(duration),updates,steps,samples,npcSteps,npcSamples,
        stepAvgMs:round(stepTotal/Math.max(1,steps)),updateAvgMs:round(updateTotal/Math.max(1,updates)),
        mainBusyPercent:round(updateTotal/duration*100),stepsPerSecond:round(steps/duration*1000),npcStepsPerSecond:round(npcSteps/duration*1000),
        step:report(stepRows,samples),update:report(updateRows,updates),npcDecision:report(decisionRows,samples),
        snapshotWorker:{...snapshotCounts,...report(handoffRows,snapshotCounts.submitted),...report(snapshotRows,snapshotCounts.completed)},
        counts:Object.fromEntries(Object.entries(counts).map(([key,value])=>[key,round(value/Math.max(1,npcSamples))])),
        local:{msPerUpdate:round(local.ms/Math.max(1,updates)),callsPerSecond:round(local.calls/duration*1000),peakMs:round(local.peak)}}
      reset(now)
      return result
    }
  }
}

// Count local planning attempts on every profiled tick, including rare slow
// seat searches that the sampled actor breakdown might miss.
export function profileLocalSearch(island,run) {
  const p=island.localSearchProfile
  if(!p)return run()
  const start=performance.now()
  try {return run()}
  finally {
    const ms=performance.now()-start
    p.ms+=ms;p.calls++;p.peak=Math.max(p.peak,ms)
  }
}
