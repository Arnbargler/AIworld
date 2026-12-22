import * as T from 'three'
import { articulatedPerson, joint, oval, piece, profile, strip } from './rig.js'
import { detailedHead,detailedHand,hasDetailedAvatar } from './detail-residents.js'
import { professionalHead } from './professional-head.js'

// Each outfit uses the same joint layout with its own body dimensions,
// garment geometry and face. Forward on the rig is negative Z.
const designs = {
  female2:{
    hipHeight:.86, hipWidth:.164, waist:.134, shoulderWidth:.174, depth:.111, torso:.504, arm:.246,
    face:[.105,.101,.057], skin:0x76462f, hair:0x292125, style:'puff',
    outfit:'scarf', top:0x79516d, trim:0xc68a49, pants:0x464454, shoes:0x463638
  },
  female3:{
    hipHeight:.90, hipWidth:.157, waist:.117, shoulderWidth:.174, depth:.095, torso:.515, arm:.257,
    face:[.100,.093,.046], skin:0xecc7a4, hair:0xc39850, style:'bob',
    outfit:'vest', top:0x6e8a69, trim:0xf1e4d4, pants:0x425675, shoes:0xd5d1bf
  },
  female4:{
    hipHeight:.90, hipWidth:.172, waist:.143, shoulderWidth:.193, depth:.115, torso:.547, arm:.267,
    face:[.111,.097,.055], skin:0xb87d5e, hair:0x362b29, style:'beanie',
    outfit:'coat', top:0xc46d3d, trim:0x523d57, pants:0x44444c, shoes:0x4c3d35
  },
  female5:{
    hipHeight:.93, hipWidth:.163, waist:.128, shoulderWidth:.179, depth:.102, torso:.536, arm:.270,
    face:[.102,.107,.047], skin:0xab714c, hair:0x251d23, style:'braid',
    outfit:'overalls', top:0xcd816d, trim:0xcbac67, pants:0x354d6a, shoes:0xd2b293
  },
  female6:{
    hipHeight:.89, hipWidth:.177, waist:.117, shoulderWidth:.171, depth:.100, torso:.521, arm:.252,
    face:[.103,.095,.047], skin:0xf5c5a9, hair:0xc69952, style:'waves', bust:.047,
    earrings:'drop', metal:0xd9b46c, necklace:true,
    outfit:'wrap', top:0x98465e, trim:0xc9869b, pants:0x6b5550, shoes:0x564245
  },
  female7:{
    hipHeight:.94, hipWidth:.175, waist:.123, shoulderWidth:.179, depth:.100, torso:.551, arm:.263,
    face:[.109,.100,.051], skin:0xfce0cd, hair:0x48312e, style:'straight', bust:.055,
    earrings:'stud', metal:0xe9d5da, glasses:true,
    outfit:'blouse', top:0x645b91, trim:0xbcb3cf, pants:0x3d3b4d, shoes:0x523c55
  },
  female8:{
    hipHeight:.90, hipWidth:.184, waist:.127, shoulderWidth:.183, depth:.106, torso:.519, arm:.259,
    face:[.106,.098,.053], skin:0xf1bc9d, hair:0xb26141, style:'longPony', bust:.051,
    earrings:'hoop', metal:0xe3b574,
    outfit:'sweater', top:0xc77a67, trim:0xf0c6a5, pants:0x456d70, shoes:0xc6a182
  },
  female9:{
    hipHeight:.86, hipWidth:.160, waist:.114, shoulderWidth:.169, depth:.092, torso:.495, arm:.246,
    face:[.099,.093,.044], skin:0xf8d5be, hair:0xa98a65, style:'twinBraids', bust:.036,
    earrings:'stud', metal:0xd4dbe3, necklace:true,
    outfit:'sweater', top:0x567d9b, trim:0xb9d0d8, pants:0x714c5d, shoes:0xd6c5b6
  },
  female10:{
    hipHeight:.93, hipWidth:.189, waist:.121, shoulderWidth:.175, depth:.105, torso:.534, arm:.262,
    face:[.107,.102,.047], skin:0xedb08d, hair:0x3e2b31, style:'waves', bust:.061,
    earrings:'drop', metal:0xe2c2a0, necklace:true, sidePart:-1,
    outfit:'blouse', top:0xeee0cb, trim:0x9a7065, pants:0x75708a, shoes:0x794f59
  },
  female11:{
    female:true, hipHeight:.922, hipWidth:.176, waist:.125, shoulderWidth:.176, depth:.103, torso:.539, arm:.266,
    face:[.104,.100,.061], skin:0xf1c7aa, hair:0xc6a05e, style:'longPony', metal:0x806442, iris:0x6d6749, bust:.037,
    outfit:'professionalBlouse', top:0xe6d8b9, trim:0xf1e5ca, pants:0x435740, shoes:0x584834
  },
  male11:{
    hipHeight:.986, hipWidth:.183, waist:.159, shoulderWidth:.235, depth:.123, torso:.575, arm:.296,
    face:[.117,.108,.077], skin:0xefc4a5, hair:0x77573b, style:'part', iris:0x6e838c,
    outfit:'bomber', top:0x767e55, trim:0xc0b8a7, pants:0x4d5663, shoes:0x493d35
  },
  male2:{
    hipHeight:.94, hipWidth:.191, waist:.177, shoulderWidth:.238, depth:.138, torso:.551, arm:.283,
    face:[.122,.113,.070], skin:0x80533a, hair:0x251e20, style:'crop', beard:'short',
    outfit:'overshirt', top:0xac543d, trim:0x4e373d, pants:0x55524f, shoes:0x3d332d
  },
  male3:{
    hipHeight:.95, hipWidth:.166, waist:.144, shoulderWidth:.196, depth:.108, torso:.572, arm:.278,
    face:[.104,.099,.059], skin:0xe0b192, hair:0xb6b7ad, style:'part', glasses:true,
    outfit:'sweater', top:0xb58b4d, trim:0xe4ddcf, pants:0x546254, shoes:0x614739
  },
  male4:{
    hipHeight:.93, hipWidth:.179, waist:.180, shoulderWidth:.221, depth:.135, torso:.543, arm:.273,
    face:[.121,.107,.069], skin:0xbd8866, hair:0x624333, style:'cap',
    outfit:'field', top:0x566348, trim:0x94977c, pants:0x6d5c4c, shoes:0x3d342e
  },
  male5:{
    hipHeight:.87, hipWidth:.178, waist:.166, shoulderWidth:.214, depth:.121, torso:.511, arm:.256,
    face:[.117,.104,.061], skin:0x996147, hair:0x352a2c, style:'shaved',
    outfit:'hoodie', top:0x854452, trim:0xd0b7ad, pants:0x39485f, shoes:0xd4cbb8
  },
  male6:{
    hipHeight:1.018, hipWidth:.192, waist:.158, shoulderWidth:.264, depth:.149, torso:.614, arm:.304,
    face:[.128,.114,.082], skin:0xf1be9d, hair:0x593a33, style:'crop', beard:'full', muscle:1.20,
    outfit:'henley', top:0x537769, trim:0xb8b49c, pants:0x4b5056, shoes:0x53443b
  },
  male7:{
    hipHeight:1.045, hipWidth:.179, waist:.156, shoulderWidth:.224, depth:.120, torso:.626, arm:.309,
    face:[.113,.104,.071], skin:0xf5c9ac, hair:0x9d744a, style:'part',
    outfit:'blouse', top:0x6087ab, trim:0xd0dce5, pants:0xab8b69, shoes:0x534539
  },
  male8:{
    hipHeight:.94, hipWidth:.209, waist:.190, shoulderWidth:.260, depth:.154, torso:.546, arm:.286,
    face:[.128,.110,.088], skin:0xedb08d, hair:0x8b513a, style:'crew', beard:'boxed', muscle:1.13,
    outfit:'overshirt', top:0x9c644b, trim:0x513e3a, pants:0x5d6255, shoes:0x423630
  },
  male9:{
    hipHeight:.982, hipWidth:.192, waist:.154, shoulderWidth:.259, depth:.145, torso:.584, arm:.299,
    face:[.124,.114,.081], skin:0xf6c5a5, hair:0xae8556, style:'crew', muscle:1.30,
    outfit:'tank', top:0x3b444c, trim:0xbcc1ba, pants:0x5d6477, shoes:0xc9c2ac
  },
  male10:{
    hipHeight:.962, hipWidth:.190, waist:.172, shoulderWidth:.241, depth:.131, torso:.564, arm:.287,
    face:[.120,.108,.079], skin:0xf6d3bb, hair:0x99968e, style:'sweptBack',
    outfit:'bomber', top:0x3c506b, trim:0x7b8d99, pants:0x756861, shoes:0x4a443c
  }
}

