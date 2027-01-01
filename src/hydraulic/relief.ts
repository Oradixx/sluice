import { mixDyes } from './dyes'
import { pathLength, type Ink, type Point, type Scene, type Shape } from './geometry'

/** What actually draws the table. "svg" means that the React layer draws it. */
export type Renderer = 'webgl2' | 'canvas2d' | 'svg'
export type ReliefState = {
  live: boolean
  uv: boolean
  paused: boolean
  /** Keeps a slow current while somebody is around, instead of letting the water settle. */
  drift?: boolean
}
export type Relief = { set: (scene: Scene, state: ReliefState) => void; destroy: () => void }

type Field = { data: Float32Array; w: number; h: number; scale: number }

/** Rings that the pointer can leave on the water at once. */
const DROPS = 6

const VERTEX = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`

/**
 * A, B: distance to the nearest bank (x) and current direction (yz), before and after a
 * layout change. D: dye. W: a tile of ripples, see `rippleTile`. dr: rings left by the pointer
 * (position, age). The output is premultiplied and fades to nothing away from the canals, so
 * the page's own plaster continues through it.
 *
 * The water is carried by the current, faster in the middle than along the banks. So dyes meet
 * in long tongues, threads follow the bends, and ripples focus light on the bed.
 */
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D A,B,D,W;uniform float mt,t,sc,k,nt;uniform vec2 size,px;uniform vec3 dr[${DROPS}];out vec4 o;
vec4 F(vec2 p){vec2 u=p/size;if(mt>=1.)return texture(B,u);return mix(texture(A,u),texture(B,u),mt);}
float h(float d){d/=k;float x=(d-4.5)/4.2;return exp(-x*x)*.10-smoothstep(2.2,-6.5,d)-smoothstep(-6.,-24.,d)*.35;}
vec2 hs(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.xx+p.yx)*p.yx)*2.-1.;}
vec2 grain(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
 vec2 ga=hs(i),gb=hs(i+vec2(1,0)),gc=hs(i+vec2(0,1)),gd=hs(i+vec2(1,1));
 float a=dot(ga,f),b=dot(gb,f-vec2(1,0)),c=dot(gc,f-vec2(0,1)),d=dot(gd,f-vec2(1,1));
 return ga+u.x*(gb-ga)+u.y*(gc-ga)+u.x*u.y*(ga-gb-gc+gd)+du*(u.yx*(a-b-c+d)+vec2(b,c)-a);}
float focus(vec4 w,float f){return min(1./(abs(1.+f*w.z+f*f*w.w)+.24),3.4);}
// Turned against the canals, so that the tile never repeats along a straight one.
const mat2 R1=mat2(.843,.538,-.538,.843),R2=mat2(.309,-.951,.951,.309);
vec3 swell(vec2 q,float f){vec4 a=textureLod(W,R1*q/(118.*k)+t*vec2(.031,.019),0.),b=textureLod(W,R2*q/(71.*k)-t*vec2(.023,.041),0.);
 return vec3(a.xy*R1*.6+b.xy*R2*.4,focus(a,f)*focus(b,f*.7));}
float thread(vec2 q,vec2 dir){float s=0.;for(int i=-3;i<=3;i++)s+=textureLod(W,R1*(q+dir*float(i)*7.*k)/(62.*k),0.).x;return clamp(s*.3,-1.,1.);}
void main(){
 vec2 p=vec2(gl_FragCoord.x,px.y-gl_FragCoord.y)/sc;
 vec4 f=F(p);float d=f.x;
 float al=1.-smoothstep(9.,16.5,d/k);
 if(al<=0.&&nt<.01){o=vec4(0.);return;}
 vec4 g1=textureLod(D,p/size,2.6),g2=textureLod(D,p/size,4.),g3=textureLod(D,p/size,5.4);
 vec3 glow=g1.rgb*.30+g2.rgb*.34+g3.rgb*.34;float gm=min(glow.r,min(glow.g,glow.b));
 vec3 gsat=nt*max(glow-gm*.8,0.)*.62;
 if(al<=0.){o=vec4(gsat*.8,0.);return;}
 vec2 dir=f.yz;float e=1.1;
 float xa=F(p-vec2(e,0)).x,xb=F(p+vec2(e,0)).x,ya=F(p-vec2(0,e)).x,yb=F(p+vec2(0,e)).x;
 vec2 g=vec2(h(xb)-h(xa),h(yb)-h(ya))/(2.*e)*mix(4.6,6.,nt)*k;
 vec3 L=normalize(vec3(-.58,-.66,.62));
 vec3 n=normalize(vec3(-(g+grain(p*.42)*.018),1.));
 float dif=clamp(dot(n,L)/L.z,0.,mix(1.26,1.7,nt));
 float inside=smoothstep(1.5,-3.,d/k),sh=0.;
 if(inside>0.){for(int i=1;i<=5;i++){sh+=smoothstep(-2.,3.,F(p+normalize(L.xy)*float(i)*2.6*k).x/k);}sh=sh/5.*inside;}
 vec3 dayB=vec3(.886,.898,.886),nightB=vec3(.066,.055,.118);
 vec3 base=mix(dayB,nightB,nt);
 float li=mix(1.,max(dif,mix(.22,0.,nt)),mix(.62,.9,nt));
 vec3 pl=base*li*(1.-vec3(.40,.34,.30)*sh)*(1.-.05*inside);
 vec4 near=textureLod(D,p/size,3.2);
 float ns=max(near.r,max(near.g,near.b))-min(near.r,min(near.g,near.b));
 pl=mix(pl,pl*(near.rgb/max(near.a,.02)),(1.-nt)*.28*near.a*smoothstep(.15,.6,ns)*(1.-inside*.4));
 // Plaster stays damp just above the waterline.
 pl*=1.-.16*smoothstep(3.4,-.5,d/k)*smoothstep(.1,.5,near.a);
 pl+=gsat*(.45+.55*dif)*(1.-.35*sh);
 vec3 col=pl;
 if(d<0.){
  float dep=smoothstep(-1.,-13.,d/k),mid=min(-d/(11.*k),1.);mid*=2.-mid;
  float a1=fract(t*.8),a2=fract(t*.8+.5),w=abs(1.-2.*a1);
  vec2 run=dir*(.3+.7*mid)*44.*k,q1=p-run*(a1-.5),q2=p-run*(a2-.5)+vec2(37.,61.)*k;
  float fo=.55+.55*dep;vec3 sw=mix(swell(q1,fo),swell(q2,fo),w);
  float th=mix(thread(q1,dir),thread(q2,dir),w);
  vec2 wg=sw.xy;
  for(int i=0;i<${DROPS};i++){float a=dr[i].z;if(a<0.)continue;vec2 v=p-dr[i].xy;float l=length(v),x=(l-a*58.*k)/((5.+a*7.)*k);wg+=v/max(l,1.)*cos(x*2.4)*exp(-x*x-a*2.2)*1.5;}
  // Dye: a short blur along the current, pulled ahead in the middle. Powers keep the meeting point luminous.
  vec2 at=p+wg*3.2*k;vec4 here=textureLod(D,at/size,0.),mixed=vec4(0.);float on=0.;
  for(int i=-2;i<=3;i++){vec4 s=i>2?here*.15:textureLod(D,(at-dir*(mid*24.-10.+th*24.+float(i)*3.6)*k)/size,1.);vec3 c=s.rgb/max(s.a,.02);
   on+=s.a*smoothstep(.80,.70,min(c.r,min(c.g,c.b)));c*=c;mixed+=vec4(c*c,1.)*s.a;}
  on/=max(mixed.a,.02);
  vec3 c=clamp(pow(mixed.rgb/max(mixed.a,.02),vec3(.25)),.015,.99);
  float pres=smoothstep(.22,.62,here.a)*smoothstep(-1.,-2.2,d/k);
  // Curved water bends light: it gathers where the surface folds.
  float ca=clamp((sw.z-1.15)*.34,0.,1.),low=min(sw.z-1.15,0.);
  vec3 T=pow(c,vec3(.40+dep*(.98+.5*th)));
  vec3 wn=normalize(vec3(-wg*.30,1.));
  float sp=pow(max(dot(wn,normalize(L+vec3(0.,0.,1.))),0.),150.);
  vec2 out2=vec2(xb-xa,yb-ya);out2/=max(length(out2),.001);
  float lit=dot(out2,-normalize(L.xy)),men=exp(-pow((d/k+2.9)*.95,2.))*(.16+.84*max(lit,0.));
  float sun=1.-sh;
  vec3 dw=dayB*(1.03+.06*dot(wn.xy,L.xy))*(1.-.44*sh)*T;
  dw*=1.+(.12*low+.05*th)*sun;
  dw=mix(dw,mix(vec3(1.),pow(T,vec3(.42)),.6+.4*on),ca*.62*(.25+.75*sun)*(.35+.65*dep));
  dw+=vec3(1.)*(sp*.75+men*.34)*(1.-.7*sh);
  vec3 vv=c/max(c.r,max(c.g,c.b));vv=mix(vv,vec3(1.),.08);
  vec3 still=vec3(.050,.070,.145)*(1.-.45*sh)+vec3(.16,.30,.52)*(ca*.85+.10+.10*th)*(.4+.6*sun)+vec3(.55,.70,1.)*(sp*.55+men*.22);
  vec3 lum=vv*(.60+.34*dep+.22*th+.12*low)+mix(vec3(1.),vv,.5)*(ca*.55+sp*.35+men*.22);
  col=mix(pl,mix(dw,mix(still,lum,on),nt),pres);
 }
 o=vec4(clamp(col,0.,1.)*al+gsat*.8*(1.-al),al);}`

