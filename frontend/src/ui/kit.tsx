import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Camera, Check, CircleAlert, CircleCheck, CircleHelp, House, X, type LucideIcon } from 'lucide-react';
import './kit.css';

type Tone = 'a' | 'r' | 'g' | 'l' | 'n';
type Kids = { children?: React.ReactNode };
const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');
const vars = (v: Record<string, string>) => v as React.CSSProperties;

/* ---- Layout ---- */
export const Page: React.FC<Kids & { narrow?: boolean; wide?: boolean }> = ({ children, narrow, wide }) => <div className={cx('k-page', narrow && 'narrow', wide && 'wide')}>{children}</div>;
export const Stack: React.FC<Kids & { g?: number }> = ({ children, g = 14 }) => <div className="k-stack" style={vars({ '--g': `${g}px` })}>{children}</div>;
export const Row: React.FC<Kids & { g?: number }> = ({ children, g = 10 }) => <div className="k-row" style={vars({ '--g': `${g}px` })}>{children}</div>;
/** `keep` leaves gaps on a short last row instead of stretching a few cards across the page. */
export const Grid: React.FC<Kids & { min?: number; keep?: boolean }> = ({ children, min = 280, keep }) => <div className={`k-grid${keep ? ' keep' : ''}`} style={vars({ '--m': `${min}px` })}>{children}</div>;
export const Two: React.FC<Kids> = ({ children }) => <div className="k-two">{children}</div>;
export const Box: React.FC<Kids & { tone?: 'l' | 'n' }> = ({ children, tone }) => <section className={cx('k-box', tone)}>{children}</section>;
export const Mut: React.FC<Kids & { size?: 14 | 15 | 16 }> = ({ children, size = 15 }) => <p className={cx('k-mut', size === 14 && 'k-sm', size === 15 && 'k-md')}>{children}</p>;

/* ---- Buttons and links ---- */
interface BtnProps extends Kids {
  to?: string; href?: string; onClick?: () => void; kind?: 'p' | 'd' | 'dp' | 't' | 'g'; icon?: LucideIcon; busy?: boolean; full?: boolean; small?: boolean; submit?: boolean; disabled?: boolean; label?: string;
}
export const Btn: React.FC<BtnProps> = ({ to, href, onClick, kind, icon: Icon, busy, full, small, submit, disabled, label, children }) => {
  const cls = cx('k-btn', kind, full && 'full', small && 'sm');
  const inner = <>{busy ? <span className="k-spin" aria-hidden="true" /> : Icon && <Icon size={18} aria-hidden="true" />}{children}</>;
  if (to) return <Link to={to} className={cls} onClick={onClick} aria-label={label}>{inner}</Link>;
  if (href) return <a href={href} className={cls} aria-label={label} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{inner}</a>;
  return <button type={submit ? 'submit' : 'button'} className={cls} onClick={onClick} disabled={busy || disabled} aria-busy={busy || undefined} aria-label={label}>{inner}</button>;
};
export const Back: React.FC<Kids & { to?: string; onClick?: () => void }> = ({ to, onClick, children }) => {
  const inner = <><ArrowLeft size={18} aria-hidden="true" />{children}</>;
  return to ? <Link to={to} className="k-back">{inner}</Link> : <button type="button" className="k-back" onClick={onClick}>{inner}</button>;
};

/* ---- Headings and messages ---- */
export const Head: React.FC<{ title: string; sub?: React.ReactNode; back?: { to?: string; onClick?: () => void; label: string }; action?: React.ReactNode }> = ({ title, sub, back, action }) => (
  <Stack g={6}>
    {back && <Back to={back.to} onClick={back.onClick}>{back.label}</Back>}
    <div className="k-head"><div><h1>{title}</h1>{sub && <Mut size={16}>{sub}</Mut>}</div>{action}</div>
  </Stack>
);
const TONE_ICON: Record<Tone, LucideIcon> = { a: CircleAlert, r: CircleAlert, g: CircleCheck, l: CircleHelp, n: CircleHelp };
export const Note: React.FC<{ tone: Tone; title: string; children?: React.ReactNode; action?: React.ReactNode; icon?: LucideIcon }> = ({ tone, title, children, action, icon }) => {
  const Icon = icon || TONE_ICON[tone];
  return <div className={cx('k-note', `k-${tone}`)} role={tone === 'r' ? 'alert' : undefined}><div><Icon size={22} aria-hidden="true" /><span><strong>{title}</strong>{children && <p>{children}</p>}</span></div>{action}</div>;
};
export const Badge: React.FC<Kids & { tone: Tone; icon?: LucideIcon }> = ({ tone, icon: Icon, children }) => <span className={cx('k-badge', `k-${tone}`)}>{Icon && <Icon size={16} aria-hidden="true" />}{children}</span>;

