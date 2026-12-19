import * as T from 'three'

import { contactShadow } from '../rig-parts.js'
export { joint, oval, piece, profile, strip } from '../rig-parts.js'

// The meshes attach to rigid joints. Both appearances use the same posing code.
export function articulatedPerson(root,body,chest,head,limbs) {
  const hipHeight = body.position.y
  const {shadow,projectShadow} = contactShadow(root)

  function pose(p,firstPerson,terrain,time=0) {
    const {phase=0,forward=0,side=0,air=0,pitch=0} = p
    const speed = Math.hypot(forward,side)
    const run = T.MathUtils.clamp((speed-5)/5,0,1)
    const weight = Math.min(1,speed/4)*(1-air)
    const swing = Math.sin(phase)
    root.position.set(p.x,p.y,p.z)
    root.rotation.y = p.yaw
    head.visible = !firstPerson
    head.rotation.x = pitch*.47
    projectShadow(terrain)
    chest.rotation.y = .11*weight*swing
    chest.rotation.x = -.05*weight-.16*run-.09*air
    chest.position.y = .004*Math.sin(time*2.6)
    body.position.y = hipHeight-(.11+.07*run)*weight*swing*swing+.018*run
    for (const {s,hip,knee,foot,shoulder,elbow} of limbs) {
      const stride = s*swing*weight
      const lift = Math.max(0,s*Math.cos(phase))*weight
      const bend = lift*(.65+.56*run)+air*(.86+.29*s)
      hip.rotation.x = stride*forward/(speed||1)*(.56+.34*run)+bend*.48+air*s*.34
      hip.rotation.z = stride*side/(speed||1)*.48
      knee.rotation.x = -bend
      foot.rotation.x = -hip.rotation.x+bend*.79
      shoulder.rotation.z = s*(.105+air*.68+Math.abs(side)*.02)
      shoulder.rotation.x = -stride*(forward<0?-1:1)*(.54+.31*run)-.13+air*(.32-s*.46)
      elbow.rotation.x = .21+.28*weight+.63*run+air*.42
    }
  }
  function sit(p,pilot,firstPerson=false) {
    root.position.set(0,0,0)
    root.rotation.y = 0
    shadow.visible = false
    head.visible = !firstPerson
    head.rotation.x = p.pitch*.35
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
  return {root,pose,sit,shadow}
}
