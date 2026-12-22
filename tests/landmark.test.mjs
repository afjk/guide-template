// Run the actual CPU rasterizer in Node with a minimal canvas destination.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const window={}
const document={}
// Store the most recent rendered image on each test canvas.
document.createElement=tag=>{
  assert.equal(tag,'canvas')
  const canvas={getContext:()=>({
    createImageData(width,height){
      return {width,height,data:new Uint8ClampedArray(4*width*height)}
    },
    putImageData(image){canvas.image=image}
  })}
  return canvas
}

runInNewContext(readFileSync(new URL('../src/landmark.js',import.meta.url),'utf8'),{window,document,Float32Array,Uint32Array})

const buildings=[
  [[0,0],[30,0],[30,36],[0,36]],
  [[0,0],[14,0],[14,3],[0,3]],
  [[0,0],[20,0],[20,7],[0,7]],
  [[0,0],[6,0],[6,3],[0,3]]
]
const entries=['matsumoto-keep','red-bridge','castle-gate','timber-gate'].map((type,building)=>({type,building}))
const landmarks=window.makeLandmarks(entries,buildings)
function render(index,{x=170,y=243,yaw=-.65,tilt=.49,scale=3.5,moving=false}={}){
  let result
  const target={
    getTransform:()=>({a:1}),canvas:{width:340,height:330},save(){},restore(){},
    drawImage(canvas,l,t,w,h){
      const {data,width,height}=canvas.image
      assert.equal(data.length,width*height*4)
      assert.ok(width<=1041&&height<=1041)
      assert.ok(l>=0&&t>=0&&w>0&&h>0)
      assert.ok(l+w<342&&t+h<332)
      const colors=new Map()
      for(let i=0;i<data.length;i+=4){
        if(!data[i+3])continue
        const rgb=(data[i]<<16)+(data[i+1]<<8)+data[i+2]
        colors.set(rgb,(colors.get(rgb)||0)+1)
      }
      result=colors
    }
  }
  landmarks.get(index)(target,()=>[x,y],()=>0,{yaw,tilt},scale,moving)
  return result
}

test('Landmarks are opt-in and only the keep changes the focus camera',()=>{
  assert.equal(window.makeLandmarks(undefined,[]).size,0)
  assert.equal(window.makeLandmarks([{type:'other',building:0}],buildings).size,0)
  assert.deepEqual([...landmarks.keys()],[0,1,2,3])
  assert.deepEqual([...landmarks.get(0).center],[9.7,13.3])
  assert.ok(landmarks.get(0).height>30)
  for(const index of [1,2,3])assert.equal(landmarks.get(index).center,undefined)
})

test('The rotated, depth-tested keep has plaster, timber, tiled roofs and a vermilion veranda',()=>{
  const front=render(0)
  for(const color of [0xfff8df,0x252b34,0x4f5f6b,0xe34023])assert.ok(front.has(color))
  const other=render(0,{yaw:2.4})
  assert.notDeepEqual(front,other)
  assert.ok(other.has(0xae2621))
  assert.deepEqual(render(0),front)
  assert.ok(render(0,{moving:true,scale:.7}).size>5)
  assert.equal(render(0,{x:-400,y:120}),undefined)
  assert.ok(render(0,{scale:60}).size>0)
})

test('Bridge rails and two kinds of gate render independently',()=>{
  const bridge=render(1)
  assert.ok(bridge.has(0xd33820))
  const tower=render(2),timber=render(3)
  assert.ok(tower.has(0xfff8e2))
  assert.ok(!timber.has(0xfff8e2))
  assert.ok(timber.has(0x51372b))
})
