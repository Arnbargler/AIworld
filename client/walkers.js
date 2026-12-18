import * as T from 'three'
import { explorer } from './assets/people/explorer.js'
import { ground } from './ground.js'

export function walkers(world) {
  const root = new T.Group()
  const terrain = (x,z)=>ground(world.heights,x,z)
  const update = walkerBatches(root,world.walkers,terrain)
  return {root,update}
}

// Pose one explorer repeatedly. Each instance keeps a copy of its part's
// final world transform, including all rotations inherited from the joints.
function walkerBatches(root,sites,terrain) {
  const person = explorer()
  const parts = []
  person.root.traverse(part=>{
    if (!part.isMesh || part===person.shadow) return
    const mesh = new T.InstancedMesh(part.geometry,part.material,sites.length)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.receiveShadow = part.receiveShadow
    mesh.frustumCulled = false // Cull whole walkers before filling the batches.
    root.add(mesh)
    parts.push({part,mesh})
  })

  // Each contact shadow bends to its own patch of terrain, so combine the
  // deformed vertices in one dynamic buffer instead of instancing a flat disc.
  const shadow = person.shadow
  const source = shadow.geometry.attributes.position
  const positions = new T.BufferAttribute(new Float32Array(sites.length*source.count*3),3)
  positions.setUsage(T.DynamicDrawUsage)
  const indices = []
  for (let i=0;i<sites.length;i++) {
    for (const index of shadow.geometry.index.array) indices.push(i*source.count+index)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',positions)
  geometry.setIndex(indices)
  const shadows = new T.Mesh(geometry,shadow.material)
  shadows.frustumCulled = false
  root.add(shadows)

  const point = new T.Vector3(), bounds = new T.Sphere(new T.Vector3(),1.4)
  const frustum = new T.Frustum(), projection = new T.Matrix4()
  return (time,camera)=>{
    if (camera) {
      camera.updateMatrixWorld()
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    }
    let count = 0
    for (const site of sites) {
      const yaw = site.angle+time*.5
      const x = site.x+3*Math.cos(yaw), z = site.z-3*Math.sin(yaw)
      const y = terrain(x,z)
      bounds.center.set(x,y+.92,z)
      if (camera && !frustum.intersectsSphere(bounds)) continue
      person.pose({x,y,z,yaw,phase:time*5+site.angle,forward:1.5,side:0,air:0,pitch:0},false,terrain,time)
      person.root.updateMatrixWorld()
      for (const {part,mesh} of parts) mesh.setMatrixAt(count,part.matrixWorld)
      for (let i=0;i<source.count;i++) {
        point.fromBufferAttribute(source,i).applyMatrix4(shadow.matrixWorld)
        point.toArray(positions.array,(count*source.count+i)*3)
      }
      count++
    }
    for (const {mesh} of parts) {
      mesh.visible = count>0
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
    }
    shadows.visible = count>0
    geometry.setDrawRange(0,count*shadow.geometry.index.count)
    positions.needsUpdate = true
  }
}
