import * as T from 'three'
import { grid,edge } from './ground.js'
import { focalPixels,distanceTier } from './geometry-lod.js'

// Reduce only nearly planar, visually uniform patches. Dense edges on every
// block (including tile boundaries) meet the original grid exactly, so no
// T-junctions or skirts are needed when neighbouring tiles use different LOD.
export function terrainLodIndices(heights,colors,x0,z0,x1,z1,step) {
  const {stride}=grid(heights),out=[]
  const id=(x,z)=>z*stride+x
  function full(x,z,w,h) {
    for(let j=z;j<z+h;j++)for(let i=x;i<x+w;i++) {
      const a=id(i,j),b=a+stride
      out.push(a,b,a+1,b+1,a+1,b)
    }
  }
  for(let z=z0;z<z1;z+=step)for(let x=x0;x<x1;x+=step) {
    const w=Math.min(step,x1-x),h=Math.min(step,z1-z)
    if(w<3||h<3){full(x,z,w,h);continue}
    const start=id(x,z),base=heights[start],dx=(heights[id(x+w,z)]-base)/w,dz=(heights[id(x,z+h)]-base)/h
    let planar=true
    for(let j=0;j<=h&&planar;j++)for(let i=0;i<=w;i++) {
      const v=id(x+i,z+j)
      // Retain coastlines, graded road edges, and biome/material transitions.
      // A 5 mm tolerance bounds the difference between the original and fan
      // surface to 1 cm even at intersections of their two triangulations.
      if(Math.abs(heights[v]-(base+dx*i+dz*j))>.005||
        (colors&&[0,1,2].some(c=>Math.abs(colors[v*3+c]-colors[start*3+c])>.025))) {planar=false;break}
    }
    if(!planar){full(x,z,w,h);continue}
    const center=id(x+Math.floor(w/2),z+Math.floor(h/2)),border=[]
    for(let j=0;j<h;j++)border.push(id(x,z+j))
    for(let i=0;i<w;i++)border.push(id(x+i,z+h))
    for(let j=h;j>0;j--)border.push(id(x+w,z+j))
    for(let i=w;i>0;i--)border.push(id(x+i,z))
    for(let i=0;i<border.length;i++)out.push(center,border[i],border[(i+1)%border.length])
  }
  return new Uint32Array(out)
}
export function terrainGeometryLod(land,heights) {
  const {cells,stride,spacing}=grid(heights),width=Math.ceil(125/spacing)
  const root=new T.Group(),tiles=[]
  root.name='terrain geometry LOD'
  for(let z=0;z<cells;z+=width)for(let x=0;x<cells;x+=width) {
    const endX=Math.min(cells,x+width),endZ=Math.min(cells,z+width)
    let low=Infinity,high=-Infinity
    for(let j=z;j<=endZ;j++)for(let i=x;i<=endX;i++) {
      const y=heights[j*stride+i];low=Math.min(low,y);high=Math.max(high,y)
    }
    const bounds=new T.Box3(new T.Vector3(x*spacing-edge,low,z*spacing-edge),new T.Vector3(endX*spacing-edge,high,endZ*spacing-edge))
    const geometries=[1,4,8].map(step=>{
      const geometry=new T.BufferGeometry()
      for(const [key,value] of Object.entries(land.geometry.attributes))geometry.setAttribute(key,value)
      geometry.setIndex(new T.BufferAttribute(terrainLodIndices(heights,land.geometry.attributes.color?.array,x,z,endX,endZ,step),1))
      geometry.boundingBox=bounds
      geometry.boundingSphere=bounds.getBoundingSphere(new T.Sphere())
      return geometry
    })
    const mesh=new T.Mesh(geometries[0],land.material);mesh.receiveShadow=true
    root.add(mesh);tiles.push({mesh,geometries,bounds,tier:0})
  }
  let result={near:0,medium:0,far:0,skipped:0,triangles:0}
  return {root,select(camera,enabled,height) {
    root.visible=enabled&&camera.isPerspectiveCamera
    result={near:0,medium:0,far:0,skipped:0,triangles:0}
    if(!root.visible)return
    const focal=focalPixels(camera,height)
    for(const tile of tiles) {
      const {mesh,geometries,bounds}=tile
      const distance=bounds.distanceToPoint(camera.position)
      tile.tier=distanceTier(distance,focal,tile.tier,12,5,45)
      mesh.geometry=geometries[tile.tier]
      result[['near','medium','far'][tile.tier]]++
      result.triangles+=mesh.geometry.index.count/3
      result.skipped+=(geometries[0].index.count-mesh.geometry.index.count)/3
    }
  },stats:()=>result,visitGeometries(visit) {
    // Include inactive variants in buffer memory diagnostics and disposal.
    for(const tile of tiles)for(const geometry of tile.geometries)visit(geometry)
  }}
}
