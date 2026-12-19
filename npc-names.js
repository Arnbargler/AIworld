export const firstNames = {
  female:[
    'Mary','Denise','Linda','Judy','Patricia','Rebecca','Susan','Joyce','Deborah','Teresa',
    'Barbara','Christine','Debra','Catherine','Karen','Shirley','Nancy','Judith','Jennifer','Pamela',
    'Lisa','Sandra','Kimberly','Wendy','Michelle','Amy','Nicole','Angela','Michele','Melissa',
    'Donna','Tammy','Tracy','Christina','Julie','Sharon','Danielle'
  ],
  male:[
    'James','Robert','John','William','Richard','Charles','David','Thomas','Donald','Ronald',
    'George','Joseph','Larry','Jerry','Kenneth','Edward','Paul','Michael','Gary','Frank',
    'Christopher','Jason','Matthew','Joshua','Daniel','Brian','Justin','Ryan','Eric','Nicholas',
    'Jeremy','Andrew','Timothy'
  ]
}

export const lastNames = [
  'Smith','Johnson','Williams','Jones','Brown','Davis','Miller','Wilson','Moore','Taylor',
  'Anderson','Thomas','Jackson','White','Harris','Martin','Thompson','Robinson','Clark','Lewis',
  'Lee','Walker','Hall','Allen','Young','King','Wright','Hill','Scott','Green',
  'Adams','Baker','Nelson','Carter','Mitchell','Roberts','Turner','Phillips','Campbell','Parker',
  'Evans','Edwards','Collins','Stewart','Morris','Rogers','Reed','Cook','Morgan','Bell','Gibson'
]

export function drawNpcNames(gender,count,random,excluded=[]) {
  const given = firstNames[gender]
  // Sample the combinations without replacement. A surname may be shared.
  const used=new Set(excluded)
  const pairs = Array.from({length:given.length*lastNames.length},(_,i)=>i).filter(i=>
    !used.has(given[Math.floor(i/lastNames.length)]+' '+lastNames[i%lastNames.length]))
  if(count>pairs.length) throw new RangeError('Not enough distinct NPC names')
  return Array.from({length:count},()=>{
    const [pair] = pairs.splice(Math.floor(random()*pairs.length),1)
    const firstName = given[Math.floor(pair/lastNames.length)]
    const lastName = lastNames[pair%lastNames.length]
    return {firstName,lastName,name:firstName+' '+lastName}
  })
}
