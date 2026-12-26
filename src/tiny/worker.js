import {localFetch} from '../parts.js'
import * as ort from '../search/ort.js'
import {makeTokenizer} from './tokenizer.js'
const base='../social-model/v1/'
let tok,session,busy=false
async function load(){
 if(session)return
 const t=performance.now()
 const get=async (name,json=false)=>{const r=await localFetch(new URL(base+name,import.meta.url));if(!r.ok)throw Error(name+' unavailable');return json?r.json():r.arrayBuffer()}
 const [spec,graph,manifest,packed,wasm]=await Promise.all([get('tokenizer.json',true),get('graph.onnx'),get('pack.json',true),get('packed.bin'),localFetch(new URL('../search/ort.wasm',import.meta.url)).then(r=>r.arrayBuffer())])
 tok=makeTokenizer(spec)
 const decoded=new ArrayBuffer(manifest.decodedBytes),done=new Map()
 for(const item of manifest.items){
  const a=new Float32Array(decoded,item.offset,item.count)
  if(item.transposeFrom){
   const orig=done.get(item.transposeFrom),src=new Float32Array(decoded,orig.offset,orig.count),[rows,cols]=orig.shape
   for(let i=0;i<rows;i++)for(let j=0;j<cols;j++)a[j*rows+i]=src[i*cols+j]
  }else{
   const q=new Int8Array(packed,item.qOffset,item.count),scale=new Float32Array(packed,item.scaleOffset,item.scales)
   const stride=item.shape.slice(item.axis+1).reduce((a,b)=>a*b,1)
   for(let i=0;i<a.length;i++)a[i]=q[i]*scale[Math.floor(i/stride)%item.scales]
  }
  done.set(item.name,item)
 }
 ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmBinary=new Uint8Array(wasm)
 session=await ort.InferenceSession.create(new Uint8Array(graph),{executionProviders:['wasm'],graphOptimizationLevel:'all',externalData:[{path:'decoded.bin',data:new Uint8Array(decoded)}]})
 postMessage({type:'ready',ms:Math.round(performance.now()-t),bytes:packed.byteLength+graph.byteLength})
}
const emptyPast=()=>new ort.Tensor('float32',new Float32Array(42*2*8*64),[42,2,1,8,1,64])
async function socialAnswer(question){
 const ids=tok.encode('ユーザー: 雑談：'+question+'\nアシスタント: ')
 if(!ids.length||ids.length>440)throw Error('会話文が長すぎます')
 let past=emptyPast(),input=ids,newIds=[],first,t=performance.now()
 try{
  for(let i=0;i<45;i++){
   const x=new ort.Tensor('int64',BigInt64Array.from(input,BigInt),[1,input.length])
   let result
   try{result=await session.run({ids:x,past},['logits','present'])}finally{x.dispose()}
   past.dispose();past=result.present
   const logits=result.logits.data;let best=0
   for(let j=1;j<logits.length;j++)if(logits[j]>logits[best])best=j
   result.logits.dispose()
   if(best===1)break
   newIds.push(best);input=[best]
   if(first===undefined)first=Math.round(performance.now()-t)
  }
  return {text:tok.decode(newIds),tokens:newIds.length,first,ms:Math.round(performance.now()-t),route:'social'}
 }finally{past.dispose()}
}
self.onmessage=async({data})=>{
 if(busy)return
 busy=true
 try{await load();if(data.type==='ask'){const result=await socialAnswer(data.question);postMessage({type:'answer',id:data.id,...result})}}
 catch(e){postMessage({type:'error',id:data.id,error:String(e)})}finally{busy=false}
}
