import * as T from 'three'
import { model } from '../models.js'
import { part } from '../shapes.js'
import { maxTrafficCars } from '../../settings.js'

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

// All test cars share the exact phase-1 geometry and materials: five scene
// draws for the entire fleet, including spinning wheels and brake lenses.
export function carFleet(capacity=maxTrafficCars){
  const root=new T.Group(),template=car().root
  const [body,shadow,wheels,front,rear]=template.children
  const batch=(source,n)=>{
    const mesh=new T.InstancedMesh(source.geometry,source.material,capacity*n)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.count=0;mesh.receiveShadow=source.receiveShadow
    // Moving instances span the city. Avoid stale cached bounds.
    mesh.frustumCulled=false;root.add(mesh);return mesh
  }
  const shell=batch(body,1),disc=batch(shadow,1),tyres=batch(wheels,4),head=batch(front,2),tail=batch(rear,2)
  tail.material.color.setHex(0xffffff)
  const colour=new T.Color(),world=new T.Matrix4(),local=new T.Matrix4(),matrix=new T.Matrix4()
  const tracks=new Map(),wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
  const write=(mesh,index,x,y,z,spin=0)=>{
    local.makeRotationX(spin).setPosition(x,y,z);matrix.multiplyMatrices(world,local);mesh.setMatrixAt(index,matrix)
  }
  let count=0
  return {root,pose:id=>tracks.get(id)?.shown,update(states,dt){
    let i=0,dirty=false,brakes=false
    for(const v of states){
      if(v.type!=='car'||i>=capacity)continue
      let t=tracks.get(v.id)
      let fresh=!t||t.index!==i
      if(!t){t={shown:{...v},from:{...v},target:{...v},elapsed:.05,spin:0};tracks.set(v.id,t)}
      t.index=i
      if(v.x!==t.target.x||v.y!==t.target.y||v.z!==t.target.z||v.yaw!==t.target.yaw){
        Object.assign(t.from,t.shown);Object.assign(t.target,v);t.elapsed=0
      }
      const elapsed=Math.min(.05,t.elapsed+dt),f=elapsed/.05,a=t.from,b=t.target
      if(fresh||elapsed!==t.elapsed){
        const x=a.x+(b.x-a.x)*f,z=a.z+(b.z-a.z)*f,y=a.y+(b.y-a.y)*f
        t.spin=(t.spin-Math.hypot(x-t.shown.x,z-t.shown.z)/.29)%(2*Math.PI)
        Object.assign(t.shown,{x,y,z,yaw:a.yaw+wrap(b.yaw-a.yaw)*f})
        world.makeRotationY(t.shown.yaw).setPosition(x,y+.025,z)
        shell.setMatrixAt(i,world);write(disc,i,0,.01,0)
        let k=i*4
        for(const side of [-1,1])for(const z of [-1.12,1.12])write(tyres,k++,side*.71,.29,z,t.spin)
        for(const [j,side] of [-1,1].entries()){
          write(head,i*2+j,side*.53,.7,-1.78);write(tail,i*2+j,side*.53,.7,1.78)
        }
        dirty=true
      }
      t.elapsed=elapsed
      if(fresh||t.braking!==v.braking){
        colour.setHex(v.braking?0xff3020:0xb23b30)
        tail.setColorAt(i*2,colour);tail.setColorAt(i*2+1,colour);t.braking=v.braking;brakes=true
      }
      i++
    }
    if(count!==i){count=i;shell.count=disc.count=i;tyres.count=i*4;head.count=tail.count=i*2}
    root.visible=i>0
    if(dirty)for(const mesh of root.children)mesh.instanceMatrix.needsUpdate=true
    if(brakes)tail.instanceColor.needsUpdate=true
  }}
}
