import * as T from 'three'
import { debugBeacons,beaconHeight } from './traffic-debug.js'

// One instanced draw for the entire island, independent of normal model
// visibility and streaming. Far positions use the compact monitor samples;
// nearby markers follow the already-interpolated streamed poses.
export function residentDebug(records){
  const root=new T.Group()
  root.name='All resident locators';root.visible=false
  const marker=debugBeacons(records.length,0xff51d7)
  marker.name='Pink resident beacons';root.add(marker)
  const matrix=new T.Matrix4().makeRotationZ(Math.PI)
  let positions=[],dirty=false,last=-Infinity
  return {root,sync(data){
    root.visible=Array.isArray(data)
    positions=root.visible?data:[]
    dirty=true
    if(!root.visible)marker.count=0
  },update(poses,now=performance.now()){
    if(!root.visible||(!dirty&&now-last<50))return
    last=now;dirty=false
    let count=0,changed=false
    for(let i=0;i+3<positions.length&&count<records.length;i+=4){
      const record=records[positions[i]]
      if(!record)continue
      const live=poses?.get(record.id)
      const x=Math.fround(live?.x??positions[i+1]/10)
      const y=Math.fround((live?.y??positions[i+2]/10)+beaconHeight)
      const z=Math.fround(live?.z??positions[i+3]/10)
      const offset=count*16+12,buffer=marker.instanceMatrix.array
      if(count>=marker.count||buffer[offset]!==x||buffer[offset+1]!==y||buffer[offset+2]!==z){
        marker.setMatrixAt(count,matrix.setPosition(x,y,z));changed=true
      }
      count++
    }
    marker.count=count
    if(changed)marker.instanceMatrix.needsUpdate=true
  }}
}
