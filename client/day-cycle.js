export const daySeconds = 50*60
export const nightSeconds = 10*60
export const cycleSeconds = daySeconds+nightSeconds

export function clockAngle(seconds) {
  return (seconds%cycleSeconds)*360/cycleSeconds
}

export function dayClock(seconds) {
  const day = Math.floor(seconds/cycleSeconds)+1
  const elapsed = seconds%cycleSeconds
  const night = elapsed>=daySeconds
  // The sun rises at 06:00 and sets at 20:00. Night advances faster.
  const minute = Math.floor(night ? 1200+(elapsed-daySeconds)*600/nightSeconds :
    360+elapsed*840/daySeconds)%1440
  return {day,minute,night}
}

export function clockText(seconds) {
  const {day,minute} = dayClock(seconds)
  const digits = number=>String(number).padStart(2,'0')
  return 'Day '+day+' · '+digits(Math.floor(minute/60))+':'+digits(minute%60)
}

function ease(x) {
  const a = Math.max(0,Math.min(1,x))
  return a*a*(3-2*a)
}

// Both bodies rise on the eastern horizon and set on the western horizon.
export function celestialDirection(progress,night) {
  const arc = Math.PI*progress
  const peak = (night ? 52 : 67)*Math.PI/180
  const east = Math.cos(arc)
  const north = Math.sin(arc)*Math.cos(peak)
  return [east*Math.cos(.35)+north*Math.sin(.35),Math.sin(arc)*Math.sin(peak),
    east*Math.sin(.35)-north*Math.cos(.35)]
}

// Twilight fits inside the two phases. The dawn and dusk endpoints
// share the same light level on either side of the clock boundary.
export function dayLight(seconds) {
  const elapsed = seconds%cycleSeconds
  const night = elapsed>=daySeconds
  const progress = night ? (elapsed-daySeconds)/nightSeconds : elapsed/daySeconds
  const edge = Math.min(progress,1-progress)*(night?nightSeconds:daySeconds)
  const daylight = night ? .25*(1-ease(edge/28)) : .25+.75*ease(edge/105)
  return {
    night,progress,daylight,
    celestialVisibility:ease(edge/(night ? 22 : 36)),
    twilight:ease(daylight/.25)*(1-ease((daylight-.25)/.75)),
    lamps:1-ease((daylight-.1)/.33)
  }
}
