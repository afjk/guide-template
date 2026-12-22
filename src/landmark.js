// Diagrammatic, not a survey. The tower group and relative heights follow
// 松本城管理課「松本城」2026 p.2. The supplied building outline anchors it
// to the local map. Dimensions are in metres, with north along the Y axis.
window.makeLandmarks = function makeLandmarks(items,buildings) {
  'use strict'
  const {sin,cos,min,max,floor,ceil,round,abs} = Math
  const result=new Map()
  for(const {type,building} of items||[]){
    if(!buildings[building]?.length)continue
    const ring=buildings[building]
    const xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1])
    if(type==='red-bridge'||type==='castle-gate'||type==='timber-gate'){
      const center=[(min(...xs)+max(...xs))*.5,(min(...ys)+max(...ys))*.5]
      const local=ring.map(([x,y])=>[x-center[0],y-center[1]])
      const mesh=geometry(face=>{
        if(type==='red-bridge'&&ring.length%2===0)bridge(local,face)
        else if(type!=='red-bridge')gate(local,face,type==='castle-gate')
      })
      const draw=painter(center,mesh,mesh)
      if(mesh.indices.length)result.set(building,(...args)=>draw(...args))
      continue
    }
    if(type!=='matsumoto-keep')continue
    // The great keep is in the southwestern elbow of this L-shaped footprint.
    const center=[min(...xs)+9.7,min(...ys)+13.3]
    result.set(building,painter(center,matsumoto(false),matsumoto(true)))
  }
  return result

  function geometry(build){
    const points=[],triangles=[]
    function add(v){
      points.push(...v)
      return points.length-3
    }
    function face(color,a,b,c,d){
      const i=add(a),j=add(b),k=add(c)
      triangles.push(i,j,k,color)
      if(d)triangles.push(i,k,add(d),color)
    }
    build(face)
    return {vertices:new Float32Array(points),indices:new Uint32Array(triangles)}
  }

  function bridge(ring,face){
    const edge=ring.length/2,wood=0x864a32,paint=0xd33820
    const up=(p,z)=>[p[0],p[1],z]
    const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
    const band=(a,b,z,t,color)=>face(color,up(a,z),up(b,z),up(b,t),up(a,t))
    for(let i=0;i<edge-1;i++){
      const a=ring[i],b=ring[i+1],c=ring[ring.length-2-i],d=ring[ring.length-1-i]
      const count=max(1,round(Math.hypot(a[0]-b[0],a[1]-b[1])/1.75))
      face(0xbd7650,up(a,1.25),up(b,1.25),up(c,1.25),up(d,1.25))
      for(const [u,v,l,m] of [[a,b,d,c],[c,d,b,a]]){
        band(u,v,.87,1.26,wood)
        band(u,v,1.59,1.76,paint)
        band(u,v,2.12,2.32,paint)
        face(0xf05531,up(u,2.32),up(v,2.32),up(mix(v,m,.12),2.32),up(mix(u,l,.12),2.32))
        for(let j=0;j<count;j++){
          const p=mix(u,v,j/count),q=mix(u,v,(j+.13)/count)
          band(p,q,1.22,2.49,paint)
          band(p,q,2.44,2.6,0x3c3530)
          if(j%2===0)band(p,q,-.1,.88,0x593530)
        }
      }
    }
  }

  // Orient the ridgeline along the longest axis of the gate polygon.
  function gate(ring,face,tall){
    let width=0,ex,ey,loX,hiX,loY,hiY
    for(let i=0;i<ring.length;i++){
      const [x,y]=ring[i],[u,v]=ring[(i+1)%ring.length]
      const len=Math.hypot(x-u,y-v)
      if(len<.01)continue
      const a=(u-x)/len,b=(v-y)/len
      const xs=ring.map(([x,y])=>a*x+b*y),ys=ring.map(([x,y])=>a*y-b*x)
      const dx=max(...xs)-min(...xs),dy=max(...ys)-min(...ys)
      const score=dx*dx/(dy+.001)
      if(score<=width)continue
      width=score
      ex=a;ey=b;loX=min(...xs);hiX=max(...xs);loY=min(...ys);hiY=max(...ys)
    }
    if(!width)return
    const w=(hiX-loX)/2,d=min((hiY-loY)/2,w*.53)
    const p=(u,v,z)=>{
      u+=(hiX+loX)/2;v+=(hiY+loY)/2
      return [ex*u-ey*v,ey*u+ex*v,z]
    }
    const h=tall?7.9:4,r=tall?2.9:1.4
    const passage=min(2.75,w*.67)
    for(const side of [-1,1]){
      const a=w*side,b=passage*side,wall=tall?0x9a8a74:0x51372b
      face(wall,p(b,-d,0),p(b,d,0),p(b,d,4),p(b,-d,4))
      face(wall,p(a,-d,0),p(a,d,0),p(a,d,4),p(a,-d,4))
      face(0x352e2b,p(a,-d,4),p(a,d,4),p(a,d,h),p(a,-d,h))
      for(const end of [-1,1]){
        const v=d*end
        face(wall,p(a,v,0),p(b,v,0),p(b,v,4),p(a,v,4))
        face(0x422e22,p(b-.2,v*1.01,0),p(b+.2,v*1.01,0),p(b+.2,v*1.01,4),p(b-.2,v*1.01,4))
      }
      const v=d*side,eaves=(d+.8)*side
      const outside=v*1.003
      face(0x4e3325,p(-w,outside,3.4),p(w,outside,3.4),p(w,outside,h),p(-w,outside,h))
      if(tall){
        for(let j=1;j<6;j++){
          const z=j*.58
          for(const sign of [-1,1]){
            const a=w*sign,b=passage*sign
            face(0x817566,p(a,v*1.002,z),p(b,v*1.002,z),p(b,v*1.002,z+.04),p(a,v*1.002,z+.04))
          }
        }
        face(0xfff8e2,p(-w,v*1.006,5.6),p(w,v*1.006,5.6),p(w,v*1.006,h),p(-w,v*1.006,h))
        for(let j=-2;j<=2;j++){
          const x=j*w*.33
          face(0x242933,p(x-.5,v*1.01,5.1),p(x+.5,v*1.01,5.1),p(x+.5,v*1.01,6.65),p(x-.5,v*1.01,6.65))
        }
      }
      face(0x514039,p(a,-d,h),p(a,d,h),p(a,0,h+r))
      const count=ceil((w+.9)*3.6)
      for(let j=0;j<count;j++){
        const a=(w+.9)*(2*j/count-1),b=(w+.9)*(2*(j+1)/count-1)
        const z=u=>h+(tall?.39:.21)*(u/(w+.9))**6
        const color=(side===1?0x344958:0x5e7278)+(j%2?0x0b0c0c:0)
        face(color,p(a,eaves,z(a)),p(b,eaves,z(b)),p(b,0,h+r),p(a,0,h+r))
        face(0x203542,p(a,eaves,z(a)),p(b,eaves,z(b)),p(b,eaves,z(b)-.25),p(a,eaves,z(a)-.25))
        face(0xb5c6c5,p(a,eaves,z(a)),p(b,eaves,z(b)),p(b,eaves,z(b)+.09),p(a,eaves,z(a)+.09))
      }
      face(0xb0bfba,p(-w-.9,0,h+r),p(w+.9,0,h+r),p(w+.9,0,h+r+.33),p(-w-.9,0,h+r+.33))
    }
  }

  function matsumoto(fine){
    return geometry(face=>keep(face,fine))
  }

  function keep(face,fine){
    // Walk around four walls, using horizontal distance along the facade
    // and outward distance from its centre as local coordinates.
    function walls(x,y,w,d,fn){
      fn((u,v,z)=>[x+u,y-v,z],w/2,d/2,0)
      fn((u,v,z)=>[x+v,y+u,z],d/2,w/2,1)
      fn((u,v,z)=>[x-u,y+v,z],w/2,d/2,2)
      fn((u,v,z)=>[x-v,y-u,z],d/2,w/2,3)
    }
    const ink=[0x252b34,0x181d2b,0x141d2a,0x32363c]
    const paper=[0xfff8df,0xc7c8bd,0xb7bec1,0xfffdf1]
    const tile=[0x4f5f6b,0x374658,0x344154,0x6c7e85]
    const lip=[0xa8bcbe,0x748995,0x677885,0xbfd0cf]
    const stone=[0xb09c80,0x907e6b,0x776b62,0xc6b69a]
    const shade=0x131c29
    function band(p,r,v,z,t,color){
      face(color,p(-r,v,z),p(r,v,z),p(r,v,t),p(-r,v,t))
    }
    function panel(p,lo,hi,v,z,t,color){
      face(color,p(lo,v,z),p(hi,v,z),p(hi,v,t),p(lo,v,t))
    }
    function foundation(x,y,w,d){
      walls(x,y,w,d,(p,r,v,i)=>{
        const base=1.03
        const stoneColor=stone[i]
        face(stoneColor,p(-r-base,v+base,0),p(r+base,v+base,0),p(r,v,4),p(-r,v,4))
        if(!fine)return
        // Staggered courses of roughly dressed stone.
        for(let row=0;row<6;row++){
          const z=row*2/3,t=z+.607
          const l=(4-z)*base/4,h=(4-t)*base/4
          for(let j=0,u=-r-l;u<r+h-.06;j++){
            const length=j===0&&row%2?.75:1.08+((j+row*5)%4)*.23
            const a=min(u+length-.06,r+l),b=min(u+length-.1,r+h)
            const variation=[-0x10100f,0x161515,0x0b0b09,-0x070706,0x030301][(row*3+j*2+i)%5]
            face(stoneColor+variation,p(u+.03,v+l+.02,z),p(a,v+l+.02,z),
              p(b,v+h+.02,t),p(max(u+.08,-r-h),v+h+.02,t))
            u+=length
          }
        }
      })
    }
    function floorBox(x,y,w,d,z,t,level){
      walls(x,y,w,d,(p,r,v,i)=>{
        const seam=t-min(2.17,(t-z)*.52)
        band(p,r,v,z,seam,ink[i])
        band(p,r,v,seam,t,paper[i])
        band(p,r,v+.035,t-.25,t,shade)
        const slots=level===0?5:level===1?3:2
        const width=level===0?.36:min(1.34,r*.31)
        const span=level===0?r*1.48:width*slots*1.11
        const top=level===0?seam-.25:seam+.47,bot=top-(level===0?.49:1.26)
        for(let j=0;j<slots;j++){
          const u=slots===1?0:span*(j/(slots-1)-.5)
          panel(p,u-width/2,u+width/2,v+.05,bot,top,0x090f17)
          if(fine&&level>0){
            for(let k=1;k<4;k++){
              const a=u+width*(k/4-.5)
              panel(p,a-.04,a+.04,v+.08,bot,top,0x544c45)
            }
            panel(p,u-width*.57,u+width*.57,v+.09,top,top+.11,paper[i])
          }
        }
        if(fine){
          for(let h=z+.3;h<seam;h+=.31)band(p,r,v+.015,h-.035,h,ink[i]+0x0d0d0b)
          for(let u=-r+.25;u<r;u+=.52)panel(p,u-.06,u+.06,v+.04,t-.42,t,ink[i])
        }
      })
    }
    // Curved, upswept roof skirts. Subdivide at the corners to catch both
    // the curved silhouette and the pale outermost row of tiles.
    function skirt(x,y,w,d,z,tw,td,t){
      const over=1.37
      walls(x,y,w+2*over,d+2*over,(p,r,v,i)=>{
        const R=(i%2?td:tw)*.5,V=(i%2?tw:td)*.5
        const count=fine?ceil(r*3):6
        function at(u,f,h=0){
          const curl=.53*u**6
          return p(u*(r+(R-r)*f),v+(V-v)*f,z+curl*(1-f)+(t-z)*f+h)
        }
        for(let j=0;j<count;j++){
          const a=j*2/count-1,b=(j+1)*2/count-1
          const tone=fine&&j%2?tile[i]+0x060605:tile[i]
          face(tone,at(a,0),at(b,0),at(b,1),at(a,1))
          face(lip[i],at(a,0,.035),at(b,0,.035),at(b,.095,.035),at(a,.095,.035))
          face(shade,at(a,0,-.24),at(b,0,-.24),at(b,0),at(a,0))
          face(shade,at(a,0,-.24),at(b,0,-.24),p(b*(r-over),v-over,z-.42),p(a*(r-over),v-over,z-.42))
        }
        const ridge=(u,e,h)=>p(u,v+e,z+.53+h)
        face(lip[i],ridge(r-.26,0,.16),ridge(r,.18,.16),p(R+.04,V+.08,t+.1),p(R-.2,V,t+.1))
      })
    }
    // White bargeboards, dark gable, and a high ridge capped by ornaments.
    function gable(p,r,v,z,t,end,side,arched=false){
      const n=fine?16:8
      function profile(u){
        return arched?(.27+.73*(1+cos(Math.PI*u))*.5):.1+.9*(1-abs(u))**1.42
      }
      for(let j=0;j<n;j++){
        const a=j*2/n-1,b=(j+1)*2/n-1
        const A=z+profile(a)*(t-z),B=z+profile(b)*(t-z)
        face(ink[side],p(a*r,v,z),p(b*r,v,z),p(b*r,v,B),p(a*r,v,A))
        const roofColor=tile[(side+(a<0?3:1))%4]
        face(roofColor,p(a*r,v+.14,A),p(b*r,v+.14,B),p(b*r,end,B),p(a*r,end,A))
        const stripe=(h,k,c)=>face(c,p(a*r,v+.17,A+h),p(b*r,v+.17,B+h),p(b*r,v+.17,B+k),p(a*r,v+.17,A+k))
        stripe(-.39,-.03,paper[side])
        stripe(-.03,.13,shade)
        stripe(.13,.24,lip[side])
      }
      if(!arched){
        const fin=[[-.17,0],[.13,0],[.45,.97],[.12,.81],[-.1,.36]]
        for(let j=1;j<fin.length-1;j++){
          const point=([y,h])=>p(0,v+y,t+h)
          face(shade,point(fin[0]),point(fin[j]),point(fin[j+1]))
        }
        panel(p,-.18,.18,v+.19,t-.34,t-.03,0xc7a05b)
      }
    }
    function tower(x,y,levels,peak,cross=false,main=false){
      let bottom=4
      foundation(x,y,levels[0][0],levels[0][1])
      for(const [j,[w,d,h]] of levels.entries()){
        const top=4+h,last=j===levels.length-1
        const [tw,td]=last?[w*.8,d*.81]:levels[j+1]
        const end=top+(last?1.14:min(1.84,(levels[j+1][2]-h)*.36))
        floorBox(x,y,w,d,bottom,top,j)
        skirt(x,y,w,d,top,tw,td,end)
        if(last){
          walls(x,y,tw,td,(p,r,v,i)=>{
            if(i%2===(cross?1:0))gable(p,r+.11,v,end-.13,peak+4,0,i)
          })
        }
        if(main&&(j===2||j===3)){
          walls(x,y,w,d,(p,r,v,i)=>{
            if(j===2&&i%2===1)gable(p,3.78,v+1.18,top+.19,top+3.78,v-2.2,i)
            if(j===3&&i%2===0)gable(p,3,v+1.27,top+.1,top+1.85,v-1.6,i,true)
          })
        }
        bottom=end-.02
      }
    }
    tower(0,0,[[19.3,17.15,4.3],[17.3,15.5,9.5],[14.55,12.9,14.7],
      [11.7,10.2,19.9],[9.3,8.45,24.7]],29.4,false,true)
    tower(-3.15,18.55,[[10.05,9.15,3.6],[9.45,8.5,8.2],[6.2,5.75,13]],16.8,true)
    tower(-3.15,11.39,[[9.8,5.7,3.7],[8.4,5.6,8.6]],12)
    tower(11.72,-8.47,[[7.6,9.35,4.55],[6.75,8.15,10.31]],14.7,true)
    // Open upper room and the vermilion railing on three sides of 月見櫓.
    const x=18.2,y=-9.75
    foundation(x,y,6.2,7.15)
    walls(x,y,6.2,7.15,(p,r,v,i)=>{
      band(p,r,v,4,7.4,paper[i])
      band(p,r,v+.05,4,4.52,ink[i])
      band(p,r,v,7.1,7.45,ink[i])
      band(p,r,v,7.45,11.91,0x301b17)
      for(let j=-1;j<=1;j++)panel(p,r*j-.11,r*j+.11,v+.06,7.28,11.95,0x8e4b30)
      band(p,r,v,11.25,11.8,paper[i])
      if(i===3)return
      const width=r+.83,edge=v+.83
      const red=i===1?0xae2621:0xe34023
      face(0x843321,p(-width,edge,7.4),p(width,edge,7.4),p(r,v,7.4),p(-r,v,7.4))
      band(p,width,edge,7.13,7.44,red)
      band(p,width,edge,8.29,8.53,red)
      band(p,width,edge,7.91,8.02,red)
      for(let j=-4;j<=4;j++)panel(p,width*j/4-.075,width*j/4+.075,edge+.01,7.32,8.59,red)
    })
    skirt(x,y,6.2,7.15,11.88,.04,1.2,15.1)
  }

  // Orthographic, depth-tested overlay shared by the Canvas and WebGL maps.
  // A single, tightly cropped buffer avoids GL context proliferation and
  // painter's-order artifacts where the smaller towers meet the great keep.
  function painter(center,small,large){
    let canvas,context,image,depth
    const shape=large.vertices
    let radius=0
    for(let i=0;i<shape.length;i+=3)radius=max(radius,Math.hypot(shape[i],shape[i+1],shape[i+2]))
    const projected=new Float32Array(max(small.vertices.length,large.vertices.length))
    function draw(ctx,project,elevation,view,S,moving){
      const [ox,oy]=project(center,elevation(...center))
      const sy=sin(view.yaw),cy=cos(view.yaw),st=sin(view.tilt),ct=cos(view.tilt)
      const {vertices,indices}=!moving&&S>3?large:small
      const dpr=ctx.getTransform().a
      const W=ctx.canvas.width/dpr,H=ctx.canvas.height/dpr
      if(ox+S*radius<0||ox-S*radius>W||oy+S*radius<0||oy-S*radius>H)return
      let left=W,right=0,top=H,bottom=0
      for(let i=0;i<vertices.length;i+=3){
        const x=vertices[i],y=vertices[i+1],h=vertices[i+2]
        const dx=x*cy+y*sy,forward=x*sy-y*cy
        const X=ox+S*dx,Y=oy+S*(st*forward-ct*h)
        projected[i]=X;projected[i+1]=Y;projected[i+2]=ct*forward+st*h
        left=min(left,X);right=max(right,X);top=min(top,Y);bottom=max(bottom,Y)
      }
      left=max(0,floor(left)-1);top=max(0,floor(top)-1)
      const w=min(W,ceil(right)+1)-left,h=min(H,ceil(bottom)+1)-top
      if(w<=0||h<=0)return
      const scale=min(moving?1.5:4,(moving?350:1040)/max(w,h))
      const width=ceil(w*scale),height=ceil(h*scale)
      if(!canvas){canvas=document.createElement('canvas');context=canvas.getContext('2d')}
      if(image?.width!==width||image?.height!==height){
        canvas.width=width;canvas.height=height
        image=context.createImageData(width,height)
        depth=new Float32Array(width*height)
      }else image.data.fill(0)
      depth.fill(-Infinity)
      const bytes=image.data
      for(let i=0;i<vertices.length;i+=3){
        projected[i]=(projected[i]-left)*scale-.5
        projected[i+1]=(projected[i+1]-top)*scale-.5
      }
      for(let i=0;i<indices.length;i+=4){
        const a=indices[i],b=indices[i+1],c=indices[i+2],col=indices[i+3]
        const x=projected[a],y=projected[a+1],z=projected[a+2]
        const bx=projected[b],by=projected[b+1],cx=projected[c],cy=projected[c+1]
        const x0=max(0,ceil(min(x,bx,cx))),x1=min(width-1,floor(max(x,bx,cx)))
        const y0=max(0,ceil(min(y,by,cy))),y1=min(height-1,floor(max(y,by,cy)))
        if(x0>x1||y0>y1)continue
        const ux=bx-x,uy=by-y,vx=cx-x,vy=cy-y
        const det=ux*vy-uy*vx
        if(abs(det)<.0001)continue
        const U=vy/det,V=-uy/det,B=projected[b+2]-z,C=projected[c+2]-z
        for(let py=y0;py<=y1;py++){
          let u=((x0-x)*vy-(py-y)*vx)/det,v=((py-y)*ux-(x0-x)*uy)/det
          for(let px=x0,off=py*width+x0;px<=x1;px++,off++,u+=U,v+=V){
            if(u<-.00001||v<-.00001||u+v>1.00001)continue
            const distance=z+B*u+C*v
            if(distance<depth[off])continue
            depth[off]=distance
            bytes[off*4]=col>>16;bytes[off*4+1]=col>>8&255;bytes[off*4+2]=col&255;bytes[off*4+3]=255
          }
        }
      }
      context.putImageData(image,0,0)
      ctx.save()
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(canvas,left,top,width/scale,height/scale)
      ctx.restore()
    }
    return Object.assign(draw,{center,height:34.5})
  }
}
