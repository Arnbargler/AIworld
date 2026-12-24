import { locomotion } from './avatar.js'
import { cameraMotion } from './camera.js'
import { npcDeltaDecoder } from './npc-delta.js'
import { unpackTraffic } from './traffic-wire.js'
import { distantGaitHz,previewGait } from './npc-distant-interpolation.js'

export function session({enter,update,offline,traffic,npcStreaming=()=>true,npcDelta=()=>true,profiling=()=>false,profileMessage=()=>{}}) {
  let down = 0, up = 0, last = performance.now()
  let socket, id, revision, requested, latest, loadingChat
  async function load(version,connection,curtains,fixtures) {
    requested = version
    try {
      const response = await fetch('/world')
      if (!response.ok) throw Error('Island unavailable')
      const world = await response.json()
      if (socket!==connection || requested!==version || world.revision!==version) return
      enter(world,latest.players.find(p=>p.id===id))
      revision = version
      update({...latest,curtains,...fixtures,localChat:loadingChat},id)
      loadingChat=undefined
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
      try { latest = unpackTraffic(decoder.decode(JSON.parse(event.data))) }
      catch(error) {
        console.error(error)
        connection.close()
        return
      }
      const decodedAt=measure?performance.now():0
      if(curtainRevision!==latest.revision) {curtainRevision=latest.revision;curtains=new Map();fixtures={};loadingChat=undefined}
      for(const [key,mask] of latest.curtains??[]) curtains.set(key,mask)
      if(latest.openFridges!==undefined)Object.assign(fixtures,{openFridges:latest.openFridges,lockedEntrances:latest.lockedEntrances,televisions:latest.televisions})
      if(latest.litter!==undefined)fixtures.litter=latest.litter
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
      else {
        if(latest.localChat)loadingChat={state:latest.localChat.state??loadingChat?.state,
          events:[...(loadingChat?.events??[]),...(latest.localChat.events??[])].slice(-100)}
        if(requested!==latest.revision)load(latest.revision,connection,curtains,fixtures)
      }
      if(measure)profileMessage(decodedAt-decodeStart,performance.now()-decodedAt)
    }
    connection.onclose = event=>{
      socket = id = revision = requested = null
      loadingChat=undefined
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

// Lying humanoids use a time-independent pose, not gait velocity. Reuse
// only exact stationary root coordinates/angles after the normal sampler
// has settled; snapshot metadata continues to refresh.
function sameRest(a,b) {
  return !!(a?.lying&&b?.lying&&a.x===b.x&&a.y===b.y&&a.z===b.z&&a.yaw===b.yaw&&a.pitch===b.pitch&&
    a.lying.yaw===b.lying.yaw&&a.lying.height===b.lying.height&&a.lying.target===b.lying.target&&a.lying.slot===b.lying.slot)
}
function resting(p) {
  return p.lying&&p.grounded&&!p.vehicleId&&!p.seated&&!p.gesture&&!p.chat&&!p.point&&!p.workPose
}
function visualPose(id,motion,current) {
  return {id,...motion,seated:current.seated,lying:current.lying,point:current.point,workPose:current.workPose,chat:current.chat,gesture:current.gesture,look:current.look,pickup:current.pickup,override:current.override,command:current.command,vehicleId:current.vehicleId,state:current.state,activityLabel:current.activityLabel}
}

export function remotePlayers(legacyGaits=new Set()) {
  const tracks = new Map()
  let clock=0,sequence=0
  return {
    update(players,self) {
      // Complete snapshot membership in O(n), rather than a list scan per track.
      const ids=new Set(players.map(p=>p.id))
      for (const id of tracks.keys()) {
        if (id===self||!ids.has(id)) tracks.delete(id)
      }
      for (const p of players) {
        if (p.id===self) continue
        if (!tracks.has(p.id)) {
          const camera = cameraMotion()
          camera.reset(p)
          const legacy=legacyGaits.has(p.id)
          tracks.set(p.id,{camera,legacy,gait:locomotion(legacy),current:p,previous:p,elapsed:0,gaitElapsed:0,offset:(sequence++%10)/10})
        }
        const track = tracks.get(p.id)
        if(Math.abs(p.y-track.current.y)>2.5) {
          track.camera.reset(p)
          track.previous=p
          track.pose=null
        } else {
          track.camera.remember(track.current)
          track.previous=track.current
        }
        if(p.vehicleId!==track.current.vehicleId)track.pose=null
        const delta = p.yaw-track.current.yaw
        track.current = {...p,yaw:track.current.yaw+Math.atan2(Math.sin(delta),Math.cos(delta))}
      }
    },
    sample(alpha,dt,fullRate,counts,distantRate,sleepCache=false) {
      clock+=dt
      const result = []
      let sampled=0,distantSampled=0,distantReused=0,sleepReused=0
      for (const [id,track] of tracks) {
        const {camera,gait,current}=track
        const settled=sleepCache&&!track.reduced&&track.gaitElapsed===0&&track.elapsed===0&&
          resting(current)&&resting(track.previous)&&sameRest(current,track.previous)&&sameRest(current,track.pose)
        if(settled) {
          // Defer only the invisible exponential damping of gait velocity.
          // The last actual gait sample remains the stationary root. A wake,
          // relocation, or toggle flushes damping before sampling new motion.
          track.sleepElapsed=(track.sleepElapsed??0)+dt
          if(track.sleepSnapshot!==current) {
            track.pose=visualPose(id,track.gaitPose,current)
            track.sleepSnapshot=current
          }
          result.push(track.pose);sleepReused++
          continue
        }
        const waking=!!track.sleepElapsed
        if(waking) {
          track.gaitPose=gait(track.gaitPose,true,track.sleepElapsed)
          track.sleepElapsed=0;track.sleepSnapshot=undefined
        }
        track.elapsed+=dt
        track.gaitElapsed+=dt
        // Offscreen actors reuse a visual pose between staggered 10 Hz
        // samples; snapshots and membership still update at their normal rate.
        // Test the current camera every frame so a turn never waits for a bucket.
        const bucket=Math.floor(clock*10+track.offset)
        const onscreen=waking||!fullRate||!track.pose||fullRate(current,track.previous,track.pose)
        if(onscreen||bucket!==track.bucket) {
          const point=camera.sample(current,alpha,track.elapsed,{interpolate:true,smoothing:30})
          const reduced=!!(onscreen&&track.pose&&distantRate?.(current,track.previous,track.pose))
          const gaitBucket=Math.floor(clock*distantGaitHz+track.offset)
          // Re-entering full rate or changing mode refreshes immediately.
          // Keep position, yaw and pitch sampled every frame, preview the
          // continuous distance-based phase between distant gait samples.
          let motion
          if(!reduced||!track.gaitPose||!track.reduced||gaitBucket!==track.gaitBucket) {
            motion=gait(point,current.grounded,track.gaitElapsed)
            track.gaitPose=motion
            track.gaitElapsed=0
            track.gaitBucket=gaitBucket
            if(reduced)distantSampled++
          } else {
            motion=previewGait(track.gaitPose,point,track.gaitElapsed,track.legacy)
            distantReused++
          }
          track.reduced=reduced
          track.pose=visualPose(id,motion,current)
          track.elapsed=0
          track.bucket=bucket
          sampled++
        }
        result.push(track.pose)
      }
      if(counts) {counts.sampled=sampled;counts.reused=result.length-sampled;counts.distantSampled=distantSampled;counts.distantReused=distantReused;counts.sleepReused=sleepReused}
      return result
    }
  }
}
