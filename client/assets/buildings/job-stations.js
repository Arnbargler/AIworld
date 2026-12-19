// Work slots belong to the installed object, not every copy of a furniture
// model (a showroom crash cart is not a hospital job). Coordinates are in
// the assembled building's local space, before the site transform.
import { interactionObject } from './interaction-kit.js'

export function attachJobStations(type,objects) {
  const find=id=>objects.find(o=>o.id===id)
  function standing(id,role,index,anchor,approach,roundTo) {
    const object=find(id)
    if(!object) throw Error('Missing workstation '+type+'/'+id)
    const a=anchor??object.slots[0].anchor
    const dx=a[0]-approach[0],dz=a[2]-approach[2],len=Math.hypot(dx,dz)
    object.slots.push({id:'work-'+index,actions:['work'],pose:'standing',
      anchor:[...a],approaches:[[...approach]],facing:[dx/len,0,dz/len],
      jobRole:role,jobIndex:index,...(roundTo?{roundTo}:{})})
  }
  function rest(id,role,index) {
    const slot=find(id)?.slots[0]
    if(!slot) throw Error('Missing work seat '+type+'/'+id)
    slot.actions.push('work')
    slot.jobRole=role;slot.jobIndex=index
    if(slot.pose==='lying') slot.approaches=[slot.exit]
    if(role==='Student') slot.approaches=slot.approaches.map(([x,y,z])=>[x,y,z+.12])
  }
  if(type==='hospital') {
    standing('ground/reception/receptionCounter','Receptionist',0,null,[-7.6,0,2.515])
    for(let level=1;level<=3;level++) {
      const prefix='floor-'+level+'/ward-',y=.0625+3.4*level
      standing(prefix+'1-cart/medicalCart',level===1?'Doctor':'Nurse',level===1?0:level-2,
        null,[3.15,y,-4.92],prefix+'2-cart/medicalCart')
      for(let ward=1;ward<=2;ward++) rest(prefix+ward+'-bed/bed','Patient',(level-1)*2+ward-1)
    }
  }
  if(type==='policeStation') {
    standing('reception/counter/receptionCounter','Receptionist',0,null,[-5.9,0,-1.085])
    for(let i=0;i<2;i++) rest('officer-'+(i+1)+'/chair/officeChair','Officer',i)
  }
  if(type==='pub') for(const [i,x] of [-2.742,.842].entries())
    standing('bar-front/serviceCounter','Bartender',i,[x,1.11,-1.35],[x,0,-2.25647])
  if(type==='burgerWorld') standing('register-2/cashRegister','Counter worker',0,null,[1.55,0,-1.9375])
  if(type==='school') for(const [i,s] of [-1,1].entries()) {
    standing(i?'board-right/chalkboard':'board-left/chalkboard','Teacher',i,null,[s*4.65,0,-5.2])
    for(let j=1;j<=5;j++) rest('student-'+s+'-'+j+'/chair/chair','Student',i*5+j-1)
  }
  if(type==='prison') {
    standing('guard-post/checkpoint/window-counter/windowCounter','Guard',0,
      [4.4,.97,12.24],[4.4,.1275,11.275])
    for(const [i,[x,z]] of [[-15.75,-11.75],[15.75,-11.75],[-15.75,11.75]].entries()) {
      // Existing yard floodlight pole serves as the guard's station marker.
      const approach=[Math.sign(x)*14.85,.065,Math.sign(z)*10.85]
      const anchor=[x,1.2,z],dx=x-approach[0],dz=z-approach[2],len=Math.hypot(dx,dz)
      objects.push(interactionObject('guard-post-'+(i+2),'guardPost',[{
        id:'work',actions:['work'],pose:'standing',anchor,approaches:[approach],
        facing:[dx/len,0,dz/len],jobRole:'Guard',jobIndex:i+1
      }]))
    }
  }
  return objects
}
