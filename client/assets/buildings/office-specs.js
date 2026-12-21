// Shared data-only dimensions: building on the left, eight spaces on the right.
export const officeWidth=14.4, officeDepth=12, officeCenter=-8
export const officeRise=3.25, officeLevels=7, officeLift=.0625
export const officeLot=Object.freeze({halfWidth:16,front:7.65,back:6.4,doorZ:6.16,entryX:officeCenter,
  oldRadius:22,frontGap:1,placementPriority:1,driveway:{x:7.75,width:5.1},footprint:[16,7.65,6.4]})
export const officeParking=Object.freeze([2.65,12.85].flatMap((x,i)=>
  [-3.9,-1.3,1.3,3.9].map(z=>Object.freeze({x,z,width:2.6,depth:5.1,turn:i?3:1}))))
export const officeJobs=36
