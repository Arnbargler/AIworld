// Fixed, seeded personal timetables. Times are civil minutes after midnight.
// They are independent of avatar colour, route generation and preferences.
import { npcRandom,traitValue,npcTraits } from './npc-personality.js'
import { dayClock,daySeconds,cycleSeconds } from './client/day-cycle.js'

export function residentSchedule(seed,id,role,shift,record={traits:npcTraits(seed,id)},hours) {
  const pick=(key,min,max)=>min+Math.floor(npcRandom(seed,id,'schedule:'+key)*(max-min+1))
  // Keep all departures inside the authored range, including shared shift
  // coverage. Half of the draw stays independently randomized.
  const depart=(min,max)=>min+Math.round((max-min)*(.5*npcRandom(seed,id,'schedule:workDepart')+
    .5*(1-traitValue(record,'punctuality')/100)))
  // Bartenders keep their afternoon start and finish at 02:00 the next day.
  // Later sleep/wake windows preserve the normal overnight rest period.
  const window=hours??(role==='Bartender'?{wake:[600,660],depart:[810,870],end:[1560,1560],bed:[1620,1650]}:
    {depart:[465,540],end:[945,1050]})
  const wake=pick('wake',...(window.wake??[360,440]))
  const bed=pick('bed',...(window.bed??[1320,1410]))
  const work=role?{depart:depart(...window.depart),end:pick('workEnd',...window.end)}:null
  const lunchFor=work=>{
    if(!work) return null
    const midpoint=Math.floor((work.depart+work.end)/2)
    // Stagger across the middle of each individual shift, including midnight.
    const depart=midpoint+pick('lunchOffset',-45,45)
    const margin=Math.min(30,Math.floor((work.end-work.depart)/4))
    const start=Math.max(work.depart+margin,Math.min(depart,work.end-margin-1))
    return {depart:start,end:Math.max(start,Math.min(work.end-1,midpoint+180)),seconds:pick('lunchSeconds',60,90)}
  }
  // Explicit shifts use generic civil-minute ranges, including overnight.
  if(shift) {
    const work={depart:depart(...shift.depart),end:pick('workEnd',...shift.end)}
    return {shift:shift.id,wake:pick('wake',...shift.wake),bed:pick('bed',...shift.bed),work,lunch:lunchFor(work)}
  }
  return {wake,bed,work,lunch:lunchFor(work)}
}

// The game's day number rolls at dawn (06:00), not midnight. Extend
// 00:00–05:59 to minutes 1440–1799 of the preceding dawn-based day.
export function scheduleClock(seconds) {
  const {day,minute}=dayClock(seconds)
  const local=minute<360?minute+1440:minute
  const base=(day-1)*1440
  return {day,local,base,absolute:base+local}
}

export function scheduleWindow(schedule,activity) {
  if(activity==='workShift') return schedule.work
}


// Recurring civil window in absolute minutes. The departure can be before dawn
// and the end can extend into the following civil day, without resetting at dawn.
export function recurringWindow(window,absolute) {
  const cycle=Math.floor((absolute-window.depart)/1440)
  const start=cycle*1440+window.depart,end=cycle*1440+window.end
  return {day:cycle+1,start,end,active:absolute>=start&&absolute<end,next:start+1440}
}

// Convert absolute civil-minute boundaries to the actual running world clock.
// Dawn is the cycle origin and night civil minutes run faster.
export function secondsAtMinute(absolute) {
  const day=Math.floor((absolute-360)/1440),local=absolute-day*1440
  return day*cycleSeconds+(local<=1200?(local-360)*daySeconds/840:daySeconds+(local-1200))
}
export function lunchWindow(schedule,until) {
  if(!schedule?.lunch||!schedule.work||!Number.isFinite(until)) return
  const base=until-schedule.work.end
  return {...schedule.lunch,depart:base+schedule.lunch.depart,end:base+schedule.lunch.end}
}
