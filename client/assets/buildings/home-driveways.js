import { part } from '../shapes.js'

// The parking pad provides a full car space; only a short connector
// between it and the sidewalk is needed. Keep the lot's .35 m generator
// footprint margin and .25 m editor margin clear of the sidewalk.
export const homeDrivewayGap=.5,homeDrivewaySlack=.25

// One ordinary car space beside the pedestrian entrance. Local +Z is
// the street-facing side. Keep the original shell dimensions separate.
export function withHomeDriveway(site,x,wallZ=site.doorZ??site.front) {
  const width=2.8,length=4.6,start=wallZ+.28
  return {...site,doorZ:site.doorZ??site.front,baseFront:site.front,
    front:Math.max(site.front,start+length),
    driveway:{x,width},homeParking:{x,z:start+length/2,width,length,yaw:0}}
}

export function addHomeDriveway(model,site) {
  const {x,z,width,length}=site.homeParking
  // Flat exterior pavement, not a wall or extra interior collision shape.
  model.parts.push({...part('box','asphalt',width,.06,length,x,0,z),flight:'landing'})
  return model
}
