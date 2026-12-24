// Shared server/UI scale. Level 5 preserves each vehicle's original cruise;
// level 20 matches the gyrocopter's maximum horizontal speed.
export const minTrafficSpeedLevel=1,defaultTrafficSpeedLevel=5,maxTrafficSpeedLevel=20
export const gyroHorizontalSpeed=32
const cruise={car:7,bus:5.5}
export const validTrafficSpeedLevel=level=>Number.isInteger(level)&&level>=minTrafficSpeedLevel&&level<=maxTrafficSpeedLevel
export function trafficCruiseSpeed(vehicle,level=defaultTrafficSpeedLevel){
  const base=cruise[vehicle]
  return level<=defaultTrafficSpeedLevel?base*level/defaultTrafficSpeedLevel:
    base+(gyroHorizontalSpeed-base)*(level-defaultTrafficSpeedLevel)/(maxTrafficSpeedLevel-defaultTrafficSpeedLevel)
}
