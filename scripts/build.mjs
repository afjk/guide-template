import {cp, realpath, mkdir, copyFile, mkdtemp, writeFile, readFile, rename, rm, readdir, lstat} from 'node:fs/promises'
import {dirname, resolve, join} from 'node:path'
import {readSite} from './validate.mjs'
import {buildAerial} from './aerial.mjs'
import {buildTerrain} from './terrain.mjs'
import {prepareAssets} from './assets.mjs'
import {buildIndex} from './index.mjs'

// Never serve the project directory. Dist contains only the public runtime.
const root=resolve(import.meta.dirname,'..')
const destination=join(root,'dist')
const mark='guide-template/1'
async function stagePhotos(out,site,dir){
  const base=await realpath(dir)
  for(const {photo} of site.points){
    if(!photo)continue
    const source=join(base,photo.file)
    if(await realpath(source)!==source||!(await lstat(source)).isFile())throw Error('Only local photo files are supported')
    await mkdir(join(out,'photos'),{recursive:true})
    await copyFile(source,join(out,photo.file))
  }
}
export async function build(file){
  const config=resolve(file)
  const site=await readSite(config)
  const existing=await lstat(destination).catch(e=>{
    if(e.code!=='ENOENT')throw e
  })
  if(existing){
    const owned=existing.isDirectory()&&(!(await readdir(destination)).length||
      (await readFile(join(destination,'.guide-output'),'utf8').catch(()=>''))===mark)
    if(!owned) throw Error('dist/ contains unrelated files. Please move it first.')
  }
  const work=await mkdtemp(join(root,'.work-'))
  const out=join(work,'dist')
  const old=join(work,'previous')
  let preserve=false
  try{
    await cp(join(root,'src'),out,{recursive:true})
    console.log('Preparing '+site.name+' · '+site.points.length+' stops / '+site.routes.length+' routes')
    const results=await Promise.allSettled([
      buildTerrain(out,site,dirname(config)),
      prepareAssets(out,site),
      buildAerial(out,site,dirname(config)),
      stagePhotos(out,site,dirname(config))
    ])
    for(const r of results)if(r.status==='rejected')throw r.reason
    site.grid=results[0].value
    site.aerial=results[2].value
    console.log('Aerial · '+(site.aerial.credit||site.aerial.reason))
    site.terrain={type:site.terrain.type,source:site.terrain.source}
    console.log('Indexing Japanese guide cards with Ruri')
    site.documents=await buildIndex(out,site)
    const data=JSON.stringify(site).replaceAll('<','\\u003c')
    await writeFile(join(out,'site.js'),'window.SITE=JSON.parse('+JSON.stringify(data)+')\n')
    await writeFile(join(out,'.guide-output'),mark)
    const html=await readFile(join(out,'index.html'),'utf8')
    const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    await writeFile(join(out,'index.html'),html.replace('<!--site-title-->',()=>escape(site.name)))
    if(existing)await rename(destination,old)
    try{await rename(out,destination)}catch(e){
      if(existing)try{await rename(old,destination)}catch{preserve=true;console.error('Old build retained at',old)}
      throw e
    }
    console.log('Ready · dist/ · '+site.grid.cols+' × '+site.grid.rows+' grid · '+site.documents.length+' cards')
    return site
  }finally{if(!preserve)await rm(work,{recursive:true,force:true})}
}
if(import.meta.main)await build(process.argv[2]||'site.json')
