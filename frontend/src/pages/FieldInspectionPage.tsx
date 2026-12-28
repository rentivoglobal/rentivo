import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Camera, CircleAlert, CircleCheck, Clock, MapPin, Phone, WifiOff } from 'lucide-react';
import { ACCESS, PHOTOS, QUESTIONS, VERDICTS, type Gps, type Report } from '../lib/inspection';
import { inspectionService, type InspectionHome } from '../services/inspectionService';
import { SUPPORT_EMAIL } from '../lib/config';
import { Area, Back, Box, Btn, Chips, Facts, Field, Head, Loaded, Mut, Note, Page, Photo, Progress, Radios, Row, Stack, StateView, day, useAction, useLoad } from '../ui/kit';

interface Draft { step: number; name: string; phone: string; access: string; gps?: Gps; answers: Record<string, string>; photos: Record<string, string>; verdict: string; notes: string }
const EMPTY: Draft = { step: 1, name: '', phone: '', access: '', answers: {}, photos: {}, verdict: '', notes: '' };
const keyFor = (token: string) => `rentivo:inspection:${token}`;
const readDraft = (token: string): Draft => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(keyFor(token)) || '{}') }; } catch { return EMPTY; } };
const NAMES = ['arrive', 'check the home', 'photos', 'finish'];

/** Shrinks a phone photo to about 100 KB so nine of them send on a slow connection. */
const shrink = async (file: File): Promise<string> => {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That is not a photo we can open. Take it again.')); i.src = url; });
    const scale = Math.min(1, 1100 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    const paint = canvas.getContext('2d');
    if (!paint) throw new Error('This phone could not save the photo. Take it again.');
    paint.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } finally { URL.revokeObjectURL(url); }
};

