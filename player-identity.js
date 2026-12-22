// A browser's long-lived, opaque LAN identity is distinct from its numeric
// connection/avatar ID. Never put the cookie value in model prompts or snapshots.
import { randomBytes,createHash } from 'node:crypto'

const cookieName='aiworld_player'
export function playerIdentity(header) {
  const candidate=typeof header==='string'?header.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1):undefined
  const existing=/^[a-f0-9]{64}$/.test(candidate??'')
  const token=existing?candidate:randomBytes(32).toString('hex')
  return {id:'player:'+createHash('sha256').update(token).digest('hex'),
    ...(existing?{}:{cookie:cookieName+'='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000'})}
}