function hairline(head,color,w,d,edge,top=.279) {
  const shape = profile([
    [0,w*1.09,d*1.08,.008],[top-.055,w*1.14,d*1.12,.009],
    [top-.017,w*.94,d*.97,.009],[top,w*.58,d*.61,.01]
  ],12)
  edge.forEach((y,i)=>shape.attributes.position.setY(i,y))
  shape.computeVertexNormals()
  piece(head,color,shape)
}

const swept = [.200,.177,.148,.126,.108,.09,.09,.109,.122,.147,.161,.187]
const cropped = [.203,.203,.185,.161,.149,.13,.13,.149,.160,.181,.199,.201]
const hairstyles = {
  puff(head,{hair},w,d) {
    hairline(head,hair,w,d,swept,.265)
    oval(head,hair,-.018,.255,.108,.082,.086,.079,8,4)
    oval(head,0xc69352,-.017,.215,.081,.047,.025,.047,8,2)
  },
  bob(head,{hair},w,d) {
    hairline(head,hair,w,d,[.200,.172,.12,.058,.049,.046,.046,.048,.082,.132,.172,.202])
    const fringe = oval(head,hair,-.045,.212,-.059,.082,.041,.065,8,3)
    fringe.rotation.z = .37
  },
  beanie(head,{hair,trim},w,d) {
    hairline(head,hair,w,d,swept,.251)
    piece(head,trim,profile([
      [.162,w*1.07,d*1.10,.01],[.194,w*1.16,d*1.16,.01],
      [.263,w*1.05,d*1.08,.019],[.296,w*.67,d*.73,.028],[.302,w*.38,d*.48,.029]
    ],12))
    oval(head,trim,-.006,.302,.024,.040,.034,.039,7,3)
  },
  braid(head,{hair},w,d) {
    hairline(head,hair,w,d,[.197,.182,.132,.117,.091,.072,.072,.085,.109,.14,.194,.205],.268)
    const plait = joint(head,-.079,.106,.068)
    plait.rotation.z = -.31
    piece(plait,hair,profile([
      [-.252,.010,.012,.030],[-.206,.024,.020,.026],[-.142,.030,.024,.038],
      [-.076,.034,.028,.032],[0,.036,.034,.011],[.037,.029,.027]
    ],7))
    strip(plait,0x9d6761,0,-.211,.026,.046,.016,.041)
  },
  crop(head,{hair},w,d) {
    hairline(head,hair,w,d,cropped,.268)
  },
  crew(head,{hair},w,d) {
    hairline(head,hair,w,d,cropped,.256)
    piece(head,hair,profile([[.211,w*.98,d*.82,-.026],[.261,w*.82,d*.72,-.023],
      [.274,w*.74,d*.55,-.024]],8))
  },
  sweptBack(head,{hair},w,d) {
    hairline(head,hair,w,d,swept,.274)
    const ridge = oval(head,new T.Color(hair).multiplyScalar(1.17),.028,.256,-.034,w*.73,.030,d*.75,8,3)
    ridge.rotation.set(.15,-.27,.15)
  },
  straight(head,{hair},w,d) {
    hairline(head,hair,w,d,swept,.269)
    piece(head,hair,profile([
      [-.431,.091,.023,.158],[-.356,.134,.031,.150],[-.164,.130,.043,.131],
      [.034,.120,.060,.103],[.168,.098,.054,.083]
    ],9))
    piece(head,new T.Color(hair).multiplyScalar(1.20),profile([
      [-.213,.020,.015,.089],[-.125,.036,.024,.059],[.081,.035,.038,.018],
      [.195,.031,.052,-.008]
    ],7),-.088,0,0)
  },
  waves(head,{hair,sidePart=1},w,d) {
    hairline(head,hair,w,d,swept,.282)
    const strand = new T.Color(hair).multiplyScalar(1.14)
    piece(head,hair,profile([
      [-.340,.072,.019,.159],[-.268,.127,.038,.154],[-.150,.134,.048,.137],
      [.012,.113,.055,.101],[.171,.100,.054,.076]
    ],9))
    const fringe = oval(head,strand,sidePart*.045,.203,-.072,.087,.041,.051,8,3)
    fringe.rotation.z = sidePart*-.42
    for (const s of [-1,1]) {
      const lock = piece(head,s===sidePart?strand:hair,profile([
        [-.238,.018,.021,-.023],[-.162,.044,.031,-.033],[-.058,.036,.042,.024],
        [.046,.047,.037,.040],[.178,.028,.044,.019]
      ],7),s*.102,s===sidePart?0:.055,0)
      lock.rotation.z = -s*.13
    }
  },
  longPony(head,{hair,metal},w,d) {
    hairline(head,hair,w,d,swept,.271)
    const tail = piece(head,hair,profile([
      [-.326,.018,.016,.133],[-.244,.052,.032,.128],[-.138,.068,.043,.121],
      [-.014,.069,.047,.139],[.148,.051,.034,.141],[.217,.032,.029,.099]
    ],8),-.022,0,0)
    tail.rotation.z = -.17
    oval(head,metal,-.007,.195,.117,.033,.016,.032,7,2)
  },
  twinBraids(head,{hair,metal},w,d) {
    hairline(head,hair,w,d,swept,.267)
    for (const s of [-1,1]) {
      const braid = joint(head,s*.096,.065,.054)
      braid.rotation.z = -s*.11
      piece(braid,hair,profile([
        [-.348,.009,.013,-.064],[-.292,.020,.020,-.058],[-.213,.028,.025,-.033],
        [-.114,.031,.023,.013],[-.028,.037,.032,.021],[.064,.033,.029]
      ],6))
      strip(braid,metal,0,-.295,-.059,.038,.015,.041)
    }
  },
  part(head,{hair},w,d) {
    hairline(head,hair,w,d,cropped,.260)
    oval(head,hair,.026,.230,-.050,w*.90,.046,d*.66,8,4).rotation.z = .22
  },
  cap(head,{hair,top,trim},w,d) {
    hairline(head,hair,w,d,swept,.248)
    piece(head,top,profile([
      [.16,w*1.14,d*1.16,.006],[.216,w*1.18,d*1.19,.007],
      [.266,w*.90,d*.99,.009],[.28,w*.52,d*.58,.015]
    ],12))
    oval(head,top,0,.168,-d*1.08,.119,.013,.108,10,3).rotation.x = -.09
    strip(head,trim,0,.199,-d*1.13,.043,.025,.009)
  },
  shaved() {}
}

