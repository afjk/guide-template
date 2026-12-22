// Assemble a clean, portable skill from reviewed files only. No private guide,
// build cache, credentials, git state, model weights or deployment identity.
import {mkdir, copyFile, lstat, readFile, writeFile} from 'node:fs/promises'
import {resolve,dirname,join} from 'node:path'
const root=resolve(import.meta.dirname,'..')
const target=process.argv[2]?resolve(process.argv[2]):join(root,'bundle','build-3d-guide')
const base=join(root,'skills','build-3d-guide')
const manifests={
  '':['package.json','.gitignore'],
  examples:['garden.json','castle.json','gates.json'],
  scripts:['assets.mjs','build.mjs','index.mjs','init.mjs','serve.mjs','terrain.mjs','validate.mjs','voice-assets.json'],
  src:['app.js','conversation.js','field.js','field.css','geo.js','index.html','map.css','map.js','style.css','voice.css','voice.js'],
  tests:['browser.mjs','browser-voice.mjs','config.test.mjs','conversation.test.mjs','field.mjs','map.mjs','terrain.mjs','voice.mjs']
}
async function copy(source,dest){
  if(!(await lstat(source)).isFile())throw Error('Expected a regular file: '+source)
  await mkdir(dirname(dest),{recursive:true})
  await copyFile(source,dest)
}
await mkdir(dirname(target),{recursive:true})
await mkdir(target) // Never merge with files from another version.
for(const path of ['SKILL.md','agents/openai.yaml','assets/icon.svg','references/field-checks.md','references/site-data.md'])
  await copy(join(base,path),join(target,path))
for(const [dir,files] of Object.entries(manifests)){
  for(const file of files)await copy(join(root,dir,file),join(target,'assets/template',dir,file))
}
const file=join(target,'assets/template/package.json')
const pkg=JSON.parse(await readFile(file,'utf8'))
delete pkg.scripts.skill
await writeFile(file,JSON.stringify(pkg,null,2)+'\n')
console.log(target)
