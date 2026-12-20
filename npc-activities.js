// Data-only behaviour catalogue. A definition with no steps is an interest,
// not an executable activity. A provider supplies route and time bindings.
const outing=(label,destination)=>({label,completionLabel:'At home',steps:[
  {action:'walkRoute',route:'trip',direction:1,label:destination},
  {action:'waitUntil',until:'untilMinute',label:'Outside'},
  {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'}
]})
export const npcActivities = {
  visitPub: {
    label:'Visit pub',completionLabel:'At home',
    steps:[
      {action:'walkRoute',route:'trip',direction:1,label:'Walking to pub'},
      {action:'sit',seat:'pubSeat',until:'untilMinute',label:'Finding a seat'},
      {action:'waitUntil',until:'untilMinute',label:'At the pub'},
      {action:'standUp',label:'Leaving seat'},
      {action:'walkTo',point:'returnPoint',label:'Returning to route'},
      {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'}
    ]
  },
  visitRestaurant:{label:'Visit restaurant'},
  visitPark:{
    label:'Visit park',completionLabel:'At home',steps:[
      {action:'walkRoute',route:'trip',direction:1,label:'Walking to park'},
      {action:'sit',seat:'parkSeat',seats:'parkSeats',until:'untilMinute',maxWaitSeconds:10,label:'Finding a park bench'},
      {action:'relax',until:'untilMinute',label:'Relaxing at park'},
      {action:'standUp',label:'Leaving park bench'},
      {action:'walkTo',point:'returnPoint',label:'Returning to park path'},
      {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'}
    ]
  },
  goForWalk:outing('Go for a walk','Walking outside'),
  workShift:{
    label:'Attend assigned job',completionLabel:'At home',steps:[
      {action:'claimWork',station:'station',until:'untilMinute',label:'Reserving workplace'},
      {action:'walkRoute',route:'trip',direction:1,label:'Walking to work'},
      {action:'doWork',station:'station',until:'untilMinute',label:'At assigned workplace'},
      {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'}
    ]
  },
  hospitalStay:{
    label:'Hospital admission',temporary:true,completionLabel:'At home',
    steps:[
      {action:'walkRoute',route:'trip',direction:1,label:'Walking to hospital',phase:'travelling'},
      {action:'useObject',target:'lobbySeat',verb:'sit',label:'Taking a lobby seat',retry:true,phase:'arriving'},
      {action:'stayForMinutes',duration:'waitMinutes',satisfyHunger:true,label:'Waiting in hospital lobby',phase:'waiting'},
      {action:'awaitAssignment',assignment:'placement',satisfyHunger:true,label:'Waiting for a hospital bed',phase:'waitingForBed'},
      {action:'standUp',label:'Leaving lobby bench',phase:'transferring',releaseSlot:'lobbySeat'},
      {action:'walkAssignedRoute',assignment:'placement',direction:1,label:'Walking to hospital room'},
      {action:'useAssignedSlot',assignment:'placement',verb:'lieDown',label:'Being admitted',retry:true},
      {action:'stayForMinutes',duration:'durationMinutes',satisfyHunger:true,label:'Resting in hospital',phase:'admitted'},
      {action:'getUp',label:'Leaving hospital bed',phase:'discharging',releaseReservations:true},
      {action:'walkAssignedRoute',assignment:'placement',direction:-1,label:'Walking to hospital lobby'},
      {action:'walkRoute',route:'trip',direction:-1,label:'Walking home',phase:'returning'}
    ]
  },
  sleepAtHome:{
    label:'Sleep at home',completionLabel:'At home',
    steps:[
      {action:'homeLight',verb:'turnOff',label:'Turning lights off'},
      {action:'useObject',target:'bed',verb:'sleep',label:'Going to bed',retry:true,until:'untilMinute'},
      {action:'waitUntil',until:'untilMinute',label:'Sleeping'},
      {action:'getUp',label:'Waking up'},
      {action:'homeLight',verb:'turnOn',label:'Turning lights on'}
    ]
  },
  socialize:{label:'Socialize'},
  stayHome:{
    label:'Relax at home',completionLabel:'At home',
    steps:[{action:'restAtSeat',seats:'homeSeats',until:'untilMinute',label:'Finding a seat at home'}]
  },
  shop:{label:'Shopping'}
}

// The routine provider supplies the same binding data to the reusable
// outing and sleep activities; the scheduler chooses when each is eligible.
export function routineOpportunity(plan) {
  return {activity:plan.activity??'visitPub',scheduled:true,bindings:{trip:plan.route,pubSeat:plan.seat,
    returnPoint:plan.route.at(-1),bed:plan.bed,homePoint:plan.route[0],light:plan.light,station:plan.station,meals:plan.meals,homeSeats:plan.homeSeats}}
}

export function residentOpportunities(plan) {
  const outing=routineOpportunity(plan)
  return [outing,{activity:'sleepAtHome',scheduled:true,bindings:outing.bindings},
    ...(plan.homeSeats?.length?[{activity:'stayHome',scheduled:true,bindings:outing.bindings}]:[])]
}
