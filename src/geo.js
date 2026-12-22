// Local, north-up tangent grid. Coordinates are always [longitude, latitude].
// Use the same transform for the terrain, routes, artwork and live positions.
function localGrid([west,south,east,north]) {
  const radians=Math.PI/180, phi=(south+north)*radians/2
  const w=Math.sqrt(1-0.00669437999014*Math.sin(phi)**2)
  const dx=6378137*radians*Math.cos(phi)/w, dy=6335439.32729*radians/w**3
  return {
    width:(east-west)*dx, height:(north-south)*dy,
    toLocal:([lon,lat])=>[(lon-west)*dx,(lat-south)*dy],
    toGeo:([x,y])=>[west+x/dx,south+y/dy]
  }
}
if(typeof window!=='undefined') window.geo=localGrid(window.SITE.bounds)
else globalThis.localGrid=localGrid