const UNIFORMS = ['A', 'B', 'D', 'W', 'mt', 't', 'sc', 'k', 'nt', 'size', 'px', 'dr'] as const
const DYE_SCALE = 0.5
const FAR = 40
/** Milliseconds that dye takes to settle after a change. */
const SETTLE = 2200
/** Milliseconds that a ring takes to die out. */
const RING = 1900
/** A drifting current runs at this share of full speed, and rests this long after the last move. */
const DRIFT = 0.42
const REST = 20000
/** Milliseconds between two frames at most: a 120 Hz screen gains nothing from more. */
const FRAME = 12

const TILE = 128
let ripples: Float32Array | undefined
/**
 * One repeating tile of small waves: slope (xy), curvature (z) and its determinant (w). The last
 * two say where the surface focuses light. Each channel is scaled to a deviation of about 1.
 */
function rippleTile(): Float32Array {
  if (ripples) return ripples
  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  // Whole numbers of waves, so that the edges meet. The seed keeps every visit identical.
  const waves = Array.from({ length: 20 }, () => {
    const [angle, count] = [random() * 2 * Math.PI, 2 + random() * 5]
    const [kx, ky] = [Math.round(Math.cos(angle) * count), Math.round(Math.sin(angle) * count)]
    return { kx, ky, phase: random() * 2 * Math.PI, height: 1 / (kx * kx + ky * ky || 1) }
  })
  const tile = new Float32Array(TILE * TILE * 4)
  const power = [0, 0]
  for (let y = 0, j = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++, j += 4) {
      let [sx, sy, xx, yy, xy] = [0, 0, 0, 0, 0]
      for (const { kx, ky, phase, height } of waves) {
        const a = ((kx * x + ky * y) / TILE) * 2 * Math.PI + phase
        const [slope, bend] = [Math.cos(a) * height, -Math.sin(a) * height]
        sx += slope * kx
        sy += slope * ky
        xx += bend * kx * kx
        yy += bend * ky * ky
        xy += bend * kx * ky
      }
      tile.set([sx, sy, xx + yy, xx * yy - xy * xy], j)
      power[0] += sx * sx + sy * sy
      power[1] += (xx + yy) ** 2
    }
  }
  const [slope, bend] = power.map((sum) => Math.sqrt(sum / (TILE * TILE)))
  for (let j = 0; j < tile.length; j += 4) {
    tile[j] /= slope
    tile[j + 1] /= slope
    tile[j + 2] /= bend
    tile[j + 3] /= bend * bend
  }
  return (ripples = tile)
}

