import * as T from 'three'
import { joint,oval,piece,profile,strip } from './rig.js'

// Detail geometry is rigid to the same head/elbow pivots, not new bones.
// Keep the same proportions and palette roles as each simplified template.
export const detailedAvatarModels=Object.freeze(['female11','male11'])
export const hasDetailedAvatar=model=>detailedAvatarModels.includes(model)

function hairCap(head,design,w,d,female) {
  const top=female?.279:.267
  const n=18
  const g=profile([
    [0,w*1.035,d*1.045,.009],[.188,w*1.075,d*1.085,.009],
    [top-.045,w*1.085,d*1.045,.010],[top-.019,w*.91,d*.91,.010],
    [top-.006,w*.66,d*.66,.010],[top,w*.37,d*.39,.010]
  ],n)
  for(let i=0;i<n;i++) {
    const a=2*Math.PI*(i+.5)/n
    // Higher around the brow, over the temples and lower behind the ears.
    const front=(Math.cos(a)+1)/2
    g.attributes.position.setY(i,(female?.10:.117)+front*.081+.009*Math.sin(2*a))
  }
  g.computeVertexNormals()
  piece(head,design.hair,g)
  const shade=scale=>new T.Color(design.hair).multiplyScalar(scale)
  if(female) {
    piece(head,design.hair,profile([
      [-.314,.067,.023,.142],[-.281,.100,.030,.143],[-.224,.120,.038,.134],
      [-.138,.130,.047,.118],[-.048,.128,.054,.099],[.054,.115,.057,.086],
      [.148,.093,.047,.069],[.197,.061,.035,.060]
    ],11))
    // Broad overlapping locks, sculpted from curved profiles rather than
    // adding separate loose strands or moving joints.
    for(const side of [-1,1]) {
      const lock=piece(head,shade(side<0?1.12:.94),profile([
        [-.236,.014,.021,.021],[-.187,.031,.033,-.003],[-.104,.033,.033,-.018],
        [-.025,.038,.039,.012],[.060,.034,.033,.027],[.147,.030,.041,.015],
        [.193,.018,.028,-.010]
      ],10),side*.094,.015,0)
      lock.rotation.z=-side*.085
    }
    oval(head,shade(1.12),-.036,.211,-.060,.078,.040,.062,12,4).rotation.z=.42
    oval(head,shade(1.04),.049,.219,-.027,.065,.031,.057,12,4).rotation.z=-.30
  } else {
    // Uneven side part and a few swept volumes retain a clean silhouette.
    for(let i=0;i<3;i++) {
      const x=-.045+i*.037
      const lock=oval(head,shade(1.03+i*.055),x,.232+i*.004,-.033,
        .051,.031,.074-i*.008,12,4)
      lock.rotation.set(.18,-.24,.19)
    }
  }
}

export function detailedHead(chest,design) {
  const {torso,skin,hair,face:[w,d,jaw],female,iris=0x647d79}=design
  const head=joint(chest,0,torso+.047,-.007)
  head.name='head'
  const tone=scale=>new T.Color(skin).multiplyScalar(scale)
  // Chin, jaw angle, cheek, eye socket, temple and forehead rings.
  piece(head,skin,profile([
    [0,jaw*.54,d*.43,-.022],[.013,jaw*.79,d*.61,-.022],[.034,jaw,d*.76,-.019],
    [.058,w*.78,d*.88,-.013],[.087,w*.96,d*.99,-.004],
    [.111,w,d*.98,-.001],[.139,w*.95,d*.96,.001],[.161,w,d,.002],
    [.188,w*.976,d*.99,.005],[.213,w*.88,d*.88,.006],
    [.235,w*.70,d*.72,.009],[.250,w*.42,d*.42,.012]
  ],20))
  // Narrow bridge, gently rounded tip and subtle alar/nostril forms.
  piece(head,skin,profile([
    [.072,.012,.010,-d*.94],[.082,w*.137,.020,-d*1.09],
    [.092,w*.12,.023,-d*1.10],[.106,.011,.015,-d*1.04],
    [.125,.0095,.010,-d*.96],[.143,.009,.006,-d*.94]
  ],12))
  for(const s of [-1,1]) {
    oval(head,tone(.66),s*.010,.078,-d*1.10,.005,.003,.004,8,3)
    // The ears sit beneath the hairline; inner contours use a warm skin shade.
    const ear=joint(head,s*w*.98,.106,.008)
    ear.rotation.z=-s*.15
    oval(ear,skin,0,0,0,.016,.027,.016,10,5)
    oval(ear,tone(.82),s*.008,.001,-.010,.008,.017,.005,8,3)
    // Rounded eyelid contours, sclera, iris and pupil, with a very slight highlight.
    const eye=joint(head,s*w*.43,.132,-d*.893)
    eye.rotation.y=-s*.38
    oval(eye,tone(.94),0,0,.002,.024,.014,.010,10,4)
    oval(eye,0xf4ece2,0,0,-.006,.0195,.010,.006,12,4)
    oval(eye,iris,0,0,-.012,.0092,.0092,.0038,10,3)
    oval(eye,0x252b2d,0,0,-.015,.0048,.0048,.0028,8,3)
    oval(eye,0xf1f0df,-.002,.002,-.017,.0018,.0018,.001,6,2)
    oval(eye,tone(.78),0,.009,-.007,.021,.003,.005,8,3)
    oval(eye,hair,-s*.001,.020,-.001,.023,.004,.006,10,3).rotation.z=s*.10
  }
  const lip=new T.Color(skin).lerp(new T.Color(female?0x9b5553:0x8c5c52),.46)
  oval(head,lip,0,.054,-d*.82-.014,.025,.004,.006,12,3)
  oval(head,lip.clone().multiplyScalar(1.09),0,.049,-d*.82-.014,.021,.0045,.006,10,3)
  oval(head,tone(.45),0,.052,-d*.82-.020,.019,.0015,.0019,10,3)
  hairCap(head,design,w,d,female)
  return head
}

export function detailedHand(elbow,skin,wrist,span,s) {
  // A rounded palm and short, close-set fingers, all on the existing elbow
  // bone. Preserve wrist length and reach for keyboard, broom and seat poses.
  const w=span*.53
  oval(elbow,skin,0,wrist-.033,-.005,w,.042,w*.83,10,5)
  for(let f=0;f<4;f++) {
    const x=(f-1.5)*w*.43, length=(f===0||f===3?.023:.028)
    const digit=oval(elbow,skin,x,wrist-.071,-.007,w*.25,length,w*.31,8,4)
    digit.rotation.z=(f-1.5)*.055
  }
  oval(elbow,skin,-s*w*.78,wrist-.034,-.017,w*.31,.026,w*.37,8,4).rotation.z=-s*.32
}
