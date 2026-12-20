import { WebSocketServer, WebSocket } from 'ws'
import { npcInterest, npcSnapshotContext } from './npc-interest.js'
import { npcDeltaEncoder, npcDeltaContext } from './npc-delta.js'
import { tick } from './client/movement.js'

export function connect(server,island) {
  const sockets = new WebSocketServer({server,path:'/play',maxPayload:2048,
    verifyClient:({origin,req})=>origin==='http://'+req.headers.host})
  const streams = new WeakMap()
  const send = (socket,snapshot,context,fields,id)=>{
    if (socket.readyState===WebSocket.OPEN && socket.bufferedAmount<65536) {
      const {stream,delta}=streams.get(socket)
      const data=delta.snapshot(stream.snapshot(snapshot,context),fields)
      socket.send(JSON.stringify(id===undefined?data:{id,...data}))
    }
  }
  sockets.on('connection',socket=>{
    if (island.members.size>=8) return socket.close(1013,'Island full')
    const id = island.join()
    const stream = npcInterest(id)
    const delta=npcDeltaEncoder()
    streams.set(socket,{stream,delta})
    socket.alive = true
    socket.on('pong',()=>{socket.alive=true})
    socket.on('error',()=>socket.terminate())
    socket.on('close',()=>island.leave(id))
    socket.on('message',data=>{
      try {
        const message=JSON.parse(data)
        if(message?.type==='npcStream') {
          stream.setEnabled(message.enabled)
        } else if(message?.type==='npcDelta') {
          delta.setEnabled(message.enabled)
        } else island.command(id,message)
      }
      catch (error) {
        if (error instanceof SyntaxError || error instanceof RangeError) socket.close(1008,'Invalid message')
        else throw error
      }
    })
    const snapshot=island.snapshot()
    send(socket,snapshot,npcSnapshotContext(snapshot,island.world),npcDeltaContext(),id)
  })

  let last = performance.now(), lag = 0
  let stepMs = 0
  const clock = setInterval(()=>{
    const now = performance.now()
    lag += Math.min(.1,(now-last)/1000)
    last = now
    let steps = 0
    while (lag>=tick) {
      steps++
      island.advance()
      lag -= tick
    }
    if (!island.members.size) return
    if (steps) stepMs = .9*stepMs+.1*(performance.now()-now)/steps
    const snapshot = {...island.snapshot(),stepMs:Number(stepMs.toFixed(4))}
    const context = npcSnapshotContext(snapshot,island.world)
    const fields=npcDeltaContext()
    for (const socket of sockets.clients) if(streams.has(socket)) send(socket,snapshot,context,fields)
  },1000/30)
  const heartbeat = setInterval(()=>{
    for (const socket of sockets.clients) {
      if (!socket.alive) socket.terminate()
      else { socket.alive=false; socket.ping() }
    }
  },10000)
  sockets.on('close',()=>{
    clearInterval(clock)
    clearInterval(heartbeat)
  })
  return sockets
}
