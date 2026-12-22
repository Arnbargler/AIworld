import { residentCommandRange } from './interaction-ranges.js'

// Pointer lock delivers real mouse-button presses to the canvas. Do not
// use contextmenu to open commands: it can arrive after mouse capture has
// changed, and may not arrive at all under pointer lock.
export function bindWorldMouse(canvas,leftClick,rightClick) {
  canvas.addEventListener('click',event=>{
    if(event.button===0)leftClick(event)
  })
  canvas.addEventListener('mousedown',event=>{
    if(event.button!==2)return
    event.preventDefault()
    event.stopPropagation()
    rightClick(event)
  })
  canvas.addEventListener('contextmenu',event=>event.preventDefault())
  canvas.addEventListener('auxclick',event=>{
    if(event.button===2)event.preventDefault()
  })
}

// Command proximity is measured from the authoritative player pose, not
// the chase camera or the much larger inspection/name-tag picking range.
export function nearbyCommandResidents(states,player,range=residentCommandRange) {
  return new Map(states.filter(n=>Math.hypot(n.x-player.x,n.y-player.y,n.z-player.z)<=range)
    .map(n=>[n.id,n]))
}

// The inspector remains read-only; this compact menu is available from
// the same picking path, including the gyro cockpit and chase camera.
export function npcCommandMenu(panel,send,restore,chat) {
  let target,wasLocked=false
  const $=id=>panel.querySelector(id)
  function close(restoreLock=true) {
    if(!target)return
    target=null;panel.hidden=true
    if(restoreLock&&wasLocked){document.activeElement?.blur();restore()}
    wasLocked=false
  }
  for(const button of panel.querySelectorAll('button[data-command]'))button.onclick=()=>{
    if(target)send({type:'npcCommand',target:target.id,action:button.dataset.command})
    close()
  }
  $('#npc-command-chat').onclick=()=>{
    const id=target?.id
    close(false) // Chat needs the released mouse for typing.
    if(id)chat?.(id)
  }
  $('#npc-command-close').onclick=()=>close()
  panel.addEventListener('contextmenu',event=>event.preventDefault())
  return {get open(){return !!target},close,show(record,state,x,y,locked,issuer) {
    target=record;wasLocked=locked
    $('#npc-command-name').textContent=record.name
    const following=state.command?.phase==='following'
    $('#npc-command-follow').disabled=following&&state.command.leader===issuer
    $('#npc-command-stop').disabled=!following
    panel.hidden=false
    const rect=panel.getBoundingClientRect()
    panel.style.left=Math.max(8,Math.min(innerWidth-rect.width-8,x+10))+'px'
    panel.style.top=Math.max(8,Math.min(innerHeight-rect.height-8,y+10))+'px'
    if(locked)document.exitPointerLock()
  }}
}
