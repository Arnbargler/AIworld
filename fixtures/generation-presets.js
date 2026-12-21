// Freeze the historical two-city/large-city regression inputs so changing
// the player-facing Defaults button does not change road or spawn tests.
export const previousCityPreset = Object.freeze({
  population:1000, cars:58,
  cities:2, citySize:5,
  density:65, layoutRandomness:50, cityShape:65, culDeSacs:3,
  hills:15, mountains:35, roughness:10, spacing:2,
  island:435, coast:100, lakes:0, lakeSize:1,
  forest:60, pine:100, oak:100, birch:100, 'dead-tree':100, rocks:35, plants:100,
  smallHouses:219, smallHousesRural:20,
  mediumHouses:3, mediumHousesRural:8,
  smallApartments:50, smallApartmentsRural:0,
  restaurants:8, restaurantsRural:0, restaurantsPerVillage:true,
  schools:3, schoolsRural:0, schoolsPerVillage:true,
  hospitals:2, hospitalsRural:0, hospitalsPerVillage:true,
  policeStations:1, policeStationsRural:0, policeStationsPerVillage:true,
  furnitureStores:1, furnitureStoresRural:0, furnitureStoresPerVillage:true,
  churches:0, churchesRural:0,
  prisons:0, prisonsRural:1
})
