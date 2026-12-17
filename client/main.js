import { cameraMotion } from './camera.js'
import { graphics, frameMeter } from './graphics.js'
import { controls } from './settings.js'
import { createRenderer, landscape } from './render.js'
import { player, step, tick } from './movement.js'

const $ = selector => document.querySelector(selector)
const canvas = $('canvas'), hint = $('#hint'), input = $('#seed')
for (const [key,[label,min,max,value,step]] of Object.entries(controls)) {
  const row = document.createElement('label')
  row.innerHTML = label+'<input type="range" name="'+key+'" min="'+min+'" max="'+max+
    '" step="'+step+'" value="'+value+'"><output>'+value+'</output>'
  row.querySelector('input').oninput = event => row.querySelector('output').value = event.target.value
  $('#controls').append(row)
}
$('form').onreset = () => {
  for (const field of document.querySelectorAll('#controls input[type=range]'))
    field.nextElementSibling.value = field.defaultValue
  input.defaultValue = input.value
}
let renderer, world, view, p, overhead = false, loading = false
let jump = false, lag = 0, last = 0
const motion = cameraMotion()
const meter = frameMeter()
const options = graphics(resize)
function resize() {
  const ratio = devicePixelRatio*options.scale/100
  const limit = renderer.capabilities.maxTextureSize
  renderer.setDrawingBufferSize(innerWidth,innerHeight,Math.min(ratio,limit/innerWidth,limit/innerHeight))
  canvas.style.width = innerWidth+'px'
  canvas.style.height = innerHeight+'px'
}
const keys = new Set()
function reset() {
  lag = 0
  last = 0
  if (p) motion.reset(p)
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
    const params = new URLSearchParams(new FormData($('form')))
    params.set('seed',seed)
    document.querySelectorAll('details').forEach(panel=>panel.open=false)
    const response = await fetch('/world?'+params)
    if (!response.ok) throw Error('World request failed')
    const next = await response.json()
    const nextView = landscape(next)
    view?.dispose()
    world = next
    view = nextView
    p = player(world)
    reset()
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
    document.querySelectorAll('details').forEach(panel=>panel.open=false)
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
  p.yaw -= event.movementX*options.sensitivity*.00002
  p.pitch = Math.min(1.54,Math.max(-1.54,p.pitch-event.movementY*options.sensitivity*.00002))
}
document.onkeydown = event => {
  if (!p || loading || event.target===input || event.repeat) return
  if (event.code==='KeyI') {
    $('#interpolate').click()
    if (!options.graph) $('#graph').click()
  }
  if (event.code==='KeyG') $('#graph').click()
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
  const ms = last ? now-last : 0
  last = now
  if (!view) return
  meter(ms,options.graph)
  const active = document.pointerLockElement && !overhead
  if (active) {
    lag += Math.min(.1,ms/1000)
    while (lag >= tick) {
      motion.remember(p)
      step(p,world,keys,jump)
      lag -= tick
      jump = false
    }
  }
  const camera = active ? motion.sample(p,lag/tick,ms/1000,options) : p
  view.draw(renderer,camera,overhead,options)
  $('#coords').textContent = ['x','y','z'].map(k=>k.toUpperCase()+' '+p[k].toFixed(1)).join('   ')+' m'
}
try {
  renderer = createRenderer(canvas)
  window.onresize = resize
  window.onresize()
  load(input.value)
  requestAnimationFrame(frame)
} catch (error) {
  hint.textContent = 'WebGL 2 unavailable · Check browser graphics settings'
  console.error(error)
}
