import * as T from 'three'

// Screen-space locator with a dark outline, bright rim and open centre.
// Generate once per scene without a DOM canvas or external art asset.
export function locatorTexture(tint=[255,38,199]) {
  const size=64,data=new Uint8Array(size*size*4)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const dx=x-(size-1)/2,dy=y-(size-1)/2
    const r=Math.hypot(dx,dy),diamond=Math.abs(dx)+Math.abs(dy)
    let color
    if(r>=18&&r<=30)color=r>=28||r<=20?[16,10,24]:r>=25?[255,255,255]:tint
    if(diamond<=10)color=diamond>=8?[16,10,24]:diamond<=2?[255,255,255]:tint
    if(color)data.set([...color,255],(y*size+x)*4)
  }
  const texture=new T.DataTexture(data,size,size,T.RGBAFormat)
  texture.colorSpace=T.SRGBColorSpace
  texture.minFilter=texture.magFilter=T.LinearFilter
  texture.needsUpdate=true
  return texture
}

// Only the selected actor's current, authoritative remaining leg. It can
// change to a detour, reverse/retreat, follow route or a park trip at runtime.
export function npcNavigationDebug() {
  const root=new T.Group()
  root.name='NPC navigation debug'
  root.visible=false
  let selected,overheadMode=false,geometry=new T.BufferGeometry()
  const line=new T.Line(geometry,new T.LineBasicMaterial({color:0x36f6ff,depthTest:false,depthWrite:false,transparent:true,opacity:.95,fog:false}))
  const nodes=new T.Points(geometry,new T.PointsMaterial({color:0x36f6ff,size:4,sizeAttenuation:false,depthTest:false,depthWrite:false,fog:false}))
  line.name='Selected NPC route';nodes.name='Selected NPC waypoints'
  for(const obj of [line,nodes]) {obj.renderOrder=900;obj.visible=false;root.add(obj)}
  function marker(name,color) {
    const m=new T.Mesh(new T.OctahedronGeometry(1,0),new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false,fog:false}))
    m.name=name;m.renderOrder=910;m.visible=false;root.add(m);return m
  }
  const destination=marker('Destination',0xffba44),npc=marker('Selected NPC',0xff51d7),next=marker('Next waypoint',0xffffff)
  const mapTexture=locatorTexture()
  const mapGeometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([0,0,0],3))
  const locator=new T.Points(mapGeometry,new T.PointsMaterial({map:mapTexture,size:60,sizeAttenuation:false,
    transparent:true,alphaTest:.1,depthTest:false,depthWrite:false,fog:false,toneMapped:false}))
  locator.name='Selected NPC locator';locator.renderOrder=930;locator.visible=false;root.add(locator)
  const beacon=new T.Line(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([0,0,0,0,32,0],3)),
    new T.LineBasicMaterial({color:0xff51d7,depthTest:false,depthWrite:false,fog:false,transparent:true,opacity:.9,toneMapped:false}))
  beacon.name='Selected NPC beacon';beacon.renderOrder=925;beacon.visible=false;root.add(beacon)
  const place=(marker,p,y)=>marker.position.set(p[0],p[1]+y,p[2])
  return {root,get selectedId(){return selected?.id},sync(selection) {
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
    npc.visible=!!selection?.position&&!overheadMode
    locator.visible=!!selection?.position
    beacon.visible=false
    if(selection?.position){place(npc,selection.position,1.2);locator.position.copy(npc.position);if(!overheadMode)locator.position.y+=1.6}
  },update(enabled,overhead,poses,observer) {
    overheadMode=overhead
    root.visible=!!enabled&&!!selected
    if(!root.visible)return
    for(const [m,size] of [[destination,overhead?5:.45],[npc,.22],[next,overhead?2:.12]])m.scale.setScalar(size)
    npc.visible=!!selected.position&&!overhead
    locator.visible=!!selected.position
    beacon.visible=false
    if(!selected.position)return
    const live=poses?.get(selected.id)
    if(live)npc.position.set(live.x,live.y+1.2,live.z)
    else place(npc,selected.position,1.2)
    // The target stays legible in both cameras. Close up, put it above
    // the head rather than hiding the face; at a distance add a skyward
    // beacon so a moving resident is easy to locate from the air.
    const far=!!observer&&npc.position.distanceTo(observer)>25
    locator.position.copy(npc.position)
    if(!overhead)locator.position.y+=1.6
    locator.material.size=(overhead||far?60:40)+4*Math.sin(performance.now()/420)
    beacon.visible=!overhead&&far
    if(beacon.visible)beacon.position.copy(locator.position)
  },dispose(){mapTexture.dispose()}}
}
