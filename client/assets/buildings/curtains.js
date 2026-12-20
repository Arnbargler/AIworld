// Window state is derived from the immutable island seed until changed.
// Four 24-bit words fit exactly in one Float32 vec4 instance attribute.
import { smallHouseTypes } from './small-house-specs.js'
import { mediumHouseTypes } from './medium-house-specs.js'
import { apartmentUnitsFor,apartmentResidenceId,apartmentModel,slab } from './apartments.js'
import { lowRiseDesigns } from './low-rise-designs.js'
import { bungalow } from './bungalow.js'
import { interactionObject } from './interaction-kit.js'

export const curtainWords=4, curtainBits=24, closedCurtainOpacity=.7
const houseTypes=new Set(['house','house2','house3','house4','mediumHouse1','bungalow',...smallHouseTypes,...mediumHouseTypes])
export const hasCurtains=type=>houseTypes.has(type)||!!apartmentUnitsFor(type)
export const curtainSiteId=site=>(site.type??'bungalow')+'/'+site.id
let originalApartmentPanes
export function residentialPanes(type) {
  if(!hasCurtains(type)) return []
  return type==='apartments1'?(originalApartmentPanes??=apartmentModel().panes):
    type==='bungalow'?bungalow.panes:lowRiseDesigns[type].model.panes
}
export const privateWindow=(type,pane)=>!apartmentUnitsFor(type)||!!pane.circuitUnit
export function initialCurtainClosed(seed,siteId,index,isPrivate) {
  if(!isPrivate) return false
  let hash=2166136261
  for(const c of JSON.stringify([seed,siteId,index,'curtain'])) hash=Math.imul(hash^c.codePointAt(0),16777619)
  hash=Math.imul(hash^(hash>>>16),0x85ebca6b)
  hash=Math.imul(hash^(hash>>>13),0xc2b2ae35)
  return ((hash^(hash>>>16))>>>0)<2147483648
}
export function maskClosed(mask,index) {
  return !!(mask[Math.floor(index/curtainBits)] & (1<<(index%curtainBits)))
}
export function setMaskClosed(mask,index,closed) {
  const word=Math.floor(index/curtainBits),bit=1<<(index%curtainBits)
  mask[word]=closed?mask[word]|bit:mask[word]&~bit
  return mask
}
export function initialCurtainMask(seed,site,panes=residentialPanes(site.type??'bungalow')) {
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
  const type=site.type??'bungalow',lift=type==='apartments1'?slab:0
  return residentialPanes(type).map((pane,index)=>{
    const [x,y,z]=pane.position,[w,h,d]=pane.scale,alongZ=w<d
    const nx=alongZ?-Math.sign(x):0,nz=alongZ?0:-Math.sign(z)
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
    return {...object,windowIndex:index,windowHalfHeight:h/2,privateWindow:privateWindow(type,pane),
      ...(pane.circuitUnit&&apartmentUnitsFor(type)?{residenceId:apartmentResidenceId(site,pane.circuitUnit)}:{})}
  })
}
