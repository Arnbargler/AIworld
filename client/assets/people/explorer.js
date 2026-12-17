import * as T from 'three'

// Profiles run from bottom to top. Each ring gives height, half-width,
// half-depth and optional fore/aft offset. Local forward is negative Z.
function profile(rows,n=12) {
  const points = [], triangles = []
  for (const [y,w,d,z=0] of rows) {
    const start = points.length/3
    for (let i=0;i<n;i++) {
      const t = 2*Math.PI*(i+.5)/n
      points.push(w*Math.sin(t),y,z-d*Math.cos(t))
      const a = start+i, b = start+(i+1)%n
      if (start) triangles.push(a-n,a,b, b,b-n,a-n)
    }
  }
  const top = points.length/3-n
  for (let i=1;i<n-1;i++) triangles.push(0,i,i+1,top,top+i+1,top+i)
  const shape = new T.BufferGeometry()
  shape.setAttribute('position',new T.Float32BufferAttribute(points,3))
  shape.setIndex(triangles)
  shape.computeVertexNormals()
  return shape
}

function joint(parent,x,y,z=0) {
  const pivot = new T.Group()
  parent.add(pivot)
  pivot.position.set(x,y,z)
  return pivot
}

function piece(parent,color,shape,x=0,y=0,z=0) {
  const m = new T.Mesh(shape,new T.MeshStandardMaterial({color,flatShading:true}))
  m.position.set(x,y,z)
  m.receiveShadow = true
  parent.add(m)
  return m
}

function oval(parent,color,x,y,z,w,h,d) {
  const shape = new T.SphereGeometry(1,10,7)
  return piece(parent,color,shape.scale(w,h,d),x,y,z)
}

function strip(parent,color,x,y,z,w,h,d) {
  return piece(parent,color,new T.BoxGeometry(w,h,d),x,y,z)
}

const skin=0xb96b46, hair=0x32252a, ink=0x1b2834, boot=0x394455
const jacket=0x197c80, trim=0x104e59, pants=0x354358, gold=0xf7ae41, cream=0xffedce

function face(parent) {
  const head = joint(parent,0,.635,-.01)
  piece(head,skin,profile([
    [0,.061,.066,-.043],[.038,.103,.11,-.025],[.116,.129,.138],
    [.195,.13,.136],[.253,.102,.109],[.278,.062,.072]
  ],16))
  oval(head,hair,0,.227,.021,.148,.11,.148)
  oval(head,hair,0,.151,.088,.128,.118,.076)
  oval(head,hair,-.039,.251,-.071,.119,.078,.097).rotation.z=.22
  oval(head,hair,.074,.232,-.077,.083,.052,.079).rotation.z=-.37
  oval(head,skin,0,.091,-.136,.023,.028,.024)
  oval(head,0x783d35,0,.053,-.134,.032,.005,.005)
  for (const side of [-1,1]) {
    oval(head,skin,side*.129,.107,.008,.024,.037,.027)
    oval(head,hair,side*.118,.174,-.022,.023,.054,.062)
    const eye = joint(head,side*.052,.128,-.125)
    eye.rotation.y = -side*.39
    oval(eye,cream,0,0,0,.025,.017,.007)
    oval(eye,ink,0,0,-.006,.012,.015,.005)
    oval(eye,0xffffff,-.004,.006,-.011,.003,.003,.002)
    oval(eye,hair,0,.034,.001,.032,.007,.008).rotation.z=side*.1
  }
  return head
}

