// Data-only behaviour catalogue. A definition with no steps is an interest,
// not an executable activity. Steps name actions and opportunity bindings;
// they do not contain character-specific positions or executable code.
export const npcActivities = {
  visitPub: {
    label:'Visit pub',completionLabel:'At home',cooldownSeconds:5,
    steps:[
      {action:'walkRoute',route:'trip',direction:1,label:'Walking to pub'},
      {action:'sit',seat:'pubSeat',label:'Finding a seat'},
      {action:'wait',seconds:30,label:'At the pub',countdown:true},
      {action:'standUp',label:'Leaving seat'},
      {action:'walkTo',point:'returnPoint',label:'Returning to route'},
      {action:'walkRoute',route:'trip',direction:-1,label:'Walking home'}
    ]
  },
  visitRestaurant:{label:'Visit restaurant'},
  goForWalk:{label:'Go for a walk'},
  socialize:{label:'Socialize'},
  stayHome:{label:'Stay home'},
  shop:{label:'Shopping'}
}

// The existing generated demo is one opportunity, not the NPC's controller.
// Other activity providers can supply their own paths, slots and destinations.
export function pubOpportunity(plan) {
  return {activity:'visitPub',bindings:{trip:plan.route,pubSeat:plan.seat,returnPoint:plan.route.at(-1)}}
}
