import test from 'node:test'
import assert from 'node:assert/strict'
import { SocialMemory,protectIntroductions,contactMemoryLimit,recapsPerContact,playerHistoryLimit,playerIntroduction } from '../npc-social-memory.js'

const actor=(id,name)=>({id,record:{name,firstName:name.split(' ')[0]}})
const a=actor('a','Karen Carter'),b=actor('b','Susan Mitchell')
const lines=[{speaker:'A',text:"I'm Karen."},{speaker:'B',text:"My name is Susan."}]
test('directional social feelings and capped recaps evolve independently of existing connection',()=>{
  const book=new SocialMemory(),x={...a,record:{...a.record,job:{id:'office:1:Worker'}}},
    y={...b,record:{...b.record,job:{id:'office:1:Receptionist'}}}
  assert.equal(book.context(x,y).A.relationship,'Stranger')
  assert.equal(book.context(x,y).connection,'Coworker')
  for(let i=0;i<5;i++)book.remember(x,y,lines,{at:i,memory:'Talk '+i,impressions:{A:'positive',B:'negative'}})
  const xEdge=book.inspect(x.id).contacts[0],yEdge=book.inspect(y.id).contacts[0]
  assert.equal(xEdge.relationship,'Friend');assert.equal(yEdge.relationship,'Acquaintance')
  assert.equal(xEdge.affection,80);assert.equal(yEdge.affection,20)
  assert.equal(xEdge.trust,70);assert.equal(yEdge.trust,30)
  assert.equal(xEdge.familiarity,50)
  assert.equal(xEdge.recaps.length,recapsPerContact)
  assert.deepEqual(xEdge.recaps.map(r=>r.summary),['Talk 4','Talk 3','Talk 2'])
  assert.equal(book.stats().storedRecaps,6)
  assert.equal(book.stats().knownNames,2)
  xEdge.recaps[0].summary='not authoritative'
  assert.equal(book.get(x.id,y.id).recaps[0].summary,'Talk 4')
})

test('evict detailed memories but retain recognition, names, counts and feelings; recall one-sided recaps',()=>{
  const book=new SocialMemory()
  book.remember(a,b,lines,{at:0,memory:'Chat at park',impressions:{A:'positive'}})
  for(let i=0;i<contactMemoryLimit;i++) {
    const c=actor('c'+i,'John Doe')
    book.remember(a,c,[{speaker:'A',text:'Hi.'},{speaker:'B',text:'I am John.'}],{at:i+1})
  }
  const view=book.inspect(a.id)
  assert.equal(view.totalContacts,contactMemoryLimit+1)
  assert.equal(view.contacts.length,contactMemoryLimit)
  assert.ok(!view.contacts.some(c=>c.id===b.id))
  assert.equal(book.get(a.id,b.id).conversations,1)
  assert.equal(book.get(a.id,b.id).affection,56)
  assert.equal(book.knows(a.id,b.id),true)
  assert.deepEqual(book.context(a,b).memories,[{at:0,summary:'Chat at park',rememberedBy:['B']}])
  assert.equal(book.stats().storedRecaps,contactMemoryLimit*2+1)
  book.remember(a,b,[{speaker:'A',text:'Hello Susan.'},{speaker:'B',text:'Hello Karen.'}],{at:40})
  assert.equal(book.inspect(a.id).contacts[0].id,b.id)
  assert.equal(book.get(a.id,b.id).conversations,2)
  assert.equal(book.inspect(a.id).totalContacts,contactMemoryLimit+1)
})

test('only spoken self-introductions teach names and first meetings cannot use unknown partner names',()=>{
  const book=new SocialMemory()
  const original=[{speaker:'A',text:"Hi, Susan! I'm Karen."},{speaker:'B',text:"Karen, nice to meet you."}]
  const safe=protectIntroductions(original,a,b,book)
  assert.equal(safe.corrected,true)
  assert.deepEqual(safe.lines,[{speaker:'A',text:"Hi! I'm Karen."},{speaker:'B',text:'nice to meet you.'}])
  book.remember(a,b,safe.lines,{at:1})
  assert.equal(book.knows(a.id,b.id),false)
  assert.equal(book.knows(b.id,a.id),true)
  const later=[{speaker:'A',text:'Hi Susan!'},{speaker:'B',text:'Hi Karen! My name is Susan.'}]
  const result=protectIntroductions(later,a,b,book)
  assert.equal(result.lines[0].text,'Hi there!')
  assert.equal(result.lines[1].text,later[1].text)
  book.remember(a,b,result.lines,{at:2})
  assert.equal(book.knows(a.id,b.id),true)
  assert.deepEqual(protectIntroductions(later,a,b,book),{lines:later,corrected:false})
})

test('player memories share the resident LRU, retain compact name/feelings after eviction, and do not count sentences as meetings',()=>{
  const book=new SocialMemory(),member={id:1,socialId:'player:cookie'},encounter={}
  assert.equal(playerIntroduction("I'm tired."),undefined)
  assert.equal(playerIntroduction("my name is arn."),'arn')
  assert.equal(playerIntroduction("I'm Arn."),'Arn')
  for(let i=0;i<10;i++)book.rememberPlayerTurn(a,member,i===0?'My name is Arn.':'Question '+i,'Reply '+i,
    {at:i,encounter,memory:'Meeting '+i,impression:i===9?'negative':'positive'})
  const edge=book.get(a.id,member.socialId)
  assert.equal(edge.conversations,1);assert.equal(edge.familiarity,10)
  assert.equal(edge.affection,44);assert.equal(edge.trust,46)
  assert.equal(edge.name,'Arn');assert.equal(edge.recaps.length,1)
  assert.equal(edge.recaps[0].summary,'Meeting 9')
  assert.equal(book.stats().knownPairs,1);assert.equal(book.stats().repeatChats,0);assert.equal(book.stats().storedRecaps,2)
  assert.equal(book.playerHistory(a,member).length,playerHistoryLimit)
  assert.equal(book.inspect(a.id).contacts[0].dialogue,undefined,'full transcript not exposed to inspector')
  for(let i=0;i<contactMemoryLimit;i++)book.remember(a,actor('c'+i,'Other Resident'),lines,{at:20+i})
  assert.equal(book.playerHistory(a,member).length,0,'transcript evicted with detailed recap')
  assert.equal(book.playerContext(a,{id:2,socialId:member.socialId}).visitorName,'Arn')
  assert.equal(book.playerContext(a,member).A.affection,44)
  assert.equal(book.playerContext(a,member).memories.length,0,'no recalling the other direction’s evicted details')
  book.rememberPlayerTurn(a,{id:2,socialId:member.socialId},'Hi','Hello Arn',{at:100,encounter:{},impression:'positive'})
  assert.equal(edge.conversations,2);assert.equal(edge.affection,50);assert.equal(edge.recaps.length,1)
  assert.equal(book.playerHistory(a,member).length,2)
})
