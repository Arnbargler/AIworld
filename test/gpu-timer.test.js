import test from 'node:test'
import assert from 'node:assert/strict'
import { gpuTimer } from '../client/gpu-timer.js'

function context() {
  return {
    QUERY_RESULT_AVAILABLE:1, QUERY_RESULT:2,
    getExtension:()=>({TIME_ELAPSED_EXT:3,GPU_DISJOINT_EXT:4}),
    isContextLost:()=>false,
    created:0, deleted:0, ready:false, disjoint:false,
    createQuery() { return ++this.created },
    deleteQuery() { this.deleted++ },
    beginQuery(target) { assert.equal(target,3) },
    endQuery(target) { assert.equal(target,3) },
    getParameter(key) { assert.equal(key,4); return this.disjoint },
    getQueryParameter(query,key) {
      if (key===1) return this.ready
      assert.equal(key,2)
      assert.ok(this.ready && !this.disjoint)
      return query*500000
    }
  }
}

test('GPU timing polls without waiting and reports average and p95 in milliseconds',()=>{
  const gl = context(), timer = gpuTimer(gl)
  assert.ok(timer.begin(0))
  timer.end()
  assert.equal(timer.begin(1),false)
  assert.equal(timer.begin(20),false)
  assert.equal(gl.created,1)
  gl.ready = true
  for (const now of [40,60]) {
    assert.ok(timer.begin(now))
    timer.end()
  }
  assert.equal(timer.read(),'0.75 ms avg · 1.00 ms p95 (2)')
  assert.equal(timer.read(),'Waiting for samples')
  timer.reset()
  assert.equal(gl.deleted,gl.created)
})

test('GPU timing drops disjoint samples and handles missing extensions',()=>{
  const gl = context(), timer = gpuTimer(gl)
  gl.ready = true
  for (const now of [0,20]) {
    assert.ok(timer.begin(now))
    timer.end()
  }
  gl.disjoint = true
  assert.equal(timer.begin(40),false)
  assert.equal(gl.deleted,gl.created)
  assert.equal(timer.read(),'Waiting for samples')
  const unsupported = gpuTimer({getExtension:()=>null})
  assert.equal(unsupported.begin(0),false)
  assert.equal(unsupported.read(),'Unavailable')
})
