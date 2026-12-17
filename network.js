import { WebSocketServer, WebSocket } from 'ws'
import { tick } from './client/movement.js'

export function connect(server,island) {
  const sockets = new WebSocketServer({server,path:'/play',maxPayload:2048,
    verifyClient:({origin,req})=>origin==='http://'+req.headers.host})
  const send = (socket,data)=>{
    if (socket.readyState===WebSocket.OPEN && socket.bufferedAmount<65536) socket.send(data)
  }
  sockets.on('connection',socket=>{
    if (island.members.size>=8) return socket.close(1013,'Island full')
    const id = island.join()
    socket.alive = true
    socket.on('pong',()=>{socket.alive=true})
    socket.on('error',()=>socket.terminate())
    socket.on('close',()=>island.members.delete(id))
    socket.on('message',data=>{
      try { island.command(id,JSON.parse(data)) }
      catch (error) {
        if (error instanceof SyntaxError || error instanceof RangeError) socket.close(1008,'Invalid message')
        else throw error
      }
    })
    send(socket,JSON.stringify({id,...island.snapshot()}))
  })

  let last = performance.now(), lag = 0
  const clock = setInterval(()=>{
    const now = performance.now()
    lag += Math.min(.1,(now-last)/1000)
    last = now
    while (lag>=tick) {
      island.advance()
      lag -= tick
    }
    if (!island.members.size) return
    const data = JSON.stringify(island.snapshot())
    for (const socket of sockets.clients) send(socket,data)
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
