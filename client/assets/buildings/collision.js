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

// Pure metre-space segment/solid query for interaction line of sight. The
// world and simulation do not need a Three.js scene or vector objects.
export function sightBox(piece) {
  const {position,scale,yaw=0,tilt=0}=piece
  const box=bounds(piece),c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(tilt),v=Math.sin(tilt)
  const local=([x,y,z])=>{
    const a=x-position[0],b=y-position[1],d=z-position[2]
    const q=a*c-d*s
    return [q*u+b*v,b*u-q*v,a*s+d*c]
  }
  return (a,b)=>{
    const lo=[box.x-box.hx,box.bottom,box.z-box.hz],hi=[box.x+box.hx,box.top,box.z+box.hz]
    if(lo.some((n,i)=>Math.max(a[i],b[i])<n||Math.min(a[i],b[i])>hi[i])) return false
    const p=local(a),q=local(b),delta=q.map((n,i)=>n-p[i])
    const length=Math.hypot(...delta)
    if(length<=.024) return false
    let near=.012/length,far=1-near
    for(let i=0;i<3;i++) {
      const half=scale[i]/2
      if(Math.abs(delta[i])<1e-6) {
        if(Math.abs(p[i])>half) return false
      } else {
        const t1=(-half-p[i])/delta[i],t2=(half-p[i])/delta[i]
        near=Math.max(near,Math.min(t1,t2));far=Math.min(far,Math.max(t1,t2))
        if(near>=far) return false
      }
    }
    return near<far
  }
}
