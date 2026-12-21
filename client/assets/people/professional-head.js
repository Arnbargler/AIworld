import * as T from 'three'
import { joint,oval,piece,profile } from './rig.js'

// Female11: a purpose-built sculpted head with a soft oval face, integrated
// nose/cheeks, geometric eyelids and lips, and a swept-back ponytail.
// All geometry uses the existing rigid head pivot and palette; no textures,
// additional skeleton joints, or extra animation work.
const tau=Math.PI*2
const gaussian=(x,width)=>Math.exp(-((x/width)**2))
const shade=(color,factor)=>new T.Color(color).multiplyScalar(factor)
function mesh(positions,indices) {
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setIndex(indices);g.computeVertexNormals()
  return g
}
function skull(design) {
  const {face:[w,d,jaw]}=design
  // Rows: height, width/depth relative to the facial dimensions, fore/aft
  // offset, and the extra forward projection of the integrated nose.
  const rows=[
    [0,jaw/w*.45,.40,-.022,0],[.012,jaw/w*.79,.59,-.020,0],
    [.030,jaw/w*1.03,.74,-.014,0],[.046,.75,.84,-.010,0],
    [.057,.85,.90,-.007,0],[.069,.93,.95,-.004,0],
    [.080,.98,.97,-.001,.008],[.091,1,.98,0,.026],
    [.102,1,.97,.001,.024],[.113,.99,.96,.001,.015],
    [.125,.97,.96,.001,.011],[.139,.965,.97,.001,.006],
    [.154,.98,.99,.003,.001],[.172,.99,1,.005,0],
    [.194,.96,.97,.008,0],[.218,.86,.85,.011,0],
    [.239,.66,.67,.013,0],[.253,.37,.39,.014,0]
  ].map(([y,a,b,z,nose])=>[y,w*a,d*b,z,nose])
  const n=32,positions=[],indices=[]
  for(const [y,radius,depth,z,nose] of rows) {
    for(let i=0;i<n;i++) {
      const a=tau*i/n,x=radius*Math.sin(a),front=Math.max(0,Math.cos(a))
      // One connected facial surface instead of attaching a separate nose
      // sphere. Recess the eye sockets and shape the zygomatic/mouth planes.
      const cheeks=.007*gaussian(Math.abs(x)-.059,.029)*gaussian(y-.097,.026)
      const sockets=.007*gaussian(Math.abs(x)-.047,.026)*gaussian(y-.135,.017)
      const muzzle=.004*gaussian(x,.037)*gaussian(y-.056,.019)
      const projection=front**2*(nose*gaussian(x,y<.106?.016:.013)+cheeks-sockets+muzzle)
      positions.push(x,y,z-depth*Math.cos(a)-projection)
    }
    const start=positions.length/3-n
    if(start)for(let i=0;i<n;i++) {
      const a=start+i,b=start+(i+1)%n
      indices.push(a-n,a,b,b,b-n,a-n)
    }
  }
  const top=positions.length/3-n
  for(let i=1;i<n-1;i++)indices.push(0,i,i+1,top,top+i+1,top+i)
  const geometry=mesh(positions,indices)
  // Cache only the front-facing, non-degenerate skin triangles. Facial
  // decals are clipped to this 2D projection at construction, then lifted by
  // a few millimetres. They cannot cut through the nose/cheeks or z-fight.
  const surface=[]
  for(let i=0;i<indices.length;i+=3) {
    const points=indices.slice(i,i+3).map(k=>positions.slice(k*3,k*3+3))
    const [a,b,c]=points,area=cross(a,b,c)
    if(area>=-1e-9)continue
    const [minX,maxX,minY,maxY]=bounds(points)
    surface.push({points,area,minX,maxX,minY,maxY})
  }
  return {geometry,rows,surface}
}
const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
const bounds=points=>[Math.min(...points.map(p=>p[0])),Math.max(...points.map(p=>p[0])),
  Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[1]))]