/** Signed distance and current, rasterised once per layout. */
function rasterise({ width, height, shapes, k }: Scene): Field {
  const scale = width * height > 5e5 ? 0.8 : 1
  const w = Math.max(1, Math.ceil(width * scale))
  const h = Math.max(1, Math.ceil(height * scale))
  const data = new Float32Array(w * h * 4)
  for (let i = 0; i < data.length; i += 4) data[i] = FAR
  const own = new Float32Array(w * h).fill(FAR)
  const dx = new Float32Array(w * h)
  const dy = new Float32Array(w * h)
  const blend = 6 * k
  for (const shape of shapes) {
    const pad = shape.r + 17 * k
    const pts: Point[] = shape.kind === 'basin' ? [[shape.x0, shape.y], [shape.x1 + 0.01, shape.y]] : shape.pts
    let [left, right, up, down] = [w, 0, h, 0]
    for (let s = 1; s < pts.length; s++) {
      const [a, b] = [pts[s - 1], pts[s]]
      const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - pad) * scale))
      const x1 = Math.min(w - 1, Math.ceil((Math.max(a[0], b[0]) + pad) * scale))
      const y0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - pad) * scale))
      const y1 = Math.min(h - 1, Math.ceil((Math.max(a[1], b[1]) + pad) * scale))
      if (x1 < x0 || y1 < y0) continue
      left = Math.min(left, x0)
      right = Math.max(right, x1)
      up = Math.min(up, y0)
      down = Math.max(down, y1)
      const [vx, vy] = [b[0] - a[0], b[1] - a[1]]
      const squared = vx * vx + vy * vy || 1e-6
      const length = Math.sqrt(squared)
      for (let y = y0; y <= y1; y++) {
        for (let x = x0, i = y * w + x0; x <= x1; x++, i++) {
          const px = (x + 0.5) / scale - a[0]
          const py = (y + 0.5) / scale - a[1]
          const u = Math.max(0, Math.min(1, (px * vx + py * vy) / squared))
          const [ex, ey] = [px - u * vx, py - u * vy]
          const distance = Math.sqrt(ex * ex + ey * ey)
          if (distance - shape.r >= own[i]) continue
          own[i] = distance - shape.r
          if (shape.kind === 'basin') {
            // Water turns slowly inside a basin.
            const swirl = 0.55 * Math.min(1, distance / shape.r)
            dx[i] = (-ey / (distance || 1)) * swirl + 0.12
            dy[i] = (ex / (distance || 1)) * swirl
          } else {
            dx[i] = vx / length
            dy[i] = vy / length
          }
        }
      }
    }
    for (let y = up; y <= down; y++) {
      for (let i = y * w + left, end = y * w + right; i <= end; i++) {
        const mine = own[i]
        if (mine >= FAR) continue
        const j = i * 4
        const other = data[j]
        const m = Math.max(blend - Math.abs(other - mine), 0) / blend
        const solo = shape.kind === 'canal' && shape.solo
        // Where two canals meet, one current turns into the other.
        const share = solo ? Number(mine < other) : Math.max(0, Math.min(1, 0.5 + (other - mine) / (2 * blend)))
        data[j + 1] += (dx[i] - data[j + 1]) * share
        data[j + 2] += (dy[i] - data[j + 2]) * share
        data[j] = Math.min(other, mine) - (solo ? 0 : m * m * blend * 0.25)
        own[i] = FAR
      }
    }
  }
  smoothCurrent(data, w, h, Math.round(7 * k * scale))
  return { data, w, h, scale }
}

