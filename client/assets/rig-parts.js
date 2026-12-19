import * as T from 'three'

// Profiles run from bottom to top. Each ring gives height, half-width,
// half-depth and optional fore/aft offset. Local forward is negative Z.
export function profile(rows,n=6) {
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

export function joint(parent,x,y,z=0) {
  const pivot = new T.Group()
  parent.add(pivot)
  pivot.position.set(x,y,z)
  return pivot
}

export function piece(parent,color,shape,x=0,y=0,z=0) {
  const m = new T.Mesh(shape,new T.MeshStandardMaterial({color,flatShading:true}))
  m.position.set(x,y,z)
  m.receiveShadow = true
  parent.add(m)
  return m
}

export function oval(parent,color,x,y,z,w,h,d,segments=6,rings=4) {
  const shape = new T.SphereGeometry(1,segments,rings)
  return piece(parent,color,shape.scale(w,h,d),x,y,z)
}

export function strip(parent,color,x,y,z,w,h,d) {
  return piece(parent,color,new T.BoxGeometry(w,h,d),x,y,z)
}

// A small contact shadow that follows the same terrain triangles as the rig.
export function contactShadow(root,width=.29,length=width) {
  const shape = new T.CircleGeometry(width,20).rotateX(-Math.PI/2).scale(1,1,length/width)
  const shadow = new T.Mesh(shape,new T.MeshBasicMaterial({
    color:0x14222a,transparent:true,opacity:.32,depthWrite:false
  }))
  const base = shape.attributes.position
  root.add(shadow)
  function projectShadow(terrain) {
    const {x,y,z} = root.position, yaw = root.rotation.y
    const floor = terrain(x,z)
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    for (let i=0;i<base.count;i++) {
      const u = base.getX(i), v = base.getZ(i)
      base.setY(i,terrain(x+u*cos+v*sin,z-u*sin+v*cos)-floor)
    }
    base.needsUpdate = true
    shadow.visible = true
    shadow.position.y = floor-y+.016
    shadow.material.opacity = .32/(1+Math.max(0,y-floor)*2)
  }
  return {shadow,projectShadow}
}
