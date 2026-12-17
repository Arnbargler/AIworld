import { locomotion } from './avatar.js'
import { cameraMotion } from './camera.js'

export function session({enter,update,offline}) {
  let socket, id, revision, requested, latest
  async function load(version,connection) {
    requested = version
    try {
      const response = await fetch('/world')
      if (!response.ok) throw Error('Island unavailable')
      const world = await response.json()
      if (socket!==connection || requested!==version || world.revision!==version) return
      enter(world,latest.players.find(p=>p.id===id))
      revision = version
      update(latest,id)
    } catch (error) {
      console.error(error)
      connection.close()
    }
  }
  function open() {
    const connection = new WebSocket('ws://'+location.host+'/play')
    socket = connection
    connection.onmessage = event=>{
      latest = JSON.parse(event.data)
      if (latest.id) id = latest.id
      if (revision===latest.revision) update(latest,id)
      else if (requested!==latest.revision) load(latest.revision,connection)
    }
    connection.onclose = event=>{
      socket = id = revision = requested = null
      offline(event.code===1013)
      setTimeout(open,2000)
    }
  }
  open()
  return message=>{
    if (revision && socket?.readyState===WebSocket.OPEN && socket.bufferedAmount<8192)
      socket.send(JSON.stringify({...message,revision}))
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
        track.camera.remember(track.current)
        const delta = p.yaw-track.current.yaw
        track.current = {...p,yaw:track.current.yaw+Math.atan2(Math.sin(delta),Math.cos(delta))}
      }
    },
    sample(alpha,dt) {
      const result = []
      for (const [id,{camera,gait,current}] of tracks) {
        const point = camera.sample(current,alpha,dt,{interpolate:true,smoothing:30})
        result.push({id,...gait(point,current.grounded,dt)})
      }
      return result
    }
  }
}
