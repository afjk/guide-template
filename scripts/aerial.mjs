// At build time, fetch one complete GSI seamless photo zoom. Keep original
// JPEGs local. Never ask the visitor's device for imagery at its GPS position.
// https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto
import {execFile} from 'node:child_process'
import {mkdir,readFile,realpath,rename,rm,stat,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {isAbsolute,join,relative,resolve,sep} from 'node:path'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'

const run=promisify(execFile)
const origin='https://cyberjapandata.gsi.go.jp/xyz/'
const url='https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto'
const termsUrl='https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html'
const limit=2**20
const {PI,sinh,atan,asinh,tan,floor,ceil}=Math
const xAt=(lon,n)=>(lon/360+.5)*n
const yAt=(lat,n)=>(.5-asinh(tan(lat*PI/180))/(2*PI))*n
const lonAt=(x,n)=>(x/n-.5)*360
const latAt=(y,n)=>atan(sinh((1-2*y/n)*PI))*180/PI

function rectangle([west,south,east,north],zoom) {
  const n=2**zoom
  const left=floor(xAt(west,n)),right=ceil(xAt(east,n))
  const top=floor(yAt(north,n)),bottom=ceil(yAt(south,n))
  // Bound both total downloads and the texture footprint on a phone.
  if ((right-left)*(bottom-top)>96||Math.max(right-left,bottom-top)>12) return []
  const tiles=[]
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++) {
    tiles.push({
      src:'aerial/'+zoom+'-'+x+'-'+y+'.jpg',
      path:'seamlessphoto/'+zoom+'/'+x+'/'+y+'.jpg',
      bounds:[lonAt(x,n),latAt(y+1,n),lonAt(x+1,n),latAt(y,n)]
    })
  }
  return tiles
}

// Validate JPEG headers and dimensions before caching or publishing. This also rejects
// HTML/XML errors served with status 200. The browser does the actual decode.
function jpeg(bytes,local=false) {
  const invalid=()=>{throw Error(local?'Expected local JPEG up to 4096 px per side and 8 MiB':'Expected a complete 256 x 256 JPEG')}
  if(!Buffer.isBuffer(bytes)||bytes.length<32||bytes.length>(local?8*limit:limit)||
     bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(bytes.length-2)!==0xffd9)invalid()
  let frame
  for(let i=2;i+4<bytes.length;) {
    if(bytes[i++]!==0xff)invalid()
    while(bytes[i]===0xff)i++
    const marker=bytes[i++]
    if(i+2>bytes.length)invalid()
    const size=bytes.readUInt16BE(i)
    if(size<2||i+size>=bytes.length-2)invalid()
    if(marker>=0xc0&&marker<=0xc2){
      if(size<11||bytes[i+2]!==8)invalid()
      const height=bytes.readUInt16BE(i+3),width=bytes.readUInt16BE(i+5)
      if(!width||!height||width>4096||height>4096||(!local&&(width!==256||height!==256)))invalid()
      frame={width,height}
    }
    if(marker===0xda&&size>=8&&frame)return local?frame:bytes
    i+=size
  }
  invalid()
}

function featureCollection(bytes) {
  const data=JSON.parse(bytes.toString('utf8'))
  if(!Array.isArray(data.features)) throw Error('Missing capture-period features')
  return data.features
}

// Same directory layout for online builds and GUIDE_OFFLINE=1. Cache imagery
// for a week by default. GUIDE_AERIAL_REFRESH=1 forces a fresh online fetch.
async function download(path) {
  const cache=join(process.env.GUIDE_CACHE||join(homedir(),'.cache','guide-template'),'aerial')
  const file=join(cache,path.replaceAll('/','-'))
  const offline=process.env.GUIDE_OFFLINE==='1'
  const check=path.endsWith('.jpg')?jpeg:featureCollection
  if(offline||process.env.GUIDE_AERIAL_REFRESH!=='1') {
    try {
      const info=await stat(file)
      if(info.size<=limit&&(offline||Date.now()-info.mtimeMs<7*864e5)){
        const bytes=await readFile(file)
        check(bytes)
        return bytes
      }
    } catch {} // A partial cache file must never be published.
  }
  if(offline)throw Error('Uncached aerial data in GUIDE_OFFLINE mode')
  const {stdout}=await run('curl',['-q','-fsS','--connect-timeout','5','--max-time','12',
    '--max-filesize',String(limit),origin+path],{encoding:'buffer',maxBuffer:limit})
  check(stdout)
  const tmp=file+'.'+randomUUID()
  await mkdir(cache,{recursive:true})
  try {
    await writeFile(tmp,stdout)
    await rename(tmp,file)
  } finally {await rm(tmp,{force:true})}
  return stdout
}

function contains(ring,x,y){
  let inside=false
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [x1,y1]=ring[i],[x2,y2]=ring[j]
    if((y1>y)!==(y2>y)&&x<(x2-x1)*(y-y1)/(y2-y1)+x1)inside=!inside
  }
  return inside
}