function face(chest,design) {
  const {torso,skin,hair,face:[w,d,jaw],style,beard,glasses,earrings,metal} = design
  const head = joint(chest,0,torso+.047,-.007)
  head.name = 'head'
  piece(head,skin,profile([
    [0,jaw*.70,d*.48,-.025],[.033,jaw,d*.72,-.022],[.086,w*.94,d*.95,-.003],
    [.146,w,d],[.197,w*.96,d*.97,.004],[.229,w*.79,d*.80,.006],[.25,w*.46,d*.46,.010]
  ],12))
  hairstyles[style](head,design,w,d)
  piece(head,skin,profile([
    [.078,.012,.008,-d*.94],[.087,w*.145,.016,-d*1.06],[.116,.010,.012,-d*.99],
    [.145,.009,.007,-d*.94]
  ],5))
  const lip = new T.Color(skin).multiplyScalar(.56)
  oval(head,lip,0,.052,-d*.776-.019,.023,.004,.005,6,2)
  for (const side of [-1,1]) {
    oval(head,skin,side*w*.98,.103,.01,.014,.022,.014,5,2)
    if (earrings==='hoop')
      piece(head,metal,new T.TorusGeometry(.017,.0035,3,8),side*w*1.03,.076,.003)
    if (earrings==='drop')
      piece(head,metal,profile([[0,.004,.004],[.016,.009,.007],[.041,.003,.004]],5),
        side*w*1.04,.053,.005)
    if (earrings==='stud') oval(head,metal,side*w*1.07,.088,.003,.008,.008,.008,5,2)
    const eye = joint(head,side*w*.43,.130,-d*.91)
    eye.rotation.y = -side*.38
    oval(eye,0xf4e4d1,0,0,0,.019,.010,.006,6,3)
    oval(eye,0x302825,0,0,-.006,.009,.009,.004,6,2)
    strip(eye,hair,0,.020,-.001,.033,.006,.006).rotation.z = side*.11
    if (glasses) {
      for (const y of [-.012,.012]) strip(eye,0x4e4f49,0,y,-.010,.047,.004,.005)
      for (const x of [-.022,.022]) strip(eye,0x4e4f49,x,0,-.010,.004,.023,.005)
    }
  }
  if (glasses) strip(head,0x4e4f49,0,.131,-d-.006,.023,.004,.006)
  if (beard) faceBeard(head,hair,w,d,jaw,beard)
  if (style==='shaved') oval(head,hair,0,.064,-d*.91-.015,.029,.008,.007,8,2)
  return head
}