// Clip a polygon to a clockwise skin triangle. This uses the existing
// triangulation's piecewise planar depth, avoiding floating feature meshes.
function clip(poly,triangle) {
  for(let i=0;i<3&&poly.length;i++) {
    const a=triangle[i],b=triangle[(i+1)%3],next=[]
    let p=poly.at(-1),pd=cross(a,b,p)
    for(const q of poly) {
      const qd=cross(a,b,q)
      if((pd<=0)!==(qd<=0)) {
        const f=pd/(pd-qd)
        next.push([p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f])
      }
      if(qd<=0)next.push(q)
      p=q;pd=qd
    }
    poly=next
  }
  return poly
}
function patch(head,name,color,outline,surface,offset=.002) {
  const vertices=[],indices=[]
  const [minX,maxX,minY,maxY]=bounds(outline)
  // Triangulate non-convex details such as the cupid's bow or smile crease;
  // clip each resulting triangle to each overlapping facial plane.
  const parts=T.ShapeUtils.triangulateShape(outline.map(p=>new T.Vector2(...p)),[])
  for(const {points:[a,b,c],area,minX:x0,maxX:x1,minY:y0,maxY:y1} of surface) {
    if(x1<minX||x0>maxX||y1<minY||y0>maxY)continue
    for(const part of parts) {
      const poly=clip(part.map(i=>outline[i]),[a,b,c])
      if(poly.length<3)continue
      const start=vertices.length/3
      for(const p of poly) {
        const u=cross(b,c,p)/area,v=cross(c,a,p)/area
        vertices.push(p[0],p[1],a[2]*u+b[2]*v+c[2]*(1-u-v)-offset)
      }
      for(let i=1;i<poly.length-1;i++) {
        const turn=cross(poly[0],poly[i],poly[i+1])
        if(Math.abs(turn)>1e-12)indices.push(start,...(turn<0?[start+i,start+i+1]:[start+i+1,start+i]))
      }
    }
  }
  const m=piece(head,color,mesh(vertices,indices))
  m.name=name
  return m
}
const ellipse=(x,y,w,h,n=12)=>Array.from({length:n},(_,i)=>{
  const a=tau*i/n
  return [x+w*Math.cos(a),y-h*Math.sin(a)]
})

function features(head,design,surface) {
  const {skin,hair,iris}=design
  const lip=new T.Color(skin).lerp(new T.Color(0xa45e54),.43)
  const brow=shade(hair,.58)
  for(const s of [-1,1]) {
    const x=s*.044,y=.135
    const local=points=>points.map(([u,v])=>[x+u,y+v+s*u*.09])
    const eyeOutline=[[-.021,0],[-.016,.005],[-.008,.009],[0,.010],[.009,.008],[.016,.004],[.021,-.001],[.015,-.004],[.006,-.006],[-.007,-.006],[-.016,-.004]]
    patch(head,'Eye contour',shade(skin,.56),local(eyeOutline.map(([u,v])=>[u*.94,v*.85])),surface,.0028)
    const sclera=local(eyeOutline.map(([u,v])=>[u*.85,v*.68-.0005]))
    patch(head,'Sclera',0xf2e5d4,sclera,surface,.0039)
    // Iris clipped to the flattened almond eye; a tiny glint, not a bulging
    // eyeball. The eyelid still reads at ordinary first-person distance.
    patch(head,'Iris',iris,ellipse(x,y,.0076,.0059,10),surface,.0050)
    patch(head,'Pupil',0x302d29,ellipse(x,y,.0035,.0043,8),surface,.006)
    patch(head,'Eye highlight',0xffeed6,ellipse(x-.002,y+.0025,.0014,.0013,6),surface,.0068)
    const browShape=[[-.023,-.001],[-.014,.004],[-.004,.006],[.009,.006],[.021,.001],[.022,-.002],[.009,.002],[-.004,.002],[-.016,0]]
    patch(head,'Tapered brow',brow,browShape.map(([u,v])=>[x+u,.156+v+s*u*.12]),surface,.0035)
    // Small inset nostrils tucked below the integrated nose and sculpted ears.
    patch(head,'Nostril',shade(skin,.64),ellipse(s*.011,.083,.004,.0024,8),surface,.0018)
    const ear=oval(head,skin,s*.103,.112,.006,.014,.027,.016,10,4)
    ear.name='Ear';ear.rotation.z=-s*.11
    oval(head,shade(skin,.91),s*.108,.111,-.003,.006,.016,.008,8,3)
  }
  patch(head,'Upper lip',lip,[[-.023,.054],[-.014,.057],[-.006,.061],[0,.058],[.006,.061],[.014,.057],[.023,.054],[.012,.052],[0,.052],[-.012,.052]],surface,.0028)
  patch(head,'Lower lip',shade(lip,1.10),[[-.023,.054],[-.012,.052],[0,.052],[.012,.052],[.023,.054],[.015,.048],[.006,.046],[-.006,.046],[-.015,.048]],surface,.0027)
  patch(head,'Smile crease',shade(lip,.70),[[-.021,.054],[-.012,.0535],[0,.0528],[.012,.0535],[.021,.054],[.012,.0522],[0,.0515],[-.012,.0522]],surface,.0040)
}

