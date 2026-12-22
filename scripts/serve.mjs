import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname,resolve,sep} from 'node:path'

const types={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.html':'text/html; charset=utf-8','.txt':'text/plain; charset=utf-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.json':'application/json'}
export function serve(port=8000){
  const root=resolve(import.meta.dirname,'../dist')
  const server=createServer(async(req,res)=>{
    try{
      const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
      const file=resolve(root,'.'+(path==='/'?'/index.html':path))
      if(!file.startsWith(root+sep)||!(await stat(file)).isFile())throw Error()
      res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-cache'})
      createReadStream(file).on('error',()=>res.destroy()).pipe(res)
    }catch{res.writeHead(404).end()}
  })
  return server.listen(port,'127.0.0.1')
}
if(import.meta.main){
  const s=serve(Number(process.argv[2]||8000))
  s.once('listening',()=>console.log('http://127.0.0.1:'+s.address().port+'/'))
}