/** Averages the current over its neighborhood, so that canals which cross or double back share one without a seam. */
function smoothCurrent(data: Float32Array, w: number, h: number, reach: number) {
  const line = new Float32Array(Math.max(w, h))
  const pass = (count: number, length: number, across: number, along: number) => {
    for (const channel of [1, 2]) {
      for (let n = 0; n < count; n++) {
        const at = n * across * 4 + channel
        const step = along * 4
        for (let i = 0; i < length; i++) line[i] = data[at + i * step]
        let sum = 0
        for (let i = -reach; i < length; i++) {
          sum += (i + reach < length ? line[i + reach] : 0) - (i > reach ? line[i - reach - 1] : 0)
          if (i >= 0) data[at + i * step] = sum / (2 * reach + 1)
        }
      }
    }
  }
  pass(h, w, w, 1)
  pass(w, h, 1, w)
}

// ------------------------------------------------------------------- brushes

function trace(c: CanvasRenderingContext2D, pts: Point[]) {
  c.beginPath()
  pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])))
}

function traceShape(c: CanvasRenderingContext2D, shape: Shape, extra: number) {
  c.lineWidth = Math.max(0.5, 2 * shape.r + extra)
  trace(c, shape.kind === 'basin' ? [[shape.x0, shape.y], [shape.x1 + 0.1, shape.y]] : shape.pts)
  c.stroke()
}

const eased = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(1 - Math.max(0, t), 2.2))

