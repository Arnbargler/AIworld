// One independently seeded decision per completed use or inspection, never
// one per movement tick. Old records and players retain ordinary behavior.
import { npcRandom,traitValue } from './npc-personality.js'

export function tidyDoors(actor) {
  return actor.record?.species==='human'&&traitValue(actor.record,'laziness')<50
}
export function shouldCloseUsedDoor(actor,openedByActor) {
  if(actor.record?.species!=='human')return openedByActor
  const laziness=traitValue(actor.record,'laziness')
  if(openedByActor?laziness<=90:laziness>=50)return openedByActor
  const count=actor.doorHabitCount??0
  actor.doorHabitCount=count+1
  const roll=npcRandom(actor.seed,actor.id,'door-habit:'+count)
  return openedByActor?roll>=.1:roll<.5
}
export function completeDoorPass(island,actor,target,openedByActor) {
  if(!target||!island.openDoors.has(target.id)||target.door.elevator)return
  // Locked business entrances and prison security retain their existing
  // closure behavior. Collision checks still decide if any close succeeds.
  const secure=target.site.type==='prison'||island.lockedEntrances?.has(target.id)
  if(secure?openedByActor:shouldCloseUsedDoor(actor,openedByActor))island.setDoor(target,false,actor)
}
export function finishFridgeUse(island,actor,memory,completed=true) {
  const fridge=memory.fridge
  if(!fridge)return
  const openedByActor=!memory.fridgeWasOpen
  if(island.openFridges.has(fridge.target)&&
    (completed?shouldCloseUsedDoor(actor,openedByActor):openedByActor))island.setFridge(fridge.target,false)
  island.releaseOverrideSlot(actor,fridge)
  memory.fridge=null
}
