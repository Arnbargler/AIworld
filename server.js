import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { generate } from './world.js'

const host = process.env.HOST ?? '127.0.0.1'
if (!isIPv4(host) || !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
  throw Error('HOST must be a private or loopback IPv4 address')

const files = new Map()
for (const file of ['index.html','style.css','main.js','ground.js','movement.js','render.js',
  'three.module.js','three.core.js']) {
  const dir = file.startsWith('three.') ? 'node_modules/three/build' : 'client'
  const mime = file.endsWith('.js') ? 'javascript' : file.split('.').pop()
  files.set(file==='index.html'?'/':'/'+file, ['text/'+mime, await readFile(new URL('./'+dir+'/'+file,import.meta.url))])
}

createServer((req,res) => {
  let url
  try { url = new URL(req.url,'http://localhost') }
  catch { return res.writeHead(400).end() }
  if (req.method !== 'GET') return res.writeHead(405).end()
  let asset = files.get(url.pathname)
  if (url.pathname === '/world') {
    const seed = url.searchParams.get('seed') ?? 'Meadow'
    if (!seed.trim() || seed.length > 64) return res.writeHead(400).end()
    asset = ['application/json', JSON.stringify(generate(seed))]
  }
  if (!asset) return res.writeHead(404).end()
  res.writeHead(200, {'Content-Type':asset[0]+'; charset=utf-8','Cache-Control':'no-store'}).end(asset[1])
}).listen(Number(process.env.PORT ?? 8090),host,function () {
  console.log('http://'+host+':'+this.address().port)
})
