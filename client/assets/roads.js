import * as T from 'three'
import { roadWidth, sidewalkWidth } from '../settings.js'

function rectangle(x,z,angle,length,width,offset=0) {
  const c = Math.cos(angle), s = Math.sin(angle), u = length/2, v = width/2
  return [[-u,-v],[-u,v],[u,v],[u,-v]].map(([a,b])=>[
    x+c*a-s*(b+offset), z+s*a+c*(b+offset)
  ])
}

// Subtract a clockwise rectangle from a convex polygon. Each edge releases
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

// Bake pavement, sidewalks and paint into one indexed mesh.
export function villageRoads(villages) {
  const positions = [], colors = [], indices = []
  const asphalt = new T.Color(0x51585b), concrete = new T.Color(0xbfbdb3)
  const paint = new T.Color(0xf3ca65), edge = new T.Color(0xd4d2bc)
  for (const {y,roads,paths,parking=[]} of villages) {
    const heading = r=>r.angle??(r.vertical ? Math.PI/2 : 0)
    const pavement = roads.map(r=>rectangle(r.x,r.z,heading(r),r.length,roadWidth))
    function add(polygon,color,lift=0) {
      const first = positions.length/3
      for (const [x,z] of polygon) {
        positions.push(x,y+lift,z)
        colors.push(color.r,color.g,color.b)
      }
      for (let i=2;i<polygon.length;i++) indices.push(first,first+i-1,first+i)
    }
    for (const path of paths) add(rectangle(path.x,path.z,heading(path),path.length,1.55),concrete)
    // Render parking only in older plans that still contain it.
    for (const p of parking) add(rectangle(p.x,p.z,Math.PI/2-p.angle,5,2.7),concrete)
    roads.forEach((road,i)=>{
      add(pavement[i],asphalt)
      const {x,z,length} = road
      const angle = heading(road), half = length/2
      const crossings = pavement.filter((_,j)=>i!==j)
      function strip(width,color,offset=0,lift=0,start=-half,end=half) {
        const mid = (start+end)/2
        const shape = rectangle(x+Math.cos(angle)*mid,z+Math.sin(angle)*mid,
          angle,end-start,width,offset)
        const pieces = crossings.reduce((parts,crossing)=>parts.flatMap(p=>outside(p,crossing)),[shape])
        for (const piece of pieces) add(piece,color,lift)
      }
      for (const side of [-1,1]) {
        strip(sidewalkWidth,concrete,side*(roadWidth/2+sidewalkWidth/2))
        strip(.1,edge,side*(roadWidth/2-.18),.014)
      }
      for (let start=-half+1;start+2<half;start+=5) strip(.13,paint,0,.018,start,start+2)
    })
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setIndex(indices)
  const mesh = new T.Mesh(geometry,new T.MeshStandardMaterial({
    vertexColors:true,flatShading:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2
  }))
  mesh.name = 'village-roads'
  mesh.receiveShadow = true
  return mesh
}