export const StateView: React.FC<{ tone: Tone; icon: LucideIcon; title: string; text?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode }> = ({ tone, icon: Icon, title, text, actions, children }) => (
  <Page narrow><div className="k-state"><Stack g={20}>
    <span className={cx('k-state-i', `k-${tone}`)}><Icon size={32} aria-hidden="true" /></span>
    <Stack g={8}><h1>{title}</h1>{text && <p>{text}</p>}</Stack>
    {actions && <Row>{actions}</Row>}
    {children}
  </Stack></div></Page>
);
export const Loading: React.FC<{ what?: string }> = ({ what = 'Loading' }) => {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setSlow(true), 6000); return () => window.clearTimeout(t); }, []);
  return <Page><div className="k-load" role="status" aria-label={what}><i /><i /><i /><i />{slow && <Mut>Still loading. Your connection may be slow.</Mut>}</div></Page>;
};

/* ---- Forms ---- */
type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { label: string; hint?: string; error?: string; onChange: (value: string) => void };
const Below: React.FC<{ id: string; hint?: string; error?: string }> = ({ id, hint, error }) =>
  error ? <span id={id} className="k-err" role="alert"><CircleAlert size={18} aria-hidden="true" />{error}</span> : hint ? <span id={id} className="k-hint">{hint}</span> : null;
export const Field: React.FC<InputProps> = ({ label, hint, error, onChange, ...rest }) => {
  const id = useId();
  return <label className="k-field">{label}<input {...rest} aria-invalid={error ? true : undefined} aria-describedby={hint || error ? id : undefined} onChange={(e) => onChange(e.target.value)} /><Below id={id} hint={hint} error={error} /></label>;
};
export const Area: React.FC<{ label: string; value: string; onChange: (v: string) => void; rows?: number; hint?: string; error?: string; maxLength?: number; placeholder?: string }> = ({ label, value, onChange, rows = 4, hint, error, maxLength = 1000, placeholder }) => {
  const id = useId();
  return <label className="k-field">{label}<textarea rows={rows} value={value} maxLength={maxLength} placeholder={placeholder} aria-invalid={error ? true : undefined} aria-describedby={hint || error ? id : undefined} onChange={(e) => onChange(e.target.value)} /><Below id={id} hint={hint} error={error} /></label>;
};
export const Select: React.FC<{ label: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; error?: string; hint?: string; empty?: string }> = ({ label, value, onChange, options, error, hint, empty }) => {
  const id = useId();
  return <label className="k-field">{label}<select value={value} aria-invalid={error ? true : undefined} aria-describedby={hint || error ? id : undefined} onChange={(e) => onChange(e.target.value)}>{empty && <option value="">{empty}</option>}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select><Below id={id} hint={hint} error={error} /></label>;
};
export function Radios<T extends string>({ label, options, value, onChange, error }: { label: string; options: Array<{ value: T; label: string; sub?: string }>; value: T | ''; onChange: (v: T) => void; error?: string }) {
  const name = useId();
  return <fieldset className="k-set" aria-describedby={error ? `${name}e` : undefined}><legend>{label}</legend>{options.map((o) => (
    <label key={o.value} className="k-radio"><input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} /><span><strong>{o.label}</strong>{o.sub && <small>{o.sub}</small>}</span></label>
  ))}<Below id={`${name}e`} error={error} /></fieldset>;
}
export const Tick: React.FC<{ checked: boolean; onChange: (v: boolean) => void } & Kids> = ({ checked, onChange, children }) => <label className="k-check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{children}</span></label>;
export function Chips<T extends string>({ options, value, onChange, label }: { options: Array<{ value: T; label: string; count?: number }>; value: T; onChange: (v: T) => void; label: string }) {
  return <div className="k-chips" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" className="k-chip" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}{o.count ? ` (${o.count})` : ''}</button>)}</div>;
}
export const Progress: React.FC<{ step: number; of: number; name: string }> = ({ step, of, name }) => (
  <Stack g={8}><p className="k-mut k-sm" style={{ fontWeight: 600 }}>Step {step} of {of}: {name}</p><div className="k-prog" role="progressbar" aria-valuenow={step} aria-valuemin={0} aria-valuemax={of} aria-label={name}>{Array.from({ length: of }, (_, i) => <span key={i} className={i < step ? 'on' : undefined} />)}</div></Stack>
);