function pour(c: CanvasRenderingContext2D, ink: Ink, clock: number, progress: number) {
  if (progress <= 0) return
  c.lineCap = 'round'
  if (ink.kind === 'canal') {
    const { pts, stops, r } = ink
    const [a, b] = [pts[0], pts.at(-1)!]
    const gradient = c.createLinearGradient(a[0], a[1], b[0], b[1])
    stops.forEach(([offset, color], i) => {
      const before = stops[i - 1]
      if (before && before[1] !== color) gradient.addColorStop((before[0] + offset) / 2, mixDyes(before[1], color))
      gradient.addColorStop(offset, color)
    })
    c.strokeStyle = gradient
    c.lineWidth = 2 * r + 5
    const length = progress < 1 ? pathLength(pts) : 0
    c.setLineDash(progress < 1 ? [length * progress, length * 2] : [])
    trace(c, pts)
    c.stroke()
    c.setLineDash([])
  } else if (ink.kind === 'basin') {
    const { basin, color } = ink
    c.strokeStyle = color
    c.lineWidth = (2 * basin.r + 5) * Math.min(1, 0.25 + progress * 0.75)
    trace(c, [[basin.x0, basin.y], [basin.x1 + 0.1, basin.y]])
    c.stroke()
  } else if (ink.kind === 'stream') {
    const { runs, dot, r, colors } = ink
    const lengths = runs.map(pathLength)
    const total = lengths.reduce((sum, l) => sum + l, 0)
    const n = colors.length
    const segment = Math.max(120, total / (n * 2.2))
    c.lineCap = 'butt'
    c.lineWidth = 2 * r + 7
    colors.forEach((color, i) => {
      c.strokeStyle = color
      let start = 0
      runs.forEach((pts, j) => {
        c.setLineDash(n > 1 ? [segment, segment * (n - 1)] : [])
        c.lineDashOffset = start - clock * 45 - i * segment
        trace(c, pts)
        c.stroke()
        start += lengths[j] - 60
      })
    })
    c.setLineDash([])
    c.lineDashOffset = 0
    c.lineCap = 'round'
    if (dot) pour(c, { kind: 'basin', id: 'dot', basin: dot, color: colors[Math.floor(clock / 2.6) % n] }, clock, 1)
  } else {
    const { x0, x1, y, r, colors } = ink
    const band = (2 * r + 4) / colors.length
    colors.forEach((color, i) => {
      c.fillStyle = color
      const top = y - r + 1 + (band - 0.9) * i
      const wave = (x: number) =>
        i ? top + Math.sin(x * 0.012 - clock * 1.1 + i * 2.1) * band * 0.34 + Math.sin(x * 0.031 - clock * 1.7 + i) * band * 0.14 : top - 6
      c.beginPath()
      c.moveTo(x0, y + r + 4)
      for (let x = x0; x < x1; x += 14) c.lineTo(x, wave(x))
      c.lineTo(x1, wave(x1))
      c.lineTo(x1, y + r + 4)
      c.fill()
    })
  }
}

// ------------------------------------------------------------------- engine

type Gl = {
  gl: WebGL2RenderingContext
  uniforms: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>
  before: WebGLTexture
  after: WebGLTexture
  dye: WebGLTexture
  ripple: WebGLTexture
  dispose: () => void
}

function setupGl(canvas: HTMLCanvasElement): Gl | null {
  if (typeof WebGL2RenderingContext === 'undefined') return null
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'default' })
  if (!gl) return null
  // Every handle is kept, so a failed setup or a teardown frees exactly what was built.
  const owned: (() => void)[] = []
  const dispose = () => {
    for (const free of owned.splice(0)) free()
  }
  const own = <T>(resource: T | null, free: (resource: T) => void): T => {
    if (!resource) throw new Error('WebGL allocation failed')
    owned.push(() => free(resource))
    return resource
  }
  try {
    const program = own(gl.createProgram(), (p) => gl.deleteProgram(p))
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = own(gl.createShader(type), (x) => gl.deleteShader(x))
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.bindAttribLocation(program, 0, 'a')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      dispose()
      return null
    }
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, own(gl.createBuffer(), (b) => gl.deleteBuffer(b)))
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const texture = (mipmaps: boolean, wrap: number = gl.CLAMP_TO_EDGE) => {
      const t = own(gl.createTexture(), (x) => gl.deleteTexture(x))
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      return t
    }
    const ripple = texture(false, gl.REPEAT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, TILE, TILE, 0, gl.RGBA, gl.FLOAT, rippleTile())
    return {
      gl,
      ripple,
      uniforms: Object.fromEntries(UNIFORMS.map((u) => [u, gl.getUniformLocation(program, u)])) as Gl['uniforms'],
      before: texture(false),
      after: texture(false),
      dye: texture(true),
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}

