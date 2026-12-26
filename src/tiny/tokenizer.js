// GPT-2 style byte-level BPE; no network dependency. Hugging Face tokenizer.json supplied locally.
export function makeTokenizer(spec){
 const bytes=[],unmap=new Map(), enc=new TextEncoder(),dec=new TextDecoder()
 const keep=new Set([...Array(94)].map((_,i)=>i+33).concat([...Array(12)].map((_,i)=>i+161),[...Array(82)].map((_,i)=>i+174)))
 let extra=0
 for(let i=0;i<256;i++){const s=String.fromCodePoint(keep.has(i)?i:256+extra++);bytes.push(s);unmap.set(s,i)}
 const vocab=spec.model.vocab,rev=Object.fromEntries(Object.entries(vocab).map(([k,v])=>[v,k]))
 const rank=new Map(spec.model.merges.map((x,i)=>[Array.isArray(x)?x.join(' '):x,i]))
 const regex=/'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu
 const cache=new Map()
 function piece(s){
  if(cache.has(s))return cache.get(s)
  let seq=Array.from(enc.encode(s),b=>bytes[b])
  while(seq.length>1){
   let best=Infinity,left,right
   for(let i=0;i<seq.length-1;i++){const r=rank.get(seq[i]+' '+seq[i+1]);if(r!==undefined&&r<best){best=r;left=seq[i];right=seq[i+1]}}
   if(best===Infinity)break
   const merged=[]
   for(let i=0;i<seq.length;i++){if(seq[i]===left&&seq[i+1]===right){merged.push(left+right);i++}else merged.push(seq[i])}
   seq=merged
  }
  const ids=seq.map(s=>vocab[s]??0)
  if(cache.size<4096)cache.set(s,ids)
  return ids
 }
 return {encode(text){return Array.from(text.matchAll(regex),m=>piece(m[0])).flat()},decode(ids){return dec.decode(Uint8Array.from(ids.filter(i=>i>1).flatMap(i=>Array.from(rev[i]||'',c=>unmap.get(c)??63))))}}
}
