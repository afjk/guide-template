import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {readSite,validate} from '../scripts/validate.mjs'

const garden=await readSite(new URL('../examples/garden.json',import.meta.url))
const castle=await readSite(new URL('../examples/castle.json',import.meta.url))
const gates=await readSite(new URL('../examples/gates.json',import.meta.url))

test('init takes a name, creates a research draft, and never overwrites existing work',async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'guide-init-'))
  t.after(()=>rm(cwd,{recursive:true,force:true}))
  const run=(script,...args)=>spawnSync(process.execPath,
    [join(import.meta.dirname,'../scripts',script+'.mjs'),...args],{cwd,encoding:'utf8'})
  const read=file=>readFile(join(cwd,file),'utf8').then(JSON.parse)
  for(const name of ['  ','地'.repeat(101)])assert.match(run('init',name).stderr,/例: node scripts\/init\.mjs/)
  assert.equal(run('init',' 松本城 ').status,0)
  const draft=await read('site.json')
  assert.equal(draft.name,'松本城')
  assert.match(draft.id,/^[a-z][a-z0-9_-]{0,49}$/)
  for(const key of ['bounds','sources','points','routes'])assert.deepEqual(draft[key],[])
  assert.equal(draft.terrain.type,'gsi')
  assert.match(run('validate').stderr,/site\.intro/)
  assert.match(run('init','別の場所').stderr,/EEXIST/)
  assert.deepEqual(await read('site.json'),draft)
  assert.equal(run('init','松本城','copy.json').status,0)
  assert.deepEqual(await read('copy.json'),draft)
})

test('examples preserve real route geometry, distinct viewpoints and map attribution',()=>{
  for(const [site,metres] of [[garden,[1289]],[castle,[260,465]]]){
    const {toLocal,width,height}=globalThis.localGrid(site.bounds)
    assert.deepEqual(site.grid,{width,height})
    assert.equal(site.terrain.type,'gsi')
    assert.ok(site.sources.some(s=>s.url==='https://www.openstreetmap.org/copyright'))
    for(const key of ['buildings','paths','trees','water'])assert.ok(site.map[key].length)
    const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
    const pins=new Map(site.points.map(p=>[p.id,toLocal(p.at)]))
    const lengths=site.routes.map(route=>{
      const path=route.path.map(toLocal)
      // Stops are on the footway, pins can be inside a building or pond.
      for(const s of route.stops)assert.ok(distance(pins.get(s.point),path[s.vertex])<20,s.point)
      return Math.round(path.slice(1).reduce((sum,p,i)=>sum+distance(path[i],p),0))
    })
    assert.deepEqual(lengths,metres)
  }
})

test('garden is a bilingual loop with a return leg after the last narration',()=>{
  assert.equal(garden.en.name,'Shinjuku Gyoen')
  const [route]=garden.routes
  assert.deepEqual(route.stops.map(s=>s.point),['gate','woods','pond','tea','garden'])
  assert.deepEqual(route.path.at(-1),route.path[0])
  const last=route.stops.at(-1)
  assert.ok(last.vertex<route.path.length-1)
  assert.match(last.next,/新宿門/)
  assert.match(last.en.next,/Shinjuku Gate/)
  assert.equal(garden.points.flatMap(p=>p.cards).length,14)
})

test('castle demonstrates Japanese-only routes, a manual stop and shared destinations',()=>{
  assert.equal(castle.en,undefined)
  assert.equal(castle.points.length,9)
  const [stone,town]=castle.routes
  assert.equal(town.stops.find(s=>s.point==='bridge').radius,null)
  for(const route of [stone,town]){
    assert.deepEqual(route.stops.slice(-3).map(s=>s.point),['iron','honmaru','keep'])
    assert.equal(route.stops.at(-1).vertex,route.path.length-1)
  }
})

function gardenInput(){
  const site=structuredClone(garden)
  delete site.grid // readSite adds this downstream of validation.
  return site
}
test('point-to-point routes can omit map artwork, trigger radius and the final instruction',()=>{
  const site=gardenInput()
  delete site.map
  const route=site.routes[0],end=route.stops.at(-1)
  route.path.length=end.vertex+1
  delete end.radius
  delete end.next
  delete end.en
  site.terrain={type:'flat'}
  assert.deepEqual(validate(site),garden.grid)
})

// Mutate an otherwise valid config to check that the error identifies the bad field.
function invalid(change,pattern){
  const site=gardenInput()
  change(site,site.points[0],site.routes[0])
  assert.throws(()=>validate(site),pattern,String(change))
}

test('reject stray unpublished fields and partial English in a Japanese-only guide',()=>{
  invalid(s=>s.privateMemo='internal',/site\.privateMemo/)
  invalid((s,p)=>p.cards[0].en.draft='internal',/cards\.en\.draft/)
  invalid((s,p,r)=>r.stops[1].notes='internal',/stops\.notes/)
  invalid(s=>delete s.en,/set site\.en/)
})

