// Start with the name alone. The research stage fills evidence, never guessed coordinates.
import {writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const name=process.argv[2]?.trim()
if(!name||name.length>100)throw Error('例: node scripts/init.mjs 松本城')
const id='site-'+createHash('sha256').update(name).digest('hex').slice(0,12)
const draft={id,name,kana:'',intro:'',bounds:[],sources:[],terrain:{type:'gsi'},aerial:{type:'gsi'},sections:[],map:{paths:[],trees:[],water:[],buildings:[]},points:[],routes:[]}
const path=process.argv[3]||'site.json'
await writeFile(path,JSON.stringify(draft,null,2)+'\n',{flag:'wx'})
console.log(path+' に '+name+' の調査用設定を作成しました。一次資料と現況の案内図を照合し、地点、経路、出典を入力してください。')
