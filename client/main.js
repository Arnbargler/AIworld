import { clockAngle, clockText, daySeconds } from './day-cycle.js'
import { performancePanel } from './performance.js'
import { locomotion } from './avatar.js'
import { session, remotePlayers } from './shared.js'
import { cameraMotion } from './camera.js'
import { graphics, frameMeter, frameLimiter } from './graphics.js'
import { generationMenu } from './generation.js'
import { cityEditor } from './city-editor.js'
import { createRenderer, landscape } from './render.js'
import { curtainClosed } from './assets/buildings/curtains.js'
import { playerChatPanel } from './player-chat-panel.js'
import { npcInspector } from './npc-inspector.js'
import { npcRosterPanel } from './npc-roster-panel.js'
import { npcCommandMenu,bindWorldMouse,nearbyCommandResidents } from './npc-command-menu.js'
import { proximityActivation,performanceShortcut,settingsShortcut,residentMarkersShortcut } from './player-activation.js'
import { aimedInteraction } from './assets/buildings/interaction-runtime.js'


const $ = selector => document.querySelector(selector)
const canvas = $('canvas'), hint = $('#hint'), clock = $('#world-clock')
const clockHand = $('#clock-hand')
clock.style.setProperty('--dusk',clockAngle(daySeconds)+'deg')
clockHand.style.setProperty('--hand-angle',clockAngle(daySeconds)+'deg')
const inspector=npcInspector($('#npc-inspector'))
const commandMenu=npcCommandMenu($('#npc-command-menu'),message=>send(message),()=>canvas.requestPointerLock(),id=>chatPanel.startConversation(id))
let commandSequence,commandStatusTimer,followPending=false,followContextUntil=0
function showCommandStatus(message,ok=false) {
  const status=$('#npc-command-status')
  status.textContent=message;status.dataset.error=String(!ok);status.hidden=false
  clearTimeout(commandStatusTimer)
  commandStatusTimer=setTimeout(()=>status.hidden=true,3500)
}
const editor=cityEditor()
const menu = generationMenu(message=>send(message),source=>{document.exitPointerLock();reset();editor.open(source)})
let vehicles = [], currentWorld, openDoors=new Set(), offLights=new Set(), occupiedSeats=new Set()
let curtainMasks=new Map(),openFridges=new Set(),televisions=new Set()
let dormantOccupied=new Set(),activeNpcStates=[]
let renderer, view, p, overhead = false, gait, others, npcTracks, send
let last = 0, received = 0, host = false, seed
let worldTime = daySeconds, drawnTime = daySeconds, clockReceive = 0, lastClockTick = -1
let walkingView = 0, flightView = 1
const motion = cameraMotion()
const meter = frameMeter()
const options = graphics(resize)
const traffic = {down:0,up:0}
let dev
const roster=npcRosterPanel($('#npc-navigation-status'),{
  onOpen(){inspector.close();commandMenu.close(false);document.exitPointerLock();reset()},
  onSelect(){
    if(!dev.options.nav)$('#nav').click()
    // Route selection does not change camera mode; M remains manual.
  },
  onFollow(record){
    inspector.close();commandMenu.close(false)
    if(overhead)setOverhead(false)
    reset()
    if(send({type:'playerFollow',action:'start',target:record.id})) {
      followPending=true;showFollowStatus('Finding a safe spot near '+record.name)
    } else showCommandStatus('Disconnected · cannot follow')
  },
  onStats(record){inspector.showStats(record.id,activeNpcStates)},
  onClear(){if(dev.options.nav)$('#nav').click()},
  onRoute:selection=>view?.syncRoute(selection),
  onPositions:positions=>view?.syncResidentIndicators(positions),
  routeEnabled:()=>dev?.options.nav===true
})
function showFollowStatus(message) {
  const status=$('#player-follow-status')
  status.hidden=!message
  const text=message?message+' · Right-click to stop':''
  if(status.textContent!==text)status.textContent=text
  document.body.classList.toggle('following',!!message)
}
function stopFollowing() {
  if(!followPending&&!p?.following)return false
  if(send?.({type:'playerFollow',action:'stop'})) {
    followPending=false;keys.clear();showFollowStatus('Stopping follow')
  }
  return true
}
function setOverhead(value) {
  overhead=value
  document.body.classList.toggle('map',overhead)
  if(overhead)document.exitPointerLock()
  instructions()
  reset()
}
function resize() {
  const ratio = devicePixelRatio*options.scale/100
  const limit = renderer.capabilities.maxTextureSize
  renderer.setDrawingBufferSize(innerWidth,innerHeight,Math.min(ratio,limit/innerWidth,limit/innerHeight))
  canvas.style.width = innerWidth+'px'
  canvas.style.height = innerHeight+'px'
}
const keys = new Set()
const chatPanel=playerChatPanel($('#nearby-chat'),{
  send:message=>send?.(message),releaseWorld(){document.exitPointerLock();reset()},
  focusWorld(){document.activeElement?.blur();reset();instructions()},
  onEngage(){inspector.close();commandMenu.close(false);roster.hide();if(overhead)setOverhead(false);reset();walkingView=0}
})
function transmit(jump=false) {
  if (p&&!chatPanel.engaged) send({type:'input',keys:[...keys],jump,yaw:p.yaw,pitch:p.pitch})
}
function reset() {
  last = 0
  if (p) motion.reset(p)
  keys.clear()
  transmit()
}
function instructions() {
  if (!p) return
  hint.textContent = overhead ? 'North up · M return · N residents · Shift+N markers' : 'Click the landscape to explore · N residents · Shift+N markers'
}
function enter(world,initial) {
  const nextView = landscape(world)
  currentWorld=world
  commandMenu.close(false)
  commandSequence=undefined;followPending=false;showFollowStatus(null)
  inspector.enter(world)
  roster.enter(world)
  chatPanel.enter()
  if(dev.options.nav)$('#nav').click()
  dormantOccupied=new Set((world.spawnNpcs??[]).filter(n=>n.lying).map(n=>n.lying.target+"/"+n.lying.slot))
  openDoors=new Set()
  offLights=new Set()
  curtainMasks=new Map()
  openFridges=new Set();televisions=new Set()
  occupiedSeats=new Set()
  worldTime = drawnTime = daySeconds
  lastClockTick = -1
  view?.dispose()
  view = nextView
  p = {...initial}
  gait = locomotion()
  others = remotePlayers()
  npcTracks = remotePlayers(new Set((world.population?.npcs??[]).filter(n=>n.species!=='human').map(n=>n.id)))
  activeNpcStates = []
  seed = world.seed
  editor.enter()
  menu.enter(world)
  dev.enter(world)
  reset()
  instructions()
}
function update(snapshot,id) {
  host = snapshot.host===id
  editor.sync({host,id,revision:snapshot.revision,job:snapshot.generation})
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
  const self=snapshot.players.find(person=>person.id===id)
  const {x,y,z,grounded,vehicleId,boardAs,door,fixture,elevator,seated,lying,point,workPose,work,yaw,pitch,following,teleport,autoElevator} = self
  motion.remember(p)
  dev.snapshot(snapshot,host)
  chatPanel.update(snapshot.localChat)
  view.syncTrafficSignals(snapshot.signalPhases)
  view.syncDoors(snapshot.openDoors)
  openDoors=new Set(snapshot.openDoors??[])
  offLights=new Set(snapshot.offLights??[])
  view.syncLights(snapshot.offLights)
  if(snapshot.openFridges!==undefined) {
    openFridges=new Set(snapshot.openFridges)
    televisions=new Set(snapshot.televisions??[])
    view.syncLiving(snapshot.openFridges,snapshot.lockedEntrances,snapshot.televisions)
  }
  if(snapshot.furniture!==undefined)view.syncFurniture(snapshot.furniture)
  if(snapshot.litter!==undefined)view.syncLitter(snapshot.litter)
  const curtainChanges=[]
  for(const [key,mask] of snapshot.curtains??[]) if(curtainMasks.get(key)!==mask) {curtainMasks.set(key,mask);curtainChanges.push([key,mask])}
  if(curtainChanges.length) view.syncCurtains(curtainChanges)
  const profile=dev.profiling(),occupancyStart=profile?performance.now():0
  occupiedSeats=new Set([...dormantOccupied,...(snapshot.npcReservedWork??[]),...(snapshot.npcReservedOverrides??[]),...[...snapshot.players,...(snapshot.npcs??[])].map(player=>player.seated??player.lying??player.work).filter(Boolean).map(pose=>pose.target+'/'+pose.slot)])
  const tracksStart=profile?performance.now():0
  npcTracks.update(snapshot.npcs??[])
  activeNpcStates=snapshot.npcs??[]
  inspector.update(activeNpcStates)
  if(profile)dev.profileNpcSnapshot(tracksStart-occupancyStart,performance.now()-tracksStart)
  worldTime = snapshot.worldTime
  clockReceive = performance.now()
  vehicles = snapshot.vehicles
  const result=self.commandResult
  if(result&&result.seq!==commandSequence) {
    commandSequence=result.seq
    if(result.kind==='playerFollow')followPending=false
    showCommandStatus(result.message,result.ok)
  }
  p.id = id
  const changed = vehicleId!==p.vehicleId
  const liftTransfer=!changed&&Math.abs(y-p.y)>2.5
  const jumped=teleport!==p.teleport&&teleport!==undefined
  const followChanged=!!p.following!==!!following
  const seatChanged=!!p.seated!==!!seated || !!p.lying!==!!lying
  const workChanged=!!p.working!==!!work
  Object.assign(p,{x,y,z,grounded,vehicleId,seated,lying,point,workPose,working:work,following,teleport,autoElevator,door,boardAs})
  if(work||following||autoElevator||jumped||self.chatting) {p.yaw=yaw;p.pitch=pitch}
  if(workChanged) {motion.reset(p);gait=locomotion()}
  if(seatChanged) {
    if(seated||lying) p.yaw=(seated??lying).yaw
    if(lying) p.pitch=1.2
    else if(seatChanged) p.pitch=0
    motion.reset(p)
    gait=locomotion()
  }
  if(liftTransfer||jumped||followChanged){motion.reset(p);gait=locomotion();keys.clear()}
  if(following)showFollowStatus('Following '+following.name+(following.state&&following.state!=='Following'?' · '+following.state.replace(/^Following · /,''):''))
  else if(!followPending)showFollowStatus(null)
  p.elevator=elevator
  if (changed) {
    gait = locomotion()
    reset()
  }
  const flight = $('#flight')
  let message = elevator || (door ? 'Click · '+door+' '+(fixture??'door') : boardAs ? 'Click · Board as '+boardAs : '')
  if (vehicleId) {
    const passenger = vehicles.some(v=>v.passenger===id)
    message = passenger ? 'Passenger　 Mouse · Look around　 ' :
      'Pilot　 WASD · Move　 Mouse · Steer　 Space · Climb　 Shift · Descend　 '
    message += grounded ? 'C · View　 Shift+N · Residents　 G · Settings　 B · Stats　 Click · Exit' : 'C · View　 Shift+N · Residents　 G · Settings　 B · Stats　 Land to exit'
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
  chatPanel.offline()
  commandMenu.close(false)
  commandSequence=undefined;followPending=false;showFollowStatus(null)
  $('#action-hint').hidden = true
  roster.offline()
  $('#flight').hidden = true
  document.body.classList.remove('flying')
  host = false
  document.exitPointerLock()
  editor.offline()
  menu.offline()
  dev.offline()
  $('#session').textContent = 'Offline'
  clock.removeAttribute('title')
  clock.setAttribute('aria-label','Game clock unavailable')
  hint.textContent = full ? 'Island full · Retrying…' : 'Reconnecting…'
}
function leftClick(event) {
  if(chatPanel.engaged)return
  if (p && !p.following && !followPending && !p.autoElevator && !overhead && !menu.open && !commandMenu.open && !roster.open) {
    if(document.pointerLockElement) {
      if(p.working) {send({type:'action',action:'stopWork'});return}
      if(p.seated||p.lying) {send({type:'action',action:p.lying?'getUp':'standUp'});return}
      const activation=proximityActivation(p)
      if(activation==='exitVehicle') {send({type:'interact'});return}
      const hit=!p.vehicleId&&walkingView===0?aimedInteraction(currentWorld,p,openDoors):null
      // A real aimed fixture takes priority over the nearby door or vehicle.
      // Otherwise honour the proximity prompt before an NPC behind it.
      if(!hit&&activation){transmit();send({type:'interact'});return}
      const npc=view.pickNpc(0,0)
      if(npc&&(!hit||npc.distance<Math.hypot(hit.slot.anchor[0]-p.x,hit.slot.anchor[1]-p.y-1.7,hit.slot.anchor[2]-p.z))&&inspector.select(npc.id,activeNpcStates))return
      if(p.vehicleId || walkingView!==0) return
      if(hit) {
        transmit()
        const {object,slot}=hit
        if(occupiedSeats.has(object.id+'/'+slot.id)) return
        const action=slot.jobRole?'work':object.model==='television'?(televisions.has(object.id)?'turnOff':'turnOn'):['kitchenBin','outdoorBin'].includes(object.model)?'use':object.model==='refrigerator'?(openFridges.has(object.id)?'close':'open'):object.model==='curtain'?(curtainClosed(currentWorld.seed,object,curtainMasks)?'open':'close'):object.model==='lightSwitch'?(offLights.has(object.circuit)?'turnOn':'turnOff'):slot.exercise?'exercise':slot.pose==='lying'?(object.model==='bed'?'lieDown':slot.actions.includes('sleep')?'sleep':'lieDown'):'sit'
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
  if(chatPanel.engaged)return
  if(stopFollowing())return
  if(!p||overhead||menu.open||roster.open)return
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
// Capture right-click before the usual world command menu, including when
// the mouse is unlocked or a resident/stats panel is open.
document.addEventListener('mousedown',event=>{
  if(event.button===2&&stopFollowing()){followContextUntil=performance.now()+1000;event.preventDefault();event.stopPropagation()}
},true)
document.addEventListener('contextmenu',event=>{
  if(followPending||p?.following||performance.now()<(followContextUntil??0))event.preventDefault()
},true)
bindWorldMouse(canvas,leftClick,rightClick)
document.onpointerlockchange = () => {
  reset()
  document.body.classList.toggle('locked',!!document.pointerLockElement)
  instructions()
}
document.onpointerlockerror = () => hint.textContent = 'Mouse capture failed · Click again to retry'
window.onblur = reset
document.onmousemove = event => {
  if (!p || !document.pointerLockElement || overhead || chatPanel.engaged || p.working || p.following || followPending || p.autoElevator) return
  p.yaw -= event.movementX*options.sensitivity*.00002
  p.pitch = Math.min(1.54,Math.max(-1.54,p.pitch-event.movementY*options.sensitivity*.00002))
}
document.onkeydown = event => {
  if(chatPanel.engaged) {
    if(event.code==='Escape'){event.preventDefault();chatPanel.finish()}
    else if(performanceShortcut(event)){event.preventDefault();dev.toggle()}
    else if(settingsShortcut(event)){event.preventDefault();dev.toggleSettings()}
    return
  }
  if(chatPanel.contains(event.target)){
    if(event.code==='Escape'){event.target.blur();reset()}
    return
  }
  if(p&&!menu.open&&!roster.open&&!commandMenu.open&&!overhead&&event.code==='KeyT'){
    event.preventDefault();chatPanel.focus();return
  }
  if(commandMenu.open){if(event.code==='Escape'){event.preventDefault();commandMenu.close()}return}
  if (!p || menu.open || event.repeat) return
  if(residentMarkersShortcut(event)){event.preventDefault();roster.togglePositions();return}
  if(roster.open) {
    if(event.code==='Escape'||event.code==='KeyN'&&event.target!==$('#npc-roster-filter')){
      event.preventDefault();if(roster.menuOpen)roster.dismissMenu();else roster.hide()
    }
    return
  }
  if (event.code==='KeyN') {event.preventDefault();roster.show();return}
  if (event.code==='KeyX') {inspector.close();return}
  if (performanceShortcut(event)) {
    event.preventDefault()
    dev.toggle()
    return
  }
  if (settingsShortcut(event)) {event.preventDefault();dev.toggleSettings();return}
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
  if (event.code==='KeyM') {
    setOverhead(!overhead)
  }
  if (!p || !document.pointerLockElement || overhead || followPending || p.following || p.autoElevator) return
  if(p.elevator&&/^Digit[1-9]$/.test(event.code)){send({type:'elevatorFloor',floor:Number(event.code.slice(-1))-1});return}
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
const renderDue=frameLimiter()
frames.port1.onmessage = frame
function frame() {
  const uncapped = dev.options.uncapped && p && !document.hidden
  if (uncapped) frames.port2.postMessage(null)
  else requestAnimationFrame(frame)
  const now = performance.now()
  if(!renderDue(now,options.frameCap,uncapped))return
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
  if(document.pointerLockElement && !chatPanel.engaged && !overhead && !p.vehicleId && !p.following && !followPending) {
    if(p.working) actionText=p.working.role+' · '+p.working.state+' · Click or move to stop'
    else if(p.lying) actionText=p.lying.sleeping?'Sleeping · Click or move to wake up':'Click or move · Get up'
    else if(p.seated) actionText=p.seated.exercise?'Working out · Click or move to stop':'Click or move · Stand up'
    else if(walkingView===0) {
      const hit=aimedInteraction(currentWorld,p,openDoors)
      if(hit) actionText=hit.slot.jobRole?(occupiedSeats.has(hit.object.id+'/'+hit.slot.id)?hit.slot.jobRole+' · Occupied':'Click · Work as '+hit.slot.jobRole):hit.object.model==='television'?(televisions.has(hit.object.id)?'Click · Turn TV off':'Click · Turn TV on'):['kitchenBin','outdoorBin'].includes(hit.object.model)?'Click · Use garbage bin':hit.object.model==='refrigerator'?(openFridges.has(hit.object.id)?'Click · Close refrigerator':'Click · Open refrigerator'):hit.object.model==='curtain'?(curtainClosed(currentWorld.seed,hit.object,curtainMasks)?'Click · Open curtain':'Click · Close curtain'):hit.object.model==='lightSwitch' ?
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
  const profile=dev.beginFrame()
  const otherPoses=others.sample(alpha,dt)
  view.draw(renderer,avatar,overhead,options,playerView,otherPoses,vehicles,dt,dev.options,drawnTime,
    (fullRate,counts,distantRate,sleepCache)=>npcTracks.sample(alpha,dt,fullRate,counts,distantRate,sleepCache))
  if (uncapped) renderer.getContext().flush()
  $('#coords').textContent = ['x','y','z'].map(k=>k.toUpperCase()+' '+avatar[k].toFixed(1)).join('   ')+' m'
  if(profile)profile.total=performance.now()-now
  dev.frame(ms,renderer,view,traffic,profile)
}
try {
  renderer = createRenderer(canvas)
  dev = performancePanel(count=>view.stress(count),renderer.getContext(),enabled=>send({type:'npcStream',enabled}),enabled=>send({type:'npcDelta',enabled}),enabled=>send?.({type:'profiling',enabled}),hz=>send?.({type:'npcHz',hz}),(id,revision)=>send?.({type:'trafficInspect',id,revision}),()=>setOverhead(true),id=>{
    if(!roster.locate(id))return false
    setOverhead(true);return true
  },radius=>send?.({type:'pedestrianStopRadius',radius}),enabled=>send?.({type:'restingNpcEvents',enabled}),(vehicle,level)=>send?.({type:'trafficSpeed',vehicle,level}),(rule,enabled)=>send?.({type:'trafficRule',rule,enabled}),seconds=>send?.({type:'trafficSignalTiming',seconds}),enabled=>send?.({type:'separatedNpcDecisions',enabled}),enabled=>send?.({type:'snapshotWorker',enabled}))
  $('#nav').addEventListener('change',event=>roster.showRoute(event.target.checked))
  setInterval(()=>{roster.poll();inspector.poll()},400)
  window.onresize = resize
  window.onresize()
  send = session({enter,update,offline,traffic,npcStreaming:()=>dev.options.npcStreaming,npcDelta:()=>dev.options.npcDelta,profiling:dev.profiling,profileMessage:dev.profileMessage})
  setInterval(()=>{ if (document.pointerLockElement) transmit() },1000/30)
  requestAnimationFrame(frame)
} catch (error) {
  hint.textContent = 'WebGL 2 unavailable · Check browser graphics settings'
  console.error(error)
}