const PhotoSlot: React.FC<{ label: string; hint: string; src?: string; missing: boolean; onPhoto: (src: string) => void }> = ({ label, hint, src, missing, onPhoto }) => {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const take = async (file?: File) => { if (!file) return; setBusy(true); setError(''); try { onPhoto(await shrink(file)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const bad = error || (missing ? 'We need this one.' : '');
  return (
    <div className={`k-upl${bad ? ' bad' : src ? ' done' : ''}`}>
      {src ? <img src={src} alt="" width={64} height={52} style={{ objectFit: 'cover', borderRadius: 8 }} /> : <Camera size={24} aria-hidden="true" color="#5D5D78" />}
      <div><p>{label}</p><p role={bad ? 'alert' : undefined} style={bad ? { color: '#B42318', fontWeight: 600 } : undefined}>{busy ? 'Saving…' : bad || (src ? 'Saved on this phone' : hint)}</p></div>
      <label className={`k-btn sm${src ? '' : ' p'}`}>{src ? 'Retake' : 'Take'}<input type="file" accept="image/*" capture="environment" disabled={busy} aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void take(f); }} /></label>
    </div>
  );
};

const Checklist: React.FC<{ token: string; home: InspectionHome; onSent: (at: string) => void }> = ({ token, home, onSent }) => {
  const [d, setD] = useState<Draft>(() => readDraft(token));
  const [show, setShow] = useState(false), [notSaved, setNotSaved] = useState(false), [offline, setOffline] = useState(!navigator.onLine);
  const [finding, setFinding] = useState(false), [gpsError, setGpsError] = useState('');
  const { busy, error, run } = useAction();
  const top = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Draft>) => setD((old) => ({ ...old, ...patch }));
  // Everything stays on the phone until it is sent, so a dead battery or no network loses nothing.
  useEffect(() => { try { localStorage.setItem(keyFor(token), JSON.stringify(d)); setNotSaved(false); } catch { setNotSaved(true); } }, [token, d]);
  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const locate = () => {
    if (!navigator.geolocation) { setGpsError('This phone cannot share its location.'); return; }
    setFinding(true); setGpsError('');
    navigator.geolocation.getCurrentPosition(
      (p) => { setFinding(false); set({ gps: { latitude: Number(p.coords.latitude.toFixed(6)), longitude: Number(p.coords.longitude.toFixed(6)), accuracyMeters: Math.round(p.coords.accuracy), capturedAt: new Date().toISOString() } }); },
      () => { setFinding(false); setGpsError('We cannot find your location'); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  };
  const noEntry = d.access !== 'yes' && d.access !== '';
  const who = d.name.trim().length < 2 ? 'Add your name.' : '', call = d.phone.replace(/\D/g, '').length < 10 ? 'Enter a full phone number.' : '';
  const needsNotes = noEntry || (d.verdict !== '' && d.verdict !== 'RECOMMEND_VERIFIED');
  const wrong = d.step === 1 ? Boolean(who || call || !d.access) : d.step === 2 ? QUESTIONS.some((q) => !d.answers[q.key]) : d.step === 3 ? PHOTOS.some((p) => p.must && !d.photos[p.key]) : (!noEntry && !d.verdict) || (needsNotes && d.notes.trim().length < 5);
  const go = (step: number) => { set({ step }); setShow(false); window.scrollTo(0, 0); };
  const next = () => {
    if (wrong) { setShow(true); requestAnimationFrame(() => top.current?.querySelector<HTMLElement>('[role=alert]')?.scrollIntoView({ block: 'center' })); return; }
    if (d.step === 1 && noEntry) { go(4); return; }
    if (d.step < 4) { go(d.step + 1); return; }
    void run('send', async () => {
      const report: Report = { inspector: { name: d.name.trim(), phone: d.phone.trim() }, gps: d.gps, access: d.access, answers: noEntry ? {} : d.answers, photoEvidence: noEntry ? {} : d.photos, verdict: { recommendation: noEntry ? undefined : d.verdict, notes: d.notes.trim() }, submittedAt: new Date().toISOString() };
      const at = await inspectionService.send(token, report);
      localStorage.removeItem(keyFor(token));
      onSent(at);
    }, 'It did not send. Everything is still on this phone.');
  };
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${home.address}, ${home.area}, Ibadan`)}`;
  return (
    <Page narrow><div ref={top}><Stack g={20}>
      <Progress step={d.step} of={4} name={NAMES[d.step - 1]} />
      {d.step > 1 && <Back onClick={() => go(d.step === 4 && noEntry ? 1 : d.step - 1)}>Back</Back>}
      {offline && <Note tone="a" icon={WifiOff} title="No connection">Keep going. Everything stays on this phone. You need a connection only to send it at the end.</Note>}
      {notSaved && <Note tone="a" title="This phone is out of space">Keep this page open until you have sent the report.</Note>}
      {d.step === 1 && <>
        <Head title={home.title} sub={home.day ? `${day(home.day)}, ${(home.time || '').toLowerCase()}` : home.area} />
        <Box><Facts rows={[['Address', home.address], ['Who opens', home.contact_name && `${home.contact_name}, ${home.contact_phone || 'no phone'}`]]} />
          <Row>{home.contact_phone && <Btn kind="p" icon={Phone} href={`tel:${home.contact_phone}`}>Call</Btn>}<Btn icon={MapPin} href={map}>Directions</Btn></Row></Box>
        {d.gps ? <Note tone="g" title="Location saved">Within about {d.gps.accuracyMeters} metres.</Note>
          : <Note tone={gpsError ? 'a' : 'l'} title={gpsError || 'Save your location when you arrive'} action={<Btn small busy={finding} onClick={locate}>{gpsError ? 'Try again' : 'Save my location'}</Btn>}>{gpsError ? 'Turn on location, or carry on. The street photo will do.' : 'It shows the team you were at the home.'}</Note>}
        <Radios label="Could you get in?" value={d.access} onChange={(access) => set({ access })} error={show && !d.access ? 'Pick one to carry on.' : ''} options={ACCESS.map((a) => ({ value: a.value, label: a.label, sub: a.value === 'nobody' ? 'We will ask the landlord for a new day.' : undefined }))} />
        <Field label="Your name" autoComplete="name" value={d.name} onChange={(name) => set({ name })} error={show ? who : ''} />
        <Field label="Your phone" type="tel" autoComplete="tel" value={d.phone} onChange={(phone) => set({ phone })} error={show ? call : ''} />
      </>}
      {d.step === 2 && <>
        <Head title="Check the home" sub="Pick what you see, not what you are told." />
        {home.photos.length > 0 && <Box><strong>The listing says</strong><div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>{home.photos.map((u, i) => <Photo key={u} src={u} alt={`Listing photo ${i + 1}`} style={{ width: 128, height: 96, flex: 'none' }} />)}</div>
          <Mut>{[home.water && `Water: ${home.water.toLowerCase()}`, home.light && `Light: ${home.light.toLowerCase()}`, home.has_flooded !== null && (home.has_flooded ? 'Has flooded before' : 'Never flooded')].filter(Boolean).join('. ')}</Mut></Box>}
        {QUESTIONS.map((q) => <Stack g={8} key={q.key}><h3>{q.ask}</h3><Chips label={q.ask} value={d.answers[q.key] || ''} onChange={(v) => set({ answers: { ...d.answers, [q.key]: v } })} options={q.options.filter((o) => o.value !== 'gutters_clean')} />{show && !d.answers[q.key] && <span className="k-err" role="alert">Pick one.</span>}</Stack>)}
      </>}
      {d.step === 3 && <>
        <Head title="Take these photos" sub="Daylight is best. Keep people out of the picture." />
        <Stack g={12}>{PHOTOS.map((p) => <PhotoSlot key={p.key} label={p.label} hint={p.hint} src={d.photos[p.key]} missing={show && Boolean(p.must) && !d.photos[p.key]} onPhoto={(src) => setD((old) => ({ ...old, photos: { ...old.photos, [p.key]: src } }))} />)}</Stack>
      </>}
      {d.step === 4 && <>
        <Head title={noEntry ? 'What happened?' : 'What do you think?'} sub={noEntry ? 'The team will read this and call the landlord.' : 'The team makes the final decision.'} />
        {!noEntry && <Radios label="Your advice" value={d.verdict} onChange={(verdict) => set({ verdict })} error={show && !d.verdict ? 'Pick one to carry on.' : ''} options={VERDICTS} />}
        <Area label={needsNotes ? 'Notes' : 'Notes, if you have any'} rows={4} value={d.notes} onChange={(notes) => set({ notes })} error={show && needsNotes && d.notes.trim().length < 5 ? 'Say what you found.' : ''} placeholder={noEntry ? 'I waited 20 minutes and called twice.' : 'Old water stains in the back bedroom.'} />
        {error && <Note tone="r" title="It did not send">{error} Everything is still on this phone.</Note>}
      </>}
      <Btn kind="p" full busy={busy === 'send'} onClick={next}>{d.step < 4 ? 'Next' : error ? 'Try again' : 'Send to the team'}</Btn>
    </Stack></div></Page>
  );
};

export const FieldInspectionPage: React.FC = () => {
  const { token = '' } = useParams();
  const [sent, setSent] = useState('');
  const session = useLoad(() => inspectionService.open(token), [token]);
  if (sent) return <StateView tone="g" icon={CircleCheck} title="Everything has been sent" text="Your report is with the team. You can close this page." />;
  return <Loaded of={session} what="Opening your checklist">{(s) => s.state === 'open' ? <Checklist key={token} token={token} home={s.home} onSent={setSent} />
    : s.state === 'sent' ? <StateView tone="g" icon={CircleCheck} title="This report was already sent" text={`It reached the team on ${day(s.at)}. You can close this page.`} />
    : <StateView tone="a" icon={s.why.includes('stopped') ? Clock : CircleAlert} title="This visit link does not work" text={`${s.why} If you are at the home now, call the person who sent it to you.`} actions={<Btn kind="p" href={`mailto:${SUPPORT_EMAIL}`}>Email the team</Btn>} />}</Loaded>;
};
