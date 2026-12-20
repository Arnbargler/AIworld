import * as T from 'three'

// Bake the original opaque, flat-shaded parts once into a single rigid-skinned
// mesh. Each vertex is weighted 100% to its nearest animated joint: no new
// deformation, animation, or per-frame geometry work. Static descendants
// (eyes, cargo pockets, accessories, etc.) travel with that joint.
export function batchNpcBody(model) {
  const {root,shadow,joints}=model
  if(!joints) return
  const body=joints[0],jointIndex=new Map(joints.map((joint,i)=>[joint,i]))
  root.updateMatrixWorld(true)
  const inverse=root.matrixWorld.clone().invert()
  const positions=[],normals=[],colors=[],indices=[],skinIndices=[],skinWeights=[]
  const transform=new T.Matrix4(),normalMatrix=new T.Matrix3()
  const vertex=new T.Vector3(),normal=new T.Vector3(),center=new T.Vector3()
  const parts=[]
  root.traverse(part=>{if(part.isMesh&&part!==shadow&&!part.userData.poseAccessory) parts.push(part)})
  let radius=0
  for(const part of parts) {
    let joint=part.parent
    while(joint&&!jointIndex.has(joint)) joint=joint.parent
    if(!joint) throw Error('NPC body part has no animated joint')
    const {geometry,material}=part
    if(!geometry.attributes.normal) geometry.computeVertexNormals()
    const {position,normal:sourceNormal,color}=geometry.attributes
    const tint=material.vertexColors?color:null
    const {r,g,b}=material.color,offset=positions.length/3,id=jointIndex.get(joint)
    transform.multiplyMatrices(inverse,part.matrixWorld)
    normalMatrix.getNormalMatrix(transform)
    center.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(inverse)
    // The body-space sphere covers every possible rigid joint rotation;
    // only its centre follows the animated hip height. A small margin
    // also covers the chest's existing breathing motion.
    let reach=0
    for(let pivot=joint;pivot!==body;pivot=pivot.parent) reach+=pivot.position.length()
    for(let i=0;i<position.count;i++) {
      vertex.fromBufferAttribute(position,i).applyMatrix4(transform)
      normal.fromBufferAttribute(sourceNormal,i).applyNormalMatrix(normalMatrix)
      positions.push(vertex.x,vertex.y,vertex.z)
      normals.push(normal.x,normal.y,normal.z)
      colors.push(r*(tint?.getX(i)??1),g*(tint?.getY(i)??1),b*(tint?.getZ(i)??1))
      skinIndices.push(id,0,0,0)
      skinWeights.push(1,0,0,0)
      radius=Math.max(radius,reach+vertex.distanceTo(center))
    }
    const index=geometry.index
    for(let i=0;i<(index?.count??position.count);i++) indices.push(offset+(index?index.getX(i):i))
  }

  // Bind real Three.js bones to the existing pose pivots; the shared humanoid
  // controller still drives its original groups, including pointing and bed
  // poses. The skeleton consumes their transforms directly.
  const bones=joints.map(joint=>{
    const bone=new T.Bone()
    joint.add(bone)
    return bone
  })
  for(const part of parts) {
    part.removeFromParent()
    part.geometry.dispose()
    part.material.dispose()
  }
  const prune=node=>{
    for(const child of [...node.children]) {
      prune(child)
      if(!child.children.length&&child.isGroup&&!jointIndex.has(child)) child.removeFromParent()
    }
  }
  prune(root)

  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('skinIndex',new T.Uint8BufferAttribute(skinIndices,4))
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(skinWeights,4))
  geometry.setIndex(indices)
  const mesh=new T.SkinnedMesh(geometry,new T.MeshStandardMaterial({vertexColors:true,flatShading:true}))
  mesh.name='NPC body batch'
  mesh.receiveShadow=true
  root.add(mesh)
  root.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones),root.matrixWorld)
  mesh.boundingSphere=new T.Sphere(body.position.clone(),radius+.02)
  for(const key of ['pose','sit']) {
    const pose=model[key]
    model[key]=(...args)=>{
      pose(...args)
      mesh.boundingSphere.center.copy(body.position)
    }
  }
  return mesh
}
