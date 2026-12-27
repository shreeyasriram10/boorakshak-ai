import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Phone, RotateCcw, Send, Square, Volume2, VolumeX, X } from 'lucide-react';
import { answer, type Reply } from '../lib/assistant';
import { getState, setSettings, useApp } from '../lib/store';
import { call } from '../lib/api';
import { snapshot } from '../lib/assistant';
import { exportPdf } from '../lib/reports';

type Msg = { me: true; text: string } | ({ me: false } & Reply);
type Rec = { lang: string; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const Speech = (): (new () => Rec) | undefined => { const w = window as unknown as Record<string, new () => Rec>; return w.SpeechRecognition ?? w.webkitSpeechRecognition; };
const KEY = 'bhoorakshak.v1.chat';
const HELLO: { me: false } & Reply = { me: false, text: 'Ask about risk, rain, soil, forecasts or incidents. I answer from the readings loaded in this app.', followUps: ['What is happening right now?', 'Which locations need attention?', 'What if 100 mm falls at Coonoor?'] };
const read = (): Msg[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? ''); return Array.isArray(v) && v.length ? v : [HELLO]; } catch { return [HELLO]; } };

export function Assistant({ open, onClose, emergency }: { open: boolean; onClose: () => void; emergency: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>(read); const [text, setText] = useState(''); const [mode, setMode] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle'); const [err, setErr] = useState('');
  const voice = useApp((s) => s.settings.voiceReplies); const rec = useRef<Rec | null>(null); const end = useRef<HTMLDivElement>(null); const input = useRef<HTMLInputElement>(null); const last = useRef<string | undefined>(undefined); const timer = useRef(0); const aiBack = useRef(0);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(msgs.slice(-60))); } catch { /* full */ } end.current?.scrollIntoView({ block: 'end' }); }, [msgs, mode]);
  const quiet = useCallback(() => { rec.current?.abort(); if ('speechSynthesis' in window) speechSynthesis.cancel(); setMode('idle'); }, []);
  useEffect(() => { if (open) { input.current?.focus({ preventScroll: true }); end.current?.scrollIntoView({ block: 'end' }); } else { clearTimeout(timer.current); quiet(); } }, [open, quiet]);
  useEffect(() => { if (!open) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose(); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [open, onClose]);

  const speak = (r: Reply) => { if (!('speechSynthesis' in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance([r.text, ...(r.bullets ?? [])].join(' ')); u.lang = 'en-IN'; u.onend = u.onerror = () => setMode((m) => (m === 'speaking' ? 'idle' : m)); setMode('speaking'); speechSynthesis.speak(u); };
  const ask = (q: string) => {
    q = q.trim(); if (!q || mode === 'thinking') return; quiet(); setErr(''); setText(''); setMsgs((m) => [...m, { me: true, text: q }]); setMode('thinking');
    timer.current = window.setTimeout(async () => {
      let r: Reply; try { r = answer(q, getState(), last.current); } catch { r = { text: 'Something went wrong while reading the data. Try asking in another way.', followUps: HELLO.followUps }; }
      // A signed-in person gets a written answer from the AI model. Actions, emergencies and what-ifs stay with the rules.
      if (getState().session && Date.now() > aiBack.current && !r.action && !/what if|suppose/i.test(q)) {
        try { const a = await call<{ text: string }>('assistant', { question: q, data: snapshot(getState()), history: msgs.slice(-6).map((m) => ({ role: m.me ? 'user' : 'assistant', content: m.text })) }); r = { ...r, text: a.text, bullets: undefined, source: 'AI model, using the loaded readings. It can make mistakes.' }; } catch { aiBack.current = Date.now() + 10 * 60e3; }
      }
      if (r.stationId) last.current = r.stationId; setMsgs((m) => [...m, { me: false, ...r }]); setMode('idle');
      if (r.action?.kind === 'go') location.hash = r.action.hash; if (r.action?.kind === 'emergency') emergency(); if (r.action?.kind === 'report') exportPdf().catch(() => setErr('The PDF could not be made.'));
      if (getState().settings.voiceReplies) speak(r);
    }, 260);
  };
  const listen = () => {
    const S = Speech(); if (!S) { setErr('This browser has no voice input. Chrome, Edge and Safari do.'); return; }
    quiet(); setErr(''); const r = new S(); rec.current = r; r.lang = 'en-IN'; r.interimResults = true; let heard = '';
    r.onresult = (e) => { const x = e.results[e.results.length - 1]; heard = x[0].transcript; setText(heard); };
    r.onerror = (e) => { if (e.error !== 'aborted') setErr(e.error === 'not-allowed' ? 'The microphone is blocked. Allow it in your browser settings.' : e.error === 'no-speech' ? 'I did not hear anything. Try again.' : 'Voice input stopped. Try again or type your question.'); heard = ''; };
    r.onend = () => { setMode('idle'); if (heard) ask(heard); }; try { r.start(); setMode('listening'); } catch { setErr('Voice input could not start.'); }
  };
  return (
    <aside className={`assistant${open ? ' open' : ''}`} aria-label="Assistant" inert={!open}>
      <header><div className={`orb ${mode}`} aria-hidden="true"><i /><i /><i /></div><div><h2>Assistant</h2><small role="status">{{ idle: 'Answers from live readings', listening: 'Listening', thinking: 'Checking the readings', speaking: 'Speaking' }[mode]}</small></div>
        <button className="icon-btn" aria-label={voice ? 'Turn off spoken answers' : 'Turn on spoken answers'} aria-pressed={voice} onClick={() => { setSettings({ voiceReplies: !voice }); if (voice) quiet(); }}>{voice ? <Volume2 size={18} /> : <VolumeX size={18} />}</button><button className="icon-btn" aria-label="Clear the conversation" onClick={() => { quiet(); last.current = undefined; setMsgs([HELLO]); }}><RotateCcw size={17} /></button><button className="icon-btn" aria-label="Close assistant" onClick={onClose}><X size={18} /></button></header>
      <div className="chat" role="log" aria-live="polite" tabIndex={0}>{msgs.map((m, i) => (m.me ? <p key={i} className="me">{m.text}</p> : <div key={i} className="bot"><p>{m.text}</p>{m.bullets && <ul>{m.bullets.map((b, k) => <li key={k}>{b}</li>)}</ul>}{m.action?.kind === 'emergency' && <a className="btn danger" href="tel:112"><Phone size={16} />Call 112</a>}{m.source && <small>Source: {m.source}</small>}
        {i === msgs.length - 1 && m.followUps.length > 0 && <div className="chips">{m.followUps.map((f) => <button key={f} onClick={() => ask(f)}>{f}</button>)}</div>}</div>))}{mode === 'thinking' && <div className="bot dots" aria-hidden="true"><i /><i /><i /></div>}<div ref={end} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <form onSubmit={(e) => { e.preventDefault(); ask(text); }}><input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={mode === 'listening' ? 'Listening' : 'Ask a question'} aria-label="Your question" maxLength={300} />{mode === 'listening' || mode === 'speaking' ? <button type="button" className="icon-btn live" aria-label="Stop" onClick={() => (mode === 'listening' ? rec.current?.stop() : quiet())}><Square size={16} /></button> : <button type="button" className="icon-btn" aria-label="Ask by voice" onClick={listen}><Mic size={18} /></button>}<button className="icon-btn send" aria-label="Send" disabled={!text.trim()}><Send size={17} /></button></form>
    </aside>
  );
}
