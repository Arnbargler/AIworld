import { edge, grid } from './client/ground.js'

function ease(t) {
  const a = Math.min(1,Math.max(0,t))
  return a*a*(3-2*a)
}

// Store the distance to the union of the clockwise pavement and lot polygons.
// Each polygon only visits the part of the heightmap it can influence.
function footprintDistances(polygons,minX,minZ,cols,rows,spacing,reach) {
  const distances = new Float32Array(cols*rows).fill(reach**2)
  for (const polygon of polygons) {
    const xs = polygon.map(p=>p.x), zs = polygon.map(p=>p.z)
    const firstCol = Math.max(0,Math.ceil((Math.min(...xs)-reach-minX)/spacing))
    const lastCol = Math.min(cols-1,Math.floor((Math.max(...xs)+reach-minX)/spacing))
    const firstRow = Math.max(0,Math.ceil((Math.min(...zs)-reach-minZ)/spacing))
    const lastRow = Math.min(rows-1,Math.floor((Math.max(...zs)+reach-minZ)/spacing))
    const sides = polygon.map(({x,z},i)=>{
      const next = polygon[(i+1)%polygon.length], dx = next.x-x, dz = next.z-z
      return {x,z,dx,dz,length2:dx*dx+dz*dz}
    })
    for (let j=firstRow;j<=lastRow;j++) for (let i=firstCol;i<=lastCol;i++) {
      const k = j*cols+i
      if (!distances[k]) continue
      const x = minX+i*spacing, z = minZ+j*spacing
      let inside = true, nearest = distances[k]
      for (const side of sides) {
        const u = x-side.x, v = z-side.z
        if (side.dx*v-side.dz*u>0) inside = false
        const t = Math.max(0,Math.min(1,(u*side.dx+v*side.dz)/side.length2))
        nearest = Math.min(nearest,(u-t*side.dx)**2+(v-t*side.dz)**2)
      }
      distances[k] = inside ? 0 : nearest
    }
  }
  return distances
}

// Grade all accepted sites against the same original terrain. Overlapping
// aprons blend together while the level cores take precedence.
export function gradeBuildingTerrain(heights,levels,pads) {
  if (!pads.length) return
  const {stride,spacing} = grid(heights)
  const index = (x,z)=>(z+edge)/spacing*stride+(x+edge)/spacing
  const weights = new Float64Array(heights.length)
  const grades = new Float64Array(heights.length)

  for (const {x,y,z,hx,hz,apron,polygons} of pads) {
    const sample = Math.ceil(apron/2/spacing)*spacing
    let cut = 0
    for (const dx of [-hx-sample,0,hx+sample]) for (const dz of [-hz-sample,0,hz+sample]) {
      if (Math.abs(x+dx)>edge || Math.abs(z+dz)>edge) continue
      const i = index(x+dx,z+dz)
      if (!levels[i] && heights[i]>0) cut = Math.max(cut,Math.abs(y-heights[i]))
    }
    const width = Math.min(apron*2,apron+2*cut)
    // A terrain triangle that touches pavement must stay flat at all
    // three vertices, even if some lie just outside the footprint.
    const support = polygons ? Math.SQRT2*spacing : 0
    const reach = Math.ceil((width+support)/spacing)*spacing
    const minX = Math.max(-edge,x-hx-reach), maxX = Math.min(edge,x+hx+reach)
    const minZ = Math.max(-edge,z-hz-reach), maxZ = Math.min(edge,z+hz+reach)
    const cols = (maxX-minX)/spacing+1, rows = (maxZ-minZ)/spacing+1
    const distances = polygons && footprintDistances(polygons,minX,minZ,cols,rows,spacing,width+support)
    for (let pz=minZ;pz<=maxZ;pz+=spacing) {
      const dz = Math.max(0,Math.abs(pz-z)-hz)
      for (let px=minX;px<=maxX;px+=spacing) {
        const i = index(px,pz)
        if (levels[i] || heights[i]<=0 || weights[i]===Infinity) continue
        const dx = Math.max(0,Math.abs(px-x)-hx)
        const k = (pz-minZ)/spacing*cols+(px-minX)/spacing
        const distance = distances ? Math.max(0,Math.sqrt(distances[k])-support) : Math.hypot(dx,dz)
        if (!distance) {
          weights[i] = Infinity
          grades[i] = y
          continue
        }
        if (distance>=width) continue

        // Fade into the coast and keep the parking area and NPC lineup
        // on the graded spawn surface.
        const spawnDistance = Math.max(Math.abs(px)-16,24-pz,pz-48,0)
        const coast = 1-ease(distance/apron)*(1-ease(heights[i]/8))
        const influence = (1-ease(distance/width))*coast*ease(spawnDistance/8)
        // For one pad this yields exactly its influence. With several
        // pads the strongest weight dominates near its own core.
        if (influence===1) {
          weights[i] = Infinity
          grades[i] = y
          continue
        }
        const weight = influence/(1-influence)
        weights[i] += weight
        grades[i] += weight*y
      }
    }
  }
  for (let i=0;i<heights.length;i++) {
    if (weights[i]) heights[i] = weights[i]===Infinity ? grades[i] :
      Math.fround((heights[i]+grades[i])/(1+weights[i]))
  }
}
