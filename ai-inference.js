// Server-only, bounded, asynchronous OpenAI-compatible local inference.
// One in-flight request; no unbounded queue, remote fallback or game actions.
import { validRecap } from './npc-social-memory.js'

export const defaultAiUrl='http://127.0.0.1:8082/v1/chat/completions'
export const defaultAiModel='Dolphin3.0-Llama3.1-8B-Q8_0'
const maxReplyBytes=65536
const timeoutMs=20000

export const socialKinds=Object.freeze(['restaurant','church','park','pub','gym'])

export function parseConversation(content) {
  if(typeof content!=='string'||content.length>maxReplyBytes)throw Error('Invalid dialogue')
  const json=content.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'')
  const parsed=JSON.parse(json),lines=parsed?.lines
  if(!Array.isArray(lines)||lines.length<2||lines.length>6)throw Error('Invalid dialogue')
  let previous
  const validated=lines.map(line=>{
    const {speaker,text}=line??{}
    if(!['A','B'].includes(speaker)||speaker===previous||typeof text!=='string'||
      !text.trim()||text.length>120||/[\x00-\x1f\x7f<>]/.test(text))throw Error('Invalid dialogue line')
    previous=speaker
    return {speaker,text:text.trim()}
  })
  // An unknown or omitted suggestion never invalidates otherwise good speech.
  const memory=validRecap(parsed.memory)
  const impressions=Object.fromEntries(['A','B'].filter(k=>['positive','neutral','negative'].includes(parsed.impressions?.[k])).map(k=>[k,parsed.impressions[k]]))
  return {lines:validated,outing:socialKinds.includes(parsed.outing)?parsed.outing:null,
    ...(memory?{memory}:{}),...(Object.keys(impressions).length?{impressions}:{})}
}
// Direct speech is one resident's text, not a staged two-speaker script.
export function parsePlayerReply(content) {
  if(typeof content!=='string'||content.length>500||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f<>]/.test(content))throw Error('Invalid reply')
  const text=content.trim().replace(/\s+/g,' ')
  if(!text)throw Error('Empty reply')
  return text
}
// Metadata is optional and never spoken. Old/plain-text model replies
// remain usable, with a factual speech recap and neutral impression fallback.
export function parsePlayerTurn(content) {
  if(typeof content!=='string')throw Error('Invalid reply')
  const json=content.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'')
  if(!json.startsWith('{')&&!json.startsWith('['))return {result:parsePlayerReply(content)}
  const parsed=JSON.parse(json)
  const memory=validRecap(parsed?.memory),impression=['positive','neutral','negative'].includes(parsed?.impression)?parsed.impression:undefined
  return {result:parsePlayerReply(parsed?.reply),...(memory?{memory}:{}),...(impression?{impression}:{})}
}
export const parseDialogue=content=>parseConversation(content).lines
async function boundedJson(response) {
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('HTTP '+response.status)}
  if(!response.body)throw Error('Empty response')
  const reader=response.body.getReader()
  const decoder=new TextDecoder()
  let body='',bytes=0
  try {
    while(true) {
      const {done,value}=await reader.read()
      if(done)break
      bytes+=value.byteLength
      if(bytes>maxReplyBytes)throw Error('Response too large')
      body+=decoder.decode(value,{stream:true})
    }
    body+=decoder.decode()
    return JSON.parse(body)
  } finally {await reader.cancel().catch(()=>{});reader.releaseLock()}
}

export class LocalInference {
  constructor({url=defaultAiUrl,model=defaultAiModel,apiKey,fetcher=fetch,now=()=>performance.now(),timeout=timeoutMs}={}) {
    this.url=url==='off'||!url?null:new URL(url)
    if(this.url&&!['http:','https:'].includes(this.url.protocol))throw Error('AIWORLD_AI_URL must be HTTP(S) or off')
    this.model=model;this.apiKey=apiKey;this.fetcher=fetcher;this.now=now;this.timeout=timeout
    this.started=now();this.retryAt=0;this.busyMs=0;this.requests=0;this.completed=0;this.failed=0;this.cancelled=0
    this.promptTokens=0;this.outputTokens=0;this.usageReplies=0;this.latencyMs=0;this.lastMs=0;this.peakMs=0
    this.status=this.url?'untested':'disabled';this.lastError=null
  }
  get ready(){return !!this.url&&!this.active&&this.now()>=this.retryAt}
  request(messages,{kind='ambient'}={}) {
    if(!this.ready)return null
    const controller=new AbortController(),started=this.now()
    const job={started,state:'pending',cancel:()=>{
      if(job.state==='pending'&&!job.cancelled){job.cancelled=true;controller.abort()}
    }}
    this.requests++;this.active=job;this.status='busy'
    const timer=setTimeout(()=>controller.abort(),this.timeout)
    timer.unref?.()
    job.promise=(async()=>{
      try {
        const response=await this.fetcher(this.url,{
          method:'POST',redirect:'error',signal:controller.signal,
          headers:{'Content-Type':'application/json',...(this.apiKey?{Authorization:'Bearer '+this.apiKey}:{})},
          body:JSON.stringify({model:this.model,messages,temperature:.7,max_tokens:kind==='player'?300:768,stream:false})
        })
        const data=await boundedJson(response)
        if(job.cancelled||controller.signal.aborted)throw Error('Aborted')
        const usage=data.usage
        if(Number.isFinite(usage?.completion_tokens)&&usage.completion_tokens>=0) {
          this.outputTokens+=usage.completion_tokens;this.usageReplies++
        }
        if(Number.isFinite(usage?.prompt_tokens)&&usage.prompt_tokens>=0)this.promptTokens+=usage.prompt_tokens
        const content=data.choices?.[0]?.message?.content
        if(kind==='player')Object.assign(job,parsePlayerTurn(content))
        else {
          const {lines,...metadata}=parseConversation(content)
          Object.assign(job,{result:lines,...metadata})
        }
        this.completed++;job.state='ready';this.status='ready';this.lastError=null
      } catch(error) {
        if(job.cancelled){this.cancelled++;job.state='cancelled';this.status='ready'}
        else {
          this.failed++;job.state='failed';this.status='backoff';this.retryAt=this.now()+30000
          // A bounded, safe diagnostic rather than a URL, prompt, API key,
          // raw model response, or driver error in browser-visible stats.
          this.lastError=controller.signal.aborted?'Timeout':/^HTTP \d{3}$/.test(error?.message??'')?error.message:
            error instanceof TypeError?'Connection failed':'Invalid reply'
        }
      } finally {
        clearTimeout(timer)
        this.lastMs=Math.max(0,this.now()-started)
        this.peakMs=Math.max(this.peakMs,this.lastMs)
        this.busyMs+=this.lastMs;this.latencyMs+=this.lastMs
        this.active=null
      }
    })()
    return job
  }
  stats() {
    const now=this.now()
    return {state:this.active?'busy':this.status==='backoff'&&now>=this.retryAt?'ready':this.status,
      ageMs:now-this.started,busyMs:this.busyMs+(this.active?now-this.active.started:0),
      requests:this.requests,completed:this.completed,failed:this.failed,cancelled:this.cancelled,lastError:this.lastError,
      promptTokens:this.promptTokens,outputTokens:this.outputTokens,usageReplies:this.usageReplies,
      lastMs:this.lastMs,peakMs:this.peakMs,latencyMs:this.latencyMs}
  }
}
