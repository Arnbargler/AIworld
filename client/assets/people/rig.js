import * as T from 'three'

import { contactShadow } from '../rig-parts.js'
export { joint, oval, piece, profile, strip } from '../rig-parts.js'

// The meshes attach to rigid joints. Both appearances use the same posing code.
export function articulatedPerson(root,body,chest,head,limbs) {
  const hipHeight = body.position.y
  const {shadow,projectShadow} = contactShadow(root)
  for(const {s,shoulder,elbow} of limbs) {
    shoulder.name=s<0?'leftShoulder':'rightShoulder'
    elbow.name=s<0?'leftElbow':'rightElbow'
  }

  // Shared floor-seated pose, independent of the vehicle seat rig. The
  // resolved seat anchor is the surface, not a hip coordinate.
  function seatedPose(p,firstPerson) {
    root.position.set(p.x,p.y,p.z)
    root.rotation.y=p.seated.yaw
    head.visible=!firstPerson
    head.rotation.set(p.pitch*.35,Math.atan2(Math.sin(p.yaw-p.seated.yaw),Math.cos(p.yaw-p.seated.yaw))*.7,0)
    shadow.visible=false
    body.rotation.set(0,0,0)
    body.position.y=p.seated.height+.06
    chest.position.y=0
    chest.rotation.set(.02,0,0)
    for(const {hip,knee,foot,shoulder,elbow} of limbs) {
      hip.rotation.set(Math.PI/2,0,0)
      knee.rotation.x=-Math.PI/2
      foot.rotation.x=0
      shoulder.rotation.set(.34,0,0)
      elbow.rotation.x=.95
    }
  }

  // A simple supine pose: rotate the whole articulated body around its
  // hip pivot. The head points toward the authored headboard, face up.
  function lyingPose(p,firstPerson) {
    root.position.set(p.x,p.y,p.z)
    root.rotation.y=p.lying.yaw+Math.PI
    body.position.y=p.lying.height+.12
    body.rotation.set(Math.PI/2,0,0)
    head.visible=!firstPerson
    head.rotation.set(0,0,0)
    chest.position.y=0
    chest.rotation.set(0,0,0)
    shadow.visible=false
    for(const {hip,knee,foot,shoulder,elbow,s} of limbs) {
      hip.rotation.set(0,0,0)
      knee.rotation.set(0,0,0)
      foot.rotation.set(0,0,0)
      shoulder.rotation.set(0,0,s*.08)
      elbow.rotation.set(.06,0,0)
    }
  }

  const down=new T.Vector3(0,-1,0), aim=new T.Vector3(), pointing=new T.Quaternion()
  function pointLeft(p) {
    const gesture=p.point
    if(!gesture?.weight) return
    const {shoulder,elbow}=limbs.find(limb=>limb.s<0)
    shoulder.parent.worldToLocal(aim.fromArray(gesture.target))
    aim.sub(shoulder.position).normalize()
    pointing.setFromUnitVectors(down,aim)
    shoulder.quaternion.slerp(pointing,gesture.weight)
    elbow.rotation.x*=1-gesture.weight
  }
  function pose(p,firstPerson,terrain,time=0) {
    if(p.lying) {lyingPose(p,firstPerson);return}
    if(p.seated) {seatedPose(p,firstPerson);return}
    const {phase=0,forward=0,side=0,air=0,pitch=0} = p
    const speed = Math.hypot(forward,side)
    const run = T.MathUtils.clamp((speed-5)/5,0,1)
    const weight = Math.min(1,speed/4)*(1-air)
    const swing = Math.sin(phase)
    root.position.set(p.x,p.y,p.z)
    root.rotation.y = p.yaw
    head.visible = !firstPerson
    head.rotation.set(pitch*.47,0,0)
    projectShadow(terrain)
    chest.rotation.y = .11*weight*swing
    chest.rotation.x = -.05*weight-.16*run-.09*air
    chest.position.y = .004*Math.sin(time*2.6)
    body.rotation.set(0,0,0)
    body.position.y = hipHeight-(.11+.07*run)*weight*swing*swing+.018*run
    for (const {s,hip,knee,foot,shoulder,elbow} of limbs) {
      const stride = s*swing*weight
      const lift = Math.max(0,s*Math.cos(phase))*weight
      const bend = lift*(.65+.56*run)+air*(.86+.29*s)
      hip.rotation.x = stride*forward/(speed||1)*(.56+.34*run)+bend*.48+air*s*.34
      hip.rotation.z = stride*side/(speed||1)*.48
      knee.rotation.x = -bend
      foot.rotation.x = -hip.rotation.x+bend*.79
      shoulder.rotation.set(-stride*(forward<0?-1:1)*(.54+.31*run)-.13+air*(.32-s*.46),0,
        s*(.105+air*.68+Math.abs(side)*.02))
      elbow.rotation.x = .21+.28*weight+.63*run+air*.42
    }
    pointLeft(p)
  }
  function sit(p,pilot,firstPerson=false) {
    root.position.set(0,0,0)
    root.rotation.y = 0
    shadow.visible = false
    head.visible = !firstPerson
    head.rotation.set(p.pitch*.35,0,0)
    body.rotation.set(0,0,0)
    body.position.y = 0
    chest.position.y = 0
    chest.rotation.set(pilot ? -.08 : .03,0,0)
    for (const {hip,knee,foot,shoulder,elbow} of limbs) {
      hip.rotation.set(Math.PI/2,0,0)
      knee.rotation.x = -Math.PI/2
      foot.rotation.x = 0
      shoulder.rotation.set(pilot ? .45 : .24,0,0)
      elbow.rotation.x = pilot ? 1.15 : .95
    }
  }
  // Rig consumers may batch rigid geometry without replacing the joints.
  const joints=[body,chest,head,...limbs.flatMap(({hip,knee,foot,shoulder,elbow})=>[hip,knee,foot,shoulder,elbow])]
  return {root,pose,sit,shadow,joints}
}
