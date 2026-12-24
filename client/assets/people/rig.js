import * as T from 'three'

import { contactShadow } from '../rig-parts.js'
import { sweepingPose } from './sweeping.js'
import { walkAmount,walkBlend,walkLeg,walkSupport } from '../../walking-gait.js'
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
  function lookAtEvent(p,yaw) {
    if(!p.look||p.chat||p.gesture||p.workPose||p.point)return
    const dx=p.x-p.look[0],dz=p.z-p.look[2]
    const angle=Math.atan2(dx,dz)-yaw
    head.rotation.y=Math.max(-.95,Math.min(.95,Math.atan2(Math.sin(angle),Math.cos(angle))))
    head.rotation.x=Math.max(-.7,Math.min(.65,Math.atan2(p.look[1]-p.y-(p.seated?1.05:1.55),Math.max(.2,Math.hypot(dx,dz)))))
  }
  function seatedPose(p,firstPerson) {
    root.position.set(p.x,p.y,p.z)
    root.rotation.y=p.seated.yaw
    head.visible=!firstPerson
    head.rotation.set((p.pitch??0)*(p.chat?1:.35),Math.atan2(Math.sin(p.yaw-p.seated.yaw),Math.cos(p.yaw-p.seated.yaw))*(p.chat?1:.7),0)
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
      elbow.rotation.set(.95,0,0)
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
  let sweep,phone,furnitureMode,furniturePoseStart=0
  function gesturePose(p,time) {
    const left=limbs.find(l=>l.s<0),right=limbs.find(l=>l.s>0)
    const arm=(limb,x,z,bend)=>{limb.shoulder.rotation.set(x,0,z);limb.elbow.rotation.set(bend,0,0)}
    const phase=Math.sin(time*5)
    switch(p.gesture) {
      case 'wave':
        arm(right,0,1.9+.22*phase,1.05+.33*phase)
        break
      case 'watch':
        arm(left,.85,.34,1.6);head.rotation.x=-.46;head.rotation.y=.23
        break
      case 'phone':
        arm(left,.62,.2,1.62);arm(right,.71,-.17,1.45+.1*phase)
        head.rotation.x=-.54
        if(!phone) {
          phone=new T.Mesh(new T.BoxGeometry(.075,.13,.016),new T.MeshStandardMaterial({color:0x273a48}))
          phone.name='Phone';phone.userData.poseAccessory=true
          phone.position.set(0,-.23,-.045);left.elbow.add(phone)
        }
        phone.visible=true
        break
      case 'stretch':
        arm(left,2.6,-.35,.2);arm(right,2.6,.35,.2)
        chest.rotation.z=.12*Math.sin(time*2);head.rotation.x=.16
        break
      default:
        switch(p.workPose) {
          case 'wipe':
            arm(right,1.1,.16+.26*phase,.35);chest.rotation.x=.23;head.rotation.x=-.28;break
          case 'inspectShelf':
            head.rotation.set(.14+.23*phase,.28*Math.sin(time*1.6),0);break
          case 'stock':
            arm(left,1.08,-.12,.48);arm(right,1.15+.32*phase,.12,.65);head.rotation.x=.1;break
          case 'examinePatient':
            arm(right,.95+.12*phase,.08,.65);arm(left,.45,-.15,.45)
            chest.rotation.x=.22;head.rotation.x=-.3;break
          case 'computer':
            arm(left,.8,-.12,.97+.1*phase);arm(right,.8,.12,.97-.1*phase);head.rotation.x=-.19;break
          case 'carryFurniture':
            arm(left,.85,-.16,1.0);arm(right,.85,.16,1.0);chest.rotation.x=.08;break
          case 'pickupFurniture':
          case 'putDownFurniture': {
            const bend=Math.sin(Math.PI*T.MathUtils.clamp((time-furniturePoseStart)/1.2,0,1))
            arm(left,.85-.1*bend,-.16-.07*bend,1-.45*bend)
            arm(right,.85-.1*bend,.16+.07*bend,1-.45*bend)
            chest.rotation.x=.08+.40*bend;head.rotation.x=-.34*bend
            body.position.y=hipHeight-.14*bend
            for(const {hip,knee,foot} of limbs){hip.rotation.x=.36*bend;knee.rotation.x=-.72*bend;foot.rotation.x=.25*bend}
            break
          }
          case 'straighten':
            arm(left,1.1,-.19,.5);arm(right,1.1,.19,.5+.18*phase);chest.rotation.x=.27;head.rotation.x=-.2;break
        }
    }
  }
  function pose(p,firstPerson,terrain,time=0) {
    if(p.workPose!==furnitureMode){furnitureMode=p.workPose;furniturePoseStart=time}
    sweep?.hide()
    if(phone)phone.visible=false
    if(p.lying) {lyingPose(p,firstPerson);return}
    if(p.seated?.exercise) {
      const station=p.seated,phase=time*4+(p.x+p.z)*.23
      if(station.stance==='seated') {
        seatedPose(p,firstPerson)
        if(station.exercise==='exerciseBike') {
          chest.rotation.x=-.17
          for(const {s,hip,knee,foot,shoulder,elbow} of limbs) {
            const pedal=Math.sin(phase+s*Math.PI/2)
            hip.rotation.x=1.04+.43*pedal
            knee.rotation.x=-1.42-.44*pedal
            foot.rotation.x=.23*pedal
            shoulder.rotation.x=.75;elbow.rotation.x=.64
          }
        } else { // seated resistance/arm exercise
          for(const {shoulder,elbow} of limbs) {
            shoulder.rotation.x=.18+.27*(1+Math.sin(phase*.55))
            elbow.rotation.x=.85+.65*Math.sin(phase*.55)
          }
        }
      } else {
        // Reuse normal locomotion for a treadmill without changing the
        // authoritative position. Squats and mat stretches only pose joints.
        const walking=station.exercise==='treadmill'
        pose({...p,yaw:station.yaw,seated:null,phase,forward:walking?3.8:0,side:0,air:0},firstPerson,terrain,time)
        body.position.y+=station.height
        if(station.exercise==='squatRack') {
          const bend=.5+.5*Math.sin(phase*.5)
          body.position.y-=.34*bend
          chest.rotation.x=-.24*bend
          for(const {hip,knee,foot,shoulder,elbow} of limbs) {
            hip.rotation.x=.82*bend;knee.rotation.x=-1.48*bend;foot.rotation.x=.66*bend
            shoulder.rotation.x=.85;elbow.rotation.x=.65
          }
        } else if(station.exercise==='exerciseMat') {
          const stretch=Math.sin(phase*.37)
          chest.rotation.z=.22*stretch
          for(const {s,shoulder,elbow} of limbs) {
            shoulder.rotation.z=s*(.65+.57*(1+s*stretch))
            elbow.rotation.x=.32
          }
        }
      }
      return
    }
    if(p.seated) {seatedPose(p,firstPerson);gesturePose(p,time);lookAtEvent(p,p.seated.yaw);return}
    const {phase=0,forward=0,side=0,air=0,pitch=0} = p
    const speed = Math.hypot(forward,side)
    const run = T.MathUtils.clamp((speed-5)/5,0,1)
    const weight = Math.min(1,speed/4)*(1-air)
    const swing = Math.sin(phase)
    const walking=walkBlend(speed,forward)*(1-air), amount=walkAmount(speed)
    const counter=walking?Math.cos(phase):0
    let support=0
    root.position.set(p.x,p.y,p.z)
    root.rotation.y = p.yaw
    head.visible = !firstPerson
    head.rotation.set(pitch*(p.chat?1:.47),0,0)
    projectShadow(terrain)
    chest.rotation.y = .11*weight*swing
    chest.rotation.z = 0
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
      elbow.rotation.set(.21+.28*weight+.63*run+air*.42,0,0)
      if(walking>0) {
        walkLeg(phase,s,amount,hip,knee,foot,walking)
        // The existing rigid legs provide enough information to estimate
        // sole height. No IK, physics, or extra terrain samples.
        support=Math.max(support,walkSupport(hip,knee,foot,
          hip.rotation.x+knee.rotation.x+foot.rotation.x,
          hipHeight+knee.position.y+foot.position.y))
        const arm=-s*counter*.34*amount-.10
        shoulder.rotation.x+=(arm-shoulder.rotation.x)*walking
        const elbowBend=.19+amount*(.12-.08*s*counter)
        elbow.rotation.x+=(elbowBend-elbow.rotation.x)*walking
      }
    }
    if(walking>0) {
      const height=T.MathUtils.clamp(support,hipHeight-.14,hipHeight+.025)
      body.position.y+=(height-body.position.y)*walking
      // A gentle upper-body weight transfer and counter-rotation, keeping
      // the authoritative position and collision footprint unchanged.
      chest.rotation.y+=(.09*counter*amount-chest.rotation.y)*walking
      chest.rotation.z=.035*swing*amount*walking
      chest.rotation.x+=(-.035*amount-chest.rotation.x)*walking
    }
    lookAtEvent(p,p.yaw)
    if(p.pickup) {chest.rotation.x=.55;head.rotation.x=-.45;limbs[0].shoulder.rotation.x=-.65;return}
    if(p.workPose==='sweep') (sweep??=sweepingPose(root,body,chest,limbs)).pose(time)
    else if(p.gesture||p.workPose) gesturePose(p,time)
    else pointLeft(p)
  }
  function sit(p,pilot,firstPerson=false) {
    sweep?.hide()
    if(phone)phone.visible=false
    root.position.set(0,0,0)
    root.rotation.y = 0
    shadow.visible = false
    head.visible = !firstPerson
    head.rotation.set((p.pitch??0)*.35,0,0)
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
