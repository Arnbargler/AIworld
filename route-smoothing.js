// Pure post-processing for an outdoor grid route. Surface classes, in order
// of preference: 0 = sidewalk/path, 1 = road, 2 = ordinary ground. No door,
// stair or interaction waypoints enter this function.
const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])

export function removeStraightPoints(points) {
  return points.filter((p,i)=>{
    if(!i||i===points.length-1) return true
    const a=points[i-1],b=points[i+1],ux=p[0]-a[0],uz=p[1]-a[1],vx=b[0]-p[0],vz=b[1]-p[1]
    // Do not remove a collinear reversal.
    return Math.abs(ux*vz-uz*vx)>1e-6||ux*vx+uz*vz<=0
  })
}

function deviation(p,a,b) {
  const x=b[0]-a[0],z=b[1]-a[1],length=x*x+z*z
  const t=length?Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*z)/length)):0
  return Math.hypot(p[0]-a[0]-t*x,p[1]-a[1]-t*z)
}

// Integrate distance spent off the preferred paths, and off pavement/paths.
// The separate budgets prevent exchanging sidewalk distance for a shorter
// road or lawn crossing merely because the weighted total is cheaper.
function exposure(a,b,surface) {
  const length=distance(a,b),n=Math.max(1,Math.ceil(length/.08))
  let offPath=0,ground=0
  for(let k=0;k<n;k++) {
    const t=(k+.5)/n,kind=surface([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
    if(kind>0) offPath++
    if(kind>1) ground++
  }
  return [offPath*length/n,ground*length/n]
}

export function smoothOutdoorPath(points,{clear,surface,maxDeviation=.9,lookahead=40}) {
  if(points.length<3) return points
  const path=removeStraightPoints(points)
  if(path.length<3) return path
  const cumulative=[[0,0,0]]
  for(let i=1;i<path.length;i++) {
    const [offPath,ground]=exposure(path[i-1],path[i],surface),last=cumulative[i-1]
    cumulative.push([last[0]+distance(path[i-1],path[i]),last[1]+offPath,last[2]+ground])
  }
  const result=[path[0]]
  for(let i=0;i<path.length-1;) {
    // Bound smoothing work even on long cross-island routes. Existing long
    // straight edges remain intact. Try the furthest nearby point first.
    let j=i+1
    while(j+1<path.length&&cumulative[j+1][0]-cumulative[i][0]<=lookahead) j++
    for(;j>i+1;j--) {
      const a=path[i],b=path[j]
      // Preserve the original route corridor and real turns at intersections.
      if(path.slice(i+1,j).some(p=>deviation(p,a,b)>maxDeviation)) continue
      const [offPath,ground]=exposure(a,b,surface)
      // Conservative comparison: if the original subpath was wholly on
      // sidewalks/paths, a shortcut must also be wholly on them.
      if(offPath>cumulative[j][1]-cumulative[i][1]+1e-7||
        ground>cumulative[j][2]-cumulative[i][2]+1e-7) continue
      // Use the exact same swept collision, clearance, water and slope
      // checks as the grid search. Never rely solely on clear endpoints.
      if(clear(a,b)) break
    }
    result.push(path[j]);i=j
  }
  return removeStraightPoints(result)
}