export const PAPER_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
export const paperProblem = (file: File): string | null =>
  !PAPER_TYPES.includes(file.type) ? 'Use a JPG, PNG or PDF.' : file.size > 10 * 1024 * 1024 ? 'That file is over 10 MB. Take the photo again at a smaller size.' : file.size === 0 ? 'That file is empty.' : null;

export const Upload: React.FC<{ title: string; hint: string; fileName?: string; upload: (file: File) => Promise<void>; onRemove?: () => void }> = ({ title, hint, fileName, upload, onRemove }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const last = useRef<File | null>(null);
  const send = async (file: File) => {
    last.current = file;
    const problem = paperProblem(file);
    if (problem) { last.current = null; setError(problem); return; }
    setBusy(true); setError('');
    try { await upload(file); } catch (err) { setError(errorText(err, 'It did not upload.')); } finally { setBusy(false); }
  };
  const Icon = error ? CircleAlert : fileName ? CircleCheck : Camera;
  return (
    <div className={cx('k-upl', Boolean(error) && 'bad', Boolean(fileName) && !error && 'done')}>
      <Icon size={24} aria-hidden="true" color={error ? '#B42318' : fileName ? '#16794A' : '#5D5D78'} />
      <div><p>{title}</p><p style={error ? { color: '#B42318', fontWeight: 600 } : undefined} role={error ? 'alert' : undefined}>{busy ? 'Uploading…' : error || fileName || hint}</p></div>
      {error && last.current && !busy && <Btn small kind="p" onClick={() => void send(last.current as File)}>Try again</Btn>}
      {fileName && !busy && !error && onRemove && <Btn small kind="t" onClick={onRemove} label={`Remove ${title}`}>Remove</Btn>}
      {/* A real file input inside the label keeps it working with keyboards and screen readers. */}
      <label className={cx('k-btn sm', !fileName && !error && 'p')} aria-busy={busy || undefined}>{busy ? <span className="k-spin" /> : null}{fileName || error ? 'Change' : 'Add'}<input type="file" accept={PAPER_TYPES.join(',')} disabled={busy} aria-label={title} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f); }} /></label>
    </div>
  );
};

/* ---- Facts, lists, tables ---- */
export const Facts: React.FC<{ rows: Array<[string, React.ReactNode] | null | false> }> = ({ rows }) => <dl className="k-kv">{rows.filter(Boolean).map((r) => { const [k, v] = r as [string, React.ReactNode]; return <div key={k}><dt>{k}</dt><dd>{v || 'Not given'}</dd></div>; })}</dl>;
export const Item: React.FC<{ title: React.ReactNode; sub?: React.ReactNode; left?: React.ReactNode; right?: React.ReactNode }> = ({ title, sub, left, right }) => <div className="k-li">{left}<div className="mid"><strong>{title}</strong>{sub && <Mut size={14}>{sub}</Mut>}</div>{right}</div>;
export const Timeline: React.FC<{ steps: Array<{ state: 'd' | 'n' | 't' | 'x'; title: string; sub?: string }> }> = ({ steps }) => (
  <ol className="k-tl">{steps.map((s) => <li key={s.title} className={s.state}><span className="rail"><i>{s.state === 'd' ? <Check size={15} strokeWidth={2.6} /> : s.state === 'x' ? <X size={15} strokeWidth={2.6} /> : null}</i></span><div><p>{s.title}</p>{s.sub && <Mut size={14}>{s.sub}</Mut>}</div></li>)}</ol>
);
export const Table: React.FC<{ name: string; heads: string[]; rows: Array<{ key: string; cells: React.ReactNode[] }> }> = ({ name, heads, rows }) => (
  <>
    <div className="k-tbl"><table aria-label={name}><thead><tr>{heads.map((h, i) => <th key={i} scope="col">{h || <span aria-hidden="true">&nbsp;</span>}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.key}>{r.cells.map((c, i) => i === 0 ? <th key={i} scope="row">{c}</th> : <td key={i}>{c}</td>)}</tr>)}</tbody></table></div>
    <div className="k-cards">{rows.map((r) => <Box key={r.key}><h2>{r.cells[0]}</h2><Facts rows={heads.map((h, i) => (i > 0 && h ? [h, r.cells[i]] : null))} />{heads.map((h, i) => (i > 0 && !h ? <div key={i}>{r.cells[i]}</div> : null))}</Box>)}</div>
  </>
);
export const Photo: React.FC<{ src?: string; alt: string; style?: React.CSSProperties }> = ({ src, alt, style }) => {
  const [broken, setBroken] = useState(false);
  return src && !broken ? <img className="k-photo" src={src} alt={alt} loading="lazy" style={style} onError={() => setBroken(true)} /> : <span className="k-photo none" role="img" aria-label={`${alt}. No photo`} style={style}><House size={28} aria-hidden="true" /></span>;
};
export const HomeLine: React.FC<{ photo?: string; title: string; sub?: React.ReactNode; right?: React.ReactNode }> = ({ photo, title, sub, right }) => <div className="k-home"><Photo src={photo} alt={title} style={{ width: 84, height: 68, borderRadius: 10, flex: 'none' }} /><div><strong>{title}</strong>{sub && <Mut>{sub}</Mut>}</div>{right}</div>;
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || 'R';
export const Avatar: React.FC<{ name: string }> = ({ name }) => <span className="k-round ava" aria-hidden="true">{initials(name)}</span>;

