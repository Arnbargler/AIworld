// Compact full snapshots: quantize only transmitted poses, not authoritative
// simulation state. Car ids are stable; no per-peer delta state or reset.
export function packTraffic(snapshot){
  if(!snapshot.vehicles?.some(v=>v.type==='car'||v.type==='bus'))return snapshot
  const vehicles=[],trafficPoses=[],busPoses=[]
  for(const v of snapshot.vehicles){
    if(v.type==='car')trafficPoses.push([v.id,Math.round(v.x*100),Math.round(v.y*100),Math.round(v.z*100),
      Math.round(v.yaw*1000),Math.round(v.speed*100),Number(v.braking)])
    else if(v.type==='bus')busPoses.push([v.id,Math.round(v.x*100),Math.round(v.y*100),Math.round(v.z*100),Math.round(v.yaw*1000),Math.round(v.speed*100),Number(v.braking),Number(v.doorOpen),v.routeId,v.stopId??null])
    else vehicles.push(v)
  }
  return {...snapshot,vehicles,trafficPoses,...(busPoses.length?{busPoses}:{})}
}
export function unpackTraffic(snapshot){
  if(!snapshot.trafficPoses)return snapshot
  const {trafficPoses,busPoses=[],...rest}=snapshot
  return {...rest,vehicles:[...rest.vehicles,...trafficPoses.map(([id,x,y,z,yaw,speed,braking])=>
    ({id,type:'car',x:x/100,y:y/100,z:z/100,yaw:yaw/1000,speed:speed/100,braking:!!braking,grounded:true,pilot:null,passenger:null})),...busPoses.map(([id,x,y,z,yaw,speed,braking,doorOpen,routeId,stopId])=>({id,type:"bus",x:x/100,y:y/100,z:z/100,yaw:yaw/1000,speed:speed/100,braking:!!braking,doorOpen:!!doorOpen,routeId,stopId,grounded:true,pilot:null,passenger:null}))]}
}