// A broad tapered hair mass from shaped cross sections. It remains distinct
// in silhouette but has very few faces, unlike individual strand meshes.
function hairMass(head,color,rows,n,name) {
  const shape=profile(rows.map(([y,w,d,z])=>[y,w,d,z]),n)
  const p=shape.attributes.position
  for(let i=0;i<rows.length;i++)for(let k=0;k<n;k++)p.setX(i*n+k,p.getX(i*n+k)+(rows[i][4]??0))
  shape.computeVertexNormals()
  const m=piece(head,color,shape);m.name=name
  return m
}
function ponytail(head,design,rows) {
  const {hair,face:[w,d]}=design
  const n=24
  const cap=profile([[0,w*1.04,d*1.06,.007],[.219,w*1.075,d*1.07,.007],
    [.249,w*.92,d*.95,.011],[.270,w*.64,d*.70,.012],[.281,w*.28,d*.33,.012]],n)
  const ps=cap.attributes.position
  // Side-swept hairline, ears exposed at the temples, low hair at the nape.
  // Follow the sculpt's true perimeter instead of a large uniform helmet.
  for(let i=0;i<n;i++) {
    const a=tau*(i+.5)/n,front=Math.cos(a)
    const y=.118+.077*front+.021*Math.sin(a)*Math.max(0,front)+.015*Math.sin(a)**2
    let k=rows.findIndex(row=>row[0]>y)
    k=Math.max(1,k)
    const [lo,hi]=[rows[k-1],rows[k]],f=(y-lo[0])/(hi[0]-lo[0])
    const lerp=(index)=>T.MathUtils.lerp(lo[index],hi[index],f)
    const x=(lerp(1)+.007)*Math.sin(a)
    const z=lerp(3)-(lerp(2)+.009)*Math.cos(a)
    ps.setXYZ(i,x,y,z)
  }
  cap.computeVertexNormals()
  piece(head,hair,cap).name='Pulled-back crown'
  // Side part and two sculpted, tapered sweeps from the crown to the temples.
  // The wide upper-left sweep supplies the characteristic diagonal fringe.
  hairMass(head,shade(hair,1.12),[
    [.148,.008,.011,-.057,-.094],[.170,.022,.020,-.070,-.082],
    [.195,.038,.024,-.087,-.063],[.221,.053,.027,-.092,-.030],
    [.247,.046,.031,-.070,.004],[.269,.023,.025,-.040,.024]
  ],10,'Swept front lock')
  hairMass(head,shade(hair,1.04),[
    [.157,.008,.012,-.050,.093],[.179,.022,.020,-.071,.080],
    [.210,.033,.021,-.077,.057],[.241,.038,.023,-.055,.038],
    [.263,.021,.022,-.021,.030]
  ],10,'Part-side lock')
  // Small tie connects a rounded high ponytail sweeping down along the
  // upper back; mass is offset sideways at the tip for a natural silhouette.
  oval(head,shade(hair,.56),.004,.172,.121,.032,.019,.030,10,3).name='Ponytail tie'
  hairMass(head,shade(hair,.91),[
    [-.143,.013,.016,.127,-.038],[-.114,.033,.030,.158,-.033],
    [-.061,.054,.043,.184,-.021],[.002,.065,.051,.190,-.010],
    [.067,.064,.052,.171,.001],[.126,.049,.043,.148,.005],
    [.166,.031,.030,.132,.004],[.184,.024,.020,.120,.004]
  ],12,'Ponytail')
}

export function professionalHead(chest,design) {
  const head=joint(chest,0,design.torso+.047,-.007)
  head.name='head'
  const {geometry,rows,surface}=skull(design)
  piece(head,design.skin,geometry).name='Sculpted face'
  features(head,design,surface)
  ponytail(head,design,rows)
  return head
}
