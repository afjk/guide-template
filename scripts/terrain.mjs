// Build-time only. Dist contains one rectangle in metres, row 0 at the south
// edge. GSI supplies Web Mercator XYZ pixels, row 0 at the north edge.
// https://maps.gsi.go.jp/development/demtile.html
import {execFile} from 'node:child_process'
import {readFile, realpath, stat, writeFile} from 'node:fs/promises'
import {isAbsolute, join, relative, resolve, sep} from 'node:path'
import {promisify} from 'node:util'
import {crc32, inflateSync} from 'node:zlib'

const run = promisify(execFile)
const origin = 'https://cyberjapandata.gsi.go.jp/xyz/'
const maxSize = 4096
const validSize = n => Number.isInteger(n) && n >= 2 && n <= maxSize
const validHeight = n => Number.isFinite(n) && n >= -12000 && n <= 10000

// GSI's 8-bit, non-interlaced RGB PNG subset. Check dimensions, CRCs and
// decompressed length before decoding. Heights are signed 24-bit centimetres.
function decodePng(data) {
  const invalid = () => { throw Error('Invalid GSI PNG tile') }
  if (data.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') invalid()
  const chunks = []
  let done = false
  for (let p=8; p+12<=data.length;) {
    const end = p+8+data.readUInt32BE(p)
    if (end+4 > data.length || crc32(data.subarray(p+4,end)) !== data.readUInt32BE(end)) invalid()
    const kind = data.toString('ascii', p+4, p+8)
    const payload = data.subarray(p+8,end)
    if (p===8 && (kind!=='IHDR' || payload.toString('hex')!=='00000100000001000802000000')) invalid()
    if (kind==='IDAT') chunks.push(payload)
    if (kind==='IEND') {done=true;break}
    p=end+4
  }
  if (!done || !chunks.length) invalid()
  const stride = 1+256*3
  const raw = inflateSync(Buffer.concat(chunks), {maxOutputLength:256*stride})
  if (raw.length!==256*stride) invalid()
  const out = new Float32Array(256*256)
  for (let y=0; y<256; y++) {
    const row = y*stride, filter = raw[row]
    if (filter>4) invalid()
    for (let i=row+1; i<row+stride; i++) {
      const left = i>row+3 ? raw[i-3] : 0
      const up = y ? raw[i-stride] : 0
      const diag = y && i>row+3 ? raw[i-stride-3] : 0
      if (filter===1) raw[i]+=left
      if (filter===2) raw[i]+=up
      if (filter===3) raw[i]+=(left+up)>>1
      if (filter===4) {
        const a=Math.abs(up-diag), b=Math.abs(left-diag), c=Math.abs(left+up-2*diag)
        raw[i]+=a<=b && a<=c ? left : b<=c ? up : diag
      }
    }
    for (let x=0;x<256;x++) {
      const cm=raw.readIntBE(row+1+x*3,3)
      out[y*256+x]=cm===-8388608 ? NaN : cm/100
    }
  }
  return out
}

function decodeTxt(data) {
  const rows=data.toString('utf8').trim().split(/\r?\n/)
  if (rows.length!==256) throw Error('Invalid GSI TXT row count')
  const result=new Float32Array(256*256)
  for (const [y,line] of rows.entries()) {
    const values=line.split(',')
    if (values.length!==256) throw Error('Invalid GSI TXT column count')
    for (const [x,s] of values.entries()) {
      if (s!=='e' && !/^-?\d+(?:\.\d+)?$/.test(s)) throw Error('Invalid GSI TXT value')
      result[y*256+x]=s==='e' ? NaN : Number(s)
    }
  }
  return result
}

async function download(path) {
  const {stdout}=await run('curl',['-q','-fsS','--max-time','24','--retry','1',
    '--max-filesize','1048576',origin+path], {encoding:'buffer',maxBuffer:1048576})
  return stdout
}

// Avoid treating interpolation across missing coastlines as a surveyed height.
// Try the next DEM if any corner lacks data. Only bridge isolated residual
// holes, using opposite valid samples on the same row or column.
function bridgeHoles(values,cols,rows) {
  const repairs=[]
  let missing=0
  for (let i=0; i<values.length; i++) {
    if (Number.isFinite(values[i])) continue
    missing++
    const x=i%cols, y=Math.floor(i/cols)
    const across=x && x<cols-1 ? (values[i-1]+values[i+1])/2 : NaN
    const along=y && y<rows-1 ? (values[i-cols]+values[i+cols])/2 : NaN
    const value=Number.isFinite(across) ? across : along
    if (Number.isFinite(value)) repairs.push([i,value])
  }
  if (missing!==repairs.length) throw Error('GSI coverage incomplete ('+missing+' grid nodes missing). Adjust bounds or supply a verified local elevation grid.')
  for (const [i,value] of repairs) values[i]=value
  return missing
}

async function sampleGsi({terrain,bounds,grid}, getTile) {
  const [west,south,east,north]=bounds
  const {resolution=5,format='png'}=terrain
  if (![1,5,10].includes(resolution) || !['png','txt'].includes(format) ||
      (format==='txt' && resolution===1)) throw Error('GSI resolution must be 1, 5 or 10 m (TXT only 5 or 10 m)')
  if (south<=-85 || north>=85) throw Error('Bounds outside GSI tile range')
  const cols=Math.ceil(grid.width/resolution)+1, rows=Math.ceil(grid.height/resolution)+1
  if (cols>maxSize || rows>maxSize) throw Error('Reduce terrain extent or select coarser resolution')
  const values=new Float32Array(cols*rows).fill(NaN)
  const layers=[['dem1a',17,1],['dem5a',15,5],['dem5b',15,5],['dem5c',15,5],['dem',14,10]]
  let needed=values.length, coarsest=0, failure
  const used=[], tiles=[]
  for (const [layer,z,metres] of layers) {
    if (!needed) break
    if (metres<resolution || (format==='txt' && layer==='dem5c')) continue
    const scale=2**z
    const source=layer+(format==='png'?'_png':'')
    // Continuous pixel coordinates, with values at pixel centres.
    const xs=Array.from({length:cols},(_,i)=>
      ((west+i*(east-west)/(cols-1))/360+.5)*256*scale-.5)
    const ys=Array.from({length:rows},(_,i)=>{
      const phi=(south+i*(north-south)/(rows-1))*Math.PI/180
      return (.5-Math.asinh(Math.tan(phi))/(2*Math.PI))*256*scale-.5
    })
    const key=(x,y)=>Math.floor(y/256)*scale+Math.floor(x/256)
    const wants=new Set()
    for (let i=0; i<values.length; i++) if (Number.isNaN(values[i])) {
      const x=xs[i%cols], y=ys[Math.floor(i/cols)]
      wants.add(key(x,y)); wants.add(key(x+1,y))
      wants.add(key(x,y+1)); wants.add(key(x+1,y+1))
    }
    if (wants.size>64) throw Error('More than 64 DEM tiles. Reduce terrain extent or select coarser resolution')
    const map=new Map()
    const queue=[...wants]
    async function worker() {
      while (queue.length) {
        const id=queue.shift()
        const path=source+'/'+z+'/'+(id%scale)+'/'+Math.floor(id/scale)+'.'+format
        try {
          const data=await getTile(path)
          if (!data) continue
          const pixels=format==='png' ? decodePng(data) : decodeTxt(data)
          map.set(id,pixels)
          tiles.push(path)
        } catch (e) {
          failure=path+' '+e.message
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(4,queue.length)},worker))
    const pixel=(x,y)=>map.get(key(x,y))?.[(y%256)*256+x%256]
    const before=needed
    for (let i=0;i<values.length;i++) if (Number.isNaN(values[i])) {
      const x=xs[i%cols],y=ys[Math.floor(i/cols)]
      const a=Math.floor(x),b=Math.floor(y),dx=x-a,dy=y-b
      const hi=pixel(a,b)*(1-dx)+pixel(a+1,b)*dx
      const lo=pixel(a,b+1)*(1-dx)+pixel(a+1,b+1)*dx
      const height=hi*(1-dy)+lo*dy
      if (!validHeight(height)) continue
      values[i]=height
      needed--
    }
    if (before!==needed) {
      used.push((layer==='dem'?'DEM10B':layer.toUpperCase())+' z'+z)
      coarsest=metres
    }
  }
  if (!used.length) throw Error('No GSI elevation data. Check coverage and network. '+(failure??''))
  const estimated=bridgeHoles(values,cols,rows)
  const desc=used.join(' / ')+(format==='txt'?' · TXT (2024-10)':'')
  return {values,cols,rows,resolution:coarsest,estimated,tiles:tiles.sort(),
    url:'https://maps.gsi.go.jp/development/ichiran.html#dem',
    credit:'国土地理院の標高タイルを加工（'+desc+'、約'+coarsest+' m）'+(estimated?' 欠測補間 '+estimated+'点':''),
    creditEn:'Adapted from GSI elevation tiles ('+desc+', ~'+coarsest+' m)'+(estimated?' · '+estimated+' gaps interpolated':'')}
}

async function readGrid({terrain,grid,sources},baseDir) {
  const source=sources.find(s=>s.id===terrain.source)
  if (!source) throw Error('Local terrain grid requires a source ID')
  if (typeof terrain.file!=='string'||isAbsolute(terrain.file)||!(/\.(json|bin)$/i.test(terrain.file))) throw Error('Expected a relative .json or .bin grid file')
  const root=await realpath(baseDir)
  const path=await realpath(resolve(root,terrain.file))
  const rel=relative(root,path)
  if (isAbsolute(rel) || rel.split(sep)[0]==='..') throw Error('Grid file outside site directory')
  const info=await stat(path)
  if (!info.isFile() || info.size>64*1024*1024) throw Error('Expected an elevation file up to 64 MiB')
  let {cols,rows}=terrain
  let values
  const data=await readFile(path)
  if (path.toLowerCase().endsWith('.bin')) {
    if (!validSize(cols)||!validSize(rows)||data.length!==cols*rows*4) throw Error('Invalid grid dimensions or Float32LE byte count')
    values=Float32Array.from({length:cols*rows},(_,i)=>data.readFloatLE(i*4))
  } else {
    const samples=JSON.parse(data.toString('utf8'))
    cols=samples?.[0]?.length; rows=samples?.length
    if (!Array.isArray(samples)||!validSize(cols)||!validSize(rows)||samples.some(row=>
      !Array.isArray(row)||row.length!==cols||!row.every(validHeight))) throw Error('Invalid grid dimensions or elevations')
    values=new Float32Array(cols*rows)
    samples.forEach((row,i)=>values.set(row,i*cols))
  }
  const resolution=terrain.resolution??Math.max(grid.width/(cols-1),grid.height/(rows-1))
  if (!Number.isFinite(resolution)||resolution<=0) throw Error('Invalid local grid resolution')
  return {values,cols,rows,resolution,estimated:0,url:source.url,
    credit:source.title+'（約'+resolution.toFixed(2)+' m 格子）',
    creditEn:source.title+' (~'+resolution.toFixed(2)+' m grid)'}
}

export async function buildTerrain(out,site,baseDir,getTile=download) {
  const {width,height}=site.grid
  if (![width,height].every(n=>Number.isFinite(n)&&n>0)) throw Error('Invalid terrain size')
  let dataset
  switch (site.terrain.type) {
    case 'gsi': dataset=await sampleGsi(site,getTile); break
    case 'grid': dataset=await readGrid(site,baseDir); break
    case 'flat': dataset={values:new Float32Array(4),cols:2,rows:2,
      resolution:null,estimated:0,url:null,credit:'平面図・標高データなし',creditEn:'Flat map · no elevation data'};break
    default: throw Error('Expected terrain.type gsi, grid or flat')
  }
  const {values,...meta}=dataset
  let min=Infinity,max=-Infinity
  const buffer=Buffer.alloc(values.length*4)
  for (const [i,v] of values.entries()) {
    if (!validHeight(v)) throw Error('Invalid elevation at grid node '+i)
    min=Math.min(v,min);max=Math.max(v,max)
    buffer.writeFloatLE(v,i*4)
  }
  await writeFile(join(out,'elevation.bin'),buffer)
  return {width,height,min,max,...meta}
}
