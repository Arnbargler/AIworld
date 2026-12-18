// One outstanding WebGL 2 query. Poll on later frames, never wait for a
// result or let the uncapped render loop grow a queue of GPU work samples.
export function gpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const samples = []
  let pending, next = 0

  function reset() {
    if (pending) gl.deleteQuery(pending)
    pending = null
    next = 0
    samples.length = 0
  }

  return {
    reset,
    begin(now) {
      if (!ext || now<next || gl.isContextLost()) return false
      next = now+16
      const ready = pending && gl.getQueryParameter(pending,gl.QUERY_RESULT_AVAILABLE)
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        reset()
        return false
      }
      if (pending) {
        if (!ready) return false
        const ns = gl.getQueryParameter(pending,gl.QUERY_RESULT)
        if (Number.isFinite(ns) && ns>0) samples.push(ns/1e6)
        gl.deleteQuery(pending)
      }
      pending = gl.createQuery()
      if (!pending) return false
      gl.beginQuery(ext.TIME_ELAPSED_EXT,pending)
      return true
    },
    end() {
      gl.endQuery(ext.TIME_ELAPSED_EXT)
    },
    read() {
      if (!ext) return 'Unavailable'
      if (!samples.length) return 'Waiting for samples'
      const count = samples.length
      const avg = samples.reduce((sum,ms)=>sum+ms,0)/count
      samples.sort((a,b)=>a-b)
      const p95 = samples[Math.ceil(count*.95)-1]
      samples.length = 0
      return avg.toFixed(2)+' ms avg · '+p95.toFixed(2)+' ms p95 ('+count+')'
    }
  }
}
