import * as T from 'three'
import { contactShadow, joint, piece, profile } from '../rig-parts.js'

const down = new T.Vector3(0,-1,0)

// Lengthwise profiles use [z, halfWidth, halfHeight, centreY].
export function lengthProfile(rows,sides=10) {
  return profile(rows.map(([z,width,height,y=0])=>[z,width,height,-y]),sides).rotateX(Math.PI/2)
}

// Fit a tapered mesh between two joints. Axial positions are fractions of
// the distance to the next joint, with -1 at that joint and 0 at the pivot.
export function segment(parent,next,color,rows,sides=8) {
  const length = next.position.length()
  const mesh = piece(parent,color,profile(rows.map(([t,w,d])=>[t*length,w,d]),sides))
  mesh.quaternion.setFromUnitVectors(down,next.position.clone().normalize())
  return mesh
}

function leg(body,height,side,front,spec) {
  const {mount:[x,y,z],upper:[upperY,upperZ],lower:[lowerY,lowerZ],pawHeight,pawZ} = spec
  const name = side<0 ? 'left' : 'right'
  const upper = joint(body,side*x,y,z)
  upper.name = name+(front ? 'Shoulder' : 'Hip')
  const bend = joint(upper,0,upperY,upperZ)
  bend.name = name+(front ? 'Elbow' : 'Stifle')
  const ankle = joint(bend,0,lowerY,lowerZ)
  ankle.name = name+(front ? 'Wrist' : 'Hock')
  const paw = joint(ankle,0,pawHeight-height-y-upperY-lowerY,pawZ)
  paw.name = name+(front ? 'Forepaw' : 'Hindpaw')
  return {side,front,upper,bend,ankle,paw}
}

/**
 * Rigid quadruped joints in metres, with the animal facing negative Z.
 * Species supply their own meshes and proportions. The rig resolves the
 * final leg segment from each paw's sole height so standing paws meet y=0.
 */
export function quadruped({height,neckAt,headAt,fore,hind,tailAt,tailLengths,tailPitch,shadowSize}) {
  const root = new T.Group()
  const body = joint(root,0,height)
  body.name = 'body'
  const neck = joint(body,...neckAt)
  neck.name = 'neck'
  const head = joint(neck,...headAt)
  head.name = 'head'

  const legs = [-1,1].flatMap(side=>[leg(body,height,side,true,fore),leg(body,height,side,false,hind)])
  let parent = body
  const tail = tailLengths.map((length,i)=>{
    const pivot = joint(parent,...(i===0 ? tailAt : [0,0,tailLengths[i-1]]))
    pivot.name = 'tail'+(i+1)
    pivot.rotation.x = tailPitch[i]
    parent = pivot
    return {pivot,length}
  })
  const {shadow,projectShadow} = contactShadow(root,...shadowSize)

  function pose(p,firstPerson,terrain) {
    const {x,y,z,yaw,forward=0,phase=0,pitch=0,lookYaw=0,tailYaw=0} = p
    root.position.set(x,y,z)
    root.rotation.y = yaw
    head.visible = !firstPerson
    neck.rotation.x = pitch*.34
    head.rotation.set(pitch*.54,lookYaw,0)

    const weight = Math.min(1,Math.abs(forward)/2)
    const direction = Math.sign(forward)
    body.position.y = height+weight*.018*(1-Math.cos(phase*2))
    for (const {side,front,upper,bend,ankle,paw} of legs) {
      // Opposite diagonal pairs swing together.
      const step = phase+(front===(side>0) ? 0 : Math.PI)
      const swing = Math.sin(step)*direction*weight
      const lift = Math.max(0,Math.cos(step))*weight
      upper.rotation.x = .36*swing
      bend.rotation.x = (front ? -.64 : .52)*lift
      ankle.rotation.x = (front ? -.18 : -.39)*lift
      paw.rotation.x = -upper.rotation.x-bend.rotation.x-ankle.rotation.x
    }
    for (const [i,{pivot}] of tail.entries()) pivot.rotation.y = tailYaw/(i+1)
    projectShadow(terrain)
  }

  return {root,body,neck,head,legs,tail,shadow,pose}
}
