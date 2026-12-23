// Proximity activation is the old server-authoritative interact action.
// Aimed furniture has its own validated action, and the first unlocked
// click is still reserved for pointer capture by the caller.
export function proximityActivation(p) {
  if(p.vehicleId)return p.grounded?'exitVehicle':null
  if(p.elevator||p.door)return 'fixture'
  if(p.boardAs)return 'boardVehicle'
  return null
}

// Do not consume a letter intended for chat, a search or a form control.
function panelShortcut(event,code) {
  return event.code===code&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&
    !event.target?.isContentEditable&&!['TEXTAREA','SELECT'].includes(event.target?.tagName)&&
    (event.target?.tagName!=='INPUT'||['checkbox','radio','button','range'].includes(event.target.type))
}

export const performanceShortcut=event=>panelShortcut(event,'KeyB')
export const settingsShortcut=event=>panelShortcut(event,'KeyG')

export const residentMarkersShortcut=event=>!!event.shiftKey&&panelShortcut(event,'KeyN')
