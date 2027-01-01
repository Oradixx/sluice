import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRelief, type Relief, type Renderer } from './relief'
import { svgPath, type Ink, type Point, type Scene, type Shape } from './geometry'
import type { Light } from './lighting'

const pointsOf = (shape: Shape): Point[] =>
  shape.kind === 'basin' ? [[shape.x0, shape.y], [shape.x1 + 0.1, shape.y]] : shape.pts

/** First-class renderer for browsers without any canvas: same scene, plain strokes. */
function SvgRelief({ width, height, shapes, inks }: Scene) {
  const stroke = (pts: Point[], r: number, color: string, key: string) => (
    <path key={key} d={svgPath(pts)} stroke={color} strokeWidth={2 * r} />
  )
  const paint = (ink: Ink) => {
    if (ink.kind === 'basin') return stroke(pointsOf(ink.basin), ink.basin.r - 1.5, ink.color, ink.id)
    if (ink.kind === 'canal') {
      return ink.stops.map(([offset, color], i, all) => {
        if (i && color === all[i - 1][1]) return null
        const start = i ? (all[i - 1][0] + offset) / 2 : 0
        return (
          <path
            key={ink.id + i}
            d={svgPath(ink.pts)}
            stroke={color}
            strokeWidth={2 * ink.r - 2}
            pathLength={1}
            strokeLinecap={start ? 'butt' : undefined}
            strokeDasharray={start ? `0 ${start} 1` : undefined}
          />
        )
      })
    }
    if (ink.kind === 'strata') {
      const band = (2 * ink.r) / ink.colors.length
      return ink.colors.map((color, i) => (
        <rect key={color} x={ink.x0} y={ink.y - ink.r + band * i} width={ink.x1 - ink.x0} height={band} fill={color} />
      ))
    }
    const segment = 180
    const dot = ink.dot && stroke(pointsOf(ink.dot), ink.dot.r - 1.5, ink.colors[0], 'dot')
    const runs = ink.colors.map((color, i) =>
      ink.runs.map((pts, j) => (
        <path
          key={color + j}
          d={svgPath(pts)}
          stroke={color}
          strokeWidth={2 * ink.r - 3}
          strokeLinecap="butt"
          strokeDasharray={ink.colors.length > 1 ? `${segment} ${segment * (ink.colors.length - 1)}` : undefined}
          strokeDashoffset={-i * segment}
        />
      )),
    )
    return [dot, ...runs]
  }
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <g className="relief-ridge">{shapes.map((s) => stroke(pointsOf(s), s.r + 2, 'currentColor', `${s.kind}:${s.id}`))}</g>
      <g className="relief-bed">{shapes.map((s) => stroke(pointsOf(s), s.r, 'currentColor', `${s.kind}:${s.id}`))}</g>
      {inks.map(paint)}
    </svg>
  )
}

type Props = {
  scene: Scene
  light: Light
  /** Keeps the water moving. Otherwise it settles, then rendering stops. */
  live?: boolean
  /** Keeps a slow current while somebody is around. */
  drift?: boolean
  paused?: boolean
  className?: string
}
/** The carved table under a view. Decorative: controls and text live in the layers above. */
export function HydraulicCanvas({ scene, light, live = false, drift = false, paused = false, className = '' }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const relief = useRef<Relief>(undefined)
  const [renderer, setRenderer] = useState<Renderer>()
  // A table that has never been shown costs nothing. Once shown, it keeps its renderer.
  const [shown, setShown] = useState(!paused)
  if (!paused && !shown) setShown(true)
  useLayoutEffect(() => {
    if (!shown) return
    const engine = createRelief(host.current!, setRenderer)
    relief.current = engine
    return () => {
      engine.destroy()
      relief.current = undefined
    }
  }, [shown])
  useEffect(() => {
    if (scene.width > 0 && scene.height > 0) relief.current?.set(scene, { live, drift, uv: light === 'uv', paused })
  }, [shown, scene, light, live, drift, paused])
  return (
    <div ref={host} className={'relief ' + className} data-renderer={renderer} aria-hidden="true">
      {renderer === 'svg' && <SvgRelief {...scene} />}
    </div>
  )
}
