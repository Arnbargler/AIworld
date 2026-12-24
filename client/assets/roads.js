import { shadowNormals } from '../shadow-normals.js'
import * as T from 'three'
import { roadWidth, sidewalkWidth } from '../settings.js'
import { roadStrip } from './road-surface.js'

// Subtract a clockwise convex polygon from a convex polygon. Each edge releases
// the part outside it and passes the remaining part to the next edge.
function outside(polygon,cut) {
  const pieces = []
  for (let i=0;i<cut.length && polygon.length;i++) {
    const [x,z] = cut[i], [u,v] = cut[(i+1)%cut.length]
    const distance = p=>(u-x)*(p[1]-z)-(v-z)*(p[0]-x)
    const inner = [], outer = []
    let a = polygon.at(-1), da = distance(a)
    for (const b of polygon) {
      const db = distance(b)
      if ((da>0)!==(db>0)) {
        const t = da/(da-db)
        const point = [a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]
        inner.push(point)
        outer.push(point)
      }
      if (db>0) outer.push(b)
      else inner.push(b)
      a = b
      da = db
    }
    if (outer.length>=3) pieces.push(outer)
    polygon = inner
  }
  return pieces
}

// Reject nonintersecting road bounds before polygon clipping. A segmented
// curve adds local cuts, not work against every other street in the city.
function bounds(points) {
  return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),
    Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))]
}
const overlap=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1]

// Bake pavement, sidewalks and paint into one indexed mesh.
export function villageRoads(villages) {
  const positions = [], colors = [], indices = []
  const asphalt = new T.Color(0x51585b), concrete = new T.Color(0xbfbdb3)
  const paint = new T.Color(0xf3ca65), edge = new T.Color(0xd4d2bc)
  for (const {y,roads,paths,parking=[],roadJoins=[],crosswalks=[]} of villages) {
    const heading = r=>r.angle??(r.vertical ? Math.PI/2 : 0)
    const axes = roads.map(r=>({...r,angle:heading(r)}))
    const pavement = [...axes.map(road=>roadStrip(road,roadWidth)),...roadJoins.map(j=>j.asphalt)]
    const boxes=pavement.map(bounds)
    const streetDistance=new Map()
    const zebra=new T.Color(0xe8e6dc)
    const crossingCuts=crosswalks.map(c=>roadStrip({...c,length:c.depth},roadWidth))
    const crossingBounds=crossingCuts.map(bounds)
    function add(polygon,color,lift=0) {
      const first = positions.length/3
      for (const [x,z] of polygon) {
        positions.push(x,y+lift,z)
        colors.push(color.r,color.g,color.b)
      }
      for (let i=2;i<polygon.length;i++) indices.push(first,first+i-1,first+i)
    }
    for (const path of paths) add(roadStrip({...path,angle:heading(path)},path.width??1.55),path.surface==='asphalt' ? asphalt : concrete)
    // Bevels and inside-corner chamfers share the existing batched road
    // mesh. Clip them against already covered surfaces; the extra asphalt
    // also clips the old sidewalk and white edge stripes below.
    if(roadJoins.length){
      const outer=[...axes.map(r=>roadStrip(r,roadWidth+2*sidewalkWidth)),...roadJoins.map(j=>j.outer)]
      const outerBoxes=outer.map(bounds)
      function uncovered(polys,cuts,cutBoxes,count=cuts.length){
        const box=bounds(polys.flat())
        for(let i=0;i<count&&polys.length;i++)if(overlap(box,cutBoxes[i]))
          polys=polys.flatMap(p=>outside(p,cuts[i]))
        return polys
      }
      for(const [i,join] of roadJoins.entries()){
        for(const poly of uncovered([join.asphalt],pavement,boxes,axes.length+i))add(poly,asphalt)
        const sidewalk=uncovered([join.outer],pavement,boxes)
        if(sidewalk.length)for(const poly of uncovered(sidewalk,outer,outerBoxes,axes.length+i))add(poly,concrete)
        if(join.chamfer){
          const [a,b]=join.chamfer.edge,dx=b[0]-a[0],dz=b[1]-a[1]
          const diagonal={x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,angle:Math.atan2(dz,dx),length:Math.hypot(dx,dz)}
          for(const poly of uncovered([roadStrip(diagonal,.1,.18)],crossingCuts,crossingBounds))add(poly,edge,.014)
        }
      }
    }
    // Render parking only in older plans that still contain it.
    for (const p of parking) add(roadStrip({...p,angle:Math.PI/2-p.angle,length:5},2.7),concrete)
    axes.forEach((road,i)=>{
      add(pavement[i],asphalt)
      const half = road.length/2
      const outer=bounds(roadStrip(road,roadWidth+2*sidewalkWidth))
      const crossings = pavement.filter((_,j)=>i!==j&&overlap(outer,boxes[j]))
      const nearbyCrossings=crossingCuts.filter((_,j)=>overlap(outer,crossingBounds[j]))
      function strip(width,color,offset=0,lift=0,start=-half,end=half) {
        const shape = roadStrip(road,width,offset,start,end)
        const cuts=color===paint||color===edge?[...crossings,...nearbyCrossings]:crossings
        const pieces = cuts.reduce((parts,crossing)=>parts.flatMap(p=>outside(p,crossing)),[shape])
        for (const piece of pieces) add(piece,color,lift)
      }
      for (const side of [-1,1]) {
        strip(sidewalkWidth,concrete,side*(roadWidth/2+sidewalkWidth/2))
        strip(.1,edge,side*(roadWidth/2-.18),.014)
      }
      if(road.street===undefined) {
        for (let start=-half+1;start+2<half;start+=5) strip(.13,paint,0,.018,start,start+2)
      } else {
        // Carry the 5 m dash phase across joined pieces, splitting a dash
        // at the miter rather than restarting it at every curve chord.
        const from=streetDistance.get(road.street)??0,to=from+road.length
        for(let n=Math.max(0,Math.floor((from-3)/5)+1);1+5*n<to;n++) {
          const a=1+5*n,b=a+2
          strip(.13,paint,0,.018,a<=from?-half:a-from-half,b>=to?half:b-from-half)
        }
        streetDistance.set(road.street,to)
      }
    })
    for(const c of crosswalks)for(let b=-roadWidth/2+.38;b<roadWidth/2-.1;b+=.85)
      add(roadStrip({...c,length:c.depth},.45,b),zebra,.022)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setIndex(indices)
  shadowNormals(geometry)
  const mesh = new T.Mesh(geometry,new T.MeshStandardMaterial({
    vertexColors:true,flatShading:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2
  }))
  mesh.name = 'village-roads'
  mesh.receiveShadow = true
  return mesh
}
