import * as T from 'three'
import { worldTag } from './world-tags.js'
import { furnitureStorePlan,showroomDisplays } from './assets/buildings/furniture-store.js'
import { inside,localPoint,siteAt } from './buildings.js'

// Reuse one set of 24 textures and sprites across every shop, not a
// separate batch per site. Local offsets follow each store's rotation.
export function showroomTags(world,makeTag=worldTag) {
  const root=new T.Group()
  root.name='Furniture showroom labels'
  root.visible=false
  const tags=world.furnitureStores?.length ? showroomDisplays.map(item=>{
    const tag=makeTag({name:item.name,lines:[item.name,item.category],width:1.8})
    tag.position.set(item.x,item.labelY,item.z)
    tag.userData.catalogueId=item.id
    root.add(tag)
    return {item,tag}
  }) : []
  let active
  return {root,update(player,overhead=false) {
    const site=!overhead && tags.length ? siteAt(world,player.x,player.z) : null
    if (site?.type!=='furnitureStore' || player.y-site.y>furnitureStorePlan.height ||
        player.y-site.y<-.25) {
      root.visible=false
      return
    }
    const local=localPoint(site,player.x,player.z)
    root.visible=inside(local.x,local.z,furnitureStorePlan)
    if (!root.visible) return
    if (site!==active) {
      root.position.set(site.x,site.y,site.z)
      root.rotation.y=site.yaw??site.turn*Math.PI/2
      active=site
    }
    // Avoid a wall of distant text. All exhibits get a tag as you browse.
    for (const {item,tag} of tags)
      tag.visible=Math.hypot(item.x-local.x,item.z-local.z)<16
  }}
}
