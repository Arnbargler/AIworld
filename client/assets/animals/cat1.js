import * as T from 'three'
import { joint, oval, piece, profile, strip } from '../rig-parts.js'
import { lengthProfile, quadruped, segment } from './rig.js'

const cream = 0xf1e5d5, orange = 0xc27043, black = 0x312b30
const innerEar = 0xba8072, pink = 0xa45e5b, mouth = 0x553c3c

// Assign a single coat colour to each triangle. The irregular boundaries
// follow the same surfaces as the other facets of the animal.
function calico(mesh,patches) {
  const indexed = mesh.geometry
  const geometry = indexed.toNonIndexed()
  indexed.dispose()
  mesh.geometry = geometry
  const points = geometry.attributes.position
  const colors = new Float32Array(points.count*3)
  const base = new T.Color(cream)
  const marks = patches.map(([color,center,radii])=>({color:new T.Color(color),center,radii}))
  for (let i=0;i<points.count;i+=3) {
    const x = (points.getX(i)+points.getX(i+1)+points.getX(i+2))/3
    const y = (points.getY(i)+points.getY(i+1)+points.getY(i+2))/3
    const z = (points.getZ(i)+points.getZ(i+1)+points.getZ(i+2))/3
    const mark = marks.find(({center:[u,v,w],radii:[a,b,c]})=>
      ((x-u)/a)**2+((y-v)/b)**2+((z-w)/c)**2<1)
    const {r,g,b} = mark?.color??base
    colors.set([r,g,b,r,g,b,r,g,b],i*3)
  }
  geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  mesh.material.vertexColors = true
}

function face(head) {
  const cheeks = piece(head,0xffffff,lengthProfile([
    [-.076,.034,.032,-.005],[-.042,.058,.051,.003],
    [.012,.065,.060,.014],[.050,.051,.052,.011],[.066,.029,.033,.009]
  ],12))
  calico(cheeks,[
    [orange,[-.034,.048,-.021],[.060,.061,.077]],
    [black,[.052,.042,.017],[.060,.066,.082]]
  ])
  for (const s of [-1,1]) {
    const ear = joint(head,s*.046,.049,.021)
    ear.name = s<0 ? 'leftEar' : 'rightEar'
    ear.rotation.z = -s*.29
    piece(ear,s<0 ? orange : black,profile([[-.006,.025,.011],[.028,.021,.011],[.076,.0018,.003,.003]],4))
    piece(ear,innerEar,profile([[.003,.015,.004,-.008],[.022,.013,.004,-.009],[.057,.0017,.003,-.002]],4))

    const eye = joint(head,s*.042,.021,-.050)
    eye.rotation.y = -s*.50
    oval(eye,0x9eb66e,0,0,0,.010,.007,.005,8,3)
    oval(eye,black,0,0,-.004,.003,.006,.002,6,2)
    oval(head,cream,s*.017,-.014,-.065,.026,.017,.023,8,3)
    for (const slope of [-.15,.05,.23]) {
      const whisker = strip(head,0xd4c9bb,s*.053,-.016+slope*.038,-.076,.056,.0009,.0011)
      whisker.rotation.z = s*slope
    }
  }
  oval(head,cream,0,-.026,-.062,.025,.013,.021,8,3)
  piece(head,pink,profile([[-.009,.003,.006],[.001,.012,.007],[.007,.011,.006]],5),0,-.005,-.083)
  strip(head,mouth,0,-.017,-.084,.002,.011,.004)
}

export function cat1() {
  const fore = {mount:[.054,-.005,-.169],upper:[-.090,.017],lower:[-.087,-.009],pawHeight:.018,pawZ:-.008}
  const hind = {mount:[.057,-.004,.168],upper:[-.079,-.048],lower:[-.072,.056],pawHeight:.018,pawZ:-.010}
  const rig = quadruped({
    napTucked:true,height:.231,neckAt:[0,.019,-.177],headAt:[0,.057,-.074],fore,hind,
    tailAt:[0,.036,.219],tailLengths:[.092,.091,.087],tailPitch:[-1.12,-.37,.38],shadowSize:[.132,.31]
  })
  const {body,neck,head,legs,tail} = rig
  const trunk = piece(body,0xffffff,lengthProfile([
    [-.228,.056,.067,-.012],[-.177,.074,.082,-.010],[-.096,.070,.074,-.008],
    [-.014,.066,.066,-.003],[.075,.059,.051,.008],[.155,.072,.069,0],
    [.215,.057,.059,.003],[.244,.035,.041,.007]
  ],12))
  calico(trunk,[
    [orange,[-.075,.033,-.144],[.12,.10,.110]],
    [black,[.069,.032,-.118],[.092,.098,.112]],
    [orange,[.058,.051,.076],[.100,.078,.101]],
    [black,[-.046,.050,.157],[.094,.075,.127]],
    [black,[.069,.006,.210],[.038,.099,.071]]
  ])
  segment(neck,head,cream,[[-1.05,.044,.050],[-.53,.047,.052],[.09,.054,.061]],9)
  face(head)

  for (const {side,front,upper,bend,ankle,paw} of legs) {
    const sleeve = front ? (side<0 ? orange : cream) : (side<0 ? black : orange)
    const hip = front ? .033 : .049
    segment(upper,bend,sleeve,[[-1.08,.018,.024],[-.65,.023,.028],[-.26,hip,.044],[.15,hip*.88,.035]],7)
    segment(bend,ankle,cream,[[-1.08,.014,.017],[-.47,.018,.020],[.14,.020,.024]],7)
    segment(ankle,paw,cream,[[-.98,.013,.014],[-.42,.016,.017],[.13,.015,.019]],7)
    piece(paw,cream,profile([[-.018,.018,.030,-.014],[-.008,.023,.033,-.015],[.010,.016,.019,-.003]],7))
  }
  const radii = [.032,.027,.020,.010]
  for (const [i,{pivot,length}] of tail.entries()) {
    const start = radii[i], end = radii[i+1]
    piece(pivot,[black,orange,black][i],lengthProfile([
      [-.011,start,start],[length*.59,(start+end)/2,(start+end)/2],[length+.010,end,end]
    ],7))
  }
  return rig
}
