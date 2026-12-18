import * as T from 'three'

// Skids sit on y=0, nose points down -Z.
export function gyro() {
  const root = new T.Group(), body = new T.Group()
  root.add(body)
  const orange = 0xff622a, graphite = 0x202e38, cream = 0xffefd2, gold = 0xffc341
  const cube = new T.BoxGeometry()
  const materials = new Map()
  function part(parent,color,x,y,z,w,h,d) {
    if (!materials.has(color)) materials.set(color,new T.MeshStandardMaterial({
      color,flatShading:true,roughness:.65
    }))
    const mesh = new T.Mesh(cube,materials.get(color))
    mesh.position.set(x,y,z)
    mesh.scale.set(w,h,d)
    mesh.castShadow = true
    parent.add(mesh)
    return mesh
  }
  const box = (...args)=>part(body,...args)
  const seats = {}
  // Open roll cage with a shared footwell and a high central gearbox.
  box(orange,0,.42,-.12,1.82,.13,2.1)
  box(graphite,0,2.16,.08,.68,.24,.78)
  box(cream,0,2.35,0,.12,.36,.12)
  box(orange,0,1.02,2.38,.2,.23,3.58).rotation.x = -.22
  box(cream,0,1.4,3.87,1.84,.09,.45)
  box(orange,0,1.85,4,.14,1.5,.53).rotation.x = .27
  box(gold,0,2.53,4.18,.16,.12,.56)
  box(orange,0,2.26,.44,1.85,.09,.09)
  box(graphite,0,.88,-.98,1.73,.22,.24)
  for (const side of [-1,1]) {
    const x = side*.43
    const seat = new T.Group()
    seat.position.set(x,.99,-.08)
    body.add(seat)
    seats[side<0 ? 'pilot' : 'passenger'] = seat
    box(graphite,x,.68,-.08,.56,.39,.53)
    box(graphite,x,1.08,.27,.56,.65,.1).rotation.x = .12
    box(orange,side*.88,1.36,.44,.085,1.81,.085)
    box(orange,side*.88,1.36,-.32,.075,2.36,.075).rotation.x = .7
    box(graphite,side*.8,.07,0,.1,.13,2.72)
    for (const z of [-.74,.74])
      box(cream,side*.8,.26,z,.09,.4,.1)
    box(side<0 ? 0xff2735 : 0x36ecb3,side*.9,.9,-.68,.1,.1,.14)
  }
  box(graphite,-.43,.82,-.62,.06,.75,.06).rotation.x = -.18
  box(cream,-.43,1.17,-.55,.52,.06,.07)
  const rotor = new T.Group(), tail = new T.Group()
  rotor.position.y = 2.54
  tail.position.set(.21,1.76,4)
  body.add(rotor,tail)
  for (const side of [-1,1]) {
    part(rotor,graphite,side*1.78,0,0,3.56,.055,.21)
    part(rotor,gold,side*3.49,0,0,.19,.065,.22)
    part(tail,graphite,0,side*.29,0,.06,.58,.11)
    part(tail,cream,0,side*.55,0,.07,.11,.12)
  }
  part(rotor,cream,0,.05,0,.23,.14,.23)
  let speed = 0
  return {root,seats,update(v,pose,dt) {
    root.position.set(pose.x,pose.y,pose.z)
    root.rotation.y = pose.yaw
    const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw)
    body.rotation.x = (v.vx*sin+v.vz*cos)*.005
    body.rotation.z = (v.vz*sin-v.vx*cos)*.006
    speed += ((v.pilot ? 24 : 0)-speed)*(1-Math.exp(-dt*4))
    rotor.rotation.y += speed*dt
    tail.rotation.x += speed*dt*2.4
  }}
}
