import React from 'react';

export type Prov = 'public' | 'synthetic' | 'hypothetical';

export const PROV_LABEL: Record<Prov, string> = {
  public: 'Public',
  synthetic: 'Synthetic',
  hypothetical: 'Hypothetical',
};
export const PROV_HELP: Record<Prov, string> = {
  public: 'From a public source. See Method → Evidence.',
  synthetic: 'Computed on simulated telemetry with known ground truth. Not Supabase data.',
  hypothetical: 'Forecast from editable assumptions and current beliefs. Not a Supabase figure.',
};

export function Tag({ p }: { p: Prov }) {
  return (
    <span className={`tag tag-${p}`} title={PROV_HELP[p]}>
      {PROV_LABEL[p]}
    </span>
  );
}

export function money(x: number, digits = 0): string {
  if (!Number.isFinite(x)) return '—';
  const s = x < 0 ? '−' : '';
  const a = Math.abs(x);
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${s}$${Math.round(a / 1e3)}k`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}k`;
  return `${s}$${a.toFixed(digits)}`;
}
export const pct = (x: number, d = 0) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : '—');
export const int = (x: number) => (Number.isFinite(x) ? Math.round(x).toLocaleString('en-US') : '—');
export const signed = (x: number) => (x > 0 ? '+' : '') + money(x);

/** A traceable number: hover shows how it was computed. */
export function V({ children, how, p, strong }: { children: React.ReactNode; how: string; p?: Prov; strong?: boolean }) {
  return (
    <span className={`v ${strong ? 'v-strong' : ''} ${p ? `v-${p}` : ''}`} title={how}>
      {children}
    </span>
  );
}

export function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'default' | 'ghost' }) {
  const { kind = 'default', className, ...rest } = props;
  return <button {...rest} className={`btn btn-${kind} ${className ?? ''}`} />;
}

export function Section({ title, aside, children, id }: { title: string; aside?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section className="section" id={id}>
      <div className="section-head">
        <h2>{title}</h2>
        {aside && <div className="section-aside">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Calc({ children, label = 'Show calculation' }: { children: React.ReactNode; label?: string }) {
  return (
    <details className="calc">
      <summary>{label}</summary>
      <div className="calc-body">{children}</div>
    </details>
  );
}

/** Horizontal interval bar on a shared scale. */
export function RangeBar({ lo, mid, hi, min, max, marker, width = 180 }: { lo: number; mid: number; hi: number; min: number; max: number; marker?: number; width?: number }) {
  const span = max - min || 1;
  const x = (v: number) => ((Math.max(min, Math.min(max, v)) - min) / span) * width;
  return (
    <svg width={width} height={14} className="rangebar" aria-hidden>
      <line x1={0} x2={width} y1={7} y2={7} className="rb-axis" />
      {min < 0 && max > 0 && <line x1={x(0)} x2={x(0)} y1={1} y2={13} className="rb-zero" />}
      {marker !== undefined && <line x1={x(marker)} x2={x(marker)} y1={0} y2={14} className="rb-marker" />}
      <line x1={x(lo)} x2={x(hi)} y1={7} y2={7} className="rb-range" />
      <circle cx={x(mid)} cy={7} r={3} className="rb-mid" />
    </svg>
  );
}

export function TornadoBar({ low, high, maxAbs, width = 220 }: { low: number; high: number; maxAbs: number; width?: number }) {
  const half = width / 2;
  const s = (v: number) => (Math.abs(v) / (maxAbs || 1)) * half;
  const seg = (v: number, cls: string) =>
    v >= 0 ? <rect x={half} width={s(v)} y={2} height={10} className={cls} /> : <rect x={half - s(v)} width={s(v)} y={2} height={10} className={cls} />;
  return (
    <svg width={width} height={14} aria-hidden>
      {seg(low, 'tb-low')}
      {seg(high, 'tb-high')}
      <line x1={half} x2={half} y1={0} y2={14} className="rb-zero" />
    </svg>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}
