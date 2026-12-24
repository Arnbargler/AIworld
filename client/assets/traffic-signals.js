import * as T from 'three'

// Three static instanced meshes for the entire city, no actual point lights,
// shadows or per-head scene nodes. Only lens colours change on a phase change.
export function trafficSignalView(sites=[]){
  const root=new T.Group(),heads=[]
  for(const [i,s] of sites.entries())for(const [group,arms] of s.groups.entries())for(const a of arms){
    const along=Math.min(7,Math.max(3.5,a.length*.45)),side=3.8
    heads.push({i,group,x:s.x+a.x*along+a.z*side,z:s.z+a.z*along-a.x*side,y:s.y,angle:Math.atan2(a.x,a.z),a})
  }
  if(!heads.length)return {root,sync(){}}
  const dark=new T.MeshStandardMaterial({color:0x31383a,roughness:.8})
  const poles=new T.InstancedMesh(new T.CylinderGeometry(.065,.085,3.3,6),dark,heads.length)
  const cases=new T.InstancedMesh(new T.BoxGeometry(.34,.85,.25),dark,heads.length)
  const lenses=new T.InstancedMesh(new T.CircleGeometry(.105,12),new T.MeshBasicMaterial({color:0xffffff,toneMapped:false}),heads.length*3)
  const dummy=new T.Object3D(),color=new T.Color()
  const place=(mesh,i,h,y,front=0)=>{
    dummy.position.set(h.x+h.a.x*front,h.y+y,h.z+h.a.z*front)
    dummy.rotation.set(0,h.angle,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix)
  }
  const off=[0x351519,0x392b10,0x123527],on=[0xff352b,0xffd23b,0x2aff80]
  for(const [i,h] of heads.entries()){
    place(poles,i,h,1.65);place(cases,i,h,3.58)
    for(let j=0;j<3;j++)place(lenses,i*3+j,h,3.83-j*.25,.131)
  }
  root.add(poles,cases,lenses)
  let last
  function sync(phases=''){
    if(phases===last)return
    last=phases
    for(const [i,h] of heads.entries()){
      const code=phases[h.i]??'-',phase=parseInt(code,36)
      const active=code==='-'?-1:code==='r'||Math.floor(phase/2)!==h.group?0:phase%2===0?2:1
      for(let j=0;j<3;j++)lenses.setColorAt(i*3+j,color.setHex(j===active?on[j]:off[j]))
    }
    lenses.instanceColor.needsUpdate=true
  }
  sync()
  return {root,sync}
}
