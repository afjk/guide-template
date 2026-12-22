// Exercise real map.js with an inert DOM and a recording 2-D canvas. These
// tests need neither a GPU nor a download of a particular site's elevation.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../src/map.js',import.meta.url),'utf8')
async function fixture({lang='en',values=[1,2,3,5],date='2024-02-29T15:00:00Z',flat=false,aerial,search='',fail=false}={}){
  const nodes=[],frames=[],selected=[],events=[],tiles=[]
  function node(){
    const pixels=(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)})
    const gradient=()=>({addColorStop(){}})
    const ctx={
      createRadialGradient:gradient,createLinearGradient:gradient,
      drawImage(image,...rect){tiles.push([image.src,...rect])},
      strokes:[],segments:[],save(){},restore(){},translate(){},scale(){},beginPath(){},arc(){},
      moveTo(x,y){this.start=[x,y]},lineTo(x,y){this.segments.push([...this.start,x,y])},closePath(){},fill(){},clip(){},fillRect(){},
      getImageData:(x,y,w,h)=>pixels(w,h),putImageData(){},createImageData:pixels,
      setTransform(){},clearRect(){this.strokes=[]},stroke(){this.strokes.push(this.strokeStyle)}
    }
    const el={
      classList:{add(){}},dataset:{},style:{setProperty(){}},firstElementChild:{style:{}},
      dispatchEvent(e){events.push(e)},clientWidth:320,clientHeight:270,append(){},setAttribute(k,v){this[k]=String(v)},
      getBoundingClientRect:()=>({top:-100,left:-100,right:-80,bottom:-80}),
      getContext:type=>type==='2d'?ctx:null
    }
    nodes.push(el)
    return el
  }
  const site={
    aerial,grid:{width:10,height:10,cols:2,rows:2},
    terrain:{type:flat?'flat':'grid'},
    points:[[0,0],[10,10],[7.5,5]].map((at,i)=>({id:'p'+i,at,name:'Point '+i}))
  }
  const host={
    CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail}},
    Image:class{
      set src(path){this.path=path;queueMicrotask(()=>fail?this.onerror():this.onload())}
      get src(){return this.path}
    },
    location:{search},URLSearchParams,setTimeout:()=>{},SITE:site,guideLang:lang,geo:{toLocal:p=>p},document:{createElement:node},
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
  return {map,ok,draw,find,season,selected,nodes,events,tiles}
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
    assert.equal(state.nodes.find(n=>n.id==='lines').hidden,true)
    assert.equal(state.find('control gm-layers').hidden,true)
  }
  assert.notEqual(failed.find('status').textContent,flat.find('status').textContent)
})

const aerial={type:'gsi',tiles:[
  {src:'aerial/18-1-1.jpg',bounds:[0,5,5,10]},
  {src:'aerial/18-1-2.jpg',bounds:[0,0,5,5]},
  {src:'aerial/18-2-1.jpg',bounds:[5,5,10,10]},
  {src:'aerial/18-2-2.jpg',bounds:[5,0,10,5]}
]}

