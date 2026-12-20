// Fixed, seeded personal timetables. Times are civil minutes after midnight.
// They are independent of avatar colour, route generation and preferences.
import { npcRandom } from './npc-personality.js'
import { dayClock } from './client/day-cycle.js'

export function residentSchedule(seed,id,role,shift) {
  const pick=(key,min,max)=>min+Math.floor(npcRandom(seed,id,'schedule:'+key)*(max-min+1))
  const wake=pick('wake',360,440)
  const bed=pick('bed',1320,1410)
  const walk=pick('walk',630,840)
  const pub=pick('pub',1120,1200)
  const work=role?role==='Bartender'?
    {depart:pick('workDepart',810,870),end:pick('workEnd',1245,1290)}:
    {depart:pick('workDepart',465,540),end:pick('workEnd',945,1050)}:null
  // Explicit shifts use generic civil-minute ranges, including overnight.
  if(shift) return {shift:shift.id,wake:pick('wake',...shift.wake),
    bed:pick('bed',...shift.bed),
    work:{depart:pick('workDepart',...shift.depart),end:pick('workEnd',...shift.end)},
    walk:{depart:walk,end:walk+pick('walkDuration',45,90)},pub:{depart:pub,end:pick('pubEnd',1290,1320)}}
  return {wake,bed,work,walk:{depart:walk,end:walk+pick('walkDuration',45,90)},
    pub:{depart:pub,end:pick('pubEnd',1290,1320)}}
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
  if(activity==='visitPub') return schedule.pub
  if(activity==='goForWalk') return schedule.walk
}


// Recurring civil window in absolute minutes. The departure can be before dawn
// and the end can extend into the following civil day, without resetting at dawn.
export function recurringWindow(window,absolute) {
  const cycle=Math.floor((absolute-window.depart)/1440)
  const start=cycle*1440+window.depart,end=cycle*1440+window.end
  return {day:cycle+1,start,end,active:absolute>=start&&absolute<end,next:start+1440}
}
