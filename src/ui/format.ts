export const money = (n: number) => `${n < -0.5 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`

export function shortMoney(n: number): string {
  const size = Math.abs(n)
  if (size >= 999_500) return `$${(n / 1e6).toFixed(size >= 9_995_000 ? 0 : 1)}M`
  if (size >= 1_000) return `$${Math.round(n / 1e3)}K`
  return `$${Math.round(n)}`
}
