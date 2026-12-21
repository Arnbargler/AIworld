import { clockAngle, clockText, daySeconds } from './day-cycle.js'
import { performancePanel } from './performance.js'
import { locomotion } from './avatar.js'
import { session, remotePlayers } from './shared.js'
import { cameraMotion } from './camera.js'
import { graphics, frameMeter } from './graphics.js'
import { generationMenu } from './generation.js'
import { createRenderer, landscape } from './render.js'
import { curtainClosed } from './assets/buildings/curtains.js'
import { npcInspector } from './npc-inspector.js'
import { npcCommandMenu,bindWorldMouse,nearbyCommandResidents } from './npc-command-menu.js'
import { aimedInteraction } from './assets/buildings/interaction-runtime.js'


const $ = selector => document.querySelector(selector)
const canvas = $('canvas'), hint = $('#hint'), clock = $('#world-clock')
const clockHand = $('#clock-hand')
clock.style.setProperty('--dusk',clockAngle(daySeconds)+'deg')
clockHand.style.setProperty('--hand-angle',clockAngle(daySeconds)+'deg')
const inspector=npcInspector($('#npc-inspector'))
const commandMenu=npcCommandMenu($('#npc-command-menu'),message=>send(message),()=>canvas.requestPointerLock())
let commandSequence,commandStatusTimer
function showCommandStatus(message,ok=false) {
  const status=$('#npc-command-status')
  status.textContent=message;status.dataset.error=String(!ok);status.hidden=false
  clearTimeout(commandStatusTimer)
  commandStatusTimer=setTimeout(()=>status.hidden=true,3500)
}
const menu = generationMenu(message=>send(message))
let vehicles = [], currentWorld, openDoors=new Set(), offLights=new Set(), occupiedSeats=new Set()
let curtainMasks=new Map(),openFridges=new Set()
let dormantOccupied=new Set(),activeNpcStates=[],npcSummary=null
let renderer, view, p, overhead = false, gait, others, npcTracks, npcState, send
let last = 0, received = 0, host = false, seed
let worldTime = daySeconds, drawnTime = daySeconds, clockReceive = 0, lastClockTick = -1
let walkingView = 0, flightView = 1
const motion = cameraMotion()
const meter = frameMeter()
const options = graphics(resize)
const traffic = {down:0,up:0}
let dev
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
  hint.textContent = overhead ? 'North up · M to return' : 'Click the landscape to explore · C to change view'
}
function enter(world,initial) {
  const nextView = landscape(world)
  currentWorld=world
  commandMenu.close(false)
  commandSequence=undefined
  inspector.enter(world)
  dormantOccupied=new Set((world.spawnNpcs??[]).filter(n=>n.lying).map(n=>n.lying.target+"/"+n.lying.slot))
  openDoors=new Set()
  offLights=new Set()
  curtainMasks=new Map()
  openFridges=new Set()
  occupiedSeats=new Set()
  worldTime = drawnTime = daySeconds
  lastClockTick = -1
  view?.dispose()
  view = nextView
  p = {...initial}
  gait = locomotion()
  others = remotePlayers()
  npcTracks = remotePlayers()
  npcState = null
  npcSummary = null
  activeNpcStates = []
  seed = world.seed
  menu.enter(world)
  dev.enter(world)
  reset()
  instructions()
}
function update(snapshot,id) {
  host = snapshot.host===id
  menu.update(host,snapshot.generation)
  if (!snapshot.revision) {
    $('#session').textContent = host ? 'Host' : 'Waiting for host'
    hint.textContent = ''
    return
  }
  $('#generate').hidden = !host
  const count = snapshot.players.length
  document.body.classList.toggle('together',count>1)
  const label = (host ? 'Host' : seed)+' · '+count+(count===1?' player':' players')
  if ($('#session').textContent!==label) $('#session').textContent = label
  const {x,y,z,grounded,vehicleId,boardAs,door,fixture,seated,lying,point,workPose,work,yaw,pitch} = snapshot.players.find(person=>person.id===id)
  motion.remember(p)
  dev.snapshot(snapshot)
  view.syncDoors(snapshot.openDoors)
  openDoors=new Set(snapshot.openDoors??[])
  offLights=new Set(snapshot.offLights??[])
  view.syncLights(snapshot.offLights)
  if(snapshot.openFridges!==undefined) {
    openFridges=new Set(snapshot.openFridges)
    view.syncLiving(snapshot.openFridges,snapshot.lockedEntrances)
  }
  const curtainChanges=[]
  for(const [key,mask] of snapshot.curtains??[]) if(curtainMasks.get(key)!==mask) {curtainMasks.set(key,mask);curtainChanges.push([key,mask])}
  if(curtainChanges.length) view.syncCurtains(curtainChanges)
  occupiedSeats=new Set([...dormantOccupied,...(snapshot.npcReservedWork??[]),...(snapshot.npcReservedOverrides??[]),...[...snapshot.players,...(snapshot.npcs??[])].map(player=>player.seated??player.lying??player.work).filter(Boolean).map(pose=>pose.target+'/'+pose.slot)])
  npcTracks.update(snapshot.npcs??[])
  activeNpcStates=snapshot.npcs??[]
  inspector.update(activeNpcStates)
  npcSummary=snapshot.npcSummary
  npcState=activeNpcStates.find(n=>n.id===currentWorld?.npcFocus?.id)??snapshot.npcDebug
  view.syncNpc(npcState)
  worldTime = snapshot.worldTime
  clockReceive = performance.now()
  vehicles = snapshot.vehicles
  const result=snapshot.players.find(person=>person.id===id)?.commandResult
  if(result&&result.seq!==commandSequence) {
    commandSequence=result.seq
    showCommandStatus(result.message,result.ok)
  }
  p.id = id
  const changed = vehicleId!==p.vehicleId
  const seatChanged=!!p.seated!==!!seated || !!p.lying!==!!lying
  const workChanged=!!p.working!==!!work
  Object.assign(p,{x,y,z,grounded,vehicleId,seated,lying,point,workPose,working:work})
  if(work) {p.yaw=yaw;p.pitch=pitch}
  if(workChanged) {motion.reset(p);gait=locomotion()}
  if(seatChanged) {
    if(seated||lying) p.yaw=(seated??lying).yaw
    if(lying) p.pitch=1.2
    else if(seatChanged) p.pitch=0
    motion.reset(p)
    gait=locomotion()
  }
  if (changed) {
    gait = locomotion()
    reset()
  }
  const flight = $('#flight')
  let message = door ? 'F · '+door+' '+(fixture??'door') : boardAs ? 'F · Board as '+boardAs : ''
  if (vehicleId) {
    const passenger = vehicles.some(v=>v.passenger===id)
    message = passenger ? 'Passenger　 Mouse · Look around　 ' :
      'Pilot　 WASD · Move　 Mouse · Steer　 Space · Climb　 Shift · Descend　 '
    message += grounded ? 'C · View　 F · Exit' : 'C · View　 Land to exit'
  }
  if (flight.textContent!==message) flight.textContent = message
  flight.hidden = !message
  document.body.classList.toggle('flying',!!vehicleId)
  others.update(snapshot.players,id)
  received = performance.now()
}
function offline(full) {
  p = null
  inspector.close()
  commandMenu.close(false)
  commandSequence=undefined
  $('#action-hint').hidden = true
  $('#npc-navigation-status').hidden = true
  $('#flight').hidden = true
  document.body.classList.remove('flying')
  host = false
  document.exitPointerLock()
  menu.offline()
  dev.offline()
  $('#session').textContent = 'Offline'
  clock.removeAttribute('title')
  clock.setAttribute('aria-label','Game clock unavailable')
  hint.textContent = full ? 'Island full · Retrying…' : 'Reconnecting…'
}
function leftClick(event) {
  if (p && !overhead && !menu.open && !commandMenu.open) {
    if(document.pointerLockElement) {
      if(p.working) {send({type:'action',action:'stopWork'});return}
      if(p.seated||p.lying) {send({type:'action',action:p.lying?'getUp':'standUp'});return}
      const hit=!p.vehicleId&&walkingView===0?aimedInteraction(currentWorld,p,openDoors):null
      const npc=view.pickNpc(0,0)
      if(npc&&(!hit||npc.distance<Math.hypot(hit.slot.anchor[0]-p.x,hit.slot.anchor[1]-p.y-1.7,hit.slot.anchor[2]-p.z))&&inspector.select(npc.id,activeNpcStates))return
      if(p.vehicleId || walkingView!==0) return
      if(hit) {
        transmit()
        const {object,slot}=hit
        if(occupiedSeats.has(object.id+'/'+slot.id)) return
        const action=slot.jobRole?'work':object.model==='refrigerator'?(openFridges.has(object.id)?'close':'open'):object.model==='curtain'?(curtainClosed(currentWorld.seed,object,curtainMasks)?'open':'close'):object.model==='lightSwitch'?(offLights.has(object.circuit)?'turnOn':'turnOff'):slot.exercise?'exercise':slot.pose==='lying'?(object.model==='bed'?'lieDown':slot.actions.includes('sleep')?'sleep':'lieDown'):'sit'
        send({type:'action',target:object.id,slot:slot.id,action})
      }
      return
    }
    const rect=canvas.getBoundingClientRect()
    const npc=view.pickNpc(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height)
    if(npc&&inspector.select(npc.id,activeNpcStates))return
    document.activeElement.blur()
    canvas.requestPointerLock()
  }
}
function rightClick(event) {
  if(!p||overhead||menu.open)return
  if(commandMenu.open){commandMenu.close();return}
  inspector.close()
  const locked=!!document.pointerLockElement,rect=canvas.getBoundingClientRect()
  const x=locked?innerWidth/2:event.clientX,y=locked?innerHeight/2:event.clientY
  const nearby=nearbyCommandResidents(activeNpcStates,p)
  const picked=view.pickNpc(locked?0:2*(x-rect.left)/rect.width-1,locked?0:1-2*(y-rect.top)/rect.height,
    id=>nearby.has(id))
  let state=nearby.get(picked?.id)
  // In the cockpit the passenger may be outside the camera's field of view.
  // Right-click empty space to open the aboard NPC's menu in that case.
  if(!state&&p.vehicleId)state=[...nearby.values()].find(n=>n.vehicleId===p.vehicleId)
  if(!state){showCommandStatus('Aim at an active resident within 5 m to give orders');return}
  const record=currentWorld.population.npcs.find(n=>n.id===state.id)
  if(record?.species==='human')commandMenu.show(record,state,x,y,locked,p.id)
}
bindWorldMouse(canvas,leftClick,rightClick)
document.onpointerlockchange = () => {
  reset()
  document.body.classList.toggle('locked',!!document.pointerLockElement)
  instructions()
}
document.onpointerlockerror = () => hint.textContent = 'Mouse capture failed · Click again to retry'
window.onblur = reset
document.onmousemove = event => {
  if (!p || !document.pointerLockElement || overhead || p.working) return
  p.yaw -= event.movementX*options.sensitivity*.00002
  p.pitch = Math.min(1.54,Math.max(-1.54,p.pitch-event.movementY*options.sensitivity*.00002))
}
document.onkeydown = event => {
  if(commandMenu.open){if(event.code==='Escape'){event.preventDefault();commandMenu.close()}return}
  if (!p || menu.open || event.repeat) return
  if (event.code==='KeyX') {inspector.close();return}
  if (event.code==='F3') {
    event.preventDefault()
    dev.toggle()
    return
  }
  if (event.code==='KeyC' && !overhead) {
    if (p.vehicleId) flightView = flightView===0 ? 1 : 0
    else walkingView = walkingView===0 ? 1 : 0
    return
  }
  if (event.code==='KeyV' && !overhead && !p.vehicleId) walkingView = (walkingView+1)%3
  if (event.code==='KeyI') {
    $('#interpolate').click()
    if (!options.graph) $('#graph').click()
  }
  if (event.code==='KeyG') $('#graph').click()
  if (event.code==='KeyN') {$('#nav').click();return}
  if (event.code==='KeyM') {
    overhead = !overhead
    document.body.classList.toggle("map",overhead)
    if (overhead) document.exitPointerLock()
    instructions()
    reset()
  }
  if (!p || !document.pointerLockElement || overhead) return
  if (event.code==='KeyF') {
    send({type:'interact'})
    return
  }
  if ((p.vehicleId && event.code==='Space') || ['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight'].includes(event.code)) {
    keys.add(event.code)
    transmit()
  }
  if (!p.vehicleId && event.code==='Space') transmit(true)
}
document.onkeyup = event => {
  if (keys.delete(event.code)) transmit()
}

