import { shadowNormals } from '../shadow-normals.js'
import * as T from 'three'
import { edge, grid, ground } from '../ground.js'
import { dirtPathWidth } from '../settings.js'
import { roadStrip } from './road-surface.js'

function clip(polygon,triangle) {
  for (const [i,[x,z]] of triangle.entries()) {
    if (!polygon.length) break
    const [u,v] = triangle[(i+1)%3]
    const distance = p=>(u-x)*(p[1]-z)-(v-z)*(p[0]-x)
    let a = polygon.at(-1), da = distance(a)
    const inside = []
    for (const b of polygon) {
      const db = distance(b)
      if ((da>0)!==(db>0)) {
        const t = da/(da-db)
        inside.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])
      }
      if (db<=0) inside.push(b)
      a = b
      da = db
    }
    polygon = inside
  }
  return polygon
}

export function dirtPathMesh(paths,heights) {
  const {spacing,cells} = grid(heights)
  const positions = [], indices = []
  const cell = x=>Math.max(0,Math.min(cells-1,Math.floor((x+edge)/spacing)))
  // Split the path at the same edges and diagonals as the terrain so
  // it follows every slope at every supported grid spacing.
  function cover(polygon) {
    const xs = polygon.map(p=>p[0]), zs = polygon.map(p=>p[1])
    const lastX = cell(Math.max(...xs)), lastZ = cell(Math.max(...zs))
    for (let j=cell(Math.min(...zs));j<=lastZ;j++) for (let i=cell(Math.min(...xs));i<=lastX;i++) {
      const x = i*spacing-edge, z = j*spacing-edge
      const a = [x,z], b = [x,z+spacing], c = [x+spacing,z], d = [x+spacing,z+spacing]
      for (const triangle of [[a,b,c],[c,b,d]]) {
        const local = clip(polygon,triangle)
        if (local.length<3) continue
        const first = positions.length/3
        for (const [x,z] of local) positions.push(x,ground(heights,x,z),z)
        for (let k=2;k<local.length;k++) indices.push(first,first+k-1,first+k)
      }
    }
  }
  for (const {points} of paths) for (let i=1;i<points.length;i++) {
    const [x,z] = points[i-1], [u,v] = points[i]
    const length = Math.hypot(u-x,v-z)
    if (length) cover(roadStrip({x:(x+u)/2,z:(z+v)/2,angle:Math.atan2(v-z,u-x),length},dirtPathWidth))
    if (i===points.length-1) continue
    const radius = dirtPathWidth/2
    cover(Array.from({length:8},(_,j)=>{
      const angle = -j*Math.PI/4
      return [u+radius*Math.cos(angle),v+radius*Math.sin(angle)]
    }))
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setIndex(indices)
  shadowNormals(geometry)
  const mesh = new T.Mesh(geometry,new T.MeshStandardMaterial({
    color:0x967956,roughness:1,flatShading:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2
  }))
  mesh.name = 'dirt-paths'
  mesh.receiveShadow = true
  return mesh
}
