// Sparse, world-lifetime social graph. A compact directed contact survives
// recap eviction; only the 32 most recent contacts retain up to three recaps.
// Mutated on completed conversations, never on every NPC tick.
export const contactMemoryLimit=32,recapsPerContact=3,maxRecapLength=180
const clamp=n=>Math.max(0,Math.min(100,n))
const firstName=actor=>actor.record.firstName??actor.record.name.split(' ')[0]
const escapeRegex=s=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
const namePattern=actor=>escapeRegex(firstName(actor))
const sentiment=value=>['positive','negative','neutral'].includes(value)?value:'neutral'
const relationship=edge=>!edge?'Stranger':edge.conversations>=3&&edge.affection>=65&&edge.trust>=60?'Friend':'Acquaintance'
function connection(a,b) {
  const ah=a.record.home?.id,bh=b.record.home?.id
  if(ah&&ah===bh)return 'Housemate'
  if(ah&&bh&&ah.split(':').length>=3&&ah.split(':').slice(0,2).join(':')===bh.split(':').slice(0,2).join(':'))return 'Neighbour'
  const aj=a.record.job?.id,bj=b.record.job?.id
  if(aj&&bj&&(aj===bj||aj.split(':').length>=3&&aj.split(':').slice(0,2).join(':')===bj.split(':').slice(0,2).join(':')))return 'Coworker'
}
function introduced(actor,line) {
  if(!line)return false
  // Learn an actual spoken self-introduction, not a model's assertion that
  // a name was learned. No name knowledge from unperformed/cancelled lines.
  const name=namePattern(actor)
  return new RegExp("\\b(?:I(?:['’]m| am)|my name(?:['’]s| is)|(?:the )?name['’]s|call me)\\s+"+name+"\\b",'i').test(line)
}
export function validRecap(text) {
  return typeof text==='string'&&text.trim().length>0&&text.length<=maxRecapLength&&!/[\x00-\x1f\x7f<>]/.test(text)?text.trim():undefined
}

export class SocialMemory {
  residents=new Map()
  pairCount=0
  nameCount=0
  recapCount=0
  detailedCount=0
  repeatChats=0
  recallChats=0
  meetings=0
  holder(id) {
    let holder=this.residents.get(id)
    if(!holder)this.residents.set(id,holder={contacts:new Map(),recent:new Map(),knownNames:0})
    return holder
  }
  get(id,other){return this.residents.get(id)?.contacts.get(other)}
  knows(id,other){return this.get(id,other)?.knowsName===true}
  // Contact labels/scores are directional. Shared memories are deduplicated
  // in the prompt and tagged with the person(s) retaining them.
  context(a,b) {
    const ab=this.get(a.id,b.id),ba=this.get(b.id,a.id)
    const view=edge=>({relationship:relationship(edge),knowsPartnerName:!!edge?.knowsName,
      familiarity:edge?.familiarity??0,affection:edge?.affection??50,trust:edge?.trust??50})
    const memories=new Map()
    for(const [speaker,edge] of [['A',ab],['B',ba]])for(const recap of edge?.recaps??[]) {
      const existing=memories.get(recap)
      if(existing)existing.rememberedBy.push(speaker)
      else memories.set(recap,{...recap,rememberedBy:[speaker]})
    }
    return {previousConversations:ab?.conversations??0,
      ...(ab?{lastEncounter:ab.lastEncounter}:{}),connection:connection(a,b)??null,
      A:view(ab),B:view(ba),memories:[...memories.values()].sort((x,y)=>y.at-x.at)}
  }
  noteRequest(context) {
    if(context.previousConversations)this.repeatChats++
    if(context.memories.length)this.recallChats++
  }
  remember(a,b,lines,{memory,impressions,at}={}) {
    if(!lines?.length||!Number.isFinite(at))return
    if(!this.get(a.id,b.id))this.pairCount++
    this.meetings++
    // Fallback is actual performed words, not a second model request.
    const summary=validRecap(memory)??lines.map(l=>l.text).join(' / ').slice(0,maxRecapLength)
    const recap={at,summary}
    for(const [actor,other,speaker,otherSpeaker] of [[a,b,'A','B'],[b,a,'B','A']]) {
      const holder=this.holder(actor.id)
      let edge=holder.contacts.get(other.id)
      if(!edge)holder.contacts.set(other.id,edge={id:other.id,name:other.record.name,
        conversations:0,knowsName:false,familiarity:0,affection:50,trust:50,recaps:[]})
      if(!edge.knowsName&&lines.some(l=>l.speaker===otherSpeaker&&introduced(other,l.text))) {
        edge.knowsName=true;holder.knownNames++;this.nameCount++
      }
      edge.conversations++;edge.lastEncounter=at
      edge.connection=connection(actor,other)
      edge.familiarity=clamp(edge.familiarity+10)
      const response=sentiment(impressions?.[speaker]),delta=response==='positive'?1:response==='negative'?-1:0
      edge.affection=clamp(edge.affection+6*delta);edge.trust=clamp(edge.trust+4*delta)
      if(!holder.recent.has(other.id))this.detailedCount++
      else holder.recent.delete(other.id)
      holder.recent.set(other.id,edge)
      edge.recaps.unshift(recap);this.recapCount++
      if(edge.recaps.length>recapsPerContact){edge.recaps.pop();this.recapCount--}
      if(holder.recent.size>contactMemoryLimit) {
        const id=holder.recent.keys().next().value,old=holder.recent.get(id)
        this.recapCount-=old.recaps.length;old.recaps=[];holder.recent.delete(id);this.detailedCount--
      }
    }
  }
  inspect(id) {
    const holder=this.residents.get(id)
    return {totalContacts:holder?.contacts.size??0,knownNames:holder?.knownNames??0,
      detailedContacts:holder?.recent.size??0,contacts:[...(holder?.recent.values()??[])].reverse().map(edge=>({
        ...edge,relationship:relationship(edge),recaps:edge.recaps.map(r=>({...r}))}))}
  }
  stats() {
    return {knownPairs:this.pairCount,knownNames:this.nameCount,storedRecaps:this.recapCount,
      detailedContacts:this.detailedCount,rememberedChats:this.meetings,repeatChats:this.repeatChats,recallChats:this.recallChats}
  }
}

// Do not address a partner by an unknown name, even if the model forgets
// the rule. Strip vocatives first; retain the speaker's own introduction.
// First meetings teach names only after the entire exchange is performed.
export function protectIntroductions(lines,a,b,book) {
  let corrected=false
  const safe=lines.map(line=>{
    const [actor,other]=line.speaker==='A'?[a,b]:[b,a]
    if(book.knows(actor.id,other.id))return line
    const name=namePattern(other)
    let text=line.text.replace(new RegExp('^'+name+'[,]\\s*','i'),'')
      .replace(new RegExp(',\\s*'+name+'(?=[,.!?]|$)','gi'),'')
      .replace(new RegExp('\\b(hi|hello|hey|morning|evening|afternoon)\\s+'+name+'\\b','gi'),'$1 there')
    if(firstName(actor).toLowerCase()!==firstName(other).toLowerCase())
      text=text.replace(new RegExp('\\b'+name+'\\b','g'),'you')
    if(text!==line.text){corrected=true;text=text.trim();if(!text||/^[,.!?]+$/.test(text))text='Hello.'}
    return {...line,text}
  })
  return {lines:safe,corrected}
}