// Schedule one frame at a time. Benchmark mode submits renders independently
// of display refresh, but lets input, network and browser tasks run between them.
const frames = new MessageChannel()
frames.port1.onmessage = frame
function frame() {
  const uncapped = dev.options.uncapped && p && !document.hidden
  if (uncapped) frames.port2.postMessage(null)
  else requestAnimationFrame(frame)
  const now = performance.now()
  const ms = last ? now-last : 0
  last = now
  if (!p) return
  meter(ms,options.graph,uncapped)
  const dt = Math.min(.1,ms/1000)
  const alpha = Math.min(1,Math.max(0,(performance.now()-received)*.03))
  const camera = motion.sample(p,alpha,dt,options)
  const avatar = gait(camera,p.grounded,dt)
  avatar.id = p.id
  avatar.vehicleId = p.vehicleId
  avatar.seated = p.seated
  avatar.lying = p.lying
  avatar.workPose = p.workPose
  avatar.point = p.point
  const prompt=$('#action-hint')
  let actionText=''
  if(document.pointerLockElement && !overhead && !p.vehicleId) {
    if(p.working) actionText=p.working.role+' · '+p.working.state+' · Click, F or move to stop'
    else if(p.lying) actionText=p.lying.sleeping?'Sleeping · Click or move to wake up':'Click or move · Get up'
    else if(p.seated) actionText=p.seated.exercise?'Working out · Click or move to stop':'Click or move · Stand up'
    else if(walkingView===0) {
      const hit=aimedInteraction(currentWorld,p,openDoors)
      if(hit) actionText=hit.slot.jobRole?(occupiedSeats.has(hit.object.id+'/'+hit.slot.id)?hit.slot.jobRole+' · Occupied':'Click · Work as '+hit.slot.jobRole):hit.object.model==='refrigerator'?(openFridges.has(hit.object.id)?'Click · Close refrigerator':'Click · Open refrigerator'):hit.object.model==='curtain'?(curtainClosed(currentWorld.seed,hit.object,curtainMasks)?'Click · Open curtain':'Click · Close curtain'):hit.object.model==='lightSwitch' ?
        (offLights.has(hit.object.circuit)?'Click · Turn lights on':'Click · Turn lights off') :
        (occupiedSeats.has(hit.object.id+'/'+hit.slot.id)?(hit.slot.exercise?'Station occupied':hit.slot.pose==='lying'?'Bed occupied':'Seat occupied'):hit.slot.exercise?'Click · Work out':hit.slot.pose==='lying'?(hit.object.model==='bed'||!hit.slot.actions.includes('sleep')?'Click · Lie down':'Click · Sleep'):'Click · Sit')
    }
  }
  if(prompt.textContent!==actionText) prompt.textContent=actionText
  prompt.hidden=!actionText
  drawnTime = Math.max(drawnTime,worldTime+Math.max(0,Math.min(.25,(now-clockReceive)/1000)))
  const clockTick = Math.floor(drawnTime*2)
  if (clockTick!==lastClockTick) {
    const label = clockText(drawnTime)
    clockHand.style.setProperty('--hand-angle',clockAngle(drawnTime)+'deg')
    if (clock.title!==label) {
      clock.title = label
      clock.setAttribute('aria-label','Game clock · '+label)
    }
    lastClockTick = clockTick
  }
  const playerView = avatar.vehicleId ? flightView : walkingView
  const nav=$('#npc-navigation-status'),demo=currentWorld.npcFocus
  nav.hidden=!dev.options.nav
  if(dev.options.nav) {
    const coords=p=>'X '+p.x.toFixed(1)+' · Z '+p.z.toFixed(1)
    const time=minutes=>{const civil=(minutes%1440+1440)%1440;return String(Math.floor(civil/60)).padStart(2,'0')+':'+String(civil%60).padStart(2,'0')}
    const timing=n=>n?.override?.untilMinute!==undefined&&n.override.phase==='admitted'?
      ' · discharge Day '+(Math.floor((n.override.untilMinute-360)/1440)+1)+' '+time(n.override.untilMinute):
      n?.override?.untilMinute!==undefined&&n.override.phase==='waiting'?' · lobby wait until '+time(n.override.untilMinute):
      n?.untilMinute!==undefined?' · until '+time(n.untilMinute):
      n?.scheduleNext?' · '+n.scheduleNext.label+' '+time(n.scheduleNext.minute):''
    const resident=currentWorld.population?.npcs.find(r=>r.id===demo?.id)
    const timetable=resident?.schedule
    const outing=timetable&&(demo.activity==='workShift'?timetable.work:timetable.walk)
    const staffIds=new Set((currentWorld.npcActive??[]).filter(n=>n.shift).map(n=>n.id))
    const staff=activeNpcStates.filter(n=>staffIds.has(n.id))
    const others=activeNpcStates.filter(n=>n.id!==demo?.id).sort((a,b)=>Number(!!b.override)-Number(!!a.override)||Number(!!b.lunch)-Number(!!a.lunch))
    const describe=n=>{
      const person=currentWorld.population.npcs.find(r=>r.id===n.id)
      const plan=currentWorld.npcActive?.find(r=>r.id===n.id)
      const role=plan?.role?' · '+plan.role+(plan.shift?' ('+plan.shift+')':''):''
      return (person?.name??n.id)+role+(n.override?' · '+n.override.status:'')+' · '+n.state+(n.leisureAddress?' · '+n.leisureAddress:'')+(n.needs?' · H '+n.needs.hunger+' C '+(n.needs.comfort??'—'):'')+timing(n)
    }
    const label=demo ? [
      demo.name+' · '+(npcState?.state??'Loading')+(npcState?.remaining!==undefined?' · '+npcState.remaining+'s':'')+timing(npcState),
      npcState?.activity?'Activity: '+(npcState.activityLabel??npcState.activity)+(npcState.action?' · '+npcState.action:''):'',
      timetable?'Wake '+time(timetable.wake)+' · '+(outing?(demo.activity==='workShift'?'Work ':'Walk ')+time(outing.depart)+'–'+time(outing.end)+' · ':'')+'Bed '+time(timetable.bed):'',
      Number.isFinite(resident?.walkingSpeedPercent)?'Walking speed: '+resident.walkingSpeedPercent.toFixed(1)+'%':'',
      npcState?.needs?'Hunger '+npcState.needs.hunger+'/100 · Comfort need '+(npcState.needs.comfort??'—')+'/100'+(timetable?.lunch?' · Lunch '+time(timetable.lunch.depart):''):'',
      'Home (green): '+demo.homeAddress+' · '+coords(demo.homeSite),
      npcState?.override?'Temporary destination: '+npcState.override.destination:npcState?.leisureAddress?'Leisure destination: '+npcState.leisureAddress:'Destination (amber): '+demo.destinationAddress+' · '+coords(demo.destinationSite),
      npcState?'NPC (pink): '+coords(npcState)+' · Y '+npcState.y.toFixed(1)+' · Activities '+npcState.cycles:'',
      'Active residents: '+(npcSummary?.total??activeNpcStates.length)+' · Resting at home: '+dormantOccupied.size,
      'Streamed residents: '+activeNpcStates.length,
      'Hospital patients: '+(npcSummary?.patients??activeNpcStates.filter(n=>n.override?.kind==='hospital').length)+' ('+(npcSummary?.admitted??activeNpcStates.filter(n=>n.override?.kind==='hospital'&&n.override.phase==='admitted').length)+' in bed)',
      'Lunch breaks: '+(npcSummary?.lunching??activeNpcStates.filter(n=>n.lunch).length)+' ('+(npcSummary?.awayAtLunch??activeNpcStates.filter(n=>n.lunch?.offsite).length)+' away)',
      (npcSummary?.staff??staff.length)?'Shift workers: '+(npcSummary?.onDuty??staff.filter(n=>n.action==='doWork'&&n.work&&!n.work.away).length)+' on duty / '+(npcSummary?.staff??staff.length)+' active':'',
      ...others.slice(0,13).map(describe),
      others.length>13?'+ '+(others.length-13)+' other streamed residents':'',
      (npcState?.override||npcState?.leisureAddress)?'Alternative routine · white next point · M map · N hide':'Cyan route · white next point · M map · N hide'
    ].filter(Boolean).join('\n') : 'NPC navigation · No active resident route. Generate housing and residents.'
    if(nav.textContent!==label) nav.textContent=label
  }
  view.draw(renderer,avatar,overhead,options,playerView,others.sample(alpha,dt),vehicles,dt,dev.options,drawnTime,npcTracks.sample(alpha,dt))
  if (uncapped) renderer.getContext().flush()
  dev.frame(ms,renderer,view,traffic)
  $('#coords').textContent = ['x','y','z'].map(k=>k.toUpperCase()+' '+avatar[k].toFixed(1)).join('   ')+' m'
}
try {
  renderer = createRenderer(canvas)
  dev = performancePanel(count=>view.stress(count),renderer.getContext(),enabled=>send({type:'npcStream',enabled}),enabled=>send({type:'npcDelta',enabled}))
  window.onresize = resize
  window.onresize()
  send = session({enter,update,offline,traffic,npcStreaming:()=>dev.options.npcStreaming,npcDelta:()=>dev.options.npcDelta})
  setInterval(()=>{ if (document.pointerLockElement) transmit() },1000/30)
  requestAnimationFrame(frame)
} catch (error) {
  hint.textContent = 'WebGL 2 unavailable · Check browser graphics settings'
  console.error(error)
}
