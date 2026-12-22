import {readFile} from 'node:fs/promises'
import '../src/geo.js'

const requireValue=(ok,key,message)=>{if(!ok) throw Error(key+' — '+message)}
const record=(v,key)=>requireValue(v&&typeof v==='object'&&!Array.isArray(v),key,'expected an object')
const text=(v,key,limit=400)=>requireValue(typeof v==='string'&&v.trim()&&v.length<=limit,key,'expected non-empty text (max '+limit+')')
function list(v,key,n=1){
  requireValue(Array.isArray(v)&&v.length>=n,key,'expected at least '+n+' entries')
  return v
}
function id(v,key){requireValue(typeof v==='string'&&/^[a-z][a-z0-9_-]{0,49}$/.test(v),key,'use a unique lowercase id')}
function ids(rows,key){
  const seen=new Set()
  for(const row of list(rows,key)){
    record(row,key); id(row.id,key)
    requireValue(!seen.has(row.id),key,'duplicate id '+row.id)
    seen.add(row.id)
  }
  return seen
}
function aliases(obj,key){
  if(obj.aliases!==undefined) list(obj.aliases,key+'.aliases',0).forEach(v=>text(v,key+'.aliases',100))
}
// All configuration fields go into a public file. Reject accidental metadata,
// private notes and misspelled field names before preparing the output.
const fields={
  site:'id name kana aliases readings intro en bounds terrain sources points routes map',
  'site.en':'name aliases intro phonemes',
  terrain:'type file source resolution format cols rows',
  sources:'id title titleEn url note noteEn',
  points:'id name kana at source aliases intro en cards',
  'points.en':'name aliases intro',
  cards:'q a aliases en source',
  'cards.en':'q a aliases',
  routes:'id name intro aliases source path stops en',
  'routes.en':'name intro aliases',
  stops:'point vertex radius next en',
  'stops.en':'next',
  map:'border water buildings paths trees'
}
function allowed(o,kind,lang){
  if(Array.isArray(o))return o.forEach(v=>allowed(v,kind,lang))
  if(!o||typeof o!=='object'||!Object.hasOwn(fields,kind))return
  const keys=fields[kind].split(' ')
  for(const [k,v] of Object.entries(o)){
    requireValue(keys.includes(k),kind+'.'+k,'unexpected field')
    if(k==='en')requireValue(lang,kind+'.en','set site.en to enable English')
    allowed(v,k==='en'?kind+'.en':k,lang)
  }
}
export function validate(site){
  record(site,'site')
  id(site.id,'id')
  const bilingual=site.en!==undefined
  allowed(site,'site',bilingual)
  function local(obj,key,keys){
    record(obj,key)
    for(const lang of bilingual?['ja','en']:['ja']){
      const v=lang==='ja'?obj:obj.en
      const prefix=key+(lang==='ja'?'':'.en')
      record(v,prefix)
      for(const k of keys) text(v[k],prefix+'.'+k,['name','title','q'].includes(k)?100:400)
      aliases(v,prefix)
    }
  }
  local(site,'site',['name','intro'])
  if(site.kana!==undefined) text(site.kana,'kana',80)
  for(const key of ['readings','en.phonemes']){
    const table=key==='readings'?site.readings:site.en?.phonemes
    if(table!==undefined){
      record(table,key)
      for(const [k,v] of Object.entries(table)){text(k,key,80);text(v,key,120)}
    }
  }
  const b=list(site.bounds,'bounds',4)
  const [w,s,e,n]=b
  requireValue(b.length===4&&b.every(Number.isFinite)&&w>=-180&&e<=180&&s>=-85&&n<=85&&w<e&&s<n,'bounds','[west, south, east, north] in WGS84 degrees')
  const grid=globalThis.localGrid(b)
  requireValue(Math.max(grid.width,grid.height)<=20000&&Math.min(grid.width,grid.height)>1,'bounds','choose a local walking area (1 m to 20 km per side)')
  function at(p,key){
    requireValue(Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=w&&p[0]<=e&&p[1]>=s&&p[1]<=n,key,'coordinate outside bounds or invalid [longitude, latitude]')
  }
  function line(v,key,min){list(v,key,min).forEach((p,i)=>at(p,key+'['+i+']'))}
  const sources=ids(site.sources,'sources')
  function source(ref,key){requireValue(sources.has(ref),key,'unknown source '+ref)}
  for(const row of site.sources){
    text(row.title,row.id+'.title');text(row.note,row.id+'.note',1600)
    if(row.titleEn!==undefined)text(row.titleEn,row.id+'.titleEn')
    if(row.noteEn!==undefined) text(row.noteEn,row.id+'.noteEn',1600)
    text(row.url,row.id+'.url',2048)
    requireValue(URL.canParse(row.url)&&/^https?:$/.test(new URL(row.url).protocol)&&!new URL(row.url).username&&!new URL(row.url).password,row.id+'.url','expected a public http(s) source')
  }
  record(site.terrain,'terrain')
  requireValue(['gsi','flat','grid'].includes(site.terrain.type),'terrain.type','expected gsi, grid or explicit flat')
  if(site.terrain.type==='grid'){
    source(site.terrain.source,'terrain.source')
    text(site.terrain.file,'terrain.file')
  }
  const points=ids(site.points,'points')
  for(const p of site.points){
    local(p,p.id,['name','intro'])
    text(p.kana,p.id+'.kana',80); at(p.at,p.id+'.at'); source(p.source,p.id)
    const qsets={ja:new Set(),en:new Set()}
    for(const card of list(p.cards,p.id+'.cards',2)){
      local(card,p.id+'.cards',['q','a'])
      if(card.source!==undefined)source(card.source,p.id+'.cards')
      for(const lang of bilingual?['ja','en']:['ja']){
        const obj=lang==='ja'?card:card.en
        const q=obj.q.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'')
        requireValue(q&&!qsets[lang].has(q),p.id,'empty or duplicate question '+obj.q)
        qsets[lang].add(q)
      }
    }
  }
  ids(site.routes,'routes')
  for(const route of site.routes){
    const key=route.id
    local(route,key,['name','intro']);source(route.source,key)
    line(route.path,key+'.path',2)
    let previous=-1
    const walked=new Set()
    for(const stop of list(route.stops,key+'.stops',2)){
      record(stop,key+'.stops')
      requireValue(points.has(stop.point),key,'unknown stop '+stop.point)
      requireValue(!walked.has(stop.point),key,'duplicate stop '+stop.point+' (the return path may pass through it)')
      walked.add(stop.point)
      requireValue(Number.isInteger(stop.vertex)&&stop.vertex>previous&&stop.vertex<route.path.length,key+'.'+stop.point,'stop vertices must be ordered 0-based path indices')
      previous=stop.vertex
      if(stop.radius!==undefined&&stop.radius!==null)requireValue(Number.isFinite(stop.radius)&&stop.radius>0&&stop.radius<=60,key,'radius must be null or 0–60 m')
      if(stop.next!==undefined||stop.en!==undefined||stop.vertex<route.path.length-1)local(stop,key+'.'+stop.point,['next'])
    }
    requireValue(route.path.some(p=>p[0]!==route.path[0][0]||p[1]!==route.path[0][1]),key,'empty path')
  }
  const map=site.map??{}
  record(map,'map')
  if(map.border)line(map.border,'map.border',3)
  if(map.trees)line(map.trees,'map.trees',0)
  for(const key of ['paths','buildings','water']){
    if(map[key]!==undefined)list(map[key],'map.'+key,0).forEach((l,i)=>line(l,'map.'+key+'['+i+']',key==='paths'?2:3))
  }
  return {width:grid.width,height:grid.height}
}
export async function readSite(path){
  const site=JSON.parse(await readFile(path,'utf8'))
  site.grid=validate(site)
  return site
}
if(import.meta.main){
  const site=await readSite(process.argv[2]||'site.json')
  console.log(site.name,site.points.length+' stops',site.routes.length+' routes',site.terrain.type,site.en?'JA + EN':'JA')
}
