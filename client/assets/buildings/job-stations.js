import { officeCenter,officeLevels,enclosedOfficeLevels } from './office-specs.js'
import { restaurantSpecs,restaurantTables } from './restaurant-specs.js'
// Work slots belong to the installed object, not every copy of a furniture
// model (a showroom crash cart is not a hospital job). Coordinates are in
// the assembled building's local space, before the site transform.
import { interactionObject } from './interaction-kit.js'

// Walkable aisle/landing checkpoints in local metres. A mobile job uses
// the normal work reservation and rounds executor, without claiming seats.
const cleaningPatrols={
  church:[[0,0,7],[0,0,3],[0,0,-3],[5.7,0,-3],[5.7,0,6],[-5.7,0,6],[-5.7,0,-3]],
  gym:[[0,0,5],[6,0,5],[6,0,2],[-7,0,2],[-7,0,-1],[0,0,-1],[5,0,-1]],
  pocketPark:[[0,0,4.5],[0,0,-2],[-4,0,-2],[4,0,-2]],
  school:[[0,0,5],[-7,0,5],[-5,0,1],[-7,0,-5],[7,0,5],[5,0,1],[7,0,-5]],
  hospital:[[-1.5,0,6],[-9,0,6],[8,0,6],[3,0,3],[3,3.4,3],[9,3.4,3],[3,6.8,3],[9,6.8,3],[3,10.2,3],[9,10.2,3]],
  pub:[[0,0,3],[0,0,0],[3,0,0],[3,0,-2]],
  burgerWorld:[[0,0,5],[0,0,1],[5,0,0],[5,0,-2],[0,0,-2]],
  fastFood2:[[0,0,4],[0,0,1],[-4,0,3],[4,0,3],[5,0,0],[5,0,-3],[0,0,-3]],
  fastFood3:[[0,0,5],[0,0,1],[-5,0,3],[5,0,3],[6,0,0],[6,0,-3],[0,0,-3]],
  familyRestaurant1:[[0,0,6],[0,0,1],[-7,0,6],[-7,0,-1],[7,0,6],[7,0,-1],[7,0,-4],[0,0,-4]],
  familyRestaurant2:[[0,0,7],[0,0,2],[-8,0,2],[8,0,2],[8,0,-2],[0,0,-2],[8,0,-5],[0,0,-5]]
}
function mobileWork(role,index,points,metadata={}) {
  const [[x,y,z],...roundPoints]=points.map(([x,y,z])=>[x,y+.0625,z])
  return interactionObject('mobile-work-'+role+'-'+index,'workPost',[{
    id:'work',actions:['work'],pose:'standing',anchor:[x,y+1.1,z-.4],
    approaches:[[x,y,z]],facing:[0,0,-1],jobRole:role,jobIndex:index,roundPoints,...metadata
  }])
}

