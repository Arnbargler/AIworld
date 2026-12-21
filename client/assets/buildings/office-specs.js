// Shared data-only dimensions: building on the left, eight spaces on the right.
export const officeWidth=14.4, officeDepth=12, officeCenter=-8
export const officeRise=3.25, officeLevels=7, officeLift=.0625
export const officeLot=Object.freeze({halfWidth:16,front:7.65,back:6.4,doorZ:6.16,entryX:officeCenter,
  oldRadius:22,frontGap:1,placementPriority:1,driveway:{x:7.75,width:5.1},footprint:[16,7.65,6.4]})
export const officeParking=Object.freeze([2.65,12.85].flatMap((x,i)=>
  [-3.9,-1.3,1.3,3.9].map(z=>Object.freeze({x,z,width:2.6,depth:5.1,turn:i?3:1}))))
export const officeJobs=36

// Two enclosed towers share one footprint and one circulation plan.
export const enclosedOfficeTypes=Object.freeze(['officeBuilding2','officeBuilding3'])
export const enclosedOfficeKeys=Object.freeze(['officeBuildings2','officeBuildings3'])
export const enclosedOfficeLevels=9, enclosedOfficeJobs=40
export const officeElevator=Object.freeze({
  levels:enclosedOfficeLevels,rise:officeRise,lift:officeLift,
  x:officeCenter-5,z:2.3,halfWidth:1.8,back:5.7,doorWidth:1.45,
  // All route legs begin/end on the public side of the landing door.
  approachZ:1.38,insideZ:3.35,capacity:6
})
