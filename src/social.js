'use strict';
window.makeSocialConversation=function({enabled,status=()=>{}}={}){
 let worker=null,job=null,counter=0,ready=false,route=null
 if(enabled)import('./tiny/social-route.js?v=2').then(m=>route=m).catch(()=>{})
 function settle(result){
  if(!job)return
  const j=job;job=null;clearTimeout(j.timer);j.resolve(result)
 }
 function close(){
  if(worker){worker.terminate();worker=null;ready=false}
  settle({cancelled:true})
 }
 function failed(w){
  if(worker!==w)return
  settle({fallback:true})
  close()
 }
 function dispatch(){
  if(!ready||!job||job.sent)return
  job.sent=true
  try{worker.postMessage({type:'ask',id:job.id,passage:'',question:job.question})}
  catch{failed(worker)}
 }
 function prepare(){
  if(!enabled||worker||document.hidden)return
  try{
   const w=worker=new Worker('tiny/worker.js?v=2',{type:'module'})
   w.onmessage=({data})=>{
    if(worker!==w)return
    if(data.type==='ready'){ready=true;dispatch();return}
    if(data.type==='error'&&data.id==null){failed(w);return}
    if(!job||data.id!==job.id)return
    if(data.type==='answer'&&route?.validSocial(data.text))settle({text:data.text,ms:data.ms})
    else failed(w)
   }
   w.onerror=()=>failed(w)
   // Warm up silently, without blocking guide, speech or search initialization.
   w.postMessage({type:'load'})
  }catch{failed(worker)}
 }
 function cancel(){
  if(!job)return
  const sent=job.sent
  settle({cancelled:true})
  // A queued question can be dropped without discarding the preload.
  if(sent){close();prepare()}
 }
 function canHandle(text,kana){return !!route&&(route.isSocial(text)||(!/[?？]|[0-9０-９]/.test(text)&&kana&&route.isSocial(kana)))}
 function ask(question){
  cancel();prepare()
  if(!worker)return Promise.resolve({fallback:true})
  status('返答を考えています…')
  return new Promise(resolve=>{
   const id=++counter,timer=setTimeout(()=>failed(worker),20000)
   job={id,resolve,timer,question,sent:false}
   dispatch()
  })
 }
 return {canHandle,ask,prepare,cancel,close,get busy(){return !!job},get ready(){return ready}}
}
