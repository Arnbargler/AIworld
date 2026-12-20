// Data only. A slot is a semantic contact point, not a solved avatar pose.
// Approach points are on the floor; facing is a horizontal unit vector.
export const interactionActions=Object.freeze([
  'sit','standUp','lieDown','sleep','getUp','use','inspect','cook',
  'turnOn','turnOff','open','close','work','exercise'
])

export function interactionObject(id,model,slots,initialState={}) {
  if (!id || !model || !slots.length || new Set(slots.map(s=>s.id)).size!==slots.length)
    throw new RangeError('Invalid interaction object '+id)
  for (const slot of slots) {
    const vector=p=>Array.isArray(p) && p.length===3 && p.every(Number.isFinite)
    if (!slot.id || !['standing','seated','lying'].includes(slot.pose) ||
        !vector(slot.anchor) || (slot.exit!==undefined && !vector(slot.exit)) || !vector(slot.facing) || slot.facing[1]!==0 ||
        Math.abs(Math.hypot(...slot.facing)-1)>1e-8 ||
        !slot.actions.length || slot.actions.some(a=>!interactionActions.includes(a)) ||
        !slot.approaches.length || slot.approaches.some(p=>!vector(p)))
      throw new RangeError('Invalid interaction slot '+id+'/'+slot.id)
  }
  return {id,model,slots,initialState:{...initialState}}
}

// Transform contact and floor approach positions together. Rotation also
// affects facing, but translation never does. Explicit placement names scope
// child IDs; the coordinate fallback is independent of array ordering.
export function placeInteractions(objects=[],{x=0,y=0,z=0,turn=0,yaw,prefix=''}={}) {
  const c=yaw===undefined ? [1,0,-1,0][turn] : Math.cos(yaw)
  const s=yaw===undefined ? [0,1,0,-1][turn] : Math.sin(yaw)
  const vector=([u,h,v])=>[c*u+s*v,h,c*v-s*u]
  const point=p=>{const [u,h,v]=vector(p);return [x+u,y+h,z+v]}
  return objects.map(o=>({...o,id:prefix?prefix+'/'+o.id:o.id,
    initialState:{...o.initialState},
    slots:o.slots.map(slot=>({...slot,actions:[...slot.actions],
      anchor:point(slot.anchor),facing:vector(slot.facing),
      approaches:slot.approaches.map(point),...(slot.roundPoints?{roundPoints:slot.roundPoints.map(point)}:{}),...(slot.exit?{exit:point(slot.exit)}:{})}))}))
}

export function placementId(name,x,z,turn) {
  return name+'@'+x+','+z+','+turn
}
