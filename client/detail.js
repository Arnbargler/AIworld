import * as T from 'three'
import { grid, edge } from './ground.js'
import { part } from './assets/shapes.js'
import { model } from './assets/models.js'

// Reuse the exact surface vertices and diagonals. Each tile gets a conservative
// bounding box so Three can skip terrain outside the camera and shadow frusta.
export function terrainTiles(land,heights) {
  const {cells,spacing,stride} = grid(heights)
  const group = new T.Group()
  const width = Math.ceil(125/spacing)
  for (let j=0;j<cells;j+=width) for (let i=0;i<cells;i+=width) {
    const endX = Math.min(i+width,cells), endZ = Math.min(j+width,cells)
    const index = new Uint32Array((endX-i)*(endZ-j)*6)
    let cursor = 0, low = Infinity, high = -Infinity
    for (let z=j;z<=endZ;z++) {
      for (let x=i;x<=endX;x++) {
        const y = heights[z*stride+x]
        low = Math.min(low,y)
        high = Math.max(high,y)
      }
      if (z===endZ) break
      const offset = (z*cells+i)*6, length = (endX-i)*6
      index.set(land.geometry.index.array.subarray(offset,offset+length),cursor)
      cursor += length
    }
    const geometry = new T.BufferGeometry()
    for (const [key,value] of Object.entries(land.geometry.attributes)) geometry.setAttribute(key,value)
    geometry.setIndex(new T.BufferAttribute(index,1))
    geometry.boundingBox = new T.Box3(new T.Vector3(i*spacing-edge,low,j*spacing-edge),
      new T.Vector3(endX*spacing-edge,high,endZ*spacing-edge))
    geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new T.Sphere())
    const mesh = new T.Mesh(geometry,land.material)
    mesh.receiveShadow = true
    group.add(mesh)
  }
  return group
}

const foliage = {pine:0x347957,oak:0x65923b,birch:0x88ac52}
const small = new Set(['grass','flowers','reeds','bush'])

// Keep instancing across the island. Repack only after moving ten metres.
export function sceneryDetail(group) {
  let last, active = false
  const batches = []
  for (const mesh of [...group.children]) {
    const color = foliage[mesh.name]
    if (!color && !small.has(mesh.name)) continue
    let far
    if (color) {
      const parts = [part('box',0x644331,.09,.55,.09,0,.24,0),
        part(mesh.name==='pine'?'cone':'bud',color,.82,.78,.82,0,.61,0)]
      far = new T.InstancedMesh(model(mesh.name,0,parts),mesh.material,mesh.count)
      far.visible = false
      far.receiveShadow = true
      group.add(far)
    }
    mesh.computeBoundingSphere()
    if (far) far.boundingSphere = mesh.boundingSphere.clone()
    batches.push({mesh,far,matrices:mesh.instanceMatrix.array.slice(),colors:mesh.instanceColor.array.slice()})
  }
  return (p,enabled)=>{
    if (enabled===active && (!enabled || Math.hypot(p.x-last.x,p.y-last.y,p.z-last.z)<10)) return false
    active = enabled
    last = {x:p.x,y:p.y,z:p.z}
    for (const {mesh,far,matrices,colors} of batches) {
      mesh.count = 0
      if (far) far.count = 0
      const range = far ? 180 : 100
      for (let i=0;i<matrices.length;i+=16) {
        const dx = matrices[i+12]-p.x, dy = matrices[i+13]-p.y, dz = matrices[i+14]-p.z
        const target = enabled && dx*dx+dy*dy+dz*dz>range*range ? far : mesh
        if (!target) continue
        const slot = target.count++
        target.instanceMatrix.array.set(matrices.subarray(i,i+16),slot*16)
        if (target===mesh) mesh.instanceColor.array.set(colors.subarray(i/16*3,i/16*3+3),slot*3)
      }
      mesh.instanceColor.needsUpdate = true
      mesh.instanceMatrix.needsUpdate = true
      if (far) {
        far.instanceMatrix.needsUpdate = true
        far.visible = far.count>0
      }
    }
    return true
  }
}
