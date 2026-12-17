import { locomotion } from './avatar.js'
import { session, remotePlayers } from './shared.js'
import { cameraMotion } from './camera.js'
import { graphics, frameMeter } from './graphics.js'
import { controls } from './settings.js'
import { createRenderer, landscape } from './render.js'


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
let renderer, view, p, overhead = false, gait, others, send
let last = 0, received = 0, host = false, seed
const cameraMode = {view:0, angle:0, tilt:.13, distance:2.65}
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
function transmit(jump=false) {
  if (p) send({type:'input',keys:[...keys],jump,yaw:p.yaw,pitch:p.pitch})
}
function reset() {
  last = 0
  if (p) motion.reset(p)
  keys.clear()
  transmit()
}
function instructions() {
  if (!p) return
  hint.textContent = overhead ? 'North up · M to return' : 'Click the landscape to explore'
}
function enter(world,initial) {
  const nextView = landscape(world)
  view?.dispose()
  view = nextView
  p = {...initial}
  gait = locomotion()
  others = remotePlayers()
  seed = world.seed
  input.value = seed
  for (const [key,value] of Object.entries(world.config)) {
    const field = $('form').elements.namedItem(key)
    field.value = value
    field.nextElementSibling.value = value
  }
  document.querySelectorAll('details').forEach(panel=>panel.open=false)
  reset()
  instructions()
}
function update(snapshot,id) {
  host = snapshot.host===id
  $('form').hidden = !host
  const count = snapshot.players.length
  document.body.classList.toggle('together',count>1)
  const label = (host ? 'Host' : seed)+' · '+count+(count===1?' player':' players')
  if ($('#session').textContent!==label) $('#session').textContent = label
  const {x,y,z,grounded} = snapshot.players.find(person=>person.id===id)
  motion.remember(p)
  Object.assign(p,{x,y,z,grounded})
  others.update(snapshot.players,id)
  received = performance.now()
}
function offline(full) {
  p = null
  host = false
  document.exitPointerLock()
  $('form').hidden = true
  $('#session').textContent = 'Offline'
  hint.textContent = full ? 'Island full · Retrying…' : 'Reconnecting…'
}
function generate(value) {
  if (!host || !value) return
  if (confirm('Replace the island for everyone and return all players to spawn?')) {
    send({type:'generate',seed:value,config:Object.fromEntries(new FormData($('form')))})
    input.blur()
  }
}
$('form').onsubmit = event=>{
  event.preventDefault()
  generate(input.value.trim())
}
$('#random').onclick = ()=>generate(String(crypto.getRandomValues(new Uint32Array(1))[0]))
canvas.onclick = () => {
  if (p && !overhead) {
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
  if (!p || !document.pointerLockElement || overhead) return
  p.yaw -= event.movementX*options.sensitivity*.00002
  p.pitch = Math.min(1.54,Math.max(-1.54,p.pitch-event.movementY*options.sensitivity*.00002))
}
document.onkeydown = event => {
  if (!p || event.target===input || event.repeat) return
  if (event.code==='KeyV' && !overhead) cameraMode.view = (cameraMode.view+1)%3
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
  if (!p || !document.pointerLockElement || overhead) return
  if (['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight'].includes(event.code)) {
    keys.add(event.code)
    transmit()
  }
  if (event.code==='Space') transmit(true)
}
document.onkeyup = event => {
  if (keys.delete(event.code)) transmit()
}

function frame(now) {
  requestAnimationFrame(frame)
  const ms = last ? now-last : 0
  last = now
  if (!p) return
  meter(ms,options.graph)
  const dt = Math.min(.1,ms/1000)
  const alpha = Math.min(1,Math.max(0,(performance.now()-received)*.03))
  const camera = motion.sample(p,alpha,dt,options)
  const avatar = gait(camera,p.grounded,dt)
  view.draw(renderer,avatar,overhead,options,cameraMode,others.sample(alpha,dt))
  $('#coords').textContent = ['x','y','z'].map(k=>k.toUpperCase()+' '+avatar[k].toFixed(1)).join('   ')+' m'
}
try {
  renderer = createRenderer(canvas)
  window.onresize = resize
  window.onresize()
  send = session({enter,update,offline})
  setInterval(()=>{ if (document.pointerLockElement) transmit() },1000/30)
  requestAnimationFrame(frame)
} catch (error) {
  hint.textContent = 'WebGL 2 unavailable · Check browser graphics settings'
  console.error(error)
}
