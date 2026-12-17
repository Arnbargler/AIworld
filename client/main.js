import { createRenderer, landscape } from './render.js'
import { player, step, tick } from './movement.js'

const $ = selector => document.querySelector(selector)
const canvas = $('canvas'), hint = $('#hint'), input = $('input')
let renderer, world, view, p, overhead = false, loading = false
let jump = false, lag = 0, last = performance.now(), since = last, frames = 0
const keys = new Set()
function reset() {
  keys.clear()
  jump = false
}
function instructions() {
  hint.textContent = overhead ? 'North up · M to return' : 'Click the landscape to explore'
}
async function load(seed) {
  if (loading || !seed) return
  loading = true
  reset()
  hint.textContent = 'Building terrain…'
  try {
    const response = await fetch('/world?seed='+encodeURIComponent(seed))
    if (!response.ok) throw Error('World request failed')
    const next = await response.json()
    const nextView = landscape(next)
    view?.dispose()
    world = next
    view = nextView
    p = player(world)
    input.value = seed
    input.blur()
    instructions()
  } catch (error) {
    console.error(error)
    hint.textContent = 'Could not load terrain · Try Generate again'
  } finally {
    loading = false
  }
}
$('form').onsubmit = event => {
  event.preventDefault()
  load(input.value.trim())
}
$('#random').onclick = () => load(String(crypto.getRandomValues(new Uint32Array(1))[0]))
canvas.onclick = () => {
  if (p && !loading && !overhead) {
    document.activeElement.blur()
    canvas.requestPointerLock()
  }
}
document.onpointerlockchange = () => {
  reset()
  document.body.classList.toggle('locked',!!document.pointerLockElement)
  instructions()
}
document.onpointerlockerror = () => hint.textContent = 'Mouse capture failed · Click again to retry'
window.onblur = reset
document.onmousemove = event => {
  if (!document.pointerLockElement || overhead) return
  p.yaw -= event.movementX*0.002
  p.pitch = Math.min(1.54,Math.max(-1.54,p.pitch-event.movementY*0.002))
}
document.onkeydown = event => {
  if (!p || loading || event.target===input || event.repeat) return
  if (event.code==='KeyM') {
    overhead = !overhead
    document.body.classList.toggle("map",overhead)
    if (overhead) document.exitPointerLock()
    instructions()
    reset()
  }
  if (!document.pointerLockElement || overhead) return
  keys.add(event.code)
  if (event.code==='Space') jump = true
}
document.onkeyup = event => keys.delete(event.code)

function frame(now) {
  requestAnimationFrame(frame)
  lag += Math.min(0.1,(now-last)/1000)
  last = now
  if (!view) { lag = 0; return }
  while (lag >= tick) {
    if (document.pointerLockElement && !overhead) step(p,world,keys,jump)
    lag -= tick
    jump = false
  }
  view.draw(renderer,p,overhead)
  frames++
  if (now-since >= 500) {
    $('#fps').textContent = Math.round(frames*1000/(now-since))+' FPS'
    frames = 0
    since = now
  }
  $('#coords').textContent = ['x','y','z'].map(k=>k.toUpperCase()+' '+p[k].toFixed(1)).join('   ')+' m'
}
try {
  renderer = createRenderer(canvas)
  window.onresize = () => renderer.setSize(innerWidth,innerHeight)
  window.onresize()
  load(input.value)
  requestAnimationFrame(frame)
} catch (error) {
  hint.textContent = 'WebGL 2 unavailable · Check browser graphics settings'
  console.error(error)
}
