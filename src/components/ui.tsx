import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { BANDS, bandOf, type Band } from '../lib/risk';

/** Shows `fallback` if anything inside fails to load or draw. */
export class Guard extends Component<{ children: ReactNode; fallback: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? this.props.fallback : this.props.children; }
}

export function BandBadge({ band, children }: { band: Band; children?: ReactNode }) {
  return <span className={`badge band-${band}`}><i aria-hidden="true" />{children ?? BANDS[band].label}</span>;
}
export const Sample = () => <span className="badge sample" title="Example data from the prototype. Edit the record to replace it.">Sample</span>;

export function Panel({ title, sub, actions, children, className = '', id }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`panel ${className}`} id={id}>
      {(title || actions) && <header className="panel-head"><div>{title && <h2>{title}</h2>}{sub && <p>{sub}</p>}</div>{actions && <div className="row">{actions}</div>}</header>}
      {children}
    </section>
  );
}

/** Counts to a new value when it changes. Skips the motion if the person asked for less. */
export function Count({ value, digits = 0 }: { value: number; digits?: number }) {
  const [shown, setShown] = useState(value); const from = useRef(0); const first = useRef(true);
  useEffect(() => {
    const start = first.current ? 0 : from.current; first.current = false;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) { setShown(value); from.current = value; return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, Math.max(0, (t - t0) / 600)); const v = start + (value - start) * (1 - (1 - k) ** 3); from.current = v; setShown(v); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="num">{shown.toFixed(digits)}</span>;
}

export function Gauge({ score, size = 132 }: { score: number; size?: number }) {
  const r = 52; const len = Math.PI * 1.5 * r; const band = BANDS[bandOf(score)];
  return (
    <div className="gauge" style={{ width: size, height: size }} role="img" aria-label={`Risk score ${score} of 99, ${band.label}`}>
      <svg viewBox="0 0 128 128" aria-hidden="true">
        <g transform="rotate(135 64 64)" fill="none" strokeWidth="8" strokeLinecap="round">
          <circle cx="64" cy="64" r={r} stroke="var(--line)" strokeDasharray={`${len} 999`} />
          <circle cx="64" cy="64" r={r} stroke={band.color} strokeDasharray={`${(len * score) / 99} 999`} className="gauge-arc" />
        </g>
      </svg>
      <div><strong><Count value={score} /></strong><span>{band.label}</span></div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) { d.showModal(); d.querySelector<HTMLElement>('[data-first]')?.focus(); } if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} className={`modal${wide ? ' wide' : ''}`} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      {open && <div className="modal-in"><header><h2>{title}</h2><button className="icon-btn" onClick={() => ref.current?.close()} aria-label="Close"><X size={18} /></button></header>{children}</div>}
    </dialog>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children && <p>{children}</p>}{action}</div>;
}
export const Loading = ({ text = 'Loading' }: { text?: string }) => <div className="empty"><span className="contour-loader" aria-hidden="true" /><p role="status">{text}</p></div>;

export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}
export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;
}

/** `points` already include the lower weight given to site factors in dry weather. */
export function PartBars({ parts }: { parts: { key: string; label: string; points: number; max: number; why: string }[] }) {
  return <ul className="parts">{parts.map((p) => (
    <li key={p.key}><div><span>{p.label}</span><b className="num">{p.points.toFixed(p.points % 1 ? 1 : 0)}<small> of {p.max}</small></b></div>
      <div className="bar"><i style={{ width: `${(p.points / p.max) * 100}%` }} /></div><small>{p.why}</small></li>))}<li className="hint">In light rain, the other factors count for less than their full points.</li></ul>;
}

export function useNow(ms = 30000) {
  const [now, set] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
export const go = (hash: string) => { location.hash = hash; };
export function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const [r, set] = useState(read);
  useEffect(() => { const f = () => set(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}
