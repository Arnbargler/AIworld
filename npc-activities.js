// Data-only behaviour catalogue. A definition with no steps is an interest,
// not an executable activity. A provider supplies route and time bindings.
const outing=(label,destination)=>({label,completionLabel:'At home',steps:[
  {action:'walkRoute',route:'trip',direction:1,label:destination},
  {action:'waitUntil',until:'untilMinute',label:'Outside'},
  {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'}
]})
const leisure=(label,seatRequired,effect,verb='sit',traitWeights={},options={})=>({label,traitWeights,leisure:{seatRequired,effect,verb,...options},completionLabel:'At home',steps:[
  {action:'leisureVisit',label:'Going out'}
]})
export const npcActivities = {
  visitPub:leisure('Visit pub',true,'wait','sit',{sociability:[.4,1.6],frugality:[1.6,.4]}),
  visitRestaurant:leisure('Visit restaurant',true,'eat','sit',{sociability:[.4,1.6],frugality:[1.6,.4]}),
  visitPark:leisure('Visit park',false,'relax','sit',{sociability:[.6,1.4],frugality:[.5,1.5]}),
  visitChurch:leisure('Visit church',true,'relax','sit',{religious:[0,2]},{stayLabel:'Attending '}),
  visitGym:leisure('Work out',true,'exercise','exercise',{athleticism:[.1,1.9]}),
  goForWalk:{...outing('Go for a walk','Walking outside'),traitWeights:{athleticism:[.5,1.5],restlessness:[.5,1.5]}},
  workShift:{
    label:'Attend assigned job',completionLabel:'At home',steps:[
      {action:'claimWork',station:'station',until:'untilMinute',label:'Reserving workplace'},
      {action:'walkRoute',route:'trip',workArrival:true,direction:1,label:'Walking to work'},
      {action:'arriveWork',station:'station',until:'untilMinute',label:'Approaching work station'},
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
  homeTask:{label:'Household activity',completionLabel:'At home',steps:[{action:'inspectSurroundings',label:'Doing something at home'}]},
  inspectSurroundings:{label:'Inspect surroundings',completionLabel:'At home',steps:[{action:'inspectSurroundings',label:'Looking around'}]},
  socialize:{label:'Socialize'},
  stayHome:{
    label:'Relax at home',traitWeights:{sociability:[1.5,.5],frugality:[.5,1.5],industriousness:[1.4,.6]},completionLabel:'At home',
    steps:[{action:'restAtSeat',seats:'homeSeats',until:'untilMinute',label:'Finding a seat at home'}]
  },
  shop:{label:'Shopping'}
}

// The routine provider supplies the same binding data to the reusable
// outing and sleep activities; the scheduler chooses when each is eligible.
export function routineOpportunity(plan) {
  return {activity:plan.activity??'goForWalk',scheduled:true,bindings:{trip:plan.route,
    workArrival:plan.handover?.arrival??plan.route,handover:plan.handover?.approach,
    returnPoint:plan.route.at(-1),bed:plan.bed,homePoint:plan.route[0],light:plan.light,station:plan.station,meals:plan.meals,homeSeats:plan.homeSeats}}
}

export function residentOpportunities(plan) {
  const outing=routineOpportunity(plan)
  return [outing,{activity:'sleepAtHome',scheduled:true,bindings:outing.bindings},
    ...(plan.homeSeats?.length?[{activity:'stayHome',scheduled:true,bindings:outing.bindings}]:[])]
}
