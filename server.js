import { ServerGpuTelemetry } from './server-gpu.js'
import { LocalInference } from './ai-inference.js'
import { connect } from './network.js'
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { Island } from './session.js'
import { npcMonitor } from './npc-monitor.js'
import { playerIdentity } from './player-identity.js'
import { cityDesignRequests } from './design-http.js'

const host = process.env.HOST ?? '127.0.0.1'
if (!isIPv4(host) || !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
  throw Error('HOST must be a private or loopback IPv4 address')

const files = new Map()
files.set('/FXAAShader.js',['text/javascript',await readFile(new URL(
  './node_modules/three/examples/jsm/shaders/FXAAShader.js',import.meta.url))])
const assets = await readdir(new URL('./client/assets/',import.meta.url),{recursive:true})
for (const file of ['index.html','style.css','main.js','generation.js','city-editor.js','city-blueprint.js','shared.js','npc-delta.js','avatar.js','camera.js','graphics.js','render-quality.js','performance.js','gpu-timer.js','stress.js','npcs.js','npc-animation-lod.js','npc-geometry-lod.js','static-matrices.js','opaque-sort-cache.js','gpu-buffer-writes.js','npc-distant-interpolation.js','geometry-lod.js','terrain-geometry-lod.js','npc-name-tags.js','npc-speech.js','player-chat-panel.js','npc-visibility.js','npc-inspector.js','npc-roster-panel.js','npc-command-menu.js','player-activation.js','interaction-ranges.js','npc-picking.js','world-tags.js','showroom-tags.js','building-tags.js','detail.js','ground.js','buildings.js','movement.js','render.js','water.js','settings.js','workplace-shifts.js','job-capacity.js','day-cycle.js','night-lighting.js','light-occlusion.js','shadow-normals.js','sun-shadow.js',
  'three.module.js','three.core.js', ...assets.filter(name=>name.endsWith('.js')).map(name=>'assets/'+name)]) {
  const dir = file.startsWith('three.') ? 'node_modules/three/build' : 'client'
  const mime = file.endsWith('.js') ? 'javascript' : file.split('.').pop()
  files.set(file==='index.html'?'/':'/'+file, ['text/'+mime, await readFile(new URL('./'+dir+'/'+file,import.meta.url))])
}

const inference=new LocalInference({url:process.env.AIWORLD_AI_URL,model:process.env.AIWORLD_AI_MODEL,apiKey:process.env.AIWORLD_AI_KEY})
const island = new Island(undefined,undefined,inference)
island.gpuTelemetry=new ServerGpuTelemetry()
const designRequests=cityDesignRequests(island)
const server = createServer((req,res) => {
  let url
  try { url = new URL(req.url,'http://localhost') }
  catch { return res.writeHead(400).end() }
  if(url.pathname==='/design-preview'||url.pathname==='/design-start')return designRequests(req,res,url.pathname)
  if (req.method !== 'GET') return res.writeHead(405).end()
  let asset = files.get(url.pathname)
  if (url.pathname === '/world' && island.json) asset = ['application/json',island.json]
  if(url.pathname==='/traffic-lanes'&&island.fleet) {
    if(url.searchParams.get('revision')!==String(island.revision))return res.writeHead(409).end()
    asset=['application/json',island.fleet.traffic.debugJSON()]
  }
  if(url.pathname==='/npc-monitor'&&island.world) {
    if(url.searchParams.get('revision')!==String(island.revision))return res.writeHead(409).end()
    const selected=url.searchParams.get('selected')??'',stats=url.searchParams.get('stats')??''
    if(selected.length>80||stats.length>80)return res.writeHead(400).end()
    asset=['application/json',JSON.stringify(npcMonitor(island,{roster:url.searchParams.get('roster')==='1',selected,stats}))]
  }
  if (!asset) return res.writeHead(404).end()
  if(url.pathname==='/') {
    const {cookie}=playerIdentity(req.headers.cookie)
    if(cookie)res.setHeader('Set-Cookie',cookie)
  }
  res.writeHead(200, {'Content-Type':asset[0]+'; charset=utf-8','Cache-Control':'no-store'}).end(asset[1])
})
connect(server,island)
server.listen(Number(process.env.PORT ?? 8090),host,function () {
  console.log('http://'+host+':'+this.address().port)
})
