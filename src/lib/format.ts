export const fmtTime = (ts: number) => new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
export const fmtDay = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
export const fmtStamp = (ts: number) => `${fmtDay(ts)}, ${fmtTime(ts)}`;
export const fmtWeekday = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' });
export function ago(ts: number, now = Date.now()) {
  const m = Math.round((now - ts) / 60e3);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
export const mm = (v: number) => `${v < 0.05 ? 0 : v < 10 ? v.toFixed(1) : Math.round(v)} mm`;