/* ---- Words ---- */
export const naira = (amount: number) => `₦${Math.round(amount).toLocaleString('en-NG')}`;
export const period = (p?: string) => (p === 'per_month' ? 'a month' : p === 'per_sale' ? 'to buy' : 'a year');
export const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '');
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function ago(iso?: string | null): string {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${plural(mins, 'minute')} ago`;
  if (mins < 1440) return `${plural(Math.floor(mins / 60), 'hour')} ago`;
  if (mins < 10080) return `${plural(Math.floor(mins / 1440), 'day')} ago`;
  return day(iso);
}

/** Plain words for anything that can go wrong. Database text is only shown when we wrote it. */
export function errorText(err: unknown, fallback = 'That did not work.'): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'You are offline. Nothing was lost. Try again when you are connected.';
  const e = err as { message?: string; code?: string } | undefined;
  const text = e?.message || '';
  if (/failed to fetch|networkerror|load failed|timeout|failed to send a request/i.test(text)) return 'We could not reach Rentivo. Check your connection and try again.';
  if (/jwt|refresh token/i.test(text)) return 'You have been signed out. Sign in again to carry on.';
  // P0001 is a message raised by our own rules. Other codes are the database talking to itself.
  if (e?.code && e.code !== 'P0001') return `${fallback} Try again in a minute.`;
  return text && text.length < 220 ? text : `${fallback} Try again in a minute.`;
}

/* ---- Loading and doing things ---- */
export function useLoad<T>(load: () => Promise<T>, deps: React.DependencyList) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const turn = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async (quiet = false) => {
    const mine = ++turn.current;
    if (!quiet) setState((s) => ({ ...s, loading: true, error: undefined }));
    try {
      const data = await run();
      if (mine === turn.current) setState({ data, loading: false });
    } catch (err) {
      console.error(err);
      if (mine === turn.current) setState((s) => (quiet && s.data !== undefined ? s : { loading: false, error: errorText(err, 'This page did not load.') }));
    }
  }, [run]);
  useEffect(() => { void reload(); return () => { turn.current++; }; }, [reload]);
  return { ...state, reload };
}
export function useAction() {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const running = useRef(false);
  const run = useCallback(async (name: string, work: () => Promise<void>, fallback?: string) => {
    if (running.current) return; // A double tap must never send twice.
    running.current = true; setBusy(name); setError('');
    try { await work(); } catch (err) { console.error(err); setError(errorText(err, fallback)); } finally { running.current = false; setBusy(''); }
  }, []);
  return { busy, error, setError, run };
}
/** Shows loading, then a failure with "Try again", then the page. */
export function Loaded<T>({ of, what, children }: { of: { data?: T; error?: string; loading: boolean; reload: () => Promise<void> }; what?: string; children: (data: T) => React.ReactNode }) {
  if (of.data !== undefined) return <>{children(of.data)}</>;
  if (of.error) return <StateView tone="a" icon={CircleAlert} title="This did not load" text={of.error} actions={<Btn kind="p" busy={of.loading} onClick={() => void of.reload()}>Try again</Btn>} />;
  return <Loading what={what} />;
}