test('source URLs, identifiers, citations and terrain provenance',()=>{
  for(const url of ['javascript:alert(1)','data:text/html,hi','/map','https://a:b@example.org','https://'])
    invalid(s=>s.sources[0].url=url,/map\.url/)
  invalid(s=>s.id='../site',/lowercase id/)
  for(const key of ['sources','points','routes'])invalid(s=>s[key].push(s[key][0]),/duplicate id/)
  invalid(s=>s.sources[0].note=' ',/map\.note/)
  invalid(s=>s.sources[0].titleEn=123,/map\.titleEn/)
  invalid(s=>s.sources[0].noteEn=null,/map\.noteEn/)
  invalid((s,p)=>p.source='missing',/gate .*unknown source/)
  invalid((s,p)=>p.cards[1].source='missing',/gate\.cards .*unknown source/)
  invalid((s,p,r)=>r.source='missing',/short .*unknown source/)
  invalid(s=>s.terrain.type='auto',/terrain\.type/)
  invalid(s=>s.terrain={type:'grid',file:'scan.json'},/terrain\.source/)
  invalid(s=>s.terrain={type:'grid',source:'map'},/terrain\.file/)
})

test('WGS84 order, local bounds and map geometry',()=>{
  for(const bounds of [[140,35,139,36],[139,35,140,36],[139,35,139.000001,35.001],[0,90,1,91]])
    invalid(s=>s.bounds=bounds,/bounds/)
  invalid((s,p)=>p.at.reverse(),/gate\.at/)
  invalid((s,p,r)=>r.path[3]=[NaN,35],/short\.path\[3\]/)
  invalid(s=>s.map.trees.push([0,0]),/map\.trees/)
  invalid(s=>s.map.paths[0].length=1,/map\.paths/)
  for(const key of ['water','buildings'])invalid(s=>s.map[key][0].length=2,/map\./)
  invalid(s=>s.map.border.length=2,/map\.border/)
})

test('stops refer to distinct points in walking order with sensible trigger radii',()=>{
  invalid((s,p,r)=>r.path.fill(r.path[0]),/empty path/)
  invalid((s,p,r)=>r.stops.length=1,/short\.stops/)
  invalid((s,p,r)=>r.stops[0].point='missing',/unknown stop/)
  invalid((s,p,r)=>r.stops[1].point=p.id,/duplicate stop/)
  for(const vertex of [-1,0,1.5,2**20])
    invalid((s,p,r)=>r.stops[1].vertex=vertex,/short\.woods/)
  for(const radius of ['10',0,-1,61])
    invalid((s,p,r)=>r.stops[0].radius=radius,/radius/)
  invalid((s,p,r)=>delete r.stops[0].next,/short\.gate\.next/)
  invalid((s,p,r)=>{
    delete r.stops.at(-1).next
    delete r.stops.at(-1).en
  },/short\.garden\.next/)
})

test('bilingual guides require complete translations, readings and valid question cards',()=>{
  invalid(s=>s.en.intro='',/site\.en\.intro/)
  invalid(s=>s.en.phonemes.gyoen=1,/en\.phonemes/)
  invalid(s=>s.readings['園路']='',/readings/)
  invalid((s,p)=>delete p.kana,/gate\.kana/)
  invalid((s,p)=>delete p.en,/gate\.en/)
  invalid((s,p,r)=>delete r.en.name,/short\.en\.name/)
  invalid((s,p,r)=>delete r.stops.at(-1).en.next,/short\.garden\.en\.next/)
  invalid((s,p)=>p.cards.length=1,/gate\.cards/)
  invalid((s,p)=>p.cards[0].en.aliases=[' '],/gate\.cards\.en\.aliases/)
  invalid((s,p)=>p.cards[0].en.a='x'.repeat(401),/gate\.cards\.en\.a/)
  invalid((s,p)=>p.cards[0].q='？',/empty or duplicate question/)
  invalid((s,p)=>p.cards[0].q=' ビスタって何!',/duplicate question/)
  invalid((s,p)=>p.cards[0].en.q=p.cards[1].en.q.toUpperCase(),/duplicate question/)
})

test('a new two-gate guide has its own bounds, path and evidence',()=>{
  assert.equal(gates.name,'松本城')
  assert.deepEqual(gates.points.map(p=>p.name),['太鼓門','黒門前'])
  assert.equal(gates.routes[0].path.length,19)
  assert.equal(gates.points.flatMap(p=>p.cards).length,4)
  assert.ok(gates.sources.some(s=>s.url.startsWith('https://www.matsumoto-castle.jp/')))
  assert.doesNotMatch(JSON.stringify(gates),/甲府城|新宿御苑|新府城/)
})
