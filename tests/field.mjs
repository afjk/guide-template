// Fixture coordinates are already in metres so field logic can be tested independently.
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source = readFileSync(new URL('../src/field.js', import.meta.url), 'utf8')
const route = {
  path: [[20,20],[20,100],[100,100],[180,100]],
  stops: [{point:'a',vertex:0},{point:'b',vertex:2},{point:'c',vertex:3,radius:null}]
}
const alternative = {path:[[230,20],[300,20]],
  stops:[{point:'a',vertex:0},{point:'c',vertex:1}]}
function fixture(search='', routes=[route]) {
  const h = {now:1000, watches:0, cleared:[], centers:0, announcements:[], states:[], busy:false}
  const controls = {}
  function node() {
    return {
      setAttribute(){}, append(){}, prepend(){}, replaceChildren(){},
      set id(id){controls[id]=this}
    }
  }
  const listeners = {}, intervals = new Set()
  const panel = node()
  panel.hidden = true
  const host = {
    location:{search}, guideLang:'en', URLSearchParams,
    SITE:{grid:{width:360,height:200}, routes,
      points:[[20,70],[100,100],[180,100],[200,100]].map((at,i)=>{
        const id = 'abcd'[i]
        return {id,name:id,en:{name:id},at}
      })},
    geo:{toLocal:v=>v, toGeo:v=>v},
    Date:{now:()=>h.now},
    setInterval(fn){intervals.add(fn);return fn}, clearInterval(fn){intervals.delete(fn)},
    setTimeout(){}, clearTimeout(){},
    screen:{orientation:{angle:90}},
    DeviceOrientationEvent:{requestPermission:async()=>'granted'},
    addEventListener(name,cb){listeners[name]=cb},
    removeEventListener(name){delete listeners[name]},
    document:{createElement:node, getElementById:()=>panel,
      addEventListener(name,cb){listeners[name]=cb}},
    navigator:{geolocation:{
      watchPosition(onFix,onError) {
        h.gps=(longitude,latitude,accuracy=5,timestamp=h.now)=>onFix({coords:{longitude,latitude,accuracy},timestamp})
        h.fail=onError
        return ++h.watches
      },
      clearWatch(id){h.cleared.push(id)}
    }}
  }
  host.window=host
  runInNewContext(source,host)
  h.field=host.makeField({
    map:{
      centerLocation(){h.centers++},
      setHeading(d){h.angle=d},
      setLocation(fix){h.position=fix}
    },
    state:status=>h.status=status,
    arrive:i=>h.announcements.push(i),
    busy:()=>h.busy
  })
  function wait(ms) {
    while (ms>0) {
      h.now+=Math.min(250,ms)
      for (const fn of intervals) fn()
      ms-=250
    }
  }
  return {h,field:h.field,wait,host,listeners,controls,panel}
}

test('only a route-side viewing position can trigger autoplay',()=>{
  const {field,h,wait,panel}=fixture()
  field.setRoute(route)
  assert.equal(panel.hidden,true)
  assert.equal(h.watches,0)
  assert.equal(field.here(),null)
  field.start()
  h.gps(20,70) // The pin can be queried but is not the viewing position.
  wait(6000)
  assert.deepEqual(h.announcements,[])
  h.gps(20,20)
  assert.equal(h.centers,1)
  wait(4750)
  assert.deepEqual(h.announcements,[])
  wait(250)
  assert.deepEqual(h.announcements,[0])
  field.center()
  assert.equal(h.centers,2)
  h.gps(180,100) // manual-only
  wait(6000)
  assert.deepEqual(h.announcements,[0])
  assert.equal(field.here().index,2)
  h.gps(20,20)
  wait(6000)
  assert.deepEqual(h.announcements,[0])
})

test('uncertain, missing and stale fixes never report a definitive place',()=>{
  const {field,h,wait}=fixture()
  field.start()
  for (const args of [[20,20,50],[20,20,NaN],[-1,20],[361,20],[20,20,5,999999]]) {
    h.gps(...args)
    wait(6000)
    assert.equal(field.here().index,undefined)
    assert.equal(h.position,null)
  }
  field.stop()
  field.start()
  h.gps(190,100)
  assert.deepEqual(Array.from(field.here().choices),[2,3])
  wait(12250)
  assert.equal(field.here().index,undefined)
  assert.equal(h.position,null)
  assert.deepEqual(h.announcements,[])
})