function faceBeard(head,hair,w,d,jaw,style) {
  const full = style==='full'
  const rows = style==='short'
    ? [[.004,jaw*.64,d*.47,-.028],[.031,jaw*1.07,d*.75,-.026],[.061,w*.83,d*.90,-.015]]
    : [[full?-.044:-.020,jaw*.62,d*.46,-.040],[.010,jaw*1.09,d*.66,-.035],
      [.049,w*.90,d*.85,-.026],[.086,w*.92,d*.90,-.012]]
  piece(head,hair,profile(rows,10)).name = 'beard'
  if (style!=='short') oval(head,hair,0,.074,-d-.013,.034,.010,.008,7,2)
}

function outfitDetails(chest,design) {
  const {outfit,top,trim,pants,hipWidth,depth,torso,necklace,metal} = design
  const front = -depth*.97-.006
  switch (outfit) {
    case 'scarf':
      piece(chest,trim,profile([[torso-.060,.080,.063],[torso+.008,.078,.067]],10))
      strip(chest,trim,.047,torso-.116,front+.016,.066,.158,.016).rotation.z = -.16
      break
    case 'vest':
      strip(chest,trim,0,torso*.49,front,.016,torso*.65,.008)
      for (const x of [-.089,.089]) strip(chest,trim,x,.117,front+.008,.067,.017,.014).rotation.z = x*2
      break
    case 'coat':
    case 'field':
      strip(chest,trim,0,torso*.46,front,.018,torso*.82,.009)
      for (const x of [-.091,.091]) {
        const y = outfit==='coat' ? .136 : .310
        strip(chest,top,x,y,front,.090,.078,.020)
        strip(chest,trim,x,y+.038,front-.013,.094,.016,.011)
      }
      break
    case 'overalls':
      piece(chest,pants,profile([[.025,.168,depth*1.06],[.136,.151,depth*1.06]],10))
      strip(chest,pants,0,.226,front-.010,.198,.205,.025)
      strip(chest,trim,0,.282,front-.024,.125,.013,.010)
      for (const s of [-1,1]) {
        strip(chest,pants,s*.103,.394,front+.011,.036,.187,.014).rotation.z = s*.20
        strip(chest,trim,s*.092,.325,front-.021,.026,.024,.010)
      }
      break
    case 'overshirt':
      strip(chest,trim,0,torso*.52,front,.056,torso*.84,.014)
      for (const x of [-.100,.100]) {
        strip(chest,trim,x,.318,front-.004,.075,.056,.018)
        strip(chest,top,x,.352,front-.013,.083,.018,.011)
      }
      break
    case 'sweater':
      for (const s of [-1,1])
        strip(chest,trim,s*.038,torso-.052,front+.025,.024,.107,.017).rotation.z = -s*.61
      break
    case 'wrap':
      piece(chest,trim,profile([[.048,hipWidth*.993,depth],[.066,hipWidth*.983,depth*.993]],10))
      for (const s of [-1,1]) strip(chest,trim,s*.048,torso-.055,front+.015,.019,.129,.017)
        .rotation.z = -s*.66
      break
    case 'professionalBlouse': {
      // Two sharply tailored flat collar flaps, using only four triangles.
      const points=[],indices=[]
      for(const s of [-1,1]) {
        const i=points.length/3
        points.push(s*.052,torso-.010,-.060,s*.098,torso-.051,-.089,
          s*.044,torso-.100,-.117,s*.012,torso-.058,-.092)
        indices.push(...(s===1?[i,i+2,i+1,i,i+3,i+2]:[i,i+1,i+2,i,i+2,i+3]))
      }
      const g=new T.BufferGeometry()
      g.setAttribute('position',new T.Float32BufferAttribute(points,3));g.setIndex(indices);g.computeVertexNormals()
      piece(chest,trim,g).name='Blouse collar'
      // Narrow tonal belt and subtle buckle, without adding limb detail.
      piece(chest,new T.Color(pants).multiplyScalar(.73),profile([[.010,hipWidth*1.016,depth*1.03],[.057,hipWidth*1.01,depth*1.03]],10))
      strip(chest,new T.Color(design.shoes).multiplyScalar(1.28),0,.033,front-.004,.031,.019,.011)
      break
    }
    case 'blouse':
      for (const s of [-1,1]) strip(chest,trim,s*.057,torso-.026,front+.031,.053,.079,.021)
        .rotation.z = -s*.41
      if (!design.bust) strip(chest,trim,0,torso*.53,front,.018,torso*.79,.013)
      break
    case 'henley':
      strip(chest,trim,0,torso*.83,front+.013,.021,.143,.017)
      for (const dy of [.075,.105,.135]) strip(chest,0x4a534b,0,torso-dy,front+.003,.009,.009,.009)
      break
    case 'tank':
      for (const s of [-1,1]) strip(chest,trim,s*.121,torso*.80,front+.009,.018,.118,.012)
        .rotation.z = s*.16
      break
    case 'bomber':
      strip(chest,trim,0,torso*.46,front,.015,torso*.81,.008)
      piece(chest,trim,profile([[torso-.024,.081,.068],[torso+.038,.066,.061]],8))
      for (const s of [-1,1]) strip(chest,trim,s*.094,.141,front+.013,.082,.018,.012)
        .rotation.z = s*.43
      strip(chest,0xab7850,-.159,torso*.63,front+.017,.061,.041,.014)
      break
    case 'hoodie':
      piece(chest,top,profile([
        [torso-.142,.079,.051,.078],[torso-.106,.125,.071,.086],
        [torso-.050,.134,.073,.084],[torso+.028,.077,.051,.063]
      ],10))
      piece(chest,top,profile([[.105,.090,.019,front],[.145,.113,.023,front],
        [.221,.071,.019,front]],8))
      for (const x of [-.033,.033]) strip(chest,trim,x,.37,front,.009,.115,.008)
      break
  }
  if (necklace) {
    const z = front+.010
    for (const s of [-1,1]) strip(chest,metal,s*.021,torso-.041,z,.004,.069,.007)
      .rotation.z = -s*.57
    oval(chest,metal,0,torso-.077,z-.002,.013,.017,.006,6,2)
  }
}

