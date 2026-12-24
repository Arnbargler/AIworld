import { officeJobs,enclosedOfficeJobs } from './assets/buildings/office-specs.js'
import { diningRestaurantTypes,restaurantRoles } from './assets/buildings/restaurant-specs.js'
// Civil-minute ranges, sampled independently per resident using the world seed.
// Times may extend beyond midnight; shifts can be defined for any role.
export const dayShift={id:'day',wake:[180,205],depart:[230,250],end:[1110,1120],bed:[1215,1240]}
export const nightShift={id:'night',wake:[870,900],depart:[970,990],end:[1830,1840],bed:[1920,1940]}

// Each shift lists physical station indices in corresponding relief-post order.
// Employment slots are unique even when successive shifts share the same desk.
// The ordered shift list identifies the following team for optional handovers.
export function shiftedRole(role,shifts,{handoverMinutes=0}={}) {
  if(!Array.isArray(shifts)||!shifts.length||new Set(shifts.map(s=>s.id)).size!==shifts.length||
    !Number.isFinite(handoverMinutes)||handoverMinutes<0) throw new RangeError('Invalid shifts for '+role)
  for(const s of shifts) {
    const ranges=['wake','depart','end','bed'].map(k=>s[k])
    if(typeof s.id!=='string'||!s.id||ranges.some(r=>!Array.isArray(r)||r.length!==2||
      !r.every(Number.isInteger)||r[0]>r[1])||
      s.wake[1]>=s.depart[0]||s.depart[1]>=s.end[0]||
      s.end[1]>=s.bed[0]||s.bed[1]>=s.wake[0]+1440||
      !Array.isArray(s.stations)||!s.stations.length||s.stations.some(n=>!Number.isInteger(n)||n<0)||
      new Set(s.stations).size!==s.stations.length) throw new RangeError('Invalid shift '+s.id+' for '+role)
  }
  const positions=[],posts=[]
  // Round-robin slot order fills a first post on each shift before the next
  // post, preserving the old day/night interleaving without index arithmetic.
  for(let post=0;post<Math.max(...shifts.map(s=>s.stations.length));post++) {
    for(const [team,s] of shifts.entries()) {
      if(s.stations[post]===undefined) continue
      positions.push({station:s.stations[post],shift:s.id})
      posts.push({team,post})
    }
  }
  for(const [i,position] of positions.entries()) {
    const {team,post}=posts[i]
    if(positions.some((other,j)=>j!==i&&other.station===position.station)) position.sharedStation=true
    if(handoverMinutes&&shifts.length>1) {
      const successor=posts.findIndex(p=>p.team===(team+1)%shifts.length&&p.post===post)
      if(successor>=0) Object.assign(position,{reliefSlot:successor,handoverMinutes})
    }
  }
  return {role,capacity:positions.length,shifts,positions}
}

// Twenty-four-hour staffing uses existing stations shared across teams.
const sharedDayNight=(role,stations)=>shiftedRole(role,[
  {...dayShift,stations},{...nightShift,stations}
],{handoverMinutes:120})

// Hospital uses existing separate carts/desks, allowing overlapping rounds.
const hospitalRole=(role,stations)=>shiftedRole(role,[
  {...dayShift,stations:stations.map(index=>index*2)},
  {...nightShift,stations:stations.map(index=>index*2+1)}
],{handoverMinutes:120})

const janitor={role:"Janitor",capacity:1}
// Ordinary hospitality hours, not extra relief posts. The same staff cover
// breakfast through dinner; their individual departure/end times remain staggered.
export const diningHours={wake:[360,390],depart:[405,435],end:[1245,1290]}
const diningStaff=roles=>roles.map(role=>({...role,hours:diningHours}))
export const workplaceRoles = {
  ...Object.fromEntries(diningRestaurantTypes.map(type=>[type,diningStaff([...restaurantRoles(type),janitor])])),
  convenienceStore:[sharedDayNight('Cashier',[0]),sharedDayNight('Stock clerk',[0])],
  burgerWorld:diningStaff([{role:'Counter worker',capacity:1},{role:'Cook',capacity:1},janitor]),
  furnitureStore:[{role:'Salesman',capacity:1}],
  pub:[{role:'Bartender',capacity:2},janitor],
  gym:[{role:'Trainer',capacity:3},{role:'Custodian',capacity:1}],
  pocketPark:[janitor],
  church:[{role:'Priest',capacity:2},{role:'Altar server',capacity:2},{role:'Custodian',capacity:1}],
  prison:[sharedDayNight('Guard',[0,1,2,3])],
  highSchool:[{role:'Teacher',capacity:2},{role:'Receptionist',capacity:1},{role:'Student',capacity:10}],
  school:[{role:'Teacher',capacity:2},{role:'Student',capacity:10},janitor],
  fireStation:[sharedDayNight('Firefighter',[0,1]),sharedDayNight('Dispatcher',[0])],
  policeStation:[sharedDayNight('Receptionist',[0]),sharedDayNight('Officer',[0,1])],
  officeBuilding2:[{role:'Office worker',capacity:enclosedOfficeJobs},{role:'Receptionist',capacity:1},{role:'Security guard',capacity:1}],
  officeBuilding3:[{role:'Office worker',capacity:enclosedOfficeJobs},{role:'Receptionist',capacity:1},{role:'Security guard',capacity:1}],
  officeBuilding1:[{role:'Office worker',capacity:officeJobs},{role:'Receptionist',capacity:1},{role:'Security guard',capacity:1}],
  hospital:[{...hospitalRole('Doctor',[0]),requiredGender:'male'},{...hospitalRole('Nurse',[0,1]),requiredGender:'female'},
    hospitalRole('Receptionist',[0]),janitor]
}

// Capacity counts actual employment slots, including distinct shift workers.
// Students are classroom places, not paid employment.
export function jobCapacity(roles) {
  return roles.reduce((total,role)=>{
    total[role.role==='Student'?'students':'jobs']+=role.capacity
    return total
  },{jobs:0,students:0})
}
