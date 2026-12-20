import * as T from 'three'

// One tiny vertex-coloured mesh, allocated only for a character who actually
// sweeps. Keeping it outside the skinned body also allows existing animation
// LOD and body batching to work unchanged.
function broomMesh() {
  const positions=[],normals=[],colors=[]
  for(const [color,w,h,d,y] of [
    [0xa77a43,.032,1.44,.032,.79],
    [0x704930,.34,.065,.095,.085],
    [0xc9a96b,.32,.085,.105,.025]
  ]) {
    const box=new T.BoxGeometry(w,h,d),g=box.toNonIndexed(),c=new T.Color(color)
    g.translate(0,y,0)
    positions.push(...g.attributes.position.array)
    normals.push(...g.attributes.normal.array)
    for(let i=0;i<g.attributes.position.count;i++) colors.push(c.r,c.g,c.b)
    box.dispose();g.dispose()
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const broom=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,flatShading:true}))
  broom.name='Sweeping broom';broom.userData.poseAccessory=true
  return broom
}

// Analytic two-joint arm aim. The hands follow fixed grips on the same broom;
// feet use the ordinary slow walking gait. All scratch vectors are reused.
export function sweepingPose(root,body,chest,limbs) {
  let broom
  const up=new T.Vector3(0,1,0),down=new T.Vector3(0,-1,0),axis=new T.Vector3()
  const target=new T.Vector3(),direction=new T.Vector3(),bend=new T.Vector3()
  const upper=new T.Vector3(),lower=new T.Vector3(),inverse=new T.Quaternion()
  function aim({s,shoulder,elbow},grip) {
    chest.worldToLocal(root.localToWorld(target.copy(broom.position).addScaledVector(axis,grip)))
    direction.copy(target).sub(shoulder.position)
    const a=-elbow.position.y,b=a+.015
    const distance=T.MathUtils.clamp(direction.length(),.05,a+b-.005)
    direction.normalize()
    bend.set(s,-.45,.3).addScaledVector(direction,-bend.dot(direction)).normalize()
    const along=(a*a+distance*distance-b*b)/(2*distance)
    upper.copy(direction).multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-along*along)))
    lower.copy(direction).multiplyScalar(distance).sub(upper).normalize()
    shoulder.quaternion.setFromUnitVectors(down,upper.normalize())
    elbow.quaternion.setFromUnitVectors(down,lower.applyQuaternion(inverse.copy(shoulder.quaternion).invert()))
  }
  return {
    hide(){if(broom) broom.visible=false},
    pose(time) {
      if(!broom) {broom=broomMesh();root.add(broom)}
      broom.visible=true
      const swing=Math.sin(time*4)
      const height=body.position.y+limbs[0].shoulder.position.y
      broom.position.set(.26*swing,.035,-.64)
      axis.set(-.16*swing,1,.31).normalize()
      broom.quaternion.setFromUnitVectors(up,axis)
      chest.rotation.x=.09
      chest.rotation.y=.08*swing
      const high=Math.min(1.4,height-.10)
      for(const limb of limbs) aim(limb,high-(limb.s<0?0:.20))
    }
  }
}
