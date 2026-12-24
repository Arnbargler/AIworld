import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { WebSocket } from 'ws'

// Exercise the HTTP allowlist, rather than Node's filesystem imports. A
// missing browser module prevents main.js from executing at all.
test('browser entry point and its static module dependencies are served', {timeout:15000}, async t=>{
  const server=spawn(process.execPath,['server.js'],{
    cwd:new URL('../',import.meta.url),
    env:{...process.env,HOST:'127.0.0.1',PORT:'0'},
    stdio:['ignore','pipe','inherit']
  })
  const stopped=once(server,'exit')
  t.after(async ()=>{
    server.kill()
    await stopped
  })
  const [chunk]=await once(server.stdout,'data')
  const base=chunk.toString().trim()
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
  const page=await fetch(base)
  assert.equal(page.status,200)
  const cookie=page.headers.get('set-cookie')
  assert.match(cookie,/^aiworld_player=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict;/)
  const again=await fetch(base,{headers:{Cookie:cookie.split(';')[0]}})
  assert.equal(again.headers.get('set-cookie'),null)
  await again.arrayBuffer()
  const html=await page.text()
  const imports=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports
  const entry=html.match(/<script type="module" src="([^"]+)"/)[1]
  const pending=[new URL(entry,base).href]
  const seen=new Set()
  while (pending.length) {
    const url=pending.pop()
    if (seen.has(url)) continue
    seen.add(url)
    const response=await fetch(url)
    assert.equal(response.status,200,'Missing browser module: '+new URL(url).pathname)
    assert.match(response.headers.get('content-type'),/javascript/)
    const source=await response.text()
    for (const match of source.matchAll(/^\s*(?:import\s+(?:[\s\S]*?\sfrom\s*)?|export\s+(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s+from\s*)['"]([^'"]+)['"]/gm)) {
      const specifier=match[1]
      assert.ok(specifier.startsWith('.') || specifier.startsWith('/') || imports[specifier],
        'Unmapped browser import: '+specifier+' in '+url)
      pending.push(new URL(imports[specifier]??specifier,url).href)
    }
  }
  assert.ok(seen.has(base+'/showroom-tags.js'))
  assert.ok(seen.has(base+'/world-tags.js'))
  assert.ok(seen.has(base+'/npc-animation-lod.js'))
  for(const file of ['traffic-wire.js','traffic-inspector.js','bus-routes.js','traffic-network.js','vehicle-footprint.js','assets/vehicles/bus.js','npc-geometry-lod.js','static-matrices.js','opaque-sort-cache.js','gpu-buffer-writes.js','npc-distant-interpolation.js','geometry-lod.js','terrain-geometry-lod.js','assets/buildings/geometry-lod.js','assets/buildings/component-batching.js','assets/buildings/mixed-batching.js'])
    assert.ok(seen.has(base+'/'+file))
  assert.ok(seen.has(base+'/three.core.js'))
  for(const file of ['server.js','traffic.js','traffic-runs.js','package.json','AGENTS.md'])
    assert.equal((await fetch(base+'/'+file)).status,404,'server-only files are not public')

  const socket=new WebSocket(base.replace('http:','ws:')+'/play',{origin:base})
  t.after(()=>socket.terminate())
  const [message]=await once(socket,'message')
  const snapshot=JSON.parse(message)
  assert.equal(snapshot.revision,0)
  assert.equal(snapshot.host,snapshot.id)
  socket.terminate()
})
