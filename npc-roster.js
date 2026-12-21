import { randomStream } from './random.js'
import { drawNpcNames } from './npc-names.js'
import { npcRandom } from './npc-personality.js'
import { groundSpawn } from './ground-spawn.js'

// Appearance catalogue, not a list of residents. The model describes mesh
// geometry; an individual can use the same model as any number of others.
export const avatarModels = {
  female:Array.from({length:11},(_,i)=>'female'+(i+1)),
  male:Array.from({length:11},(_,i)=>'male'+(i+1))
}

// Co-prime palette lengths give repeated uses of one model different colour
// combinations for many copies, while preserving coordinated garments.
const hairColors=[
  0x282123,0x46302b,0x64432f,0x805037,0x9c6741,0xb88c5b,
  0xceb582,0x754037,0x9b5140,0x817b75,0xc3bdb5
]
const outfits=[
  [0x385d85,0x9eb6c6,0x424c58,0x353b43],
  [0x85564e,0xc7a89b,0x4a4d58,0x473b37],
  [0x4a7563,0xa7c1aa,0x454a40,0x584a3c],
  [0x68558b,0xb3a4c3,0x484653,0x3e3749],
  [0xb48b45,0xe7d1a1,0x4d5665,0x403e3e],
  [0x436e77,0xa5c7c6,0x5c6252,0x3a4948],
  [0xa05a76,0xe5b9c5,0x4a4d68,0x51404d],
  [0x77664e,0xc9b7a1,0x353f50,0x544638],
  [0x536b42,0xa6af82,0x525760,0x363c32],
  [0x934d3f,0xd9ad85,0x4d5057,0x4e413a],
  [0x697482,0xbec6ca,0x55503c,0x343d43],
  [0xb29d88,0x866a5e,0x475963,0x4a3935],
  [0x4d526f,0xa3a8bf,0x70624f,0x37373d]
]
function variant(seed,model,copy) {
  if(!copy) return {} // First copy retains the authored example's colours.
  const pick=(list,key)=>list[(Math.floor(npcRandom(seed,model,key)*list.length)+copy-1)%list.length]
  const [top,trim,pants,shoes]=pick(outfits,'outfit')
  return {hair:pick(hairColors,'hair'),top,trim,pants,shoes}
}

export function residentRoster(seed,count) {
  // Keep the original first ten names per gender from the legacy name stream,
  // regardless of how many residents are requested. Extra names use independent
  // streams, exclude those names, and stay stable as population grows.
  const random=randomStream(seed+'-npc-names')
  const genders=['female','male']
  const names=Object.fromEntries(genders.map(gender=>[gender,drawNpcNames(gender,10,random)]))
  const counts={female:Math.ceil(count/2),male:Math.floor(count/2)}
  for(const gender of genders) {
    if(counts[gender]>10) names[gender].push(...drawNpcNames(gender,counts[gender]-10,
      randomStream(seed+'-npc-names-extra-'+gender),names[gender].map(n=>n.name)))
  }
  // Shuffle each gender's complete template cycle independently of names,
  // jobs and terrain. Every template appears once per cycle, including the
  // detailed pair; partially filled cycles are still a stable seeded draw.
  const orders=Object.fromEntries(genders.map(gender=>{
    const models=avatarModels[gender]
    return [gender,Array.from({length:Math.ceil(counts[gender]/models.length)},(_,cycle)=>
      [...models].sort((a,b)=>npcRandom(seed,gender,'avatar:'+cycle+':'+a)-npcRandom(seed,gender,'avatar:'+cycle+':'+b)))]
  }))
  const residents=[]
  for(let batch=0;batch*20<count;batch++) for(const gender of genders) {
    const models=avatarModels[gender]
    for(let i=batch*10;i<Math.min(batch*10+10,counts[gender]);i++) {
      const cycle=Math.floor(i/models.length),model=orders[gender][cycle][i%models.length]
      // IDs belong to the person, never the model or the preview position.
      const id='npc:resident:'+String(i*2+(gender==='female'?1:2)).padStart(4,'0')
      residents.push({...names[gender][i],id,model,species:'human',gender,appearance:variant(seed,model,cycle)})
    }
  }
  return [...residents,
    {id:'npc:dog1',name:'Dog1',model:'dog1',species:'dog',gender:null},
    {id:'npc:cat1',name:'Cat1',model:'cat1',species:'cat',gender:null}]
}

// Animals use safe natural ground on the finished island, not a fixed lineup.
export function animalSpawns(residents,world) {
  const animals=residents.filter(npc=>npc.species!=='human'),spawns=[]
  for(const {id,name,model,species,gender} of animals) {
    const pose=groundSpawn(world,{origin:{x:world.spawn.x+8,z:world.spawn.z+8},
      clearance:.6,occupied:[world.spawn,...spawns],separation:2})
    spawns.push({npcId:id,name,model,species,gender,...pose,yaw:0})
  }
  return spawns
}