/**
 * Draws a scene into `host` and redraws only while something moves: dye settling, a layout
 * change, a running simulation or the pointer over water. It sleeps otherwise, and in
 * hidden tabs. A lost WebGL context hands over to Canvas2D until the browser restores it.
 */
export function createRelief(host: HTMLElement, onRenderer: (renderer: Renderer) => void): Relief {
  const none: Relief = { set: () => {}, destroy: () => {} }
  if (typeof CanvasRenderingContext2D === 'undefined') {
    onRenderer('svg')
    return none
  }
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  let still = motion?.matches ?? false
  const target = document.createElement('canvas')
  const settled = document.createElement('canvas')
  const scratch = document.createElement('canvas')
  const targetInk = target.getContext('2d')
  const settledInk = settled.getContext('2d')
  const scratchInk = scratch.getContext('2d')
  if (!targetInk || !settledInk || !scratchInk) {
    onRenderer('svg')
    return none
  }

  const newCanvas = () => {
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    return canvas
  }
  const glCanvas = newCanvas()
  let gpu: Gl | null = null
  try {
    gpu = setupGl(glCanvas)
  } catch {
    gpu = null
  }
  let flat: CanvasRenderingContext2D | null = null
  let canvas = glCanvas
  let scene: Scene | undefined
  let state: ReliefState = { live: false, uv: false, paused: false }
  let field: Field | undefined
  let layoutKey = ''
  const started = new Map<string, number>()
  let raf = 0
  let previous = 0
  let clock = 3
  let speed = 0
  let settleUntil = 0
  let mix = 1
  let mixFrom = 0
  let night = -1
  let quality = 1
  let slow = 0
  let scale = 1
  /** Where the pointer last touched the water, and the rings it left there. */
  const pointer = { x: -999, y: -999 }
  const rings = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, at: -Infinity }))
  let restAt = 0

  function drawWithoutGpu() {
    const next = newCanvas()
    flat = next.getContext('2d')
    canvas.replaceWith(next)
    canvas = next
    onRenderer(flat ? 'canvas2d' : 'svg')
  }
  host.prepend(canvas)
  if (gpu) onRenderer('webgl2')
  else drawWithoutGpu()

  function upload(texture: WebGLTexture, source: Field) {
    if (!gpu) return
    const { gl } = gpu
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, source.w, source.h, 0, gl.RGBA, gl.FLOAT, source.data)
  }

  function resize() {
    if (!scene) return
    const { width, height } = scene
    const density = Math.min(devicePixelRatio || 1, 2) * quality
    scale = Math.max(0.6, Math.min(density, Math.sqrt(3e6 / (width * height))))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
  }

  function progressOf(ink: Ink, now: number): number {
    if (!('grow' in ink) || ink.grow === undefined || still) return 1
    return eased((now - (started.get(`${ink.kind}:${ink.id}`) ?? now)) / 1000 - ink.grow)
  }

  function dyePass(now: number, amount: number) {
    if (!scene || !targetInk || !settledInk) return
    const c = targetInk
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, target.width, target.height)
    c.setTransform(DYE_SCALE, 0, 0, DYE_SCALE, 0, 0)
    c.lineJoin = 'round'
    for (const ink of scene.inks) pour(c, ink, clock, progressOf(ink, now))
    const s = settledInk
    if (amount >= 1) {
      s.globalAlpha = 1
      s.globalCompositeOperation = 'copy'
      s.drawImage(target, 0, 0)
    } else {
      s.globalAlpha = 1
      s.globalCompositeOperation = 'destination-out'
      s.fillStyle = `rgba(0,0,0,${amount})`
      s.fillRect(0, 0, settled.width, settled.height)
      s.globalCompositeOperation = 'lighter'
      s.globalAlpha = amount
      s.drawImage(target, 0, 0)
    }
    if (!gpu || flat) return
    const { gl } = gpu
    gl.bindTexture(gl.TEXTURE_2D, gpu.dye)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, settled)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  function drawGl({ gl, uniforms: u, before, after, dye, ripple }: Gl, { width, height, k }: Scene, now: number) {
    gl.viewport(0, 0, canvas.width, canvas.height)
    ;[before, after, dye, ripple].forEach((texture, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniform1i(u[(['A', 'B', 'D', 'W'] as const)[i]], i)
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1f(u.mt, mix)
    gl.uniform1f(u.t, clock % 3600)
    gl.uniform1f(u.sc, scale)
    gl.uniform1f(u.k, k)
    gl.uniform1f(u.nt, night)
    gl.uniform2f(u.size, width, height)
    gl.uniform2f(u.px, canvas.width, canvas.height)
    gl.uniform3fv(u.dr, rings.flatMap(({ x, y, at }) => [x, y, !still && now - at < RING ? Math.max(0, now - at) / 1000 : -1]))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  function drawFlat(c: CanvasRenderingContext2D, { width, height, shapes, k }: Scene) {
    const uv = night > 0.5
    if (scratch.width !== canvas.width || scratch.height !== canvas.height) {
      scratch.width = canvas.width
      scratch.height = canvas.height
    }
    const carve = (to: CanvasRenderingContext2D, color: string, extra: number, dx = 0, dy = 0) => {
      to.setTransform(scale, 0, 0, scale, dx * scale, dy * scale)
      to.lineCap = to.lineJoin = 'round'
      to.strokeStyle = color
      for (const shape of shapes) traceShape(to, shape, extra)
    }
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, canvas.width, canvas.height)
    carve(c, uv ? '#00000066' : '#10262c33', 3 * k, -1.2, -1.2)
    carve(c, uv ? '#4a4270' : '#fbfdfb', 3 * k, 1.4, 1.4)
    carve(c, uv ? '#07050f' : '#c5cdc9', 0)
    const s = scratchInk!
    const layer = (paint: () => void) => {
      s.setTransform(1, 0, 0, 1, 0, 0)
      s.globalCompositeOperation = 'source-over'
      s.clearRect(0, 0, scratch.width, scratch.height)
      paint()
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.drawImage(scratch, 0, 0)
    }
    layer(() => {
      carve(s, '#000', -1.5)
      s.globalCompositeOperation = 'source-in'
      s.setTransform(scale, 0, 0, scale, 0, 0)
      s.drawImage(settled, 0, 0, width, height)
    })
    layer(() => {
      // The upper bank casts its shadow on the water.
      carve(s, uv ? '#000000aa' : '#10262c70', 0)
      s.globalCompositeOperation = 'destination-out'
      carve(s, '#000', 0, 2, 2.4)
    })
  }

  function frame(now: number) {
    raf = 0
    if (!scene || state.paused || document.hidden) return
    const elapsed = now - previous
    if (elapsed >= 0 && elapsed < FRAME) return wake()
    const dt = Math.min(elapsed, 100) / 1000
    previous = now
    const rippling = !still && rings.some(({ at }) => now - at < RING)
    // A change sends a surge. The current then falls back to a drift, or to rest.
    const pace = still ? 0 : state.live || now < settleUntil ? 1 : state.drift && now < restAt ? DRIFT : 0
    const active = pace > 0 || rippling
    speed = still ? 0 : speed + (pace - speed) * Math.min(1, dt * (pace && pace < speed ? 1.6 : 4))
    if (speed < 0.01 && !pace) speed = 0
    clock += dt * speed
    if (mix < 1) {
      const u = Math.min(1, (now - mixFrom) / 850)
      mix = still || u >= 1 ? 1 : Math.max(0, u * u * (3 - 2 * u))
    }
    const nightTarget = state.uv ? 1 : 0
    night = still || night < 0 || Math.abs(nightTarget - night) < 0.01 ? nightTarget : night + (nightTarget - night) * Math.min(1, dt * 7)
    dyePass(now, still || now >= settleUntil + 400 ? 1 : 1 - Math.exp(-dt * 6))
    if (flat) drawFlat(flat, scene)
    else if (gpu) drawGl(gpu, scene, now)

    // Slow GPU: lower the resolution before the interface suffers.
    slow = elapsed > 45 && elapsed < 400 ? slow + 1 : Math.max(0, slow - 1)
    if (slow > 14 && quality > 0.5) {
      quality *= 0.75
      slow = 0
      resize()
    }
    if (active || speed > 0 || mix < 1 || night !== nightTarget || (!still && now < settleUntil + 450)) wake()
  }

  function wake() {
    if (raf || state.paused || document.hidden || !scene) return
    raf = requestAnimationFrame(frame)
  }

  function nudge() {
    previous = performance.now()
    wake()
  }

  function onPointer(e: PointerEvent) {
    if (still || !scene || state.paused) return
    restAt = performance.now() + REST
    if (state.drift && !raf) nudge()
    if (!field) return
    const box = canvas.getBoundingClientRect()
    if (!box.width || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return
    const x = ((e.clientX - box.left) / box.width) * scene.width
    const y = ((e.clientY - box.top) / box.height) * scene.height
    const at = Math.floor(Math.min(field.h - 1, y * field.scale)) * field.w + Math.floor(Math.min(field.w - 1, x * field.scale))
    // Only water ripples. Dry plaster keeps the renderer asleep.
    if (field.data[at * 4] > 2 || Math.hypot(x - pointer.x, y - pointer.y) < 26) return
    pointer.x = x
    pointer.y = y
    rings.push({ ...pointer, at: performance.now() })
    rings.shift()
    if (!raf) nudge()
  }
  function onLost(e: Event) {
    e.preventDefault()
    gpu = null
    drawWithoutGpu()
    resize()
    nudge()
  }
  function onRestored() {
    try {
      gpu = setupGl(glCanvas)
      if (!gpu) return
      // The layout may have changed while Canvas2D was in charge.
      if (scene) {
        field = rasterise(scene)
        upload(gpu.before, field)
        upload(gpu.after, field)
      }
    } catch {
      gpu?.dispose()
      gpu = null
      return
    }
    canvas.replaceWith(glCanvas)
    canvas = glCanvas
    flat = null
    mix = 1
    onRenderer('webgl2')
    resize()
    nudge()
  }
  function onMotion() {
    still = motion?.matches ?? false
    nudge()
  }
  window.addEventListener('pointermove', onPointer, { passive: true })
  window.addEventListener('pointerdown', onPointer, { passive: true })
  document.addEventListener('visibilitychange', nudge)
  motion?.addEventListener('change', onMotion)
  glCanvas.addEventListener('webglcontextlost', onLost)
  glCanvas.addEventListener('webglcontextrestored', onRestored)

  return {
    set(next, nextState) {
      // Hidden: stop drawing and leave the heavy work for the next time the table shows.
      if (nextState.paused) {
        state = nextState
        return
      }
      const now = performance.now()
      const resized = !scene || next.width !== scene.width || next.height !== scene.height
      const key = JSON.stringify([next.width, next.height, next.k, next.shapes.map((s) => (s.kind === 'basin' ? [s.x0, s.x1, s.y, s.r] : [s.r, s.pts]))])
      if (scene?.inks !== next.inks) settleUntil = now + SETTLE
      restAt = now + REST
      const ids = new Set(next.inks.map((ink) => `${ink.kind}:${ink.id}`))
      for (const id of started.keys()) if (!ids.has(id)) started.delete(id)
      for (const id of ids) if (!started.has(id)) started.set(id, now)
      scene = next
      state = nextState
      if (resized) {
        resize()
        target.width = settled.width = Math.max(1, Math.ceil(next.width * DYE_SCALE))
        target.height = settled.height = Math.max(1, Math.ceil(next.height * DYE_SCALE))
        dyePass(now, 1)
      }
      if (key !== layoutKey) {
        layoutKey = key
        const last = field
        // Only the WebGL2 shader reads the distance field.
        field = gpu ? rasterise(next) : undefined
        if (gpu && field) {
          const instant = resized || still || !last
          upload(gpu.before, instant ? field : last)
          upload(gpu.after, field)
          mix = instant ? 1 : 0
          mixFrom = now
        }
      }
      if (!raf) nudge()
    },
    destroy() {
      cancelAnimationFrame(raf)
      scene = undefined
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('visibilitychange', nudge)
      motion?.removeEventListener('change', onMotion)
      glCanvas.removeEventListener('webglcontextlost', onLost)
      glCanvas.removeEventListener('webglcontextrestored', onRestored)
      gpu?.dispose()
      // Frees the context now: browsers cap how many a page may hold.
      gpu?.gl.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
    },
  }
}