function limbs(body,chest,s,design) {
  const {hipHeight,hipWidth,shoulderWidth,torso,arm,pants,shoes,top,trim,skin,outfit,muscle=1,highDetail=false} = design
  const ring=n=>highDetail?12:n
  const jointOval=(parent,color,x,y,z,w,h,d)=>oval(parent,color,x,y,z,w,h,d,highDetail?10:6,highDetail?5:3)
  const leg = hipHeight-.098
  const thigh = leg*.53, shin = leg-thigh
  const width = hipWidth*.52
  const hip = joint(body,s*hipWidth*.53,0)
  piece(hip,pants,profile([
    [-thigh-.013,width*.75,width*.79],[-thigh*.69,width*.86,width*.92],
    [-thigh*.18,width,width*1.04],[.036,width*.87,width*.90]
  ],ring(7)))
  if (outfit==='coat') piece(hip,top,profile([
    [-.156,width*1.03,width*1.12],[-.061,width*1.18,width*1.25],[.042,width*1.12,width*1.20]
  ],ring(7)))
  const knee = joint(hip,0,-thigh)
  knee.name = s<0 ? 'leftKnee' : 'rightKnee'
  jointOval(knee,pants,0,0,0,width*.76,width*.77,width*.8)
  piece(knee,pants,profile([
    [-shin+.026,width*.64,width*.70],[-shin*.69,width*.73,width*.78],[-shin*.29,width*.80,width*.84],
    [.010,width*.73,width*.77]
  ],ring(7)))
  const foot = joint(knee,0,-shin)
  const sole = new T.Color(shoes).multiplyScalar(.66)
  piece(foot,shoes,profile([
    [-.079,width*.82,.127,-.043],[-.048,width*.80,.131,-.044],
    [.008,width*.66,.085,-.017],[.053,width*.60,.056]
  ],ring(7)))
  piece(foot,sole,profile([[-.098,width*.85,.135,-.043],[-.077,width*.84,.133,-.043]],ring(7)))

  const sleeveless = outfit==='tank'
  const shortSleeve = sleeveless||outfit==='vest'||outfit==='overalls'||outfit==='henley'
  const shoulder = joint(chest,s*shoulderWidth,torso*.83)
  const sleeve = sleeveless ? skin : outfit==='vest' ? trim : top
  const cuff = outfit==='sweater' ? top : trim
  const span = shoulderWidth*.4*muscle
  jointOval(shoulder,sleeve,0,0,0,span,span*.91,span)
  piece(shoulder,shortSleeve?skin:sleeve,profile([
    [-arm-.012,span*.68,span*.71],[-arm*.52,span*.81,span*.88],[0,span*.94,span*.96]
  ],ring(6)))
  if (shortSleeve && !sleeveless) piece(shoulder,sleeve,profile([
    [-arm*.46,span*.85,span*.92],[-arm*.21,span*.98,span*1.02],[.018,span*.94,span*.99]
  ],ring(6)))
  const elbow = joint(shoulder,0,-arm)
  jointOval(elbow,shortSleeve?skin:sleeve,0,0,0,span*.7,span*.77,span*.72)
  const wrist = -arm*.84
  piece(elbow,shortSleeve?skin:sleeve,profile([
    [wrist,span*.49,span*.50],[-arm*.51,span*.64,span*.67],[0,span*.67,span*.71]
  ],ring(6)))
  if (!shortSleeve) piece(elbow,cuff,profile([
    [wrist-.016,span*.49,span*.51],[wrist+.013,span*.53,span*.55]
  ],ring(6)))
  if(highDetail)detailedHand(elbow,skin,wrist,span,s)
  else oval(elbow,skin,0,wrist-.045,-.005,span*.53,.062,span*.52,6,3)
  return {s,hip,knee,foot,shoulder,elbow}
}

