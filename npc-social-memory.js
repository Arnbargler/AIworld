// Sparse, world-lifetime social graph. A compact directed contact survives
// recap eviction; only the 32 most recent contacts retain up to three recaps.
// Mutated on completed conversations, never on every NPC tick.
export const contactMemoryLimit=32,recapsPerContact=3,maxRecapLength=180,playerHistoryLimit=12
const clamp=n=>Math.max(0,Math.min(100,n))
const firstName=actor=>actor.record.firstName??actor.record.name.split(' ')[0]
const escapeRegex=s=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
const namePattern=actor=>escapeRegex(firstName(actor))
const sentiment=value=>['positive','negative','neutral'].includes(value)?value:'neutral'
const relationship=edge=>!edge?'Stranger':edge.conversations>=3&&edge.affection>=65&&edge.trust>=60?'Friend':'Acquaintance'
function connection(a,b) {
  if(a.record.species==='player'||b.record.species==='player')return 'Visitor'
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

// Names come from actual self-introductions, not model claims or identity cookies.
// Explicit naming accepts lowercase; ambiguous I'm/I am needs a capitalized name.
export function playerIntroduction(text) {
  const word="[\\p{L}][\\p{L}'’\\-]{0,31}"
  const explicit=new RegExp("\\b(?:my name(?:['’]s| is)|call me|the name['’]s)\\s+("+word+")(?=$|[^\\p{L}'’\\-])",'iu').exec(text)
  if(explicit&&!['not','unknown','none','nothing','actually','name'].includes(explicit[1].toLowerCase()))return explicit[1]
  const casual=/\b[Ii](?:['’]?m| am)\s+(\p{Lu}[\p{L}'’\-]{0,31})(?=$|[^\p{L}'’\-])/u.exec(text)
  if(casual&&!['I','A','The','Not','Sorry','Fine','Okay','Good','Happy','Tired','Hungry','Here','New'].includes(casual[1]))return casual[1]
}
export const playerSocialActor=member=>({id:member.socialId??'player:session:'+member.id,record:{name:'Visitor',species:'player'}})

export function validRecap(text) {
  return typeof text==='string'&&text.trim().length>0&&text.length<=maxRecapLength&&!/[\x00-\x1f\x7f<>]/.test(text)?text.trim():undefined
}

export class SocialMemory {
  residents=new Map()
  pairCount=0
  playerPairCount=0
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
  // Direct player turns use the very same directed edges and recap LRU.
  // A session owns one encounter object: every performed turn is written
  // immediately, but a long conversation is still only one meeting.
  playerContext(npc,member) {
    const visitor=playerSocialActor(member),edge=this.get(npc.id,visitor.id)
    const context=this.context(npc,visitor)
    return {...context,memories:context.memories.filter(m=>m.rememberedBy.includes('A')),
      ...(edge?.knowsName?{visitorName:edge.name}:{})}
  }
  playerHistory(npc,member) {return this.get(npc.id,playerSocialActor(member).id)?.dialogue??[]}
  rememberPlayerTurn(npc,member,text,reply,{at,memory,impression,encounter}={}) {
    const visitor=playerSocialActor(member),history=this.playerHistory(npc,member)
    const lines=[{speaker:'B',text},{speaker:'A',text:reply}]
    // Preserve actual spoken words from both sides if the model omitted a recap.
    const fallback='Visitor: '+text.slice(0,75)+' / '+npc.record.name+': '+reply.slice(0,75)
    this.remember(npc,visitor,lines,{at,memory:validRecap(memory)??fallback.slice(0,maxRecapLength),
      impressions:{A:impression},encounter,playerName:playerIntroduction(text)})
    const edge=this.get(npc.id,visitor.id)
    if(edge)edge.dialogue=[...history,{role:'user',content:text},{role:'assistant',content:reply}].slice(-playerHistoryLimit)
  }
  remember(a,b,lines,{memory,impressions,at,encounter,playerName}={}) {
    if(!lines?.length||!Number.isFinite(at))return
    if(!this.get(a.id,b.id)){
      this.pairCount++
      if(a.record.species==='player'||b.record.species==='player')this.playerPairCount++
    }
    const continuing=!!encounter?.recap
    if(!continuing)this.meetings++
    // Fallback is actual performed words, not a second model request.
    const summary=validRecap(memory)??lines.map(l=>l.text).join(' / ').slice(0,maxRecapLength)
    const recap=encounter?.recap??{at,summary}
    Object.assign(recap,{at,summary})
    if(encounter){encounter.recap=recap;encounter.scores??={}}
    for(const [actor,other,speaker,otherSpeaker] of [[a,b,'A','B'],[b,a,'B','A']]) {
      const holder=this.holder(actor.id)
      let edge=holder.contacts.get(other.id)
      if(!edge)holder.contacts.set(other.id,edge={id:other.id,name:other.record.name,
        conversations:0,knowsName:false,familiarity:0,affection:50,trust:50,recaps:[]})
      const learned=other.record.species==='player'?playerName:
        lines.some(l=>l.speaker===otherSpeaker&&introduced(other,l.text))?other.record.name:undefined
      if(learned){
        if(!edge.knowsName){edge.knowsName=true;holder.knownNames++;this.nameCount++}
        if(other.record.species==='player')edge.name=learned
      }
      if(!continuing){edge.conversations++;edge.familiarity=clamp(edge.familiarity+10)}
      edge.lastEncounter=at
      edge.connection=connection(actor,other)
      const response=impressions?.[speaker]
      // A resident can revise their impression of the current conversation,
      // without gaining/losing friendship points once per typed sentence.
      if(encounter) {
        const base=encounter.scores[speaker]??(encounter.scores[speaker]={affection:edge.affection,trust:edge.trust,response:'neutral'})
        if(['positive','negative','neutral'].includes(response))base.response=response
        const delta=base.response==='positive'?1:base.response==='negative'?-1:0
        edge.affection=clamp(base.affection+6*delta);edge.trust=clamp(base.trust+4*delta)
      } else {
        const delta=sentiment(response)==='positive'?1:sentiment(response)==='negative'?-1:0
        edge.affection=clamp(edge.affection+6*delta);edge.trust=clamp(edge.trust+4*delta)
      }
      if(!holder.recent.has(other.id))this.detailedCount++
      else holder.recent.delete(other.id)
      holder.recent.set(other.id,edge)
      const previous=edge.recaps.indexOf(recap)
      if(previous>=0)edge.recaps.splice(previous,1)
      else this.recapCount++
      edge.recaps.unshift(recap)
      if(edge.recaps.length>recapsPerContact){edge.recaps.pop();this.recapCount--}
      if(holder.recent.size>contactMemoryLimit) {
        const id=holder.recent.keys().next().value,old=holder.recent.get(id)
        this.recapCount-=old.recaps.length;old.recaps=[];delete old.dialogue;holder.recent.delete(id);this.detailedCount--
      }
    }
  }
  inspect(id) {
    const holder=this.residents.get(id)
    return {totalContacts:holder?.contacts.size??0,knownNames:holder?.knownNames??0,
      detailedContacts:holder?.recent.size??0,contacts:[...(holder?.recent.values()??[])].reverse().map(({dialogue,...edge})=>({
        ...edge,relationship:relationship(edge),recaps:edge.recaps.map(r=>({...r}))}))}
  }
  stats() {
    return {knownPairs:this.pairCount,playerPairs:this.playerPairCount,knownNames:this.nameCount,storedRecaps:this.recapCount,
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
