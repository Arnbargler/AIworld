// References to the path currently executed by the movement actions. Reuse
// a small mutable record: no route array copies or extra A* work per tick.
export function clearRouteTrace(actor) {
  if(actor.routeTrace) {
    actor.routeTrace.route=null
    actor.routeTrace.target=null
  }
}
export function traceRoute(actor,route,index,direction=1,limit=direction===1?route.length-1:0) {
  const trace=actor.routeTrace??={}
  trace.route=route
  trace.index=index
  trace.direction=direction
  trace.limit=limit
  trace.target=null
}
export function tracePoint(actor,target) {
  const trace=actor.routeTrace??={}
  if(!trace.route)trace.target=target
}
