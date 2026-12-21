// The inspector remains read-only; this compact menu is available from
// the same picking path, including the gyro cockpit and chase camera.
export function npcCommandMenu(panel,send,restore) {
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
  $('#npc-command-close').onclick=()=>close()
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
