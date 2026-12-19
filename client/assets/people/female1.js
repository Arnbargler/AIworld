import * as T from 'three'
import { articulatedPerson, joint, oval, piece, profile, strip } from './rig.js'

// Proportions and clothing based on docs/references/female1.png.
const skin = 0xedb08d, sole = 0x302c2a

function face(chest,{hair,darkerHair,ribbing,brow}) {
  const head = joint(chest,0,.59,-.006)
  head.name = 'head'
  piece(head,skin,profile([
    [0,.04,.047,-.032],[.032,.075,.077,-.019],[.084,.096,.095,-.002],
    [.143,.106,.102],[.198,.105,.099,.003],[.236,.076,.075,.006],[.25,.039,.044,.008]
  ],12))
  const cap = profile([
    [0,.114,.117,.007],[.203,.121,.116,.008],[.254,.105,.103,.013],[.279,.055,.054,.018]
  ],12)
  const hairline = [.19,.165,.138,.109,.082,.070,.070,.083,.110,.134,.155,.178]
  hairline.forEach((y,i)=>cap.attributes.position.setY(i,y))
  cap.computeVertexNormals()
  piece(head,hair,cap)

  const ponytail = profile([
    [0,.007,.011,.041],[.052,.031,.025,.054],[.128,.045,.037,.04],
    [.192,.053,.04,-.004],[.236,.031,.028,-.036]
  ],7)
  const tail = piece(head,darkerHair,ponytail,-.102,.014,.136)
  tail.rotation.z = -.36
  oval(head,ribbing,-.015,.21,.119,.032,.021,.031,6,2)

  piece(head,skin,profile([
    [.078,.014,.008,-.101],[.088,.018,.016,-.112],[.117,.012,.012,-.105],[.141,.009,.007,-.098]
  ],4))
  oval(head,0xa46148,0,.050,-.089,.021,.0045,.0065,6,2)
  for (const s of [-1,1]) {
    oval(head,skin,s*.101,.107,.014,.015,.027,.016,4,2)
    const eye = joint(head,s*.044,.126,-.094)
    eye.rotation.y = -s*.38
    oval(eye,0xffdfcb,0,0,-.001,.020,.010,.007,6,3)
    oval(eye,0x30241f,.001,-.0005,-.007,.009,.009,.003,6,2)
    strip(eye,brow,0,.019,-.002,.038,.007,.008).rotation.z = s*.12
  }
  return head
}

function limb(body,chest,s,{khaki,pocket,boot,teal,ribbing}) {
  const hip = joint(body,s*.091,0)
  piece(hip,khaki,profile([
    [-.428,.059,.065],[-.342,.067,.069],[-.16,.083,.087],[-.015,.088,.095],[.033,.084,.091]
  ],7))
  const cargo = joint(hip,s*.054,-.19,-.051)
  cargo.rotation.y = -s*.64
  piece(cargo,pocket,profile([[-.139,.039,.018],[-.117,.052,.029],[.015,.052,.029]],4))
  strip(cargo,khaki,0,.009,-.02,.109,.042,.021).rotation.z = s*.08
  const knee = joint(hip,0,-.415)
  knee.name = s<0 ? 'leftKnee' : 'rightKnee'
  oval(knee,khaki,0,0,0,.062,.069,.067,6,3)
  piece(knee,khaki,profile([
    [-.342,.058,.068],[-.301,.067,.074],[-.161,.069,.071],[-.073,.062,.066],[.012,.055,.062]
  ],7))
  const foot = joint(knee,0,-.37)
  piece(foot,boot,profile([
    [-.082,.066,.132,-.045],[-.041,.065,.13,-.046],[.01,.048,.059,-.011],[.065,.044,.05]
  ],6))
  piece(foot,sole,profile([[-.105,.067,.132,-.045],[-.082,.068,.133,-.045]],6))

  const shoulder = joint(chest,s*.185,.434)
  oval(shoulder,teal,0,0,0,.075,.073,.076,6,3)
  piece(shoulder,teal,profile([[-.286,.046,.051],[-.165,.061,.062],[-.066,.071,.074],[0,.067,.065]]))
  const elbow = joint(shoulder,0,-.279)
  oval(elbow,teal,0,0,0,.049,.054,.052,6,3)
  piece(elbow,teal,profile([[-.218,.036,.037],[-.154,.042,.047],[-.052,.051,.054],[0,.047,.051]]))
  piece(elbow,ribbing,profile([[-.237,.034,.037],[-.21,.038,.038]]))
  piece(elbow,skin,profile([
    [-.343,.024,.013,-.018],[-.308,.035,.023,-.01],[-.263,.035,.025],[-.229,.027,.024]
  ]))
  oval(elbow,skin,-s*.029,-.283,-.014,.014,.038,.013,5,2).rotation.z = -s*.26
  return {s,hip,knee,foot,shoulder,elbow}
}

export function female1(appearance={}) {
  const {hair=0x9b492b,top:teal=0x286168,trim:seam=0x43858b,pants:khaki=0x9b8159,shoes:boot=0x403a38}=appearance
  const shade=(color,factor)=>new T.Color(color).multiplyScalar(factor)
  const darkerHair=appearance.hair===undefined?0x77351f:shade(hair,.65)
  const brow=appearance.hair===undefined?0x57301f:shade(hair,.55)
  const ribbing=appearance.top===undefined?0x214d52:shade(teal,.68)
  const pocket=appearance.pants===undefined?0xa99067:shade(khaki,1.2)
  const palette={hair,darkerHair,brow,teal,seam,ribbing,khaki,pocket,boot}
  const root = new T.Group()
  root.name = 'Female1'
  const body = joint(root,0,.89)
  const chest = joint(body,0,0)
  piece(body,khaki,profile([[-.09,.127,.086],[-.034,.165,.109],[.072,.164,.114]],8))
  const jacket = [
    [.039,.168,.116],[.103,.169,.118],[.203,.125,.095],[.337,.155,.124],
    [.43,.198,.119],[.486,.159,.093],[.522,.066,.063]
  ]
  const jacketSides = 10
  piece(chest,teal,profile(jacket,jacketSides))
  piece(chest,ribbing,profile([jacket[0],[.069,.171,.118]],jacketSides))
  piece(chest,skin,profile([[.48,.05,.055],[.641,.052,.054]]))

  // The standing collar drops slightly where the jacket opens at the front.
  const collar = profile([[.484,.079,.066],[.579,.075,.066]],8)
  collar.attributes.position.setY(8,.54)
  collar.attributes.position.setY(15,.54)
  collar.computeVertexNormals()
  piece(chest,ribbing,collar)
  // Follow the jacket's front edge with one narrow strip.
  const zipVertices = [], zipIndices = []
  const front = Math.cos(Math.PI/jacketSides)
  for (const [i,[y,,depth]] of [...jacket,[.544,0,.069]].entries()) {
    const z = -depth*front-.004
    zipVertices.push(-.006,y,z,.006,y,z)
    const a = i*2
    if (i) zipIndices.push(a-2,a,a-1,a-1,a,a+1)
  }
  const zipper = new T.BufferGeometry()
  zipper.setAttribute('position',new T.Float32BufferAttribute(zipVertices,3))
  zipper.setIndex(zipIndices)
  zipper.computeVertexNormals()
  piece(chest,seam,zipper)
  const head = face(chest,palette)
  const limbs = [-1,1].map(s=>limb(body,chest,s,palette))
  return articulatedPerson(root,body,chest,head,limbs)
}
