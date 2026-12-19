import * as T from 'three'
import { articulatedPerson, joint, oval, piece, profile, strip } from './rig.js'

const skin=0xb96b46, ink=0x1b2834, gold=0xf7ae41, cream=0xffedce

function face(parent,{hair}) {
  const head = joint(parent,0,.635,-.01)
  piece(head,skin,profile([
    [0,.061,.066,-.043],[.038,.103,.11,-.025],[.116,.129,.138],
    [.195,.13,.136],[.253,.102,.109],[.278,.062,.072]
  ],16))
  oval(head,hair,0,.227,.021,.148,.11,.148,10,5)
  oval(head,hair,0,.151,.088,.128,.118,.076,8,5)
  oval(head,hair,-.039,.251,-.071,.119,.078,.097,10,5).rotation.z=.22
  oval(head,skin,0,.091,-.136,.023,.028,.024)
  oval(head,0x783d35,0,.053,-.134,.032,.005,.005,6,3)
  for (const side of [-1,1]) {
    const eye = joint(head,side*.052,.128,-.124)
    eye.rotation.y = -side*Math.PI/8
    oval(eye,cream,0,0,0,.025,.017,.007,6,3)
    oval(eye,ink,0,0,-.006,.012,.015,.005,6,3)
    oval(eye,hair,0,.034,.001,.032,.007,.008,6,3).rotation.z=side*.1
  }
  return head
}

function limb(body,chest,s,{pants,boot,jacket,trim}) {
  const hip = joint(body,s*.1,0)
  piece(hip,pants,profile([[-.439,.077,.08],[-.37,.087,.091],[-.1,.106,.12],[.03,.092,.102]]))
  const knee = joint(hip,0,-.414)
  knee.name = s<0 ? "leftKnee" : "rightKnee"
  oval(knee,pants,0,0,0,.08,.08,.079)
  piece(knee,pants,profile([[-.406,.059,.065],[-.23,.072,.079,.01],[-.12,.084,.091,.01],[0,.076,.078]]))
  piece(knee,ink,profile([[-.405,.064,.07],[-.36,.066,.071]]))
  const foot = joint(knee,0,-.405)
  piece(foot,boot,profile([[-.077,.077,.15,-.05],[-.039,.079,.149,-.05],[.012,.069,.097,-.006],[.047,.061,.072]],8))
  piece(foot,cream,profile([[-.101,.075,.148,-.05],[-.074,.08,.154,-.05]],8))

  const shoulder = joint(chest,s*.235,.466)
  oval(shoulder,jacket,0,0,0,.095,.089,.105)
  piece(shoulder,jacket,profile([[-.315,.076,.076],[-.108,.094,.102],[0,.092,.102]]))
  piece(shoulder,gold,profile([[-.142,.095,.101],[-.112,.096,.104]]))
  const elbow = joint(shoulder,0,-.302)
  oval(elbow,jacket,0,0,0,.078,.083,.077)
  piece(elbow,jacket,profile([[-.24,.056,.062],[-.09,.078,.081],[0,.077,.078]]))
  piece(elbow,trim,profile([[-.266,.058,.06],[-.224,.063,.067]]))
  oval(elbow,skin,0,-.326,0,.047,.087,.059)
  return {s,hip,knee,foot,shoulder,elbow}
}

export function explorer(appearance={}) {
  const {hair=0x32252a,top:jacket=0x197c80,trim=0x104e59,pants=0x354358,shoes:boot=0x394455}=appearance
  const palette={hair,jacket,trim,pants,boot}
  const root = new T.Group()
  const body = joint(root,0,.92)
  const chest = joint(body,0,0)
  oval(body,pants,0,.012,0,.203,.126,.14)
  piece(chest,jacket,profile([[.025,.209,.146],[.14,.194,.134],[.37,.241,.152],
    [.474,.25,.146],[.53,.204,.116],[.565,.116,.098]],10))
  piece(chest,trim,profile([[.01,.208,.146],[.063,.214,.152]]))
  piece(chest,skin,profile([[.5,.082,.082],[.69,.076,.076]]))
  piece(chest,gold,profile([[.528,.129,.126],[.58,.131,.12],[.6,.111,.103]]))
  strip(chest,trim,0,.289,-.145,.018,.48,.017)
  strip(chest,gold,0,.464,-.159,.023,.047,.012)
  strip(chest,cream,.129,.395,-.126,.079,.04,.017).rotation.y=-.5
  const head = face(chest,palette)
  head.name = "head"
  const limbs = [-1,1].map(s=>limb(body,chest,s,palette))
  return articulatedPerson(root,body,chest,head,limbs)
}