// GSI's seamlessphoto_spec layer has native zoom 11. Areas in the same
// rectangle need not be contemporaneous. Only label its centre, never infer
// capture time from HTTP dates or current year.
async function capture([west,south,east,north],getTile) {
  const lon=(west+east)/2,lat=(south+north)/2
  const x=floor(xAt(lon,2048)),y=floor(yAt(lat,2048))
  const path='seamlessphoto_spec/11/'+x+'/'+y+'.geojson'
  try {
    const features=featureCollection(await getTile(path))
    const dates=new Set()
    for(const {geometry:g,properties:p} of features){
      const areas=g?.type==='MultiPolygon'?g.coordinates:g?.type==='Polygon'?[g.coordinates]:[]
      if(areas.some(([outer,...holes])=>contains(outer,lon,lat)&&!holes.some(h=>contains(h,lon,lat))))dates.add(p['撮影年月'])
    }
    const [period]=dates
    if(dates.size===1&&typeof period==='string'&&/^\d{4}年(?:\d{1,2}月)?(?:[～〜](?:\d{4}年)?\d{1,2}月)?$/.test(period)){
      const periodEn=period.replace(/(\d{4})年(\d{1,2})月/g,(_,year,month)=>year+'-'+month.padStart(2,'0'))
        .replace(/[～〜]/g,' – ').replace(/[年月]/g,'')
      return {period,periodEn,periodUrl:origin+path}
    }
  } catch {} // A missing index can never invalidate usable photography.
  return {}
}

async function load(tiles,getTile,deadline) {
  let index=0,error
  const bytes=[]
  async function worker(){
    while(!error&&index<tiles.length){
      const i=index++
      try {
        if(Date.now()>deadline)throw Error('Aerial build time limit reached')
        bytes[i]=jpeg(await getTile(tiles[i].path))
      } catch (e) {error=e}
    }
  }
  await Promise.all(Array.from({length:Math.min(4,tiles.length)},worker))
  if(error)throw error
  return bytes
}

// A local orthophoto must already be north-up, reprojected and cropped to
// site.bounds. Use a publication-ready JPEG with personal metadata removed.
async function localPhoto(out,{aerial,bounds,sources},baseDir){
  const source=sources?.find(s=>s.id===aerial.source)
  if(!source)throw Error('Local aerial image requires a source ID')
  if(typeof aerial.file!=='string'||isAbsolute(aerial.file)||!(/\.jpe?g$/i.test(aerial.file)))throw Error('Expected relative JPEG path for local aerial image')
  const root=await realpath(baseDir)
  const path=await realpath(resolve(root,aerial.file))
  const rel=relative(root,path)
  if(isAbsolute(rel)||rel.split(sep)[0]==='..')throw Error('Aerial image outside site directory')
  const info=await stat(path)
  if(!info.isFile()||info.size>8*limit)throw Error('Expected local aerial JPEG up to 8 MiB')
  const data=await readFile(path)
  const {width,height}=jpeg(data,true)
  const src='aerial/ortho.jpg'
  await mkdir(join(out,'aerial'),{recursive:true})
  await writeFile(join(out,src),data)
  const {period,periodEn}=aerial
  return {type:'local',period,periodEn,url:source.url,
    credit:source.title+'（加工）',creditEn:(source.titleEn||source.title)+' (adapted)',
    tiles:[{src,bounds,width,height}]}
}

export async function buildAerial(out,site,baseDir,getTile=download) {
  const {bounds,aerial={type:'gsi'}}=site
  if(aerial?.type==='none'){
    if(typeof aerial.reason!=='string'||!aerial.reason.trim())throw Error('Specify aerial.reason for an explicit opt-out')
    return {type:'none',reason:aerial.reason}
  }
  if(aerial?.type==='local')return localPhoto(out,site,baseDir)
  if(aerial?.type!=='gsi')throw Error('Expected aerial.type gsi, local or none')
  const requested=aerial.zoom??18
  if(!Number.isInteger(requested)||requested<14||requested>18)throw Error('GSI aerial.zoom must be 14–18')
  if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite)||
    bounds[0]<-180||bounds[2]>180||bounds[1]<-85||bounds[3]>85||
    bounds[0]>=bounds[2]||bounds[1]>=bounds[3])throw Error('Invalid aerial bounds')
  const deadline=Date.now()+90000
  let failure='Bounds are too large. Select a smaller walking area.'
  for(let zoom=requested;zoom>=14&&Date.now()<deadline;zoom--){
    const tiles=rectangle(bounds,zoom)
    if(!tiles.length)continue
    let bytes
    try {bytes=await load(tiles,getTile,deadline)}
    catch(e){
      // A lower zoom may have complete coverage, but it cannot fix DNS,
      // connectivity, or a local filesystem failure.
      failure=String(e.message).slice(0,320)
      if(e.code&&e.code!==22)break
      continue
    }
    const meta=await capture(bounds,getTile)
    const period=meta.period?'中心付近 '+meta.period+'撮影':'撮影時期不明'
    const periodEn=meta.periodEn?'near centre '+meta.periodEn:'capture date unavailable'
    // Required for tiles containing the GRUS imagery specified in GSI's list.
    const grus=tiles.some(({bounds:[w,s,e,n]})=>
      n>=20+24/60+28/3600&&s<=20+27/60+21/3600&&e>=136+3/60+58/3600&&w<=136+8/60+25/3600)
    await mkdir(join(out,'aerial'),{recursive:true})
    await Promise.all(tiles.map(({src},i)=>writeFile(join(out,src),bytes[i])))
    return {
      type:'gsi',zoom,url,termsUrl,...meta,tiles,
      credit:'国土地理院「全国最新写真（シームレス）」を加工（'+period+'、z'+zoom+'）'+(grus?' GRUS画像（© Axelspace）':''),
      creditEn:'Adapted from GSI Seamless Photos ('+periodEn+', z'+zoom+')'+(grus?' GRUS imagery (© Axelspace)':'')
    }
  }
  throw Error('No complete GSI aerial coverage. Check network/cache or narrow the area. '+failure)
}
