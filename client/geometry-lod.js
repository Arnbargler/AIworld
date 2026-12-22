// Screen-space thresholds use the actual rendered perspective camera and
// physical pixel height. Hysteresis prevents flickering around a boundary.
export function focalPixels(camera,height) {
  return height*camera.zoom/(2*Math.tan(camera.fov*Math.PI/360))
}
export function distanceTier(distance,focal,previous,nearPixels,farPixels,minNear=0) {
  if(distance<=minNear)return 0
  const pixels=focal/Math.max(distance,.001)
  if(previous===0&&pixels>=nearPixels*.88)return 0
  if(previous===2&&pixels<=farPixels*1.12)return 2
  return pixels>=nearPixels*(previous===1||previous===2?1.12:1)?0:
    pixels>=farPixels*(previous===1?.88:1)?1:2
}
