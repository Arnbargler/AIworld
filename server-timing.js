// Measure the actual main-thread update, including catch-up steps and
// snapshot serialization/sends. Bucketed one-second peaks keep memory
// fixed and preserve short spikes between the browser's F3 refreshes.
export function serverTiming(windowSeconds=10) {
  let buckets=[],mapPeak=0
  return {
    reset() {buckets=[];mapPeak=0},
    record(now,{step,update,gap}) {
      const second=Math.floor(now/1000)
      buckets=buckets.filter(b=>b.second>second-windowSeconds)
      let b=buckets.at(-1)
      if(b?.second!==second) {
        b={second,step:0,update:0,gap:0}
        buckets.push(b)
      }
      b.step=Math.max(b.step,step)
      b.update=Math.max(b.update,update)
      b.gap=Math.max(b.gap,gap)
      mapPeak=Math.max(mapPeak,update)
    },
    snapshot(now) {
      const recent=buckets.filter(b=>b.second>Math.floor(now/1000)-windowSeconds)
      const peak=key=>+recent.reduce((value,b)=>Math.max(value,b[key]),0).toFixed(2)
      return {stepPeakMs:peak('step'),updatePeakMs:peak('update'),gapPeakMs:peak('gap'),
        mapPeakMs:+mapPeak.toFixed(2)}
    }
  }
}
