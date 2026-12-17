// Keep the simulation authoritative. Only the displayed pose is filtered.
export function cameraMotion() {
  const previous = {}, pose = {}
  const remember = ({x,y,z}) => Object.assign(previous,{x,y,z})
  return {
    remember,
    reset(player) {
      remember(player)
      pose.yaw = player.yaw
      pose.pitch = player.pitch
    },
    sample(player,alpha,seconds,{interpolate,smoothing}) {
      const fraction = interpolate ? alpha : 1
      for (const axis of ['x','y','z'])
        pose[axis] = previous[axis]+(player[axis]-previous[axis])*fraction
      const blend = smoothing ? 1-Math.exp(-seconds*1000/smoothing) : 1
      pose.yaw += (player.yaw-pose.yaw)*blend
      pose.pitch += (player.pitch-pose.pitch)*blend
      return pose
    }
  }
}
