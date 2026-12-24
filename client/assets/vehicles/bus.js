import * as T from 'three'
import { model } from '../models.js'
import { part } from '../shapes.js'
import { busLength,busWidth,busDoorAlong,busAxle } from '../../vehicle-footprint.js'

const box=(...args)=>part('box',...args)
const cream=0xf0e6c8,teal=0x356e69,trim=0x233a3d,seat=0x38635b,glass=0x547982
const half=busLength/2,w=busWidth/2
export const busDoorWidth=1.0
// Interior coordinates relative to the vehicle, ready for the later
// boarding milestone. No solid glass-filled cabin or solid body block.
// Three forward-facing seats on each side of the central aisle, plus a
// full-width three-person bench flush with the inner rear wall.
// The separate driver seat is not a passenger slot.
export const busDriverSeat=Object.freeze([-.53,.94,-half+.82])
const sideSeats=[-.57,.57].flatMap(x=>[-.60,.35,1.30].map(z=>[x,.86,z]))
const rearSeatZ=half-.32
const rearSeats=[-.53,0,.53].map(x=>[x,.86,rearSeatZ])
export const busSeats=Object.freeze([...sideSeats,...rearSeats])
const benchWidth=busWidth-.25,axles=[-busAxle,busAxle]
const doorZ=-busDoorAlong
const shellParts=[
  box(trim,busWidth-.12,.24,busLength-.08,0,.45,0),
  box(cream,busWidth-.04,.16,busLength-.02,0,2.58,0),
  box(teal,busWidth-.06,.48,.09,0,.81,-half+.05),box(teal,busWidth-.06,.48,.09,0,.81,half-.05),
  box(cream,busWidth-.04,.22,.09,0,2.40,-half+.05),box(cream,busWidth-.04,.22,.09,0,2.40,half-.05),
  box(trim,busWidth-.08,.12,.09,0,1.14,-half+.05),box(trim,busWidth-.08,.12,.09,0,1.14,half-.05),
  box(trim,busWidth-.36,.19,.10,0,.40,-half+.05),box(trim,busWidth-.36,.19,.10,0,.40,half-.05),
  // Continuous side waist only where there is no passenger door.
  ...[-1,1].flatMap(side=>{
    const sections=side===-1?[[-half,half]]:[[-half,doorZ-busDoorWidth/2],[doorZ+busDoorWidth/2,half]]
    return sections.flatMap(([a,b])=>[
      box(teal,.09,.55,b-a,side*(w-.05),.85,(a+b)/2),
      box(cream,.09,.18,b-a,side*(w-.05),1.19,(a+b)/2),
      box(cream,.09,.16,b-a,side*(w-.05),2.43,(a+b)/2)
    ])
  }),
  ...[-1,1].flatMap(side=>[-half+.07,doorZ-.55,doorZ+.55,-.24,.76,1.76,half-.07].map(z=>box(cream,.09,1.14,.085,side*(w-.05),1.85,z))),
  box(cream,.075,1.2,.075,0,1.85,-half+.05),
  box(trim,1.25,.23,.04,0,2.40,-half+.02),
  // Floor is the cabin's actual walk surface; step at the passenger door.
  box(0x697575,busWidth-.19,.08,busLength-.18,0,.60,0),
  box(0x8f9690,.22,.13,.93,w-.16,.44,doorZ),
  box(trim,.46,.12,.53,...busDriverSeat),box(trim,.46,.59,.09,busDriverSeat[0],1.22,busDriverSeat[2]+.28),
  box(trim,.46,.18,.36,busDriverSeat[0],1.23,-half+.35),
  ...sideSeats.flatMap(([x,y,z])=>[box(seat,.44,.12,.42,x,y,z),box(seat,.44,.53,.09,x,y+.26,z+.16),box(trim,.06,.23,.06,x,y-.17,z)]),
  // One continuous cushion and backrest, not three separate rear chairs.
  box(seat,benchWidth,.12,.42,0,.86,rearSeatZ),
  box(seat,benchWidth,.53,.09,0,1.12,half-.14),
  ...[-.53,.53].map(x=>box(trim,.06,.23,.06,x,.69,rearSeatZ)),
  ...[-1,1].flatMap(side=>axles.map(z=>box(trim,.25,.25,.25,side*(w-.15),.38,z)))
]
const glassParts=[
  box(glass,busWidth-.20,1.12,.035,0,1.82,-half+.05),
  box(glass,busWidth-.20,1.12,.035,0,1.82,half-.05),
  box(glass,.035,1.12,busLength-.18,-w+.05,1.82,0),
  ...[[-half+.06,doorZ-.5],[doorZ+.5,half-.06]].map(([a,b])=>box(glass,.035,1.12,b-a,w-.05,1.82,(a+b)/2))
]
// Two sliding leaves form ONE front door set. They retract along the
// side of the body, rather than swinging into the neighboring lane.
const doorParts=[box(teal,.075,.56,.48,0,.86,0),box(cream,.075,.09,.48,0,1.18,0),
  box(glass,.075,1.07,.48,0,1.80,0),box(cream,.075,.08,.48,0,2.36,0),
  ...[-.2175,.2175].map(z=>box(cream,.075,1.19,.045,0,1.79,z))]

