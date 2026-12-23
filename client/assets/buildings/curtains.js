// Window state is derived from the immutable island seed until changed.
// Four 24-bit words fit exactly in one Float32 vec4 instance attribute.
import { smallHouseTypes } from './small-house-specs.js'
import { mediumHouseTypes } from './medium-house-specs.js'
import { apartmentUnitsFor,apartmentResidenceId,apartmentModel,slab } from './apartments.js'
import { lowRiseDesigns } from './low-rise-designs.js'
import { bungalow } from './bungalow.js'
import { prison,prisonLift } from './prison.js'
import { interactionObject } from './interaction-kit.js'

export const curtainWords=4, curtainBits=24, closedCurtainOpacity=.95
// Six four-bit palette indices fit exactly in each Float32 word.
// Group zero belongs to the building/common space; unit indices 1..10
// identify independent homes (including all rooms of each home).
export const curtainColorWords=2, curtainGroupsPerWord=6
export const curtainPalette=Object.freeze([
  0xe5dcce,0xd8c4a6,0xada395,0x9aada1,0x748b96,0x526b84,0x526f62,0xba937e,
  0xa76c62,0x8c6679,0xb2a4c3,0xc7b876,0x788b6a,0xc0cbd0,0x857567,0x69727d
])
const houseTypes=new Set(['house','house2','house3','house4','mediumHouse1','bungalow',...smallHouseTypes,...mediumHouseTypes])
export const hasCurtains=type=>curtainPanes(type).length>0
export const curtainSiteId=site=>(site.type??'bungalow')+'/'+site.id
let originalApartmentPanes
export function curtainPanes(type) {
  // Stained glass and commercial curtain-wall glazing have no curtain activators.
  return (type==='church'||type?.startsWith('officeBuilding')||lowRiseDesigns[type]?.plan.outdoor)?[]:type==='apartments1'?(originalApartmentPanes??=apartmentModel().panes):
    type==='bungalow'?bungalow.panes:type==='prison'?prison.panes:lowRiseDesigns[type]?.model.panes??[]
}
export const privateWindow=(type,pane)=>houseTypes.has(type)||!!(apartmentUnitsFor(type)&&pane.circuitUnit)
export const curtainColorGroup=(type,pane)=>apartmentUnitsFor(type)?pane.circuitUnit??0:0
function curtainHash(seed,siteId,index,salt) {
  let hash=2166136261
  for(const c of JSON.stringify([seed,siteId,index,salt])) hash=Math.imul(hash^c.codePointAt(0),16777619)
  hash=Math.imul(hash^(hash>>>16),0x85ebca6b)
  hash=Math.imul(hash^(hash>>>13),0xc2b2ae35)
  return (hash^(hash>>>16))>>>0
}
export function initialCurtainClosed(seed,siteId,index,isPrivate) {
  return isPrivate&&curtainHash(seed,siteId,index,'curtain')<2147483648
}
export function initialCurtainColors(seed,site) {
  const units=apartmentUnitsFor(site.type??'bungalow'),words=Array(curtainColorWords).fill(0)
  const groups=[0,...(units??[]).map(u=>u.index)]
  for(const group of groups) {
    if(group>=curtainColorWords*curtainGroupsPerWord) throw new RangeError('Curtain color group capacity exceeded')
    const index=curtainHash(seed,curtainSiteId(site),group,'curtain-color')%curtainPalette.length
    words[Math.floor(group/curtainGroupsPerWord)]|=index<<(4*(group%curtainGroupsPerWord))
  }
  return words
}
export function curtainColorIndex(words,group) {
  return (words[Math.floor(group/curtainGroupsPerWord)]>>>(4*(group%curtainGroupsPerWord)))&15
}
export function maskClosed(mask,index) {
  return !!(mask[Math.floor(index/curtainBits)] & (1<<(index%curtainBits)))
}
export function setMaskClosed(mask,index,closed) {
  const word=Math.floor(index/curtainBits),bit=1<<(index%curtainBits)
  mask[word]=closed?mask[word]|bit:mask[word]&~bit
  return mask
}
export function initialCurtainMask(seed,site,panes=curtainPanes(site.type??'bungalow')) {
  if(panes.length>curtainWords*curtainBits) throw new RangeError('Window mask capacity exceeded')
  const mask=Array(curtainWords).fill(0),type=site.type??'bungalow',id=curtainSiteId(site)
  panes.forEach((p,index)=>setMaskClosed(mask,index,initialCurtainClosed(seed,id,index,privateWindow(type,p))))
  return mask
}
export function curtainClosed(seed,object,masks) {
  const mask=masks.get(object.siteId)
  return mask?maskClosed(mask,object.windowIndex):
    initialCurtainClosed(seed,object.siteId,object.windowIndex,object.privateWindow)
}
export function curtainInteractions(site) {
  const type=site.type??'bungalow',lift=type==='apartments1'?slab:type==='prison'?prisonLift:0
  return curtainPanes(type).flatMap((pane,index)=>{
    // Roof/clerestory glazing without an authored window opening is not a curtain.
    if(!Number.isFinite(pane.windowHeight)) return []
    const [x,y,z]=pane.position,[w,h,d]=pane.scale,alongZ=w<d
    const [nx,nz]=pane.windowFacing??[alongZ?-Math.sign(x):0,alongZ?0:-Math.sign(z)]
    const floor=y-pane.windowHeight+lift
    const anchor=[x+nx*.16,y+lift,z+nz*.16],approaches=[]
    // A wide pane offers multiple standing positions around furniture.
    const span=(alongZ?d:w)/2
    for(const depth of [.72,1.02,.45,1.32,1.7,2.1,2.5,2.9]) for(const shift of [0,-.35,.35,-.65,.65,-1,1,-1.35,1.35,-1.8,1.8,-2.2,2.2])
      if(Math.abs(shift)<=span+1.2&&Math.hypot(depth,shift)<=3)
        approaches.push([x+nx*depth+nz*shift,floor,z+nz*depth+nx*shift])
    const object=interactionObject('curtain-'+index,'curtain',[{
      id:'curtain',actions:['open','close','inspect'],pose:'standing',
      anchor,facing:[nx,0,nz],approaches
    }])
    return [{...object,windowIndex:index,windowHalfHeight:h/2,privateWindow:privateWindow(type,pane),
      ...(pane.circuitUnit&&apartmentUnitsFor(type)?{residenceId:apartmentResidenceId(site,pane.circuitUnit)}:{})}]
  })
}
