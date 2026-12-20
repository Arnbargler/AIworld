import * as T from 'three'
import { worldTag } from '../world-tags.js'

// Local-only overlay: one static line and point batch for the route, plus
// home/pub markers and the moving NPC/next waypoint. Nothing is sent back.
export function npcNavigationDebug(plan) {
  const root=new T.Group()
  root.name='NPC navigation debug'
  root.visible=false
  if(!plan) return {root,update(){}}
  const points=plan.route.map(p=>new T.Vector3(p.x,p.y+.12,p.z))
  const geometry=new T.BufferGeometry().setFromPoints(points)
  const line=new T.Line(geometry,new T.LineBasicMaterial({color:0x36f6ff,depthTest:false,depthWrite:false,transparent:true,opacity:.9,fog:false}))
  const nodes=new T.Points(geometry,new T.PointsMaterial({color:0x36f6ff,size:4,sizeAttenuation:false,depthTest:false,depthWrite:false,fog:false}))
  for(const obj of [line,nodes]) {obj.renderOrder=900;root.add(obj)}
  function marker(color) {
    const m=new T.Mesh(new T.OctahedronGeometry(1,0),new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false,fog:false}))
    m.renderOrder=910
    root.add(m)
    return m
  }
  const home=marker(0x72ff85),pub=marker(0xffba44),npc=marker(0xff51d7),next=marker(0xffffff)
  const homeTag=worldTag({name:'Home',lines:['HOME',plan.homeAddress.split(' · ').at(-1)],width:3.5})
  const pubTag=worldTag({name:'Pub',lines:[plan.activity==='visitPub'?'PUB':plan.activity==='workShift'?'WORK':'WALK'],width:3.5})
  for(const tag of [homeTag,pubTag]) {
    tag.material.depthTest=false
    tag.renderOrder=920
    root.add(tag)
  }
  const homePos=plan.homeSite,pubPos=plan.destinationSite??plan.pubSite
  return {root,update(enabled,overhead,pose,state) {
    root.visible=enabled
    if(!enabled) return
    home.position.set(homePos.x,homePos.y+(plan.homeAddress.includes('Apartments 1')?19:5)+(overhead?1:0),homePos.z)
    pub.position.set(pubPos.x,pubPos.y+5,pubPos.z)
    homeTag.position.copy(home.position).add(new T.Vector3(0,1,0))
    pubTag.position.copy(pub.position).add(new T.Vector3(0,1,0))
    // The original route is not the temporary facility trip. Keep the
    // live actor/next waypoint, but don't draw a misleading old commute.
    line.visible=nodes.visible=pub.visible=!(state?.override||state?.parkAddress)
    for(const [m,size] of [[home,overhead?5:.45],[pub,overhead?5:.45],[npc,overhead?4:.22],[next,overhead?2:.12]]) m.scale.setScalar(size)
    homeTag.visible=!overhead
    pubTag.visible=!overhead&&!(state?.override||state?.parkAddress)
    npc.visible=next.visible=!!pose
    if(!pose) return
    npc.position.set(pose.x,pose.y+2.2,pose.z)
    const i=Math.max(0,Math.min(plan.route.length-1,(state?.index??0)+(state?.direction??1)))
    if(state?.next) next.position.set(state.next.x,state.next.y+.27,state.next.z)
    else if(state?.override||state?.parkAddress) next.visible=false
    else next.position.copy(points[i]).add(new T.Vector3(0,.15,0))
  }}
}
