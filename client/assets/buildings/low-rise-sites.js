// Shared dimensions for lot placement, frontage paths and building lookup.
export const houseSites = Object.freeze({
  house:{key:'houses',label:'house1',halfWidth:5,front:4,back:4.5,oldRadius:6,entryX:0,footprint:[4,5.1,4]},
  house2:{key:'houses2',label:'house2',halfWidth:4.5,front:3.5,back:3.9,oldRadius:6,entryX:-1.85,footprint:[3.95,4.5,3.75]}
})

export const lowRiseSites = Object.freeze({
  ...houseSites,
  burgerWorld:{
    key:'burgerWorlds',label:'burger-world',halfWidth:10.4,front:9,back:6.3,
    doorZ:6,oldRadius:12,entryX:0,footprint:[10.2,9,6.3]
  },
  mediumHouse1:{
    key:'mediumHouses1',label:'medium-house-1',halfWidth:4.8,front:5.05,back:4.4,
    doorZ:3.9,oldRadius:6.8,entryX:0,footprint:[4.65,5.05,4.35]
  },
  school:{
    key:'schools',label:'school',halfWidth:9.5,front:7.8,back:6.8,
    doorZ:6.5,oldRadius:12,entryX:0,footprint:[9.25,7.8,6.75]
  }
})
