import { locomotion } from './avatar.js'
import { cameraMotion } from './camera.js'
import { npcDeltaDecoder } from './npc-delta.js'

export function session({enter,update,offline,traffic,npcStreaming=()=>true,npcDelta=()=>true,profiling=()=>false,profileMessage=()=>{}}) {
  let down = 0, up = 0, last = performance.now()
  let socket, id, revision, requested, latest
  async function load(version,connection,curtains,fixtures) {
    requested = version
    try {
      const response = await fetch('/world')
      if (!response.ok) throw Error('Island unavailable')
      const world = await response.json()
      if (socket!==connection || requested!==version || world.revision!==version) return
      enter(world,latest.players.find(p=>p.id===id))
      revision = version
      update({...latest,curtains,...fixtures},id)
    } catch (error) {
      console.error(error)
      connection.close()
    }
  }
  function open() {
    const connection = new WebSocket('ws://'+location.host+'/play')
    const decoder=npcDeltaDecoder()
    let curtainRevision,curtains=new Map(),fixtures={}
    socket = connection
    connection.onmessage = event=>{
      // Snapshots contain ASCII numeric fields. Count WS payload, excluding framing.
      down += event.data.length
      const now = performance.now()
      if (now-last>=1000) {
        const scale = 1000/1024/(now-last)
        traffic.down = down*scale
        traffic.up = up*scale
        down = up = 0
        last = now
      }
      const measure=profiling(),decodeStart=measure?performance.now():0
      try { latest = decoder.decode(JSON.parse(event.data)) }
      catch(error) {
        console.error(error)
        connection.close()
        return
      }
      const decodedAt=measure?performance.now():0
      if(curtainRevision!==latest.revision) {curtainRevision=latest.revision;curtains=new Map();fixtures={}}
      for(const [key,mask] of latest.curtains??[]) curtains.set(key,mask)
      if(latest.openFridges!==undefined)Object.assign(fixtures,{openFridges:latest.openFridges,lockedEntrances:latest.lockedEntrances})
      if (latest.id) {
        id = latest.id
        // Preferences are connection-local, not part of the generated world.
        // Restore an unchecked Perf setting on reconnect, even before loading.
        if(npcDelta()) {
          const data=JSON.stringify({type:'npcDelta',enabled:true,revision:latest.revision})
          up+=data.length
          connection.send(data)
        }
        if(profiling()) {
          const data=JSON.stringify({type:'profiling',enabled:true,revision:latest.revision})
          up+=data.length
          connection.send(data)
        }
        if(!npcStreaming()) {
          const data=JSON.stringify({type:'npcStream',enabled:false,revision:latest.revision})
          up+=data.length
          connection.send(data)
        }
      }
      if (latest.revision===0) revision = 0
      if (revision===latest.revision) update(latest,id)
      else if (requested!==latest.revision) load(latest.revision,connection,curtains,fixtures)
      if(measure)profileMessage(decodedAt-decodeStart,performance.now()-decodedAt)
    }
    connection.onclose = event=>{
      socket = id = revision = requested = null
      offline(event.code===1013)
      setTimeout(open,2000)
    }
  }
  open()
  return message=>{
    if (revision!=null && socket?.readyState===WebSocket.OPEN && socket.bufferedAmount<8192) {
      const data = JSON.stringify({...message,revision})
      up += message.type==='generate' ? new TextEncoder().encode(data).length : data.length
      socket.send(data)
      return true
    }
    return false
  }
}

export function remotePlayers() {
  const tracks = new Map()
  return {
    update(players,self) {
      for (const id of tracks.keys()) {
        if (!players.some(p=>p.id===id)) tracks.delete(id)
      }
      for (const p of players) {
        if (p.id===self) continue
        if (!tracks.has(p.id)) {
          const camera = cameraMotion()
          camera.reset(p)
          tracks.set(p.id,{camera,gait:locomotion(),current:p})
        }
        const track = tracks.get(p.id)
        if(Math.abs(p.y-track.current.y)>2.5)track.camera.reset(p)
        else track.camera.remember(track.current)
        const delta = p.yaw-track.current.yaw
        track.current = {...p,yaw:track.current.yaw+Math.atan2(Math.sin(delta),Math.cos(delta))}
      }
    },
    sample(alpha,dt) {
      const result = []
      for (const [id,{camera,gait,current}] of tracks) {
        const point = camera.sample(current,alpha,dt,{interpolate:true,smoothing:30})
        result.push({id,...gait(point,current.grounded,dt),seated:current.seated,lying:current.lying,point:current.point,workPose:current.workPose,gesture:current.gesture,override:current.override,command:current.command,vehicleId:current.vehicleId,state:current.state,activityLabel:current.activityLabel})
      }
      return result
    }
  }
}
