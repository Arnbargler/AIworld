// Best effort, read-only Linux DRM telemetry. Don't run a monitoring daemon,
// invoke sudo, guess utilization from request timings, or poll on the tick.
import { readFile,readdir } from 'node:fs/promises'
import { join } from 'node:path'

export class ServerGpuTelemetry {
  constructor({card=process.env.AIWORLD_GPU_CARD,root='/sys/class/drm',now=()=>performance.now()}={}) {
    this.root=root;this.card=/^card\d+$/.test(card??'')?card:null;this.now=now
    this.next=0;this.last={state:'unavailable'}
  }
  async sample() {
    if(this.pending||this.now()<this.next)return
    this.pending=true;this.next=this.now()+5000
    const read=async path=>{try{return (await readFile(path,'utf8')).trim()}catch{return null}}
    try {
      const cards=this.card?[this.card]:(await readdir(this.root)).filter(name=>/^card\d+$/.test(name))
      // Colossus' inference GPU is Intel; do not misreport the AMD iGPU.
      // Explicit card selection allows another host to select its own device.
      let card=this.card
      if(!card)for(const candidate of cards) {
        if(await read(join(this.root,candidate,'device','vendor'))==='0x8086'){card=candidate;break}
      }
      if(!card){this.last={state:'unavailable'};return}
      const device=join(this.root,card,'device')
      const values=await Promise.all(['gpu_busy_percent','mem_info_vram_used','mem_info_vram_total'].map(file=>read(join(device,file))))
      const [busy,used,total]=values.map(v=>v!==null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null)
      this.last={state:busy!==null||used!==null?'available':'unavailable',card,
        busy:busy!==null&&busy<=100?busy:null,used,total}
    } catch {this.last={state:'unavailable'}}
    finally {this.pending=false}
  }
}
