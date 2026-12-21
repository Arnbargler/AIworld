import * as T from 'three'

// Only the selected actor's current, authoritative remaining leg. It can
// change to a detour, reverse/retreat, follow route or a park trip at runtime.
export function npcNavigationDebug() {
  const root=new T.Group()
  root.name='NPC navigation debug'
  root.visible=false
  let selected,geometry=new T.BufferGeometry()
  const line=new T.Line(geometry,new T.LineBasicMaterial({color:0x36f6ff,depthTest:false,depthWrite:false,transparent:true,opacity:.95,fog:false}))
  const nodes=new T.Points(geometry,new T.PointsMaterial({color:0x36f6ff,size:4,sizeAttenuation:false,depthTest:false,depthWrite:false,fog:false}))
  line.name='Selected NPC route';nodes.name='Selected NPC waypoints'
  for(const obj of [line,nodes]) {obj.renderOrder=900;obj.visible=false;root.add(obj)}
  function marker(name,color) {
    const m=new T.Mesh(new T.OctahedronGeometry(1,0),new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false,fog:false}))
    m.name=name;m.renderOrder=910;m.visible=false;root.add(m);return m
  }
  const destination=marker('Destination',0xffba44),npc=marker('Selected NPC',0xff51d7),next=marker('Next waypoint',0xffffff)
  const place=(marker,p,y)=>marker.position.set(p[0],p[1]+y,p[2])
  return {root,sync(selection) {
    selected=selection
    const path=selection?.path??[]
    const previous=geometry.getAttribute('position')
    if(path.length>=2) {
      if(!previous||previous.count!==path.length) {
        geometry.dispose()
        geometry=new T.BufferGeometry()
        geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(path.length*3),3))
        line.geometry=nodes.geometry=geometry
      }
      const points=geometry.getAttribute('position')
      for(let i=0;i<path.length;i++)points.setXYZ(i,path[i][0],path[i][1]+.12,path[i][2])
      points.needsUpdate=true
      geometry.computeBoundingSphere()
      place(next,path[1],.28)
      place(destination,path.at(-1),.4)
    }
    line.visible=nodes.visible=next.visible=destination.visible=path.length>=2
    npc.visible=!!selection?.position
    if(npc.visible)place(npc,selection.position,1.2)
  },update(enabled,overhead,poses) {
    root.visible=!!enabled&&!!selected
    if(!root.visible)return
    for(const [m,size] of [[destination,overhead?5:.45],[npc,overhead?4:.22],[next,overhead?2:.12]])m.scale.setScalar(size)
    const live=poses?.get(selected.id)
    if(live&&npc.visible)npc.position.set(live.x,live.y+1.2,live.z)
    else if(npc.visible)place(npc,selected.position,1.2)
  }}
}
