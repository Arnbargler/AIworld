import * as T from 'three'
import { model } from '../models.js'
import { part } from '../shapes.js'

const box=(...args)=>part('box',...args)

// A 3.6 x 1.65 m low-poly test hatchback; front faces -Z. The coloured
// shell is one draw, with shared wheel geometry/material and emissive lenses.
export function car(){
  const root=new T.Group(),blue=0x2686ae,glass=0x304755,trim=0x25313b
  const geometry=model('car',0,[
    box(blue,1.62,.64,3.56,0,.65,0),
    box(blue,1.47,.13,1.92,0,1.38,.15),
    box(glass,1.43,.66,1.93,0,1.07,.15),
    box(blue,1.5,.08,.045,0,1.03,-.83),box(blue,1.5,.08,.045,0,1.03,1.13),
    ...[-1,1].flatMap(s=>[
      box(blue,.07,.64,.08,s*.73,1.06,.14),
      box(blue,.07,.64,.08,s*.73,1.06,-.76),
      box(blue,.07,.64,.08,s*.73,1.06,1.05),
      box(trim,.04,.08,.24,s*.81,.85,.42)
    ]),
    box(trim,1.5,.18,.12,0,.44,-1.72),box(trim,1.5,.18,.12,0,.44,1.72)
  ])
  const body=new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.75}))
  // The shared sun map is cached for static architecture. A moving car
  // must not leave a frozen shadow behind; use a small moving contact disc.
  body.receiveShadow=true;root.add(body)
  const shadow=new T.Mesh(new T.CircleGeometry(1,16).rotateX(-Math.PI/2).scale(.92,1,1.9),
    new T.MeshBasicMaterial({color:0x15191c,transparent:true,opacity:.23,depthWrite:false}))
  shadow.position.y=.01;root.add(shadow)
  const wheelGeometry=new T.CylinderGeometry(.29,.29,.20,12).rotateZ(Math.PI/2)
  const wheelMaterial=new T.MeshStandardMaterial({color:0x252a2c,flatShading:true})
  const wheels=new T.InstancedMesh(wheelGeometry,wheelMaterial,4)
  const wheelMatrix=new T.Matrix4()
  let spin=0
  function setWheels(){
    let i=0
    for(const side of [-1,1])for(const z of [-1.12,1.12])
      wheels.setMatrixAt(i++,wheelMatrix.makeRotationX(spin).setPosition(side*.71,.29,z))
    wheels.instanceMatrix.needsUpdate=true
  }
  setWheels();root.add(wheels)
  const white=new T.MeshBasicMaterial({color:0xfff4c8}),red=new T.MeshBasicMaterial({color:0xc23b30})
  const lens=new T.BoxGeometry(.36,.15,.045)
  for(const front of [true,false]){
    const lights=new T.InstancedMesh(lens,front?white:red,2)
    for(const [i,side] of [-1,1].entries())lights.setMatrixAt(i,wheelMatrix.makeTranslation(side*.53,.7,front?-1.78:1.78))
    lights.instanceMatrix.needsUpdate=true;root.add(lights)
  }
  let initialized=false,elapsed=0,previous,target
  const shown={x:0,y:0,z:0,yaw:0}
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
  return {root,seats:{},update(v,pose,dt){
    if(!initialized){Object.assign(shown,v);previous={...shown};target={...v};initialized=true;elapsed=.05}
    if(v.x!==target.x||v.z!==target.z||v.y!==target.y||v.yaw!==target.yaw){
      previous={...shown};target={...v};elapsed=0
    }
    elapsed=Math.min(.05,elapsed+dt)
    const t=elapsed/.05,x=previous.x+(target.x-previous.x)*t,z=previous.z+(target.z-previous.z)*t
    const roll=Math.hypot(x-shown.x,z-shown.z)/.29
    Object.assign(shown,{x,z,y:previous.y+(target.y-previous.y)*t,yaw:previous.yaw+wrap(target.yaw-previous.yaw)*t})
    root.position.set(shown.x,shown.y+.025,shown.z);root.rotation.y=shown.yaw
    if(roll>0){spin=(spin-roll)%(2*Math.PI);setWheels()}
    red.color.setHex(v.braking?0xff3020:0xb23b30)
  }}
}
