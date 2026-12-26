/** One line of a result: what it is, and what it came to. Belongs in a `dl`. */
export function Fact({ label, value, good = false, warn = false }: { label: string; value: string; good?: boolean; warn?: boolean }) {
  return (
    <div className="home-row">
      <dt>{label}</dt>
      <dd style={{ color: warn ? "var(--warn)" : good ? "var(--good)" : "var(--ink-70)" }}>{value}</dd>
    </div>
  )
}