test('photo switch loads local tiles once, retains GPS, walking route and point selection',async()=>{
  const {map,draw,nodes,tiles,events,find}=await fixture({aerial})
  const pins=nodes.filter(n=>n.className==='gm-pin')
  const photo=nodes.find(n=>n.dataset.layer==='aerial')
  const illustration=nodes.find(n=>n.dataset.layer==='illustration'&&n.type==='button')
  map.route({path:[[0,0],[10,10]],stops:[{point:'p0'},{point:'p2'}]})
  map.setLocation({x:5,north:5,accuracy:4})
  map.setHeading(11)
  draw()
  assert.equal(pins[1].hidden,true)
  const location=find('location').style.transform
  assert.equal(tiles.length,0)
  assert.equal(await photo.onclick(),true)
  draw()
  assert.equal(tiles.length,4)
  // Rows touching the north edge occupy the largest south-first texture Y.
  assert.deepEqual(tiles[0],['aerial/18-1-1.jpg',0,-512,256,256])
  assert.deepEqual(tiles[3],['aerial/18-2-2.jpg',256,-256,256,256])
  assert.ok(nodes.find(n=>n.className==='gm-control gm-seasons').hidden)
  assert.equal(photo['aria-pressed'],'true')
  assert.equal(find('location').style.transform,location)
  assert.equal(find('heading').hidden,false)
  assert.ok(find('route').getContext('2d').strokes.includes('#c34230'))
  assert.equal(events[0].type,'guide-layer')
  assert.equal(events[0].detail.layer,'aerial')
  map.focus(1)
  draw()
  assert.equal(pins[1].hidden,false)
  assert.equal(pins[1]['aria-pressed'],'true')
  await illustration.onclick()
  draw()
  assert.equal(events[1].detail.layer,'illustration')
  assert.equal(pins[1]['aria-pressed'],'true')
  await photo.onclick()
  draw()
  assert.equal(tiles.length,4)
  const toggle=nodes.find(n=>n.title==='Point markers')
  toggle.onclick()
  draw()
  assert.ok(pins.every(n=>n.hidden))
  toggle.onclick()
  draw()
  assert.ok(!pins[1].hidden)
})

test('direct aerial URLs, cancelled loads and failed tiles never expose a partial photo',async()=>{
  const direct=await fixture({aerial,search:'?layer=aerial'})
  assert.equal(direct.events[0].detail.layer,'aerial')
  const broken=await fixture({aerial,fail:true})
  assert.equal(await broken.map.setLayer('aerial'),false)
  assert.equal(broken.events.length,0)
  assert.equal(broken.find('photo-note').hidden,false)
  const race=await fixture({aerial})
  const load=race.map.setLayer('aerial')
  await race.map.setLayer('illustration')
  assert.equal(await load,false)
  assert.equal(race.events.length,0)
  const without=await fixture()
  assert.equal(await without.map.setLayer('aerial'),false)
})

test('a local orthophoto uses the original non-square pixel dimensions',async()=>{
  const aerial={type:'local',tiles:[{src:'aerial/ortho.jpg',width:1024,height:768,bounds:[0,0,10,7.5]}]}
  const {map,tiles}=await fixture({aerial})
  assert.equal(await map.setLayer('aerial'),true)
  assert.deepEqual(tiles[0],['aerial/ortho.jpg',0,-768,1024,768])
})

test('visible bilingual contours follow the same relief on either map without another tile fetch',async()=>{
  const {map,nodes,tiles}=await fixture({lang:'ja',aerial,values:[0,2,0,2]})
  const lines=nodes.find(n=>n.id==='lines')
  assert.equal(lines.innerHTML,'等高線')
  assert.equal(lines['aria-label'],'等高線')
  assert.match(lines.title,/1 m/)
  assert.equal(lines['aria-pressed'],'false')
  lines.onclick()
  assert.equal(lines['aria-pressed'],'true')
  await map.setLayer('aerial')
  assert.equal(lines.hidden,false)
  assert.equal(lines['aria-pressed'],'true')
  const ctx=nodes.at(-1).getContext('2d')
  assert.equal(ctx.strokes.length,2)
  assert.ok(ctx.segments.some(([x,y,u,v])=>x===256&&u===256&&y!==v))
  assert.ok(ctx.segments.flat().every(Number.isFinite))
  lines.onclick()
  await map.setLayer('illustration')
  assert.equal(lines['aria-pressed'],'false')
  assert.equal(tiles.filter(([src])=>src).length,4)
  const single=await fixture({values:[0,15,15,30]})
  const toggle=single.nodes.find(n=>n.id==='lines')
  assert.equal(single.find('control gm-layers').hidden,false)
  assert.equal(toggle.innerHTML,'Contours')
  assert.match(toggle.title,/2 m/)
  assert.equal(single.nodes.some(n=>n.dataset.layer==='aerial'),false)
  const level=await fixture({aerial,values:[7,7,7,7]})
  assert.equal(level.find('control gm-layers').hidden,false)
  assert.equal(level.nodes.find(n=>n.id==='lines').hidden,true)
})