export function attachJobStations(type,objects) {
  const find=id=>objects.find(o=>o.id===id)
  function standing(id,role,index,anchor,approach,roundTo,roundLabels,roundApproachOffset) {
    const object=find(id)
    if(!object) throw Error('Missing workstation '+type+'/'+id)
    const a=anchor??object.slots[0].anchor
    const dx=a[0]-approach[0],dz=a[2]-approach[2],len=Math.hypot(dx,dz)
    object.slots.push({id:'work-'+index,actions:['work'],pose:'standing',
      anchor:[...a],approaches:[[...approach]],facing:[dx/len,0,dz/len],
      jobRole:role,jobIndex:index,...(type==='policeStation'&&role==='Receptionist'?{workPose:'computer'}:{}),...(roundTo?{roundTo,...(roundLabels?{roundLabels,roundApproachOffset}:{})}:{})})
  }
  function rest(id,role,index) {
    const slot=find(id)?.slots[0]
    if(!slot) throw Error('Missing work seat '+type+'/'+id)
    slot.actions.push('work')
    slot.jobRole=role;slot.jobIndex=index
    if(role==='Officer'||role==='Guard')slot.workPose='computer'
    if(slot.pose==='lying') slot.approaches=[slot.exit]
    if(role==='Student') slot.approaches=slot.approaches.map(([x,y,z])=>[x,y,z+.12])
  }
  if(type.startsWith('officeBuilding')) {
    const count=type==='officeBuilding1'?6:5,levels=type==='officeBuilding1'?officeLevels:enclosedOfficeLevels
    for(let level=1;level<levels;level++) for(let i=0;i<count;i++) {
      const id='floor-'+level+'/tower/cubicle-'+(i+1)+'/chair/officeChair'
      rest(id,'Office worker',(level-1)*count+i)
      find(id).slots[0].workPose='computer'
    }
    const reception='floor-0/tower/reception/receptionCounter'
    standing(reception,'Receptionist',0,null,[officeCenter+2.6,.0625,.44])
    find(reception).slots.at(-1).workPose='computer'
    const guard='floor-0/tower/security/chair/officeChair'
    rest(guard,'Security guard',0)
    find(guard).slots[0].workPose='computer'
  }
  if(type==='hospital') {
    for(const [index,x] of [-9.04,-6.16].entries())
      standing('ground/reception/receptionCounter','Receptionist',index,[x,1.11,3.45],[x,0,2.515])
    const carts=Array.from({length:3},(_,i)=>[1,2].map(ward=>'floor-'+(i+1)+'/ward-'+ward+'-cart/medicalCart')).flat()
    // Rotate a common hospital-wide circuit from each staff member's own cart.
    // Both teams have distinct bases, so incoming staff can arrive before handover.
    const circuit=carts
    // Each clinical stop is a paired ward bed/cart; exam rooms have no cart.
    const roundBeds=Object.fromEntries(carts.map(cart=>[cart,cart.replace('-cart/medicalCart','-bed/bed')]))
    for(let level=1;level<=3;level++) for(let ward=1;ward<=2;ward++) {
      const prefix='floor-'+level+'/ward-',y=.0625+3.4*level,id=prefix+ward+'-cart/medicalCart'
      const offset=circuit.indexOf(id),round=[...circuit.slice(offset+1),...circuit.slice(0,offset)]
      standing(id,level===1?'Doctor':'Nurse',level===1?ward-1:(level-2)*2+ward-1,
        null,[ward===1?3.15:8.8,y,-4.92],round)
      const slot=find(id).slots.at(-1)
      slot.clinical={bed:roundBeds[id],roundBeds,examinePatients:level===1}
    }
  }
  if(type==='fireStation') {
    rest('dispatch/chair/officeChair','Dispatcher',0)
    find('dispatch/chair/officeChair').slots[0].workPose='computer'
    for(const [i,x] of [-5.55,-1.15].entries())objects.push(mobileWork('Firefighter',i,[[x,0,1.4]]))
  }
  if(type==='policeStation') {
    standing('reception/counter/receptionCounter','Receptionist',0,null,[-5.9,0,-1.085])
    for(let i=0;i<2;i++) rest('officer-'+(i+1)+'/chair/officeChair','Officer',i)
  }
  if(type==='pub') for(const [i,x] of [-2.742,.842].entries())
    standing('bar-front/serviceCounter','Bartender',i,[x,1.11,-1.35],[x,0,-2.25647])
  if(type==='burgerWorld') {
    standing('register-2/cashRegister','Counter worker',0,null,[1.55,0,-1.9375])
    standing('cooktop-3/cooktop','Cook',0,null,[-2,0,-4.46])
  }
  if(restaurantSpecs[type]&&!restaurantSpecs[type].retail) {
    const {family,Z,counterZ}=restaurantSpecs[type],kitchenZ=-Z+.75
    for(const [i,x] of [-2,...(family?[2]:[])].entries())
      standing('cooktop-'+(i+1)+'/cooktop','Cook',i,null,[x,0,kitchenZ+.9])
    if(!family) standing('register/cashRegister','Counter worker',0,null,[0,0,counterZ-.95])
    else {
      const tables=restaurantTables(type).map((_,i)=>'table-'+(i+1)+'/roundTable')
      for(const [i,x] of [-3,0,3].entries()) {
        const offset=Math.floor(i*tables.length/3)
        standing('service-counter/serviceCounter','Server',i,[x,1.11,counterZ],[x,0,counterZ+.94],
          [...tables.slice(offset),...tables.slice(0,offset)],{walk:'Serving tables',stop:'Attending table'},i)
      }
    }
  }
  if(type==='convenienceStore') {
    standing('register/cashRegister','Cashier',0,null,[4.85,0,1.42])
    objects.push(mobileWork('Stock clerk',0,[
      [0,0,2.8],[-2.5,0,.45],[-2.5,0,-1.35],[-5.4,0,-2.5],
      [.5,0,-2.5],[3.45,0,-2.5],[3.45,0,.45],[.5,0,.45]
    ],{roundLabels:{base:'Stocking shelves',walk:'Checking shelves',stop:'Checking shelf aisle'},roundExtras:objects.filter(o=>o.model==='stockShelf'||o.model==='drinkCooler').slice(0,4).map((o,i)=>({id:o.id,pose:i%2?'stock':'inspectShelf',label:i%2?'Restocking shelves':'Inspecting shelves'}))}))
  }
  if(type==='furnitureStore')
    standing('display-receptionCounter/item/receptionCounter','Salesman',0,null,[-8.5,0,6.765])
  if(type==='highSchool') {
    standing('reception/receptionCounter','Receptionist',0,null,[4.3,0,3.35])
    find('reception/receptionCounter').slots.at(-1).workPose='computer'
  }
  if(type==='school'||type==='highSchool') for(const [i,s] of [-1,1].entries()) {
    standing(i?'board-right/chalkboard':'board-left/chalkboard','Teacher',i,null,[s*4.65,0,-5.2])
    for(let j=1;j<=5;j++) rest('student-'+s+'-'+j+'/chair/chair','Student',i*5+j-1)
  }
  if(type==='prison') {
    rest('guard-post/checkpoint/guard-chair/officeChair','Guard',0)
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
  if(cleaningPatrols[type]) objects.push(mobileWork(['gym','church'].includes(type)?'Custodian':'Janitor',0,cleaningPatrols[type],{
    workPose:'sweep',roundSpeed:.4,roundLabels:{base:'Sweeping floor',walk:'Sweeping',stop:'Sweeping floor'},
    roundExtras:[
      ...objects.filter(o=>['roundTable','diningBooth'].includes(o.model)).slice(0,3).map(o=>({id:o.id,pose:'wipe',label:'Wiping table'})),
      ...objects.filter(o=>['chair','diningChair','bench','waitingBench','backlessBench','officeChair','pew'].includes(o.model)).slice(0,2).map(o=>({id:o.id,pose:'straighten',label:'Straightening furniture'}))
    ]
  }))
  if(type==='church') {
    for(const [i,s] of [-1,1].entries()) {
      objects.push(mobileWork('Priest',i,[[s*1.8,0,-5.8]]))
      objects.push(mobileWork('Altar server',i,[[s*4.5,0,-5.8]]))
    }
  }
  if(type==='gym') for(const [i,points] of [
    [[-6,0,-1],[-7,0,2],[-5,0,5]],
    [[0,0,-3],[0,0,-1],[0,0,2]],
    [[6.5,0,3],[6,0,5],[5,0,-1]]
  ].entries()) objects.push(mobileWork('Trainer',i,points,{roundLabels:{walk:'Checking on gym members',stop:'Available to assist'}}))
  return objects
}