// The distant shared mesh uses the same authored skin and garment palette.
export function residentPalette(model,appearance={}) {
  const fallback=model==='female1'?{skin:0xedb08d,top:0x286168,pants:0x9b8159,hair:0x9b492b,hipHeight:.89,shoulderWidth:.17}:
    {skin:0xb96b46,top:0x197c80,pants:0x354358,hair:0x32252a,hipHeight:.92,shoulderWidth:.25}
  return {...(designs[model]??fallback),...appearance}
}
export function resident(model,appearance={},detail=true) {
  const detailedFace=detail&&hasDetailedAvatar(model)
  const design = {...designs[model],highDetail:detailedFace&&model==='male11'}
  // Copy palette properties only; no colour variant can change body geometry
  // or mutate the authored model used by the next resident.
  for(const key of ['hair','top','trim','pants','shoes'])
    if(appearance[key]!==undefined) design[key]=appearance[key]
  const {hipHeight,hipWidth,waist,shoulderWidth,depth,torso,skin,top,pants,bust=0,highDetail} = design
  const root = new T.Group()
  const body = joint(root,0,hipHeight)
  const chest = joint(body,0,0)
  piece(body,pants,profile([
    [-.076,hipWidth*.81,depth*.83],[-.028,hipWidth,depth],[.08,hipWidth*.87,depth*.86]
  ],highDetail?18:10))
  const shirt = [
    [.018,hipWidth,depth],[.100,hipWidth*.95,depth*.96],[torso*.39,waist,depth*.91],
    [torso*.65,shoulderWidth*.87,depth*1.04+bust*.46,-bust*.54],[torso*.85,shoulderWidth*1.04,depth],
    [torso*.95,shoulderWidth*.76,depth*.81],[torso,.078,.066]
  ]
  if (bust) shirt.splice(3,0,[torso*.51,shoulderWidth*.79,depth*.98+bust*.17,-bust*.18])
  piece(chest,top,profile(shirt,highDetail?20:10))
  piece(chest,skin,profile([[torso-.030,.051,.053],[torso+.084,.052,.052]],highDetail?16:8))
  outfitDetails(chest,design)
  const head = detailedFace?(model==='female11'?professionalHead(chest,design):detailedHead(chest,design)):face(chest,design)
  return articulatedPerson(root,body,chest,head,[-1,1].map(side=>limbs(body,chest,side,design)))
}