function limb(body,chest,s) {
  const hip = joint(body,s*.1,0)
  piece(hip,pants,profile([[-.439,.077,.08],[-.37,.087,.091],[-.1,.106,.12],[.03,.092,.102]]))
  const knee = joint(hip,0,-.414)
  knee.name = s<0 ? "leftKnee" : "rightKnee"
  oval(knee,pants,0,0,0,.08,.08,.079)
  piece(knee,pants,profile([[-.406,.059,.065],[-.23,.072,.079,.01],[-.12,.084,.091,.01],[0,.076,.078]]))
  piece(knee,ink,profile([[-.405,.064,.07],[-.36,.066,.071]]))
  const foot = joint(knee,0,-.405)
  piece(foot,boot,profile([[-.077,.077,.15,-.05],[-.039,.079,.149,-.05],[.012,.069,.097,-.006],[.047,.061,.072]]))
  piece(foot,cream,profile([[-.101,.075,.148,-.05],[-.074,.08,.154,-.05]]))
  for (let i=0;i<3;i++) strip(foot,gold,0,.008-.01*i,-.097-.017*i,.081,.009,.012)

  const shoulder = joint(chest,s*.235,.466)
  oval(shoulder,jacket,0,0,0,.095,.089,.105)
  piece(shoulder,jacket,profile([[-.315,.076,.076],[-.108,.094,.102],[0,.092,.102]]))
  piece(shoulder,gold,profile([[-.142,.095,.101],[-.112,.096,.104]]))
  const elbow = joint(shoulder,0,-.302)
  oval(elbow,jacket,0,0,0,.078,.083,.077)
  piece(elbow,jacket,profile([[-.24,.056,.062],[-.09,.078,.081],[0,.077,.078]]))
  piece(elbow,trim,profile([[-.266,.058,.06],[-.224,.063,.067]]))
  oval(elbow,skin,0,-.326,0,.047,.087,.059)
  oval(elbow,skin,-s*.035,-.308,-.041,.022,.046,.026)
  return {s,hip,knee,foot,shoulder,elbow}
}

export function explorer() {
  const root = new T.Group()
  const body = joint(root,0,.92)
  const chest = joint(body,0,0)
  oval(body,pants,0,.012,0,.203,.126,.14)
  piece(chest,jacket,profile([[.025,.209,.146],[.14,.194,.134],[.37,.241,.152],
    [.474,.25,.146],[.53,.204,.116],[.565,.116,.098]],16))
  piece(chest,trim,profile([[.01,.208,.146],[.063,.214,.152]]))
  piece(chest,skin,profile([[.5,.082,.082],[.69,.076,.076]]))
  oval(chest,trim,0,.514,.092,.19,.098,.117)
  piece(chest,gold,profile([[.528,.129,.126],[.58,.131,.12],[.6,.111,.103]]))
  strip(chest,trim,0,.289,-.145,.018,.48,.017)
  strip(chest,gold,0,.464,-.159,.023,.047,.012)
  strip(chest,cream,.129,.395,-.126,.079,.04,.017).rotation.y=-.5
  // Canvas daypack, front pouch and webbing
  oval(chest,ink,0,.304,.164,.181,.244,.113)
  oval(chest,0xcb582b,0,.315,.19,.174,.226,.108)
  oval(chest,0xee8035,0,.246,.256,.155,.121,.064)
  strip(chest,ink,0,.287,.315,.224,.017,.012)
  strip(chest,cream,0,.406,.29,.069,.044,.013)
  const head = face(chest)
  head.name = "head"
  const limbs = [-1,1].map(s=>{
    strip(chest,ink,s*.15,.402,-.12,.042,.27,.03).rotation.z=-s*.16
    return limb(body,chest,s)
  })
  const shadow = new T.Mesh(new T.CircleGeometry(.29,20),
    new T.MeshBasicMaterial({color:0x14222a,transparent:true,opacity:.32,depthWrite:false}))
  shadow.geometry.rotateX(-Math.PI/2)
  const base = shadow.geometry.attributes.position
  root.add(shadow)

  function pose(p,firstPerson,terrain,time) {
    const {phase,forward,side,air} = p
    const speed = Math.hypot(forward,side)
    const run = T.MathUtils.clamp((speed-5)/5,0,1)
    const weight = Math.min(1,speed/4)*(1-air)
    const swing = Math.sin(phase)
    root.position.set(p.x,p.y,p.z)
    root.rotation.y = p.yaw
    head.visible = !firstPerson
    head.rotation.x = p.pitch*.47
    const floor = terrain(p.x,p.z)
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
    for (let i=0;i<base.count;i++) {
      const x = base.getX(i), z = base.getZ(i)
      const y = terrain(p.x+x*cos+z*sin,p.z-x*sin+z*cos)
      base.setY(i,y-floor)
    }
    base.needsUpdate = true
    shadow.position.y = floor-p.y+.016
    shadow.material.opacity = .32/(1+Math.max(0,p.y-floor)*2)
    chest.rotation.y = .11*weight*swing
    chest.rotation.x = -.05*weight-.16*run-.09*air
    chest.position.y = .004*Math.sin(time*2.6)
    body.position.y = .92-(.11+.07*run)*weight*swing*swing+.018*run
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
  return {root,pose}
}
