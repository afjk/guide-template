import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readAsset} from './assets.mjs'

export async function buildIndex(out,site){
  const root=join(out,'search')
  const from=file=>import(pathToFileURL(join(root,file)).href)
  const {loadEmbedder,documentText,dimensions,fingerprint,digest}=await from('core.js')
  const {assets}=await from('assets.js')
  const docs=site.points.flatMap((p,i)=>[
    {loc:i+1,title:p.name+'とは？',text:p.intro,card:-1},
    ...p.cards.map((c,j)=>({loc:i+1,title:c.q,text:c.a,card:j}))
  ])
  const names=site.points.map(p=>p.name)
  const encode=await loadEmbedder(async name=>{
    const data=await readAsset(out,'search/'+name)
    if(await digest(data)!==assets[name][1]) throw Error('Unexpected model bytes: '+name)
    return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
  })
  const matrix=new Float32Array(dimensions*docs.length)
  for(const [i,doc] of docs.entries()) matrix.set(await encode(documentText(doc,names)),i*dimensions)
  const metadata={model:assets['ruri-0.bin'][1],digest:await digest(matrix),fingerprint:await fingerprint([names,docs])}
  await writeFile(join(root,'vectors.bin'),matrix)
  await writeFile(join(root,'index.js'),'export const index = '+JSON.stringify(metadata)+'\n')
  return docs
}
