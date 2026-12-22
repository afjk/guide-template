// Adapted from afjk/gyoen-guide arrival.js, field.js and site-view.js.
// Both GPS and the route demo use the same coordinate transform and decision rules.
window.makeField = function ({map, busy, arrive, state, prime, away}) {
  const {points, routes, grid} = window.SITE
  const en = window.guideLang === 'en'
  const text = (ja, english) => en ? english : ja
  const name = i => en ? points[i].en.name : points[i].name
  const query = new URLSearchParams(location.search)
  const demo = query.get('gps') === 'sim'
  const maxAge = 12000, maxError = 15, dwell = 5000
  const anchors = points.map(p => geo.toLocal(p.at))
  const border = window.SITE.map?.border?.map(geo.toLocal)
  const paths = border ? routes.map(r => r.path.map(geo.toLocal)) : []
  const margin = 6 // Metres of tolerance for the surveyed boundary and walking paths.
  function segmentDistance(x,y,[a,b],[c,d]) {
    const dx=c-a, dy=d-b
    const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy || 1)))
    return Math.hypot(x-a-t*dx,y-b-t*dy)
  }
  // Measure once per fix. A walking approach may extend beyond the drawn border.
  // When no border is supplied, the map rectangle defines the coverage.
  function distanceOutside(x,y) {
    const edge = Math.hypot(Math.max(0,-x,x-grid.width), Math.max(0,-y,y-grid.height))
    if (!border?.length) return edge
    let inside = false, distance = Infinity
    for (let i=0,j=border.length-1;i<border.length;j=i++) {
      const [a,b]=border[j], [c,d]=border[i]
      if ((b>y)!==(d>y) && x<a+(c-a)*(y-b)/(d-b)) inside=!inside
      distance=Math.min(distance,segmentDistance(x,y,border[j],border[i]))
    }
    if (inside || !distance) return edge
    let pathDistance=Infinity
    for (const path of paths) for (let i=1;i<path.length;i++)
      pathDistance=Math.min(pathDistance,segmentDistance(x,y,path[i-1],path[i]))
    return !edge && pathDistance<=margin ? 0 : Math.min(distance,pathDistance)
  }
  const byId = new Map(points.map((p, i) => [p.id, i]))
  const visited = new Set()
  let route = null, mode = '', paused = false, fix, shown, waitingToCenter
  let timer, watch, generation = 0, problem = '', previousState
  let candidate = null, since, previousTime
  let zones
  function updateZones() {
    // A point may have several safe viewing areas, including on different routes.
    // Only a route stop can trigger autoplay. A null radius explicitly opts out.
    zones = points.map(() => [])
    for (const r of route ? [route] : routes) {
      for (const {point, vertex, radius = 18} of r.stops) {
        zones[byId.get(point)].push({at:geo.toLocal(r.path[vertex]), radius})
      }
    }
    candidate = null
  }
  const fresh = now => fix && now >= fix.time && now-fix.time <= maxAge
  const offSite = () => fix.outside > fix.accuracy + margin
  function invalid(now) {
    if (!fresh(now)) {
      return problem || text('位置情報の更新待ち', 'Waiting for GPS')
    }
    const {outside, accuracy} = fix
    if (offSite()) return text('対象エリアの外です', 'Outside the guide area')
    if (outside || accuracy > maxError)
      return text('測位精度が足りません', 'Waiting for better GPS accuracy')
    return ''
  }
  function locate() {
    const distance = ([x,y]) => Math.hypot(fix.x-x, fix.north-y)
    const ranked = anchors.map((at,index) => {
      let d = distance(at), close = d <= 20, zone = null, nearest = Infinity
      for (const z of zones[index]) {
        const m = distance(z.at)
        if (m <= (z.radius ?? 20)) close = true
        if (z.radius >= fix.accuracy && z.radius > 0 && m <= z.radius && m < nearest) {
          zone = z
          nearest = m
        }
        d = Math.min(d,m)
      }
      return {index,d,close,zone}
    }).filter(p => p.close || p.d <= 60).sort((a,b) => a.d-b.d)
    const [first, second] = ranked
    const uncertain = second && second.d-first.d <= 2*Math.max(2,fix.accuracy)
    if (uncertain) return {choices:[first.index,second.index].sort((a,b)=>a-b)}
    return first || {}
  }
  function mark(index) {
    if (mode) visited.add(index)
  }
  function here() {
    if (!mode) return null
    if (paused || document.hidden) return {choices:[],text:text('現地ガイドは一時停止中です。','The on-site guide is paused.')}
    const error = invalid(Date.now())
    if (error) return {choices:[],text:error + text('。現在地を特定できません。', '. I can’t pinpoint your location.')}
    const {index,choices,close} = locate()
    if (choices) {
      const [a,b] = choices.map(i => (i+1)+' '+name(i))
      return {choices,text:text(a+'と'+b+'が近くにあります。どちらですか？',
        'Are you asking about '+a+' or '+b+'?')}
    }
    if (index == null) return {choices:[],text:text('近くに案内地点がありません。','There are no guide stops nearby.')}
    if (!close) return {choices:[index],text:text('近くに'+name(index)+'があります。そこですか？',
      'You’re near '+name(index)+'. Is that the spot?')}
    mark(index)
    return {index}
  }

  // Heading is opt-in, independent of GPS travel direction.
  let compass = false, bearing = null, revision = 0, expiry, notice = '', noticeUntil = 0
  function orient() {
    if (!compass || document.hidden || bearing == null) return
    const angle = window.screen?.orientation?.angle ?? window.orientation ?? 0
    map.setHeading((bearing+angle+360)%360)
  }
  function compassMessage(message) {
    notice = message
    noticeUntil = Date.now()+4500
  }
  function off(message='') {
    ++revision
    compass = false
    bearing = null
    clearTimeout(expiry)
    window.removeEventListener('deviceorientation', sample)
    window.removeEventListener('deviceorientationabsolute', sample)
    window.removeEventListener('orientationchange', orient)
    window.screen?.orientation?.removeEventListener?.('change',orient)
    map.setHeading(null)
    compassMessage(message)
  }
  function expire() {
    clearTimeout(expiry)
    expiry = setTimeout(() => off(text('方位を取得できません。','No compass reading.')),6000)
  }
  function sample(event) {
    if (!compass || document.hidden) return
    const apple = event.webkitCompassHeading != null
    if (!apple && !event.absolute && event.type !== 'deviceorientationabsolute') return
    const value = apple ? event.webkitCompassHeading : event.alpha
    if (!Number.isFinite(value) || value < 0 || value > 360 || (apple && event.webkitCompassAccuracy < 0)) {
      bearing = null
      map.setHeading(null)
      return
    }
    bearing = apple ? value : 360-value
    orient()
    expire()
  }
  async function heading() {
    if (!mode || paused || document.hidden) return
    if (compass) { off(); tick(); return }
    const token = ++revision, sensor = window.DeviceOrientationEvent
    if (!sensor) { compassMessage(text('方位センサーを利用できません。','Compass unavailable.')); tick(); return }
    compass = true
    try {
      const permission = sensor.requestPermission ? await sensor.requestPermission() : 'granted'
      if (token !== revision) return
      if (permission !== 'granted') throw Error()
      window.addEventListener('deviceorientation', sample)
      window.addEventListener('deviceorientationabsolute', sample)
      window.addEventListener('orientationchange', orient)
      window.screen?.orientation?.addEventListener?.('change',orient)
      compassMessage(text('青い扇は端末の向きです。','The blue fan shows your device heading.'))
      expire()
    } catch {
      if (token !== revision) return
      off(text('方位の利用を許可してください。','Allow compass access to show your heading.'))
    }
    tick()
  }

  function show(position) {
    if (shown === position) return
    shown = position
    map.setLocation(position)
  }
  function report(message, choices = []) {
    if (notice && noticeUntil > Date.now()) message = notice
    const snapshot = {active:!!mode, paused, message, choices, heading:compass,
      canCenter:!!shown, sim:mode==='sim'}
    const key = JSON.stringify(snapshot)
    if (key !== previousState) {
      previousState = key
      state(snapshot)
    }
  }
  function receive(at, accuracy, time) {
    if (!at.every(Number.isFinite) || Math.abs(at[0])>180 || Math.abs(at[1])>90 ||
        !Number.isFinite(accuracy) || accuracy < 0 ||
        !Number.isFinite(time) || time > Date.now()) {
      fix = null
      problem = text('現在地を再取得中','Retrying GPS')
      return
    }
    const [x,north] = geo.toLocal(at)
    fix = {x,north,accuracy,time,outside:mode==='live' ? distanceOutside(x,north) : 0}
    problem = ''
  }
  function tick() {
    if (!mode || paused || document.hidden) return
    const now = Date.now()
    if (mode === 'sim') advance(now)
    const error = invalid(now)
    if (error) {
      // A large uncertainty still rules out a remote site if the entire
      // accuracy circle misses it. Discard the fix before opening any map.
      if (mode==='live' && away && fresh(now) && offSite()) {
        stop()
        return away()
      }
      show(null)
      candidate = null
      return report(error)
    }
    show(fix)
    if (waitingToCenter) center()
    if (walking) {
      candidate = null
      return report(text('散策路を移動中','Following the route'))
    }
    const {index, choices, zone} = locate()
    if (!zone || visited.has(index)) {
      candidate = null
      if (choices) return report(text('聞きたい地点を選んでください','Choose a nearby stop'),choices)
      if (index != null) return report(text(name(index)+' 付近','Near '+name(index)),visited.has(index)?[]:[index])
      return report(text('近くの案内地点を探しています','Looking for nearby stops'))
    }
    if (zone !== candidate || now < since || fix.time < previousTime || now-previousTime > maxAge) {
      candidate = zone
      since = now
    }
    previousTime = fix.time
    const seconds = Math.ceil((dwell-(now-since))/1000)
    if (seconds > 0) return report(name(index)+text('　案内まで '+seconds+'秒',' in '+seconds+' s'))
    // Never enqueue a delayed announcement. Check location and speech state afresh.
    if (busy()) return report(text('会話の合間に案内します','Waiting for a pause'))
    mark(index)
    report(name(index))
    arrive(index)
  }
  function center() {
    if (!mode || paused || document.hidden) return
    waitingToCenter = !!invalid(Date.now())
    if (!waitingToCenter) map.centerLocation()
  }

  // Only subscribe to real GPS after an explicit start. Ignore late callbacks.
  function halt() {
    ++generation
    if (watch != null) navigator.geolocation.clearWatch(watch)
    watch = null
    clearInterval(timer)
    candidate = null
    fix = null
    problem = ''
    show(null)
    off()
  }
  function pause(message) {
    if (!mode || paused) return
    halt()
    paused = true
    report(message || text('一時停止中','Paused'))
  }
  function stop() {
    halt()
    mode = ''
    paused = false
    visited.clear()
    walking = null
    report('')
  }
  function resume() {
    if (!mode || !paused || document.hidden) return
    paused = false
    prime?.()
    const id = ++generation
    timer = setInterval(tick,250)
    if (mode === 'sim') {
      atStop = lastStep = Date.now()
      return tick()
    }
    tick()
    try {
      const key = navigator.geolocation.watchPosition(position => {
        if (id !== generation || document.hidden) return
        if (fix && fix.time <= Date.now() && position.timestamp < fix.time) return
        const {longitude,latitude,accuracy} = position.coords || {}
        receive([longitude,latitude], accuracy, position.timestamp)
        tick()
      }, error => {
        if (id !== generation) return
        if (error.code === 1) return pause(text('位置情報の許可が必要です','Allow location access'))
        fix = null
        problem = text('現在地を再取得中','Retrying GPS')
        tick()
      }, {enableHighAccuracy:true,maximumAge:0,timeout:15000})
      if (id !== generation) navigator.geolocation.clearWatch(key)
      else watch = key
    } catch {
      pause(text('位置情報を利用できません','Location unavailable'))
    }
  }
  function start(sim = false) {
    if (sim && !demo) return
    if (mode) stop()
    mode = sim ? 'sim' : 'live'
    paused = waitingToCenter = true
    if (sim) jump()
    resume()
  }
  function setRoute(next) {
    if (next === route) return
    route = next || null
    updateZones()
    if (demo) loadStops()
    if (mode === 'sim') jump()
    tick()
  }

  // All simulated legs follow the sampled route polyline. No shortcuts across a
  // pond, wall, switchback, or a section walked in both directions.
  let station, accuracy, auto, stage, walking, lastStep, atStop, stops
  const course = () => route || routes[0]
  function loadStops() {
    station.replaceChildren()
    // Include unnumbered approaches and return legs, e.g. back to the entrance.
    const pathEnd = course().path.length-1
    stops = [...course().stops]
    if (stops[0].vertex !== 0) stops.unshift({vertex:0,label:text('出発点','Start of route')})
    if (stops.at(-1).vertex !== pathEnd) stops.push({vertex:pathEnd,label:text('終点','End of route')})
    for (const [n, stop] of stops.entries()) {
      const i = byId.get(stop.point)
      const option = document.createElement('option')
      option.value = n
      option.textContent = stop.label || (i+1)+' '+name(i)
      station.append(option)
    }
    const pin = Number(query.get('pin'))-1
    const idx = stops.findIndex(s => byId.get(s.point) === pin)
    station.value = String(idx < 0 ? 0 : idx)
  }
  function jump() {
    walking = null
    stage = +station.value
    atStop = lastStep = Date.now()
    fix = candidate = null
  }
  function advance(now) {
    const {path} = course()
    const delta = Math.max(0,Math.min(now-lastStep,500))
    lastStep = now
    const current = stops[stage]
    // Give a pending visit the first quiet tick before advancing the demo.
    if (!walking && !candidate && auto.checked && now-atStop >= dwell+1800 && !busy()) {
      if (stage+1 >= stops.length) auto.checked = false
      else {
        const end = stops[stage+1].vertex
        const nodes = path.slice(current.vertex,end+1).map(p=>geo.toLocal(p))
        const lengths = [0]
        for (let i=1;i<nodes.length;i++) {
          const [x,y] = nodes[i-1], [a,b] = nodes[i]
          lengths.push(lengths[i-1]+Math.hypot(x-a,y-b))
        }
        const length = lengths.at(-1)
        walking = {nodes,lengths,length,duration:Math.min(10000,Math.max(3000,length*32)),elapsed:0}
      }
    }
    if (walking) {
      walking.elapsed += delta
      const {nodes,lengths,elapsed,duration,length} = walking
      if (elapsed < duration && length > 0) {
        const metres = length*elapsed/duration
        const j = lengths.findIndex(d=>d>metres)
        const f = (metres-lengths[j-1])/(lengths[j]-lengths[j-1])
        const [x,y] = nodes[j-1], [a,b] = nodes[j]
        return receive(geo.toGeo([x+f*(a-x), y+f*(b-y)]),+accuracy.value,now)
      }
      station.value = String(stage+1)
      jump()
    }
    if (fix && fix.accuracy === +accuracy.value) fix.time = now
    else receive(path[stops[stage].vertex], +accuracy.value, now)
  }
  if (demo) {
    const panel = document.getElementById('simulation')
    function control(tag,id,label) {
      const input = document.createElement(tag)
      input.id = id
      input.setAttribute('aria-label',label)
      if (tag === 'button') {
        input.type = 'button'
        input.textContent = label
      }
      panel.append(input)
      return input
    }
    station = control('select','sim-stop',text('見学位置','Viewing stop'))
    accuracy = control('select','sim-accuracy',text('測位精度','GPS accuracy'))
    for (const n of [5,15,50]) {
      const option = document.createElement('option')
      option.value = n
      option.textContent = '±'+n+' m'
      accuracy.append(option)
    }
    accuracy.value = '5'
    const startButton = control('button','sim-start',text('GPS模擬開始','Start demo'))
    startButton.onclick = () => start(true)
    const next = control('button','sim-next',text('次へ','Next'))
    next.onclick = () => {
      station.value = String((+station.value+1)%stops.length)
      station.onchange()
    }
    auto = control('input','sim-auto',text('自動巡回','Auto walk'))
    auto.type = 'checkbox'
    const label = document.createElement('label')
    label.htmlFor = auto.id
    label.textContent = text('自動巡回','Auto walk')
    label.prepend(auto)
    panel.append(label)
    station.onchange = () => {
      if (mode === 'sim') {
        jump()
        waitingToCenter = true
        tick()
      }
    }
    accuracy.onchange = () => {
      if (mode === 'sim') {
        atStop = Date.now()
        tick()
      }
    }
    auto.onchange = () => {
      if (mode !== 'sim') return
      if (!auto.checked && walking) jump()
      tick()
    }
    loadStops()
    panel.hidden = false
  }
  updateZones()
  document.addEventListener('visibilitychange',() => { if (document.hidden) pause() })
  window.addEventListener('pagehide',stop)
  return {start,stop,pause:()=>pause(),resume,center,heading,here,setRoute,mark,
    get active(){return !!mode}, get paused(){return paused}, get sim(){return mode==='sim'}}
}