test('speech holds autoplay and leaving discards a pending visit',()=>{
  const {field,h,wait}=fixture()
  field.start()
  h.busy=true
  h.gps(20,20)
  wait(6000)
  h.gps(100,100)
  wait(6000)
  assert.deepEqual(h.announcements,[])
  h.busy=false
  wait(250)
  assert.deepEqual(h.announcements,[1])
  h.gps(20,20)
  assert.equal(field.here().index,0)
  wait(6000)
  assert.deepEqual(h.announcements,[1])
})

test('route changes only use the new viewing positions and retain visit history',()=>{
  const {field,h,wait}=fixture('',[route,alternative])
  field.start()
  field.setRoute(route)
  h.gps(230,20)
  wait(6000)
  assert.deepEqual(h.announcements,[])
  field.setRoute(alternative)
  wait(5000)
  assert.deepEqual(h.announcements,[0])
  field.setRoute(route)
  h.gps(20,20)
  wait(6000)
  assert.deepEqual(h.announcements,[0])
})

test('pausing releases GPS and orientation and ignores late callbacks',async()=>{
  const {field,h,wait,host,listeners}=fixture()
  field.start()
  h.gps(100,100)
  await field.heading()
  listeners.deviceorientation({webkitCompassHeading:300,webkitCompassAccuracy:1})
  assert.equal(h.angle,30)
  listeners.deviceorientation({alpha:120,absolute:true})
  assert.equal(h.angle,330)
  const oldGps=h.gps
  host.document.hidden=true
  listeners.visibilitychange()
  assert.equal(field.paused,true)
  assert.equal(h.angle,null)
  assert.deepEqual(h.cleared,[1])
  host.document.hidden=false
  field.resume()
  oldGps(20,20)
  wait(6000)
  assert.equal(h.position,null)
  assert.deepEqual(h.announcements,[])
  h.fail({code:1})
  assert.equal(field.paused,true)
  assert.deepEqual(h.cleared,[1,2])
  field.stop()
  assert.equal(field.here(),null)
})

test('demo uses no real GPS, follows both legs of a bend and supports bad accuracy',()=>{
  const {field,h,wait,panel,controls:c}=fixture('?gps=sim')
  assert.equal(panel.hidden,false)
  c['sim-auto'].checked=true
  c['sim-start'].onclick()
  assert.equal(h.position.x,20)
  wait(7500)
  assert.deepEqual(h.announcements,[0])
  assert.equal(h.position.x,20)
  assert.ok(h.position.north>20 && h.position.north<100)
  wait(3000)
  assert.equal(h.position.north,100)
  assert.ok(h.position.x>20 && h.position.x<100)
  wait(2000)
  c['sim-accuracy'].value='50'
  c['sim-accuracy'].onchange()
  wait(5500)
  assert.equal(field.here().index,undefined)
  assert.deepEqual(h.announcements,[0])
  c['sim-accuracy'].value='5'
  c['sim-accuracy'].onchange()
  c['sim-next'].onclick()
  assert.equal(field.here().index,2)
  assert.equal(h.watches,0)
})

test('a pending visit gets the first quiet tick before the demo continues',()=>{
  const {h,wait,controls:c}=fixture('?gps=sim')
  h.busy=true
  c['sim-auto'].checked=true
  c['sim-start'].onclick()
  wait(10000)
  assert.deepEqual(h.announcements,[])
  h.busy=false
  wait(250)
  assert.deepEqual(h.announcements,[0])
  assert.equal(h.position.north,20)
  wait(1000)
  assert.ok(h.position.north>20)
})

test('the simulator includes approach and return paths with no numbered stops',()=>{
  const loop={...route,path:[[5,5],...route.path,[5,5]],
    stops:route.stops.map(s=>({...s,vertex:s.vertex+1}))}
  const {controls:c,h}=fixture('?gps=sim',[loop])
  c['sim-start'].onclick()
  assert.equal(h.position.x,5)
  c['sim-next'].onclick()
  assert.equal(h.position.x,20)
  for(let n=0;n<3;n++)c['sim-next'].onclick()
  assert.equal(h.position.x,5)
})
