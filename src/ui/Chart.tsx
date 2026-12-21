import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ACCOUNT_TYPES } from '../data/profile'
import type { AccountType, Projection, YearRow } from '../engine'
import { money, shortMoney } from './format'

interface Props {
  projection: Projection
  names: string[]
  /** Converts an end-of-year balance to the dollars being shown. */
  convert(row: YearRow, amount: number): number
}

const HEIGHT = 340
const EDGE = { top: 30, right: 12, bottom: 28, left: 52 }

/** Savings at the end of each year, stacked by type of account. */
export function Chart({ projection, names, convert }: Props) {
  const holder = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(700)
  const [active, setActive] = useState<number | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry!.contentRect.width)))
    observer.observe(holder.current!)
    return () => observer.disconnect()
  }, [])

  const { rows } = projection
  const types = ACCOUNT_TYPES.filter(({ type }) => rows.some((r) => r.endBalances[type] > 0.5))
  const totals = rows.map((r) => convert(r, r.endBalance))
  const step = niceStep(Math.max(1000, ...totals) / 4)
  const top = Math.ceil(Math.max(1000, ...totals) / step) * step
  const x = (i: number) => EDGE.left + (rows.length < 2 ? 0 : (i / (rows.length - 1)) * (width - EDGE.left - EDGE.right))
  const y = (amount: number) => EDGE.top + (1 - amount / top) * (HEIGHT - EDGE.top - EDGE.bottom)

  const stacked = types.map(({ type, label }, layer) => {
    const upTo = (r: YearRow, n: number) => types.slice(0, n).reduce((s, t) => s + convert(r, r.endBalances[t.type]), 0)
    const upper = rows.map((r, i) => `${x(i)},${y(upTo(r, layer + 1))}`)
    const lower = rows.map((r, i) => `${x(i)},${y(upTo(r, layer))}`).reverse()
    return { type, label, path: `M${upper.join('L')}L${lower.join('L')}Z` }
  })

  const retiring = rows.findIndex((r) => r.retired)
  const short = projection.firstShortfallYear === null ? -1 : rows.findIndex((r) => r.year === projection.firstShortfallYear)
  const every = Math.max(1, Math.ceil(rows.length / (width / 64) / 5) * 5)
  const leadAge = (r: YearRow) => r.ages[0] ?? r.year - (rows[0]!.year - rows[0]!.ages[0]!)

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left
    const i = Math.round(((at - EDGE.left) / (width - EDGE.left - EDGE.right)) * (rows.length - 1))
    setActive(Math.min(rows.length - 1, Math.max(0, i)))
  }
  const press = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!move) return
    e.preventDefault()
    setActive((i) => Math.min(rows.length - 1, Math.max(0, (i ?? (move > 0 ? -1 : rows.length)) + move)))
  }
  const row = active === null ? undefined : rows[active]

  return (
    <figure className="chart">
      <ul className="legend">
        {types.map(({ type, label }) => <li key={type}><i className={`swatch ${type}`} />{label}</li>)}
      </ul>
      <div ref={holder} className="plot">
        <svg
          width={width} height={HEIGHT} tabIndex={0} role="img"
          aria-label="Savings at the end of each year, by type of account. Use the left and right arrow keys to read each year; the table below has every figure."
          onPointerMove={point} onPointerDown={point} onPointerLeave={() => setActive(null)} onKeyDown={press} onBlur={() => setActive(null)}
        >
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((amount) => (
            <g key={amount}>
              <line className="grid" x1={EDGE.left} x2={width - EDGE.right} y1={y(amount)} y2={y(amount)} />
              <text className="tick" x={EDGE.left - 8} y={y(amount) + 4} textAnchor="end">{shortMoney(amount)}</text>
            </g>
          ))}
          {short >= 0 && <rect className="uncovered" x={x(short)} width={Math.max(2, x(rows.length - 1) - x(short))} y={EDGE.top} height={HEIGHT - EDGE.top - EDGE.bottom} />}
          {stacked.map(({ type, path }) => <path key={type} className={`area ${type}`} d={path} />)}
          {rows.map((r, i) => leadAge(r) % every === 0 && (
            <text key={r.year} className="tick" x={x(i)} y={HEIGHT - 8} textAnchor="middle">{leadAge(r)}</text>
          ))}
          {retiring > 0 && <Marker x={x(retiring)} width={width} label="Work ends" />}
          {short >= 0 && <Marker x={x(short)} width={width} label="Money runs out" />}
          {active !== null && <line className="cross" x1={x(active)} x2={x(active)} y1={EDGE.top} y2={HEIGHT - EDGE.bottom} />}
        </svg>
        {row && (
          <div className="tip" role="status" style={x(active!) < width / 2 ? { left: x(active!) + 12 } : { right: width - x(active!) + 12 }}>
            <strong>{row.year}</strong>
            <span>{row.ages.map((a, i) => a !== null && (names.length > 1 ? `${names[i]} ${a}` : `Age ${a}`)).filter(Boolean).join(', ')}</span>
            <dl>
              {[...types].reverse().map(({ type, label }) => (
                <div key={type}><dt><i className={`swatch ${type}`} />{label}</dt><dd>{money(convert(row, row.endBalances[type as AccountType]))}</dd></div>
              ))}
              <div className="total"><dt>Total</dt><dd>{money(convert(row, row.endBalance))}</dd></div>
            </dl>
          </div>
        )}
      </div>
      <figcaption>{names.length > 1 ? `${names[0]}’s age` : 'Age'}. Savings at the end of each year, without home equity.</figcaption>
    </figure>
  )
}

function Marker({ x, width, label }: { x: number; width: number; label: string }) {
  const flip = x > width - 120
  return (
    <g>
      <line className="marker" x1={x} x2={x} y1={EDGE.top - 12} y2={HEIGHT - EDGE.bottom} />
      <text className="note" x={flip ? x - 6 : x + 6} y={EDGE.top - 8} textAnchor={flip ? 'end' : 'start'}>{label}</text>
    </g>
  )
}

function niceStep(rough: number): number {
  const size = 10 ** Math.floor(Math.log10(rough))
  return [1, 2, 2.5, 5, 10].map((m) => m * size).find((s) => s >= rough)!
}
