// Component bounds live in the same local metres as the assembled mesh.
// Static boxes, railings and panes follow module placement automatically.
function bounds({position:[x,y,z],scale:[w,h,d],tilt=0,yaw=0,shape}) {
  const c = Math.abs(Math.cos(tilt)), s = Math.abs(Math.sin(tilt))
  const u = Math.abs(Math.cos(yaw)), v = Math.abs(Math.sin(yaw))
  const width = w*c+h*s, height = h*c+w*s
  // Gables are authored from the base of their triangular end.
  const bottom = (shape==='gable' || shape==='shed-gable') ? y : y-height/2
  return {x,z,hx:(width*u+d*v)/2,hz:(width*v+d*u)/2,bottom,top:bottom+height}
}

// Conservative top of the authored model, including pitched roofs, trim
// and projecting tower details. Compute once per model, not per site/frame.
export function modelTop(design) {
  return [...design.parts,...design.panes].reduce((top,p)=>Math.max(top,bounds(p).top),0)
}

function touches(box,x,z,radius) {
  const dx = Math.max(0,Math.abs(x-box.x)-box.hx)
  const dz = Math.max(0,Math.abs(z-box.z)-box.hz)
  return dx*dx+dz*dz < radius*radius
}

// Skid height is the reference. Approximate the cabin and main rotor with
// separate cylinders so a low obstacle can clear the rotor but hit a skid.
export function aircraftHit(box,x,y,z) {
  if (y>=box.top || y+2.68<=box.bottom) return false
  return (y+2.5>box.bottom && touches(box,x,z,1.6)) ||
    (y+2.4<box.top && touches(box,x,z,3.6))
}

export function flightGeometry(design) {
  const solids = [], pads = []
  for (const piece of [...design.parts,...design.panes]) {
    if (piece.flight==='paint') continue
    const box = bounds(piece)
    if (piece.flight==='landing') pads.push(box)
    else solids.push(box)
  }
  return {
    blocks(x,y,z) {
      return solids.some(box=>aircraftHit(box,x,y,z))
    },
    landing(x,z) {
      let height
      for (const pad of pads) {
        if (Math.abs(x-pad.x)<=pad.hx && Math.abs(z-pad.z)<=pad.hz)
          height = Math.max(height??-Infinity,pad.top)
      }
      return height
    }
  }
}
