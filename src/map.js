// Orthographic terrain and marker layout adapted from afjk/gyoen-guide.
// Geographic input is converted to metres exactly once. Height rows and
// texture rows both run south to north (including the canvas fallback).
window.makeMap = function makeMap(element, onSelect) {
  'use strict'
  const {min,max,cos,sin,PI,hypot,floor,ceil,abs,round} = Math
  const site = window.SITE, en = window.guideLang === 'en'
  const {width:widthM,height:heightM,cols,rows} = site.grid
  const kx = (cols-1)/widthM, ky = (rows-1)/heightM
  const unit = max(widthM,heightM)
  const clamp = (v,a,b) => min(b,max(a,v))
  const local = p => window.geo.toLocal(p)
  const anchors = site.points.map(p=>local(p.at))
  const data = site.map || {}
  const lines = key => (data[key] || []).map(path=>path.map(local))
  const paths = lines('paths'), water = lines('water'), buildings = lines('buildings')
  const landmarks=window.makeLandmarks?.(data.landmarks,buildings)||new Map()
  const trees = (data.trees || []).map(local)
  const bounds=[[0,0],[widthM,0],[widthM,heightM],[0,heightM]]
  const border=data.border?.length?data.border.map(local):bounds
  const elementOf = (tag, name, parent) => {
    const el = document.createElement(tag)
    el.className = name
    parent?.append(el)
    return el
  }
  element.classList.add('gm')
  const stage = elementOf('div','gm-stage',element)
  stage.tabIndex = 0
  stage.setAttribute('role','group')
  stage.setAttribute('aria-label',en ? '3D map. Drag to rotate, use two fingers to pan or zoom.' :
    '立体地図。ドラッグで回転、2本指で移動と拡大縮小')
  const base = elementOf('canvas','gm-surface',stage)
  let surface = elementOf('canvas','gm-surface',stage)
  const overlay = elementOf('canvas','gm-route',stage)
  const labels = elementOf('div','gm-pins',stage)
  const dot = elementOf('div','gm-location',stage)
  const cone = elementOf('div','gm-heading',dot)
  dot.hidden = cone.hidden = true
  const status = elementOf('div','gm-status',element)
  status.setAttribute('role','status')
  status.textContent = en?'Loading terrain…':'地形を読み込み中…'
  const control = name => elementOf('div','gm-control gm-'+name,element)
  function button(parent, title, icon, click) {
    const b=elementOf('button','',parent)
    b.type='button'
    b.title=title
    b.setAttribute('aria-label',title)
    b.innerHTML=icon
    b.onclick=click
    return b
  }
  const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg>'
  const north=button(control('compass'),en?'Face north':'北を上にする',
    '<svg viewBox="-20 -20 40 40" aria-hidden="true"><text x="0" y="-10" text-anchor="middle" font-size="10" font-weight="700" fill="#214c40">N</text><path d="M0 -8 7 5 0 2 -7 5Z" fill="#bd4c34"/><path d="M0 15 7 6 0 4 -7 6Z" fill="#254838"/></svg>',
    ()=>move({...view,yaw:0}))
  let showPins=true
  const pinTools=control('pin-tools')
  const pinToggle=button(pinTools,en?'Point markers':'地点番号を表示',
    icon('M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0z M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0z'),()=>{
      showPins=!showPins
      pinToggle.setAttribute('aria-pressed',showPins)
      update()
    })
  pinToggle.setAttribute('aria-pressed','true')
  const tools=control('zoom')
  button(tools,en?'Fit map':'全体を表示',icon('M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5'),()=>move(initial()))
  button(tools,en?'Zoom in':'拡大',icon('M4 12h16M12 4v16'),()=>zoom(1.4))
  button(tools,en?'Zoom out':'縮小',icon('M4 12h16'),()=>zoom(1/1.4))
  // Wait for a user request to fetch the same-origin photo tiles. The JPEG
  // files start in the north; both terrain renderers sample from the south.
  // Round shared tile edges once in canvas space so no seams show at zoom.
  const hasPhoto=['gsi','local'].includes(site.aerial?.type)&&site.aerial.tiles?.length>0
  const layers=control('layers')
  layers.hidden=!hasPhoto
  layers.setAttribute('role','group')
  layers.setAttribute('aria-label',en?'Map style':'地図の種類')
  const layerButtons=(hasPhoto?['illustration','aerial']:[]).map((key,i)=>{
    const text=(en?['Map','Aerial photo']:['絵地図','航空写真'])[i]
    const symbol=i?'M3 5h18v14H3z M3 17l6-7 5 6 3-3 4 4 M16 9h.1':'M2 5l6-3 8 3 6-3v17l-6 3-8-3-6 3z M8 2v17 M16 5v17'
    const b=button(layers,text,icon(symbol)+text,()=>setLayer(key))
    if(i&&site.aerial?.period)b.title=en?'Date near map center · '+(site.aerial.periodEn||site.aerial.period):
      '中心付近の撮影時期　'+site.aerial.period
    b.dataset.layer=key
    b.setAttribute('aria-pressed',!i)
    b.disabled=true
    return b
  })
  // Contours are a separate toggle and work with either basemap.
  const lineLabel=en?'Contours':'等高線'
  const contours=button(layers,lineLabel,lineLabel,()=>{
    showLines=!showLines
    contours.setAttribute('aria-pressed',showLines)
    applyContours()
  })
  contours.id='lines'
  contours.hidden=true
  contours.setAttribute('aria-pressed','false')
  const message=elementOf('div','gm-photo-note',element)
  message.setAttribute('role','status')
  message.hidden=true
  let photo,loading,request=0,isPhoto=false
  element.dataset.layer='illustration'
  async function loadPhoto(){
    const tiles=site.aerial.tiles
    const [west,south,east,north]=tiles[0].bounds
    const [x,n]=local([west,south]),[u,v]=local([east,north])
    const ratio=min((tiles[0].width||256)/(u-x),(tiles[0].height||256)/(v-n),3072/unit)
    const canvas=document.createElement('canvas')
    const w=canvas.width=max(1,round(widthM*ratio)),h=canvas.height=max(1,round(heightM*ratio))
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.setTransform(1,0,0,-1,0,0)
    let next=0
    await Promise.all(Array.from({length:min(6,tiles.length)},async()=>{
      while(next<tiles.length){
        const {src,bounds:[west,south,east,north]}=tiles[next++]
        if(!/^aerial\/[a-zA-Z0-9_-]+\.jpe?g$/i.test(src))throw Error('Invalid local photo path')
        const image=new Image()
        await new Promise((resolve,reject)=>{
          image.onload=resolve;image.onerror=reject;image.src=src
        })
        const [x,n]=local([west,south]),[u,v]=local([east,north])
        const left=round(x*w/widthM),right=round(u*w/widthM)
        const bottom=round(n*h/heightM),top=round(v*h/heightM)
        ctx.drawImage(image,left,-top,right-left,top-bottom)
      }
    }))
    // Only read back CPU pixels if WebGL is unavailable or lost.
    let bytes
    return {canvas,w,h,get pixels(){return bytes??=ctx.getImageData(0,0,w,h).data}}
  }
  async function setLayer(key){
    if(!hasPhoto||!['illustration','aerial'].includes(key))return false
    const id=++request
    const aerial=key==='aerial'
    clearTimeout(message.timer)
    message.hidden=true
    layers.setAttribute('aria-busy','false')
    if(aerial&&!photo){
      layers.setAttribute('aria-busy','true')
      message.textContent=en?'Loading aerial photo…':'航空写真を読み込み中…'
      message.hidden=false
      try{
        loading??=loadPhoto().finally(()=>{loading=null})
        photo=await loading
      }catch{
        if(id===request){
          layers.setAttribute('aria-busy','false')
          message.textContent=en?'Photo unavailable. Tap to retry.':'航空写真を読み込めません。再度お試しください。'
          message.timer=setTimeout(()=>{message.hidden=true;update()},5000)
          update()
        }
        return false
      }
      if(id!==request)return false
      layers.setAttribute('aria-busy','false')
      message.hidden=true
    }
    if(aerial!==isPhoto){
      isPhoto=aerial
      element.dataset.layer=key
      seasonal.hidden=isPhoto
      for(const b of layerButtons)b.setAttribute('aria-pressed',key===b.dataset.layer)
      repaint()
      element.dispatchEvent(new CustomEvent('guide-layer',{detail:{layer:key}}))
    }
    return true
  }
  const seasonal=control('seasons')
  seasonal.setAttribute('role','group')
  seasonal.setAttribute('aria-label',en?'Seasonal illustration':'季節のイメージ')
  const scaleBar=elementOf('div','gm-scale',element)
  const keys=['spring','summer','autumn','winter']
  const symbols=[
    '<g fill="#dc8298">'+Array.from({length:5},(_,i)=>'<path transform="rotate('+72*i+' 12 12)" d="M12 11Q5 6 10 1L12 3 14 1Q19 6 12 11"/>').join('')+'</g>',
    '<path fill="#659146" d="M3 19Q1 5 21 2Q21 22 5 20L16 7Z"/>',
    '<path fill="#de7f34" d="M11 23V18L3 17L6 15L1 9L7 10L6 4L10 7L12 1L14 7L18 4L17 10L23 9L18 15L21 17L13 18V23Z"/>',
    '<path stroke="#6399b8" fill="none" stroke-width="2" stroke-linecap="round" d="M12 2V22M3 7L21 17M3 17L21 7M9 4L12 7L15 4M9 20L12 17L15 20"/>'
  ]
  const months=Number(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tokyo',month:'numeric'}).format(new Date()))
  let seasonIndex=floor((months+9)%12/3),showLines=false
  const selectors=keys.map((key,i)=>{
    const label=en?['Spring','Summer','Fall','Winter'][i]:'春夏秋冬'[i]
    const b=button(seasonal,label,'<svg viewBox="0 0 24 24" aria-hidden="true">'+symbols[i]+'</svg>'+label,()=>season(key))
    b.dataset.season=key
    b.setAttribute('aria-pressed',i===seasonIndex)
    return b
  })
  function season(key) {
    const i=keys.indexOf(key)
    if(i<0||i===seasonIndex)return
    seasonIndex=i
    selectors.forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
    repaint()
  }
  // Closed land outline, including the vertical cross-section at the rim.
  function sampleLine(points,closed=false){
    const out=[]
    for(let i=0;i<points.length-(closed?0:1);i++){
      const [x,n]=points[i], [u,v]=points[(i+1)%points.length]
      const steps=clamp(ceil(hypot(x-u,n-v)/unit*320),1,500)
      for(let j=0;j<steps;j++)out.push([x+(u-x)*j/steps,n+(v-n)*j/steps])
    }
    if(points.length)out.push(closed?points[0]:points.at(-1))
    return out
  }
  const rim=sampleLine(border,true),photoRim=sampleLine(bounds,true)
  let routeStops,trail=[],selected=-1,fix=null,heading=null
  const markers=site.points.map((point,index)=>{
    const pin=elementOf('button','gm-pin',labels)
    pin.type='button'
    pin.dataset.index=index
    pin.textContent=index+1
    const name=(en&&point.en?.name)||point.name
    pin.setAttribute('aria-label',(index+1)+' '+name)
    pin.title=name
    const caption=elementOf('span','',pin)
    caption.textContent=name
    caption.hidden=pin.hidden=true
    pin.onclick=e=>{if(e.detail===0)onSelect(index)}
    return {pin,caption,index,x:0,y:0}
  })
  let heights,lo=0,hi=0,baseTexture,texture,atlas,geometry,flat=false,interval
  const meshStep=max(1,ceil(Math.sqrt(cols*rows/600000)))
  let W=0,H=0,S=1,frame=0,anim=0,settle,moving=false
  // Frame the actual outline, including stops, rather than the DEM rectangle.
  const yaw=landmarks.size?-.65:-.21,tilt=landmarks.size ? .69 : .91
  let left=Infinity,right=-Infinity,back=Infinity,front=-Infinity
  for(const [x,n] of border.concat(anchors)){
    const u=x*cos(yaw)+n*sin(yaw),d=x*sin(yaw)-n*cos(yaw)
    left=min(left,u);right=max(right,u);back=min(back,d);front=max(front,d)
  }
  const centerX=(left+right)/2,centerD=(back+front)/2
  const initial=()=>({
    x:centerX*cos(yaw)+centerD*sin(yaw),
    n:centerX*sin(yaw)-centerD*cos(yaw),
    yaw,tilt,zoom:1,overview:1
  })
  let view=initial()
  // Same southwest-to-northeast cell split as the two surface renderers.
  function elevation(x,n) {
    const i=clamp(x*kx,0,cols-1),j=clamp(n*ky,0,rows-1)
    const ix=min(cols-2,floor(i)),iy=min(rows-2,floor(j))
    const a=iy*cols+ix,u=i-ix,v=j-iy
    return u+v<=1?heights[a]*(1-u-v)+heights[a+1]*u+heights[a+cols]*v:
      heights[a+1+cols]*(u+v-1)+heights[a+cols]*(1-u)+heights[a+1]*(1-v)
  }
  const palette=[
    ['#d9e8ba','#b8cf88','#c9dec9','#96bab0',['#497a49','#689455','#91b85e','#ffb9c8','#f7d8cd']],
    ['#cae4a3','#92bb65','#8fcfc8','#579d96',['#27573c','#306d44','#438350','#5f973d','#79ab51']],
    ['#f1dfae','#c7b971','#add1c6','#648d84',['#497045','#a29332','#e39835','#c85630','#df752f']],
    ['#e5e3c8','#c5d3b7','#b8d9df','#8bb5bf',['#39654e','#6f8874','#ac9873','#c5b48d','#aa8965']]
  ]
  function polygon(ctx,points,fill,stroke,line=1) {
    if(!points.length)return
    ctx.beginPath()
    points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y))
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.lineWidth=line;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  // No synthetic roads or structures.
  function paintTexture() {
    const ratio=min(1600/unit,8), canvas=document.createElement('canvas')
    const w=canvas.width=max(8,round(widthM*ratio)),h=canvas.height=max(8,round(heightM*ratio))
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const [light,dark,waterLight,waterDark]=palette[seasonIndex]
    let seed=442157
    const random=()=>((seed=seed*16807%2147483647)/2147483647)
    ctx.scale(w/widthM,h/heightM)
    polygon(ctx,border,light);ctx.clip()
    for(let i=0;i<210;i++){
      const x=random()*widthM,y=random()*heightM,r=(.025+random()*.21)*unit
      const c=ctx.createRadialGradient(x,y,0,x,y,r)
      c.addColorStop(0,dark+'88');c.addColorStop(1,dark+'00')
      ctx.fillStyle=c;ctx.fillRect(x-r,y-r,2*r,2*r)
    }
    ctx.lineJoin=ctx.lineCap='round'
    const ink=clamp(unit/230,1.5,6)
    for(const shape of water){
      const grad=ctx.createLinearGradient(0,0,widthM,heightM)
      grad.addColorStop(0,waterLight);grad.addColorStop(.5,waterDark);grad.addColorStop(1,waterLight)
      polygon(ctx,shape,grad,'#607d4d',ink)
      ctx.save();ctx.clip()
      polygon(ctx,shape,null,'#335e5866',ink*3)
      for(let i=0;i<900;i++){
        const x=random()*widthM,n=random()*heightM
        polygon(ctx,[[x,n],[x+random()*ink*4,n]],null,'#ffffff59',.35*ink)
      }
      ctx.restore()
    }
    for(const [r,c] of [[2.1,'#957d5444'],[1.65,'#fffae3'],[1.25,'#f1deba']]){
      for(const path of paths)polygon(ctx,path,null,c,r*ink)
    }
    for(const [x,n] of trees){
      ctx.fillStyle='#384d283d'
      ctx.beginPath();ctx.ellipse(x+ink*.8,n-ink*.5,ink*1.6,ink*.9,0,0,PI*2);ctx.fill()
    }
    const image=ctx.getImageData(0,0,w,h)
    const pixels=image.data
    const dx=1/kx,dy=1/ky
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=(j*w+i)*4
      if(!pixels[k+3])continue
      const x=(i+.5)*widthM/w,n=(j+.5)*heightM/h
      const a=(elevation(x+dx,n)-elevation(x-dx,n))/(2*dx)
      const b=(elevation(x,n+dy)-elevation(x,n-dy))/(2*dy)
      const normal=(1+.96*a-.72*b)/Math.sqrt(1+a*a+b*b)
      const light=.33+.67*clamp(normal,.18,1.18)+.049*(random()-.5)
      pixels[k]*=light;pixels[k+1]*=light;pixels[k+2]*=light
    }
    ctx.putImageData(image,0,0)
    return {canvas,w,h,pixels}
  }
  function paintCrowns(){
    const sheet=document.createElement('canvas')
    const colors=palette[seasonIndex][4]
    const g=sheet.getContext('2d')
    sheet.width=96*colors.length;sheet.height=96
    let seed=335260
    const rand=()=>((seed=seed*16807%2147483647)/2147483647)
    colors.forEach((color,index)=>{
      const base=color.slice(1).match(/../g).map(t=>parseInt(t,16))
      const shade=v=>'rgb('+base.map(n=>round(v>0?n+(255-n)*v:n*(1+v))).join(',')+')'
      g.save();g.translate(96*index+48,48)
      g.fillStyle=shade(-.42);g.beginPath();g.arc(0,1,34,0,2*PI);g.fill()
      for(let i=0;i<21;i++){
        const a=i*2.4,r=i<12?27+rand()*3:rand()*22
        const x=r*cos(a),y=r*sin(a),radius=10+rand()*6
        const v=.04-x*.004-y*.009+rand()*.12-.06
        const gradient=g.createLinearGradient(x-4,y-radius,x+5,y+radius)
        gradient.addColorStop(0,shade(v+.2));gradient.addColorStop(1,shade(v-.32))
        g.fillStyle=gradient;g.beginPath();g.arc(x,y,radius,0,2*PI);g.fill()
        for(let q=0;q<29;q++){
          const u=rand()*2*PI,k=Math.sqrt(rand())*radius
          const X=x+cos(u)*k,Y=y+sin(u)*k
          g.fillStyle=shade(v+.09+rand()*.32-.25+(y-Y)*.015)
          g.beginPath();g.arc(X,Y,1+rand()*2.3,0,2*PI);g.fill()
        }
      }
      g.restore()
    })
    return sheet
  }
  // WebGL and software use a shared orthographic camera and elevation field.
  function hardware(gl){
    const program=gl.createProgram()
    const shader=(type,body)=>{
      const s=gl.createShader(type)
      gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+body)
      gl.compileShader(s)
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
      gl.attachShader(program,s)
      gl.deleteShader(s)
    }
    shader(gl.VERTEX_SHADER,`
      uniform highp sampler2D dem;
      uniform vec2 size;
      uniform vec4 camera;
      uniform vec3 origin;
      uniform vec3 scale;
      out vec2 uv;
      void main(){
        ivec2 dim=textureSize(dem,0);
        ivec2 index=ivec2(gl_VertexID%dim.x,gl_VertexID/dim.x);
        uv=vec2(index)/vec2(dim-1);
        vec2 p=uv*size-origin.xy;
        float h=texelFetch(dem,index,0).r-origin.z;
        float x=camera.y*p.x+camera.x*p.y;
        float d=camera.x*p.x-camera.y*p.y;
        gl_Position=vec4(vec3(x,camera.w*h-camera.z*d,-d*camera.w-h*camera.z)*scale,1.);
      }
    `)
    shader(gl.FRAGMENT_SHADER,`
      uniform sampler2D ink;
      in vec2 uv;
      out vec4 color;
      void main(){
        color=texture(ink,uv);
        if(color.a<.5)discard;
      }
    `)
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.enable(gl.DEPTH_TEST)
    const loc=k=>gl.getUniformLocation(program,k)
    for(const [id,name,filter] of [[0,'dem',gl.NEAREST],[1,'ink',gl.LINEAR_MIPMAP_LINEAR]]){
      gl.activeTexture(gl.TEXTURE0+id)
      gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,id?gl.LINEAR:gl.NEAREST)
      gl.uniform1i(loc(name),id)
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,cols,rows,0,gl.RED,gl.FLOAT,heights)
    gl.uniform2f(loc('size'),widthM,heightM)
    // Keep the original DEM for sampling, but bound index memory and draw
    // cost for very large imported rasters. Preserve both edge vertices.
    const step=meshStep
    const nx=ceil((cols-1)/step)+1,ny=ceil((rows-1)/step)+1
    const count=gl.createBuffer(),length=(ny-1)*(2*nx+1)
    const indexes=new Uint32Array(length)
    let j=0
    for(let row=0;row<rows-1;row+=step){
      for(let i=0;i<nx;i++){
        const offset=min(i*step,cols-1)
        indexes[j++]=row*cols+offset
        indexes[j++]=min(row+step,rows-1)*cols+offset
      }
      indexes[j++]=0xffffffff
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,count)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indexes,gl.STATIC_DRAW)
    if(gl.getError()!==gl.NO_ERROR)throw Error('Terrain buffer')
    let last
    return ratio=>{
      if(last!==texture){
        gl.activeTexture(gl.TEXTURE1)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texture.canvas)
        gl.generateMipmap(gl.TEXTURE_2D);last=texture
      }
      resize(surface,ratio)
      gl.viewport(0,0,surface.width,surface.height)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniform4f(loc('camera'),sin(view.yaw),cos(view.yaw),sin(view.tilt),cos(view.tilt))
      gl.uniform3f(loc('origin'),view.x,view.n,view.h)
      gl.uniform3f(loc('scale'),2*S/W,2*S/H,1/(hypot(widthM,heightM)+hi-lo+1))
      gl.drawElements(gl.TRIANGLE_STRIP,length,gl.UNSIGNED_INT,0)
    }
  }
  function software(){
    const ctx=surface.getContext('2d')
    let image
    // Front-to-back column scans clip far hills at the nearest skyline.
    return ratio=>{
      const dpr=moving?min(.83,660/W):min(ratio,1700/W,1700/H)
      resize(surface,dpr)
      const w=surface.width,h=surface.height
      if(image?.width!==w||image?.height!==h)image=ctx.createImageData(w,h)
      const out=image.data
      out.fill(0)
      const {pixels,w:tw,h:th}=texture
      const cy=cos(view.yaw),sy=sin(view.yaw),ct=cos(view.tilt),st=sin(view.tilt)
      const s=S*dpr,du=abs(sy)<1e-9?1e9:1/sy,dv=abs(cy)<1e-9?1e9:1/cy
      const step=(moving?.96:.54)/s
      for(let px=0;px<w;px++){
        const u=(px+.5-w/2)/s,x0=view.x+cy*u,n0=view.n+sy*u
        const ax=-x0*du,bx=(widthM-x0)*du,an=n0*dv,bn=(n0-heightM)*dv
        const start=min(max(ax,bx),max(an,bn),(.5*h/s+(hi-view.h)*ct)/st+step)
        const end=max(min(ax,bx),min(an,bn),(-.5*h/s+(lo-view.h)*ct)/st-step)
        let last=h,gap=true
        for(let d=start;d>=end&&last>0;d-=step){
          const x=clamp(x0+sy*d,0,widthM),n=clamp(n0-cy*d,0,heightM)
          const idx=4*(min(th-1,floor(n*th/heightM))*tw+min(tw-1,floor(x*tw/widthM)))
          if(pixels[idx+3]<128){gap=true;continue}
          const top=max(0,round(h*.5+s*(st*d-ct*(elevation(x,n)-view.h))))
          if(top>=last)continue
          for(let j=top,p=(j*w+px)*4;j<(gap?top+1:last);j++,p+=4){
            out[p]=pixels[idx];out[p+1]=pixels[idx+1];out[p+2]=pixels[idx+2];out[p+3]=255
          }
          last=top;gap=false
        }
      }
      ctx.putImageData(image,0,0)
    }
  }
  function useCanvas(){
    const old=surface
    surface=elementOf('canvas','gm-surface')
    old.replaceWith(surface)
    geometry=software()
    update()
  }
  function setupRenderer(){
    try{
      const gl=surface.getContext('webgl2',{alpha:true,antialias:true})
      if(gl){
        surface.addEventListener('webglcontextlost',useCanvas,{once:true})
        return hardware(gl)
      }
      return software()
    }catch{useCanvas();return geometry}
  }
  function project([x,n],height=elevation(x,n)){
    x-=view.x;n-=view.n
    const d=sin(view.yaw)*x-cos(view.yaw)*n
    return [W/2+S*(cos(view.yaw)*x+sin(view.yaw)*n),
      H/2+S*(d*sin(view.tilt)-(height-view.h)*cos(view.tilt))]
  }
  function resize(canvas,ratio){
    const w=max(1,round(W*ratio)),h=max(1,round(H*ratio))
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  }
  function layer(canvas,ratio){
    resize(canvas,ratio)
    const ctx=canvas.getContext('2d')
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,W,H)
    ctx.lineJoin=ctx.lineCap='round'
    return ctx
  }
  function drawRim(ctx) {
    const edge=(isPhoto?photoRim:rim).map(p=>project(p)),thickness=unit*.036*S*cos(view.tilt)
    polygon(ctx,edge.map(([x,y])=>[x,y+thickness]),'#9a8056')
    for(let i=1;i<edge.length;i++){
      const [x,y]=edge[i-1],[u,v]=edge[i]
      if(max(x,u)<0||min(x,u)>W)continue
      const shade=(v-y)*(u-x)>0
      let h=0
      for(const [end,col] of [[.18,'#788f47'],[.4,shade?'#b68c5d':'#a07950'],[.83,shade?'#dbb77d':'#c6a16e'],[1,'#96714c']]){
        const z=end*thickness
        polygon(ctx,[[x,y+h],[u,v+h],[u,v+z],[x,y+z]],col,col,.65);h=z
      }
    }
    polygon(ctx,edge,'#a5c379')
  }
  const clearances=[]
  function drawObjects(ctx) {
    const lift=S*cos(view.tilt)
    const visible=[]
    for(const [i,location] of trees.entries()){
      const [x,y]=project(location),r=clamp(unit/120,2.8,6)*(.75+(i*13%17)/34)
      const margin=r*S*3.2
      if(x < -margin||x>W+margin||y < -margin||y>H+margin)continue
      visible.push({x,y,r,i})
    }
    for(const [index,building] of buildings.entries()){
      const corners=building.map(p=>project(p))
      const y=max(...corners.map(p=>p[1]))
      const landmark=landmarks.get(index)
      visible.push({corners,y,landmark})
    }
    visible.sort((a,b)=>a.y-b.y)
    for(const {x,y,r,i,corners,landmark} of visible){
      if(landmark){landmark(ctx,project,elevation,view,S,moving);continue}
      if(corners){
        const h=clamp(unit*.012,3.5,8)*lift
        const roof=corners.map(([x,y])=>[x,y-h])
        const sides=[]
        for(let i=0;i<corners.length;i++){
          const j=(i+1)%corners.length
          const [x,y]=corners[i],[u,v]=corners[j]
          sides.push({y:y+v,shape:[corners[i],corners[j],roof[j],roof[i]],color:(x-u)*(y-v)>0?'#ebd9b9':'#fff6de'})
        }
        for(const s of sides.sort((a,b)=>a.y-b.y))polygon(ctx,s.shape,s.color,'#89765b',.7)
        polygon(ctx,roof,'#4a6665','#344e4d',.8)
        const center=roof.reduce(([a,b],[x,y])=>[a+x/roof.length,b+y/roof.length],[0,0])
        polygon(ctx,roof.map(([x,y])=>[x*.78+center[0]*.22,y*.78+center[1]*.22-h*.1]),'#78918a')
      }else{
        const radius=r*S,cy=y-r*lift*1.44
        if(radius>3){ctx.fillStyle='#74503a';ctx.fillRect(x-radius*.09,cy,radius*.18,y-cy)}
        ctx.drawImage(atlas,(i*7%5)*96,0,96,96,x-radius*1.1,cy-radius*1.17,radius*2.2,radius*2.28)
      }
    }
  }
  function drawRoute(ctx){
    if(trail.length<2)return
    const path=trail.map(p=>project(p))
    polygon(ctx,path,null,'#fffff0',7)
    polygon(ctx,path,null,'#c34230',4)
    let distance=0
    for(let i=1;i<path.length;i++){
      const [x,y]=path[i],[a,b]=path[i-1]
      const d=hypot(x-a,y-b)
      distance+=d
      if(distance<54||d<.01)continue
      const u=4*(x-a)/d,v=4*(y-b)/d
      polygon(ctx,[[x-u-v*.62,y-v+u*.62],[x,y],[x-u+v*.62,y-v-u*.62]],null,'#fff5db',1.75)
      distance=0
    }
    for(const [x,y] of [path.at(-1),path[0]]){
      ctx.beginPath();ctx.arc(x,y,5.5,0,2*PI)
      ctx.fillStyle='#fff';ctx.fill();ctx.lineWidth=2.5;ctx.strokeStyle='#bb3524';ctx.stroke()
    }
  }
  function setHeading(degrees){
    heading=Number.isFinite(degrees)?degrees:null
    cone.hidden=heading===null
    if(heading!==null){
      const a=heading*PI/180+view.yaw
      cone.style.transform='rotate('+Math.atan2(sin(a),cos(a)*sin(view.tilt))+'rad)'
    }
  }
  function drawLocation(){
    if(!fix){dot.hidden=true;return null}
    const [x,y]=project([fix.x,fix.north])
    dot.hidden=x<0||y<0||x>W||y>H
    if(dot.hidden)return null
    dot.style.transform='translate('+x+'px,'+y+'px)'
    const diameter=clamp(2*fix.accuracy*S||0,0,4*max(W,H))
    dot.style.width=diameter+'px'
    dot.style.height=diameter*sin(view.tilt)+'px'
    setHeading(heading)
    return [x,y]
  }
  let controls=[]
  function measure(){
    const root=element.getBoundingClientRect()
    controls=[north,tools,seasonal,scaleBar,status,layers,message,pinTools].filter(el=>!el.hidden).map(el=>{
      const r=el.getBoundingClientRect()
      return [r.left-root.left,r.top-root.top,r.right-root.left,r.bottom-root.top]
    })
  }
  function drawPins(ctx) {
    const gap=W>550?35:30,half=gap/2
    const location=drawLocation(), visible=[]
    function contain(p){
      p.x=clamp(p.x,half,W-half);p.y=clamp(p.y,half,H-half)
      for(const [l,t,r,b] of controls){
        if(p.x<=l-half||p.x>=r+half||p.y<=t-half||p.y>=b+half)continue
        const x=(p.x>W/2?l-half:r+half),y=(p.y>H/2?t-half:b+half)
        if(abs(p.x-x)<abs(p.y-y)&&x>half&&x<W-half)p.x=x
        else p.y=clamp(y,half,H-half)
      }
    }
    for(const p of markers){
      const [sx,sy]=project(anchors[p.index])
      p.pin.hidden=sx<0||sx>W||sy<0||sy>H||!showPins||
        (p.index!==selected&&!!routeStops&&!routeStops.has(site.points[p.index].id))
      if(p.pin.hidden)continue
      p.sx=sx;p.sy=sy;p.x=sx;p.y=sy
      contain(p)
      visible.push(p)
    }
    // Spread dense labels without moving the mapped stop. Leader lines connect
    // displaced badges to the original position, including in GPS mode.
    for(let pass=0;pass<24;pass++){
      let stable=true
      for(let i=0;i<visible.length;i++){
        const a=visible[i]
        for(let j=0;j<i;j++){
          const b=visible[j],dx=b.x-a.x,dy=b.y-a.y,d=hypot(dx,dy)
          if(d>=gap-.08)continue
          stable=false
          const m=(gap-d)/2,u=d?dx/d:1,v=d?dy/d:0
          b.x+=u*m;b.y+=v*m;a.x-=u*m;a.y-=v*m
        }
        // Keep the actual tower visible beneath nearby point numbers.
        for(const [x,top,bottom,r] of clearances){
          const q=clamp(a.y,top,bottom),dx=a.x-x,dy=a.y-q,d=hypot(dx,dy)
          const radius=r+half+2
          if(d<radius){
            a.x=x+(d?dx*radius/d:radius)
            a.y=q+(d?dy*radius/d:0)
            stable=false
          }
        }
        if(location){
          const dx=a.x-location[0],dy=a.y-location[1],d=hypot(dx,dy)
          if(d<27){
            a.x=location[0]+(d?dx*27/d:0)
            a.y=location[1]+(d?dy*27/d:-27)
            stable=false
          }
        }
        contain(a)
      }
      if(stable)break
    }
    for(const p of visible){
      if(hypot(p.sx-p.x,p.sy-p.y)>half-2){
        // Stop the pointer at the edge of a large model rather than
        // drawing a line through its roof.
        let start=[p.sx,p.sy]
        for(const [x,top,bottom,r] of clearances){
          const near=[x,clamp(p.sy,top,bottom)]
          if(hypot(p.sx-x,p.sy-near[1])>r)continue
          const u=p.x-near[0],v=p.y-near[1],scale=min(1,r*.84/max(.1,hypot(u,v)))
          start=[x+scale*u,near[1]+scale*v]
        }
        const points=[start,[p.x,p.y]]
        polygon(ctx,points,null,'#fff',3)
        polygon(ctx,points,null,'#355543',1)
      }
      p.pin.style.transform='translate('+p.x+'px,'+p.y+'px) translate(-50%,-50%)'
      p.pin.setAttribute('aria-pressed',selected===p.index)
      const halfWidth=min(W*.225,110,14+Array.from(p.caption.textContent).length*(en?4:7))
      p.caption.hidden=true
      if(selected!==p.index||moving)continue
      const side=halfWidth+half+6
      for(const [dx,dy] of [[0,-39],[side,0],[-side,0],[0,39]]){
        const x=p.x+dx,y=p.y+dy
        if(x<halfWidth||x>W-halfWidth||y<16||y>H-16||
          controls.some(([l,t,r,b])=>x+halfWidth>l&&x-halfWidth<r&&y-16<b&&y+16>t)||
          visible.some(q=>q!==p&&abs(x-q.x)<halfWidth+half&&abs(y-q.y)<gap)||
          clearances.some(([cx,top,bottom,r])=>abs(cx-x)<r+halfWidth&&y+16>top-r&&y-16<bottom+r)||
          (location&&abs(location[0]-x)<halfWidth+10&&abs(location[1]-y)<28))continue
        p.caption.hidden=false
        p.caption.style.transform='translate('+dx+'px,'+(dy+39)+'px)'
        break
      }
    }
  }
  const baseScale=()=>max(.0001,min(
    (W-50)/max(1,right-left),
    (H-(hasPhoto?min(96,H*.31):76))/max(1,(front-back)*sin(tilt)+cos(tilt)*(hi-lo+.04*unit))))
  function render(){
    frame=0
    if(!geometry||!texture||!W||!H)return
    S=baseScale()*view.zoom
    // Leave more room for the seasonal toolbar at the bottom in overview.
    const blend=view.overview*min(1,1/view.zoom)
    view.h=(1-blend)*elevation(view.x,view.n)+blend*((hi+lo)/2-(hasPhoto?0:14)/S/cos(tilt))
    const ratio=min(devicePixelRatio||1,2,2200/max(W,H))
    drawRim(layer(base,ratio))
    geometry(ratio)
    const ctx=layer(overlay,ratio)
    clearances.length=0
    for(const landmark of landmarks.values())if(landmark.center){
      const [x,y]=project(landmark.center)
      const rise=isPhoto?0:(landmark.height||33)*S*cos(view.tilt)
      clearances.push([x,y-rise,y,clamp(14*S,12,min(W,H)*.29)])
    }
    // Keep the walking line on the ground, behind tall structures.
    drawRoute(ctx)
    if(!isPhoto)drawObjects(ctx)
    const target=(W<340?34:59)/S
    const unitScale=10**floor(Math.log10(target)),multiple=target/unitScale
    const metres=unitScale*(multiple>=5?5:multiple>=2?2:1)
    scaleBar.style.setProperty('--metres',metres*S+'px')
    const label=Number(metres.toPrecision(3))+' m'
    if(scaleBar.textContent!==label)scaleBar.textContent=label
    north.firstElementChild.style.transform='rotate('+view.yaw+'rad)'
    measure()
    drawPins(ctx)
  }
  function update(fast=false){
    clearTimeout(settle);moving=fast
    if(fast)settle=setTimeout(()=>update(),120)
    if(!frame)frame=requestAnimationFrame(render)
  }
  // Trace the same pair of triangles used by the terrain mesh. Draw on a
  // copy only while enabled, so switching off restores the untouched image.
  function withContours({canvas:source,w,h}){
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(source,0,0)
    ctx.globalCompositeOperation='source-atop'
    ctx.lineCap='round'
    ctx.beginPath()
    const dx=w/(cols-1),dy=h/(rows-1)
    function triangle(x,y,u,v,a,b,c){
      // Vertices (x,y,a), (u,y,b), (x,v,c). Count a shared edge once.
      const top=max(a,b,c)
      for(let z=(floor(min(a,b,c)/interval)+1)*interval;z<=top;z+=interval){
        const horizontal=(a<z)!==(b<z),vertical=(a<z)!==(c<z)
        if(horizontal)ctx.moveTo(x+(u-x)*(z-a)/(b-a),y)
        if(vertical){
          const ny=y+(v-y)*(z-a)/(c-a)
          if(horizontal)ctx.lineTo(x,ny)
          else ctx.moveTo(x,ny)
        }
        if(!horizontal||!vertical){
          const t=(z-b)/(c-b)
          ctx.lineTo(u+(x-u)*t,y+(v-y)*t)
        }
      }
    }
    for(let j=0;j<rows-1;j+=meshStep){
      const k=min(j+meshStep,rows-1)
      for(let i=0;i<cols-1;i+=meshStep){
        const l=min(i+meshStep,cols-1)
        const b=heights[j*cols+l],c=heights[k*cols+i]
        triangle(i*dx,j*dy,l*dx,k*dy,heights[j*cols+i],b,c)
        triangle(l*dx,k*dy,i*dx,j*dy,heights[k*cols+l],c,b)
      }
    }
    const line=max(1.4,max(w,h)/790)
    ctx.lineWidth=line*2;ctx.strokeStyle='#fff6dc9c';ctx.stroke()
    ctx.lineWidth=line;ctx.strokeStyle='#662c13ce';ctx.stroke()
    let bytes
    return {canvas,w,h,get pixels(){return bytes??=ctx.getImageData(0,0,w,h).data}}
  }
  function applyContours(){
    texture=showLines?withContours(baseTexture):baseTexture
    update()
  }
  function repaint(){
    if(!heights)return
    baseTexture=isPhoto?photo:paintTexture()
    if(!isPhoto)atlas=paintCrowns()
    applyContours()
  }
  function move(to) {
    cancelAnimationFrame(anim)
    const from={...view},start=performance.now()
    to.yaw+=round((from.yaw-to.yaw)/(2*PI))*2*PI
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){view=to;update();return}
    function animate(now) {
      const t=clamp((now-start)/450,0,1),k=t*t*(3-2*t)
      for(const key of ['x','n','tilt','yaw','zoom','overview'])view[key]=from[key]+(to[key]-from[key])*k
      update(t<1)
      if(t<1)anim=requestAnimationFrame(animate)
    }
    anim=requestAnimationFrame(animate)
  }
  function framePoint(x,n,span){
    const z=min(W,H)/(span*baseScale())
    move({...view,x,n,tilt:max(1.08,view.tilt),zoom:clamp(z,1.4,100),overview:0})
  }
  function focus(index){
    if(!anchors[index])return
    selected=index
    const [x,n]=anchors[index]
    const tower=!isPhoto&&[...landmarks.values()].find(l=>l.center&&hypot(x-l.center[0],n-l.center[1])<24)
    if(tower){
      const span=clamp(unit*.16,72,92),zoom=clamp(min(W,H)/(span*baseScale()),1.4,100)
      const [cx,cn]=tower.center
      const offset=(tower.height||33)*.72,side=min(7,span*.08)
      move({x:cx-sin(yaw)*offset+cos(yaw)*side,n:cn+cos(yaw)*offset+sin(yaw)*side,
        yaw,tilt:.48,zoom,overview:0})
    }else framePoint(x,n,clamp(unit*.32,40,240))
  }
  function setRoute(route){
    routeStops=route?.stops?new Set(route.stops.map(s=>s.point)):null
    trail=route?sampleLine(route.path.map(local)):[]
    selected=-1
    move(initial())
  }
  function setLocation(position){
    fix=position&&position.x>=0&&position.x<=widthM&&position.north>=0&&position.north<=heightM?{...position}:null
    if(!fix)dot.hidden=true
    if(!moving)update()
  }
  function centerLocation(){
    if(fix)framePoint(fix.x,fix.north,clamp(max(fix.accuracy*4||0,70),54,140))
  }
  function pan(dx,dy){
    const a=dx/S,b=dy/S/sin(view.tilt)
    view.x=clamp(view.x-a*cos(view.yaw)-b*sin(view.yaw),0,widthM)
    view.n=clamp(view.n-a*sin(view.yaw)+b*cos(view.yaw),0,heightM)
  }
  function zoom(factor){
    cancelAnimationFrame(anim)
    view.zoom=clamp(view.zoom*factor,.55,100)
    update(true)
  }
  const pointers=new Map()
  let tap=null
  function pair(){
    const [a,b]=pointers.values()
    return [(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2,hypot(a.clientX-b.clientX,a.clientY-b.clientY)]
  }
  stage.onpointerdown=e=>{
    cancelAnimationFrame(anim)
    stage.setPointerCapture(e.pointerId)
    tap=!pointers.size&&e.button===0?e:null
    pointers.set(e.pointerId,e)
  }
  const nearTap=e=>tap&&hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)<(e.pointerType==='mouse'?4:8)
  stage.onpointermove=e=>{
    const old=pointers.get(e.pointerId)
    if(!old||nearTap(e))return
    tap=null
    if(pointers.size===2){
      const [x,y,d]=pair()
      pointers.set(e.pointerId,e)
      const [u,v,r]=pair()
      pan(u-x,v-y)
      zoom(r/max(d,1))
    }else{
      const dx=e.clientX-old.clientX,dy=e.clientY-old.clientY
      pointers.set(e.pointerId,e)
      if(e.shiftKey||e.buttons===2)pan(dx,dy)
      else{view.yaw-=dx*.008;view.tilt=clamp(view.tilt+dy*.007,.25,1.56)}
      update(true)
    }
  }
  function release(e){
    if(pointers.delete(e.pointerId)){tap=null;update()}
  }
  stage.onpointercancel=stage.onlostpointercapture=release
  stage.onpointerup=e=>{
    const pin=nearTap(e)&&tap.target.closest('.gm-pin')
    release(e)
    if(pin)onSelect(Number(pin.dataset.index))
  }
  stage.onwheel=e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.0018))}
  stage.oncontextmenu=e=>e.preventDefault()
  stage.onkeydown=e=>{
    if(e.target!==stage)return
    const commands={ArrowLeft:[1,0],ArrowRight:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}
    if(!Object.hasOwn(commands,e.key))return
    e.preventDefault()
    cancelAnimationFrame(anim)
    const [x,y]=commands[e.key]
    if(e.shiftKey)pan(30*x,30*y)
    else{view.yaw+=.12*x;view.tilt=clamp(view.tilt+.1*y,.25,1.56)}
    update(true)
  }
  function measureStage(){
    W=element.clientWidth;H=element.clientHeight
    update()
  }
  new ResizeObserver(measureStage).observe(element)
  measureStage()
  const ready=(async()=>{
    let failed=false
    try{
      const res=await fetch('./elevation.bin')
      if(!res.ok)throw Error('Missing terrain')
      heights=new Float32Array(await res.arrayBuffer())
      if(heights.length!==cols*rows)throw Error('Invalid elevation grid dimensions')
      lo=Infinity;hi=-Infinity
      for(const z of heights){
        if(!Number.isFinite(z))throw Error('Missing height')
        lo=min(z,lo);hi=max(z,hi)
      }
    }catch{
      failed=true;lo=hi=0;heights=new Float32Array(cols*rows)
    }
    flat=failed||site.terrain?.type==='flat'
    status.hidden=!flat
    if(flat)status.textContent=failed?(en?'Flat map · terrain unavailable':'地形の読込失敗・平面表示'):
      (en?'Flat map':'標高なし・平面表示')
    interval=hi-lo>120?10:hi-lo>50?5:hi-lo>12?2:1
    contours.title=en?'Contours at '+interval+' m intervals':interval+' m 間隔の等高線'
    contours.hidden=flat||lo===hi
    layers.hidden=!hasPhoto&&contours.hidden
    geometry=setupRenderer()
    repaint()
    if(hasPhoto){
      for(const b of layerButtons)b.disabled=false
      if(new URLSearchParams(location.search).get('layer')==='aerial')await setLayer('aerial')
    }
    return !failed
  })()
  return {ready,focus,setLayer,overview(){selected=-1;move(initial())},route:setRoute,setLocation,setHeading,
    centerLocation,zoom,season,elevation(index){
      return heights&&!flat&&anchors[index]?elevation(...anchors[index]):null
    }}
}
