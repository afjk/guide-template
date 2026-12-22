// Exercise real map.js with an inert DOM and a recording 2-D canvas. These
// tests need neither a GPU nor a download of a particular site's elevation.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../src/map.js',import.meta.url),'utf8')
async function fixture({values=[1,2,3,5],date='2024-02-29T15:00:00Z',flat=false}={}){
  const nodes=[],frames=[],selected=[]
  function node(){
    const pixels=(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)})
    const gradient=()=>({addColorStop(){}})
    const ctx={
      createRadialGradient:gradient,createLinearGradient:gradient,
      save(){},restore(){},translate(){},scale(){},beginPath(){},arc(){},
      moveTo(){},lineTo(){},closePath(){},fill(){},clip(){},fillRect(){},
      getImageData:(x,y,w,h)=>pixels(w,h),putImageData(){},createImageData:pixels,
      setTransform(){},clearRect(){this.strokes=[]},stroke(){this.strokes.push(this.strokeStyle)}
    }
    const el={
      classList:{add(){}},dataset:{},style:{setProperty(){}},firstElementChild:{style:{}},
      clientWidth:320,clientHeight:270,append(){},setAttribute(k,v){this[k]=String(v)},
      getBoundingClientRect:()=>({top:-100,left:-100,right:-80,bottom:-80}),
      getContext:type=>type==='2d'?ctx:null
    }
    nodes.push(el)
    return el
  }
  const site={
    grid:{width:10,height:10,cols:2,rows:2},
    terrain:{type:flat?'flat':'grid'},
    points:[[0,0],[10,10],[7.5,5]].map((at,i)=>({at,name:'Point '+i}))
  }
  const host={
    SITE:site,guideLang:'en',geo:{toLocal:p=>p},document:{createElement:node},
    fetch:async()=>({ok:true,arrayBuffer:async()=>new Float32Array(values).buffer}),
    Date:class extends Date{constructor(){super(date)}},
    requestAnimationFrame:cb=>frames.push(cb),cancelAnimationFrame(){},clearTimeout(){},
    ResizeObserver:class {observe(){}},devicePixelRatio:1,
    performance:{now:()=>0},matchMedia:()=>({matches:true})
  }
  host.window=host
  runInNewContext(source,host)
  const map=host.makeMap(node(),i=>selected.push(i))
  const ok=await map.ready
  const draw=()=>frames.splice(0).forEach(frame=>frame())
  const find=cls=>nodes.find(n=>n.className==='gm-'+cls)
  const season=()=>nodes.find(n=>n.dataset.season&&n['aria-pressed']==='true').dataset.season
  return {map,ok,draw,find,season,selected}
}

test('season follows calendar months in Japan, including UTC day boundaries',async()=>{
  for(const [date,expected] of [
    ['2024-02-29T15:00:00Z','spring'],['2024-05-31T15:00:00Z','summer'],
    ['2024-08-31T15:00:00Z','autumn'],['2024-11-30T15:00:00Z','winter']
  ]){
    const {season,map}=await fixture({date})
    assert.equal(season(),expected)
    map.season('summer')
    assert.equal(season(),'summer')
  }
})

test('south-first elevation, keyboard activation, route removal and GPS on Canvas',async()=>{
  const {ok,map,draw,find,selected}=await fixture()
  assert.equal(ok,true)
  assert.deepEqual([0,1,2].map(i=>map.elevation(i)),[1,5,3])
  draw()
  find('pin').onclick({detail:0})
  assert.deepEqual(selected,[0])
  const overlay=find('route').getContext('2d')
  assert.equal(overlay.strokes.length,0)
  map.route({path:[[0,0],[10,10]]})
  draw()
  assert.ok(overlay.strokes.length)
  map.route(null)
  draw()
  assert.equal(overlay.strokes.length,0)
  map.setLocation({x:5,north:5,accuracy:4})
  map.centerLocation()
  map.setHeading(45)
  draw()
  assert.equal(find('heading').hidden,false)
  assert.equal(find('location').style.transform,'translate(160px,135px)')
  map.setLocation(null)
  map.setHeading(null)
  assert.equal(find('location').hidden,true)
  assert.equal(find('heading').hidden,true)
})

test('missing data and explicitly flat terrain are visibly distinct',async()=>{
  const failed=await fixture({values:[5]})
  const flat=await fixture({values:[0,0,0,0],flat:true})
  assert.equal(failed.ok,false)
  assert.equal(flat.ok,true)
  for(const state of [failed,flat]){
    state.draw()
    assert.equal(state.map.elevation(0),null)
    assert.equal(state.find('status').hidden,false)
  }
  assert.notEqual(failed.find('status').textContent,flat.find('status').textContent)
})
