// Data-only behaviour catalogue. A definition with no steps is an interest,
// not an executable activity. Steps name actions and opportunity bindings;
// they do not contain character-specific positions or executable code.
const restAtHome=[
  {action:'homeLight',verb:'turnOff',label:'Turning lights off'},
  {action:'useObject',target:'bed',verb:'sleep',label:'Going to bed',retry:true},
  {action:'wait',seconds:20,label:'Sleeping',countdown:true},
  {action:'getUp',label:'Waking up'},
  {action:'homeLight',verb:'turnOn',label:'Turning lights on'}
]
const outing=(label,destination,seconds)=>({label,completionLabel:'At home',cooldownSeconds:5,steps:[
  {action:'walkRoute',route:'trip',direction:1,label:destination},
  {action:'wait',seconds,label:label==='Attend assigned job'?'At assigned workplace':'Outside',countdown:true},
  {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'},...restAtHome
]})
export const npcActivities = {
  visitPub: {
    label:'Visit pub',completionLabel:'At home',cooldownSeconds:5,
    steps:[
      {action:'walkRoute',route:'trip',direction:1,label:'Walking to pub'},
      {action:'sit',seat:'pubSeat',label:'Finding a seat'},
      {action:'wait',seconds:30,label:'At the pub',countdown:true},
      {action:'standUp',label:'Leaving seat'},
      {action:'walkTo',point:'returnPoint',label:'Returning to route'},
      {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'},...restAtHome
    ]
  },
  visitRestaurant:{label:'Visit restaurant'},
  goForWalk:outing('Go for a walk','Walking outside',12),
  workShift:outing('Attend assigned job','Walking to work',30),
  socialize:{label:'Socialize'},
  stayHome:{label:'Stay home'},
  shop:{label:'Shopping'}
}

// The existing generated demo is one opportunity, not the NPC's controller.
// Other activity providers can supply their own paths, slots and destinations.
export function pubOpportunity(plan) {
  return routineOpportunity(plan)
}

export function routineOpportunity(plan) {
  return {activity:plan.activity??'visitPub',bindings:{trip:plan.route,pubSeat:plan.seat,returnPoint:plan.route.at(-1),
    bed:plan.bed,homePoint:plan.route[0],light:plan.light}}
}