export function busFleet(capacity){
  const root=new T.Group();root.name='Town Shuttle fleet'
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.8,flatShading:true})
  const batch=(geometry,material,mult=1)=>{
    const mesh=new T.InstancedMesh(geometry,material,capacity*mult)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;mesh.count=0
    root.add(mesh);return mesh
  }
  const shell=batch(model('town-shuttle',0,shellParts),material);shell.receiveShadow=true
  const windows=batch(model('shuttle-glass',0,glassParts),new T.MeshStandardMaterial({vertexColors:true,transparent:true,opacity:.5,roughness:.45,depthWrite:false}))
  const doors=batch(model('shuttle-door',0,doorParts),material,2)
  const wheels=batch(new T.CylinderGeometry(.34,.34,.22,12).rotateZ(Math.PI/2),new T.MeshStandardMaterial({color:0x252a2a}),4)
  const shadow=batch(new T.CircleGeometry(1,16).rotateX(-Math.PI/2).scale(w,1,half),
    new T.MeshBasicMaterial({color:0x15191c,transparent:true,opacity:.23,depthWrite:false}))
  const lamps=batch(new T.BoxGeometry(.29,.18,.045),new T.MeshBasicMaterial({color:0xffffff}),4)
  const matrix=new T.Matrix4(),world=new T.Matrix4(),local=new T.Matrix4(),colour=new T.Color(),tracks=new Map()
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
  const write=(mesh,i,x,y,z,spin=0)=>{
    local.makeRotationX(spin).setPosition(x,y,z);mesh.setMatrixAt(i,matrix.multiplyMatrices(world,local))
  }
  return {root,pose:id=>tracks.get(id)?.shown,update(states,dt){
    let count=0,dirty=false,lightsDirty=false
    for(const v of states){
      if(v.type!=='bus'||count>=capacity)continue
      const i=count++
      let t=tracks.get(v.id),fresh=!t||t.index!==i
      if(!t){t={shown:{...v},from:{...v},target:{...v},elapsed:.05,spin:0,door:v.doorOpen?1:0};tracks.set(v.id,t)}
      t.index=i
      if(v.x!==t.target.x||v.y!==t.target.y||v.z!==t.target.z||v.yaw!==t.target.yaw){
        Object.assign(t.from,t.shown);Object.assign(t.target,v);t.elapsed=0
      }
      const elapsed=Math.min(.05,t.elapsed+dt),f=elapsed/.05,a=t.from,b=t.target
      const door=Math.max(0,Math.min(1,t.door+(v.doorOpen?1:-1)*dt*2.5))
      if(fresh||elapsed!==t.elapsed||door!==t.door){
        const x=a.x+(b.x-a.x)*f,z=a.z+(b.z-a.z)*f,y=a.y+(b.y-a.y)*f
        t.spin=(t.spin-Math.hypot(x-t.shown.x,z-t.shown.z)/.34)%(2*Math.PI)
        Object.assign(t.shown,{x,y,z,yaw:a.yaw+wrap(b.yaw-a.yaw)*f})
        world.makeRotationY(t.shown.yaw).setPosition(x,y+.025,z)
        shell.setMatrixAt(i,world);windows.setMatrixAt(i,world);write(shadow,i,0,.01,0)
        for(const [j,side] of [-1,1].entries()){
          write(doors,i*2+j,w-.045,0,doorZ+side*(.25+door*.46))
          for(const [k,z] of axles.entries())write(wheels,i*4+j*2+k,side*(w-.14),.34,z,t.spin)
          write(lamps,i*4+j,side*(w-.27),.82,-half+.0225)
          write(lamps,i*4+2+j,side*(w-.27),.82,half-.0225)
        }
        dirty=true
      }
      if(fresh||v.braking!==t.braking){
        for(let j=0;j<4;j++)lamps.setColorAt(i*4+j,colour.setHex(j<2?0xfff4c8:v.braking?0xff3020:0xb23b30))
        lightsDirty=true;t.braking=v.braking
      }
      t.elapsed=elapsed;t.door=door
    }
    shell.count=windows.count=shadow.count=count;doors.count=count*2;wheels.count=lamps.count=count*4
    root.visible=count>0
    if(dirty)for(const m of root.children)m.instanceMatrix.needsUpdate=true
    if(lightsDirty)lamps.instanceColor.needsUpdate=true
  }}
}
