import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CircleCheck, FileText, ImagePlus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { shrinkPhoto, uploadToImageKit } from '../../lib/imagekit';
import { requireSupabase } from '../../lib/supabase';
import { applicationsService } from '../../services/applicationsService';
import { listingsService, type ListingInput } from '../../services/listingsService';
import type { Listing } from '../../types';
import { Area, Back, Box, Btn, Chips, Facts, Field, Head, Loaded, Mut, Note, Page, Photo, Progress, Row, Select, Stack, StateView, Tick, day, errorText, naira, plural, useAction, useLoad } from '../../ui/kit';

const STEPS = ['the home', 'what is there', 'photos', 'the money', 'check and send'];
const TYPES = [['flat_apartment', 'Flat'], ['self_contain', 'Self-contain'], ['duplex', 'Duplex'], ['bungalow', 'Bungalow'], ['shop', 'Shop'], ['office_space', 'Office'], ['warehouse', 'Warehouse'], ['land', 'Land']].map(([value, label]) => ({ value, label }));
const same = (...v: string[]) => v.map((x) => ({ value: x, label: x }));
const FEATURES = ['Gated', 'Security guard', 'Parking', 'Tarred road', 'Ground floor', 'Backup power', 'Kitchen cabinets', 'Balcony', 'All rooms ensuite', 'Near the main road'];
const noRooms = (t: string) => ['shop', 'office_space', 'warehouse', 'land'].includes(t);
const MIN_PHOTOS = 5, MAX_PHOTOS = 20;

type Shot = { key: string; url: string; thumb?: string; fileId?: string; preview?: string; state: 'done' | 'up' | 'bad'; problem?: string; file?: File };
interface Form {
  type: string; bedrooms: string; bathrooms: string; area: string; address: string; title: string; water: string; light: string; lightHours: string; features: string[]; flooded: '' | 'no' | 'yes'; description: string;
  rent: string; per: string; deposit: string; agreement: string; service: string; when: 'now' | 'date'; from: string;
}
const EMPTY: Form = { type: 'flat_apartment', bedrooms: '2', bathrooms: '1', area: '', address: '', title: '', water: '', light: '', lightHours: '', features: [], flooded: '', description: '', rent: '', per: 'per_year', deposit: '', agreement: '', service: '', when: 'now', from: '' };
const txt = (n?: number) => (n === undefined ? '' : String(n));
const num = (s: string): number | null => (s.replace(/\D/g, '') ? Number(s.replace(/\D/g, '')) : null);
const grouped = (s: string) => { const n = num(s); return n === null ? '' : n.toLocaleString('en-NG'); };
const nameFor = (f: Form) => { const t = TYPES.find((x) => x.value === f.type)?.label || 'Home'; return noRooms(f.type) || f.type === 'self_contain' ? t : `${f.bedrooms}-bedroom ${t.toLowerCase()}`; };
const fromListing = (l: Listing): Form => ({
  type: l.propertyType || 'flat_apartment', bedrooms: txt(l.bedrooms) || '1', bathrooms: txt(l.bathrooms) || '1', area: l.area, address: l.addressDescription, title: l.title, water: l.water || '', light: l.light || '', lightHours: l.lightHours || '', features: l.amenities,
  flooded: l.hasFlooded === undefined ? '' : l.hasFlooded ? 'yes' : 'no', description: l.description, rent: l.price ? grouped(String(l.price)) : '', per: l.pricePeriod, deposit: l.deposit === undefined ? '' : grouped(String(l.deposit)), agreement: l.agreement === undefined ? '' : grouped(String(l.agreement)),
  service: l.serviceCharge === undefined ? '' : grouped(String(l.serviceCharge)), when: l.availableFrom ? 'date' : 'now', from: l.availableFrom || ''
});

/* Typing survives a refresh or a dead battery, on this device, until it is saved to the account. */
const keep = {
  get(k: string): { form: Form; step: number; at: number } | null { try { return JSON.parse(localStorage.getItem(`rentivo:listing:${k}`) || 'null'); } catch { return null; } },
  set(k: string, v: object | null) { try { if (v) localStorage.setItem(`rentivo:listing:${k}`, JSON.stringify(v)); else localStorage.removeItem(`rentivo:listing:${k}`); } catch { /* Private browsing: saving to the account still works. */ } }
};

export const ListingFormPage: React.FC = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const page = useLoad(async () => {
    const [areas, app, listing, all] = await Promise.all([
      requireSupabase().from('areas').select('name').eq('is_active', true).order('name').then(({ data, error }) => { if (error) throw error; return (data || []).map((a) => a.name as string); }),
      applicationsService.mine(user!.id), id ? listingsService.getMyListing(id) : null, id ? [] : listingsService.getMyListings()
    ]);
    return { areas, approved: app?.status === 'approved', listing, drafts: all.filter((l) => l.moderationStatus === 'draft') };
  }, [id, user?.id]);
  return (
    <Loaded of={page}>
      {(d) => {
        if (id && !d.listing) return <StateView tone="n" icon={FileText} title="We cannot find that listing" text="It may belong to another account." actions={<Btn kind="p" to="/lister/listings">Your listings</Btn>} />;
        if (d.listing && ['suspended', 'removed'].includes(d.listing.moderationStatus || '')) return <StateView tone="n" icon={FileText} title="This listing cannot be changed right now" text={d.listing.moderationStatus === 'removed' ? 'It was deleted. Bring it back from your listings first.' : 'The Rentivo team paused it. Contact us about it.'} actions={<Btn kind="p" to="/lister/listings">Your listings</Btn>} />;
        return <TheForm key={id || 'new'} listing={d.listing} areas={d.areas} approved={d.approved} drafts={d.drafts} />;
      }}
    </Loaded>
  );
};

const TheForm: React.FC<{ listing: Listing | null; areas: string[]; approved: boolean; drafts: Listing[] }> = ({ listing, areas, approved, drafts }) => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [id, setId] = useState<string | null>(listing?.id || null);
  const slot = listing?.id || 'new';
  const kept = useMemo(() => { const k = keep.get(slot); return k && (!listing?.updatedAt || k.at > new Date(listing.updatedAt).getTime()) ? k : null; }, [slot, listing]);
  const [f, setF] = useState<Form>(kept?.form || (listing ? fromListing(listing) : EMPTY));
  const [shots, setShots] = useState<Shot[]>((listing?.photos || []).map((url) => ({ key: url, url, state: 'done' })));
  const [empty, setEmpty] = useState(false);
  const [show, setShow] = useState(false);
  const [done, setDone] = useState<'sent' | 'saved' | 'draft'>();
  const [autoTitle, setAutoTitle] = useState(!f.title || f.title === nameFor(f));
  const { busy, error, setError, run } = useAction();
  const isLive = Boolean(listing && !['draft', 'rejected'].includes(listing.moderationStatus || ''));
  const step = Math.min(Math.max(Number(params.get('step')) || 1, 1), 5);
  const go = (n: number) => { setShow(false); setError(''); setParams({ step: String(n) }); window.scrollTo(0, 0); };
  const set = (patch: Partial<Form>) => setF((old) => ({ ...old, ...patch }));
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current) { dirty.current = true; return; } if (!done) keep.set(slot, { form: f, step, at: Date.now() }); }, [f, step, slot, done]);
  const title = autoTitle ? nameFor(f) : f.title;

  /* Photos */
  const send = async (s: Shot) => {
    const patch = (p: Partial<Shot>) => setShots((all) => all.map((x) => (x.key === s.key ? { ...x, ...p } : x)));
    patch({ state: 'up', problem: '' });
    try { const up = await uploadToImageKit(await shrinkPhoto(s.file as File)); patch({ url: up.url, thumb: up.thumbnailUrl, fileId: up.fileId, state: 'done' }); }
    catch (e) { patch({ state: 'bad', problem: errorText(e, navigator.onLine ? 'It did not upload.' : 'Your connection dropped.') }); }
  };
  const add = (files: FileList | null) => {
    const picked = Array.from(files || []), images = picked.filter((x) => ['image/jpeg', 'image/png', 'image/webp'].includes(x.type)), room = MAX_PHOTOS - shots.length;
    setError(images.length < picked.length ? 'Some files were not photos we can use. Add JPG, PNG or WebP.' : images.length > room ? `You can add up to ${MAX_PHOTOS} photos. We took the first ${room}.` : '');
    const fresh = images.slice(0, room).map((file): Shot => ({ key: crypto.randomUUID(), url: '', preview: URL.createObjectURL(file), state: 'up', file }));
    setShots((all) => [...all, ...fresh]);
    // Three at a time, so a slow phone connection is not swamped.
    const queue = [...fresh]; void Promise.all([0, 1, 2].map(async () => { for (let s = queue.shift(); s; s = queue.shift()) await send(s); }));
  };
  const move = (i: number, by: number) => setShots((all) => { const next = [...all]; const [s] = next.splice(i, 1); next.splice(i + by, 0, s); return next; });
  const good = shots.filter((s) => s.state === 'done'), bad = shots.filter((s) => s.state === 'bad'), going = shots.filter((s) => s.state === 'up');

  const rooms = !noRooms(f.type);
  const problems: Record<number, Record<string, string>> = {
    1: { area: areas.includes(f.area) ? '' : 'Pick the area.', address: f.address.trim().length < 5 ? 'Add the full address.' : '' },
    2: { title: title.trim().length < 3 ? 'Give it a name.' : '', water: rooms && !f.water ? 'Pick one.' : '', light: rooms && !f.light ? 'Pick one.' : '', flooded: f.flooded ? '' : 'Pick one.' },
    3: { photos: going.length ? 'Wait for the photos to finish.' : good.length < MIN_PHOTOS ? `Add ${plural(MIN_PHOTOS - good.length, 'more photo')}.` : '' },
    4: { rent: num(f.rent) ? '' : 'Add the rent.', from: f.when === 'date' && !f.from ? 'Pick the date.' : '' }, 5: {}
  };
  const broken = (n: number) => Object.values(problems[n]).some(Boolean);
  const err = (k: string) => (show ? problems[step][k] : '');
  const input = (): ListingInput => ({
    title, description: f.description, propertyType: f.type, area: f.area, address: f.address, rent: num(f.rent), period: f.per, bedrooms: rooms ? Number(f.bedrooms) : null, bathrooms: rooms ? Number(f.bathrooms) : null, features: f.features,
    deposit: num(f.deposit), agreement: num(f.agreement), serviceCharge: num(f.service), water: f.water, light: f.light, lightHours: f.lightHours, hasFlooded: f.flooded ? f.flooded === 'yes' : null, availableFrom: f.when === 'date' ? f.from : '',
    photos: good.map((s) => ({ url: s.url, thumb: s.thumb, fileId: s.fileId }))
  });
  const save = async (submit = false) => { const saved = await listingsService.save(id, input(), submit); setId(saved); return saved; };
  // Photos may be short while the rest is filled in; the last step stops them from sending it.
  const next = () => {
    setShow(true);
    if (step === 3 ? going.length > 0 : broken(step)) return;
    if (isLive) { go(step + 1); return; }
    void run('next', async () => { const saved = await save(); if (!listing) { keep.set('new', null); keep.set(saved, { form: f, step: step + 1, at: Date.now() + 1000 }); navigate(`/lister/listings/${saved}/edit?step=${step + 1}`, { replace: true }); window.scrollTo(0, 0); } else go(step + 1); }, 'This step was not saved.');
  };
  const later = () => void run('later', async () => { if (!isLive && areas.includes(f.area)) { await save(); keep.set(slot, null); } setDone('draft'); }, 'Your listing was not saved.');
  const finish = () => {
    const first = [1, 2, 3, 4].find(broken);
    if (first) { go(first); setShow(true); return; }
    void run('send', async () => { if (isLive) await save(); else await save(approved); keep.set(slot, null); setDone(isLive ? 'saved' : approved ? 'sent' : 'draft'); window.scrollTo(0, 0); }, 'Your listing was not sent.');
  };

  if (done === 'sent') return <StateView tone="g" icon={CircleCheck} title="We are looking at your listing" text="Most go live within one working day. We will email you." actions={<><Btn kind="p" to="/lister/listings">Your listings</Btn><Btn href="/lister/listings/new">Add another</Btn></>}>{id && <Box><h2>Want the Inspected badge?</h2><p>We visit, check the home and take our own photos.</p><Btn to={`/lister/listings/${id}/inspection`}>Book an inspection</Btn></Box>}</StateView>;
  if (done === 'saved') return <StateView tone="g" icon={CircleCheck} title="Your changes are saved" text="Renters see them now. We look again if you changed the photos or the address." actions={<Btn kind="p" to={`/lister/listings/${id}`}>Your listing</Btn>} />;
  if (done === 'draft') return <StateView tone="l" icon={FileText} title={isLive ? 'Nothing was changed' : id ? 'Your listing is saved' : 'Kept on this device'} text={isLive ? 'What you typed is kept on this device in case you come back.' : !id ? 'Pick an area next time and we can save it to your account.' : broken(1) || broken(2) || broken(3) || broken(4) ? 'Only you can see it. Finish it whenever you like.' : 'You can send it as soon as your papers are approved.'} actions={<><Btn kind="p" to="/lister/listings">Your listings</Btn>{!approved && !isLive && <Btn to="/onboarding/lister">Your papers</Btn>}</>} />;

  const total = (num(f.rent) || 0) + (num(f.deposit) || 0) + (num(f.agreement) || 0) + (num(f.service) || 0);
  const heads: Record<number, [string, string]> = { 1: ['What are you letting?', ''], 2: ['What does the home have?', 'Be exact. Our inspectors check these.'], 3: [`Add at least ${MIN_PHOTOS} photos`, 'Take them in daylight. The first one is the cover.'], 4: ['What will the renter pay?', 'Renters see the full total, so nothing surprises them.'], 5: ['Check it before you send it', ''] };
  const pick = (label: string, key: 'water' | 'light' | 'lightHours' | 'bedrooms' | 'bathrooms', options: Array<{ value: string; label: string }>) => <div><h3>{label}</h3><Chips label={label} value={f[key]} onChange={(v) => set({ [key]: v } as Partial<Form>)} options={options} />{err(key) && <span className="k-err" role="alert">{err(key)}</span>}</div>;
  return (
    <Page narrow><Stack g={22}>
      <Progress step={step} of={5} name={STEPS[step - 1]} />
      {step > 1 ? <Back onClick={() => go(step - 1)}>Back</Back> : <Back to="/lister/listings">Your listings</Back>}
      <Head title={heads[step][0]} sub={heads[step][1]} />
      {error && <Note tone="r" title="Not saved yet">{error} What you typed is still here.</Note>}
      {listing?.rejectionReason && listing.moderationStatus === 'rejected' && <Note tone="a" title="What we asked you to change">{listing.rejectionReason}</Note>}
      {step === 1 && <>
        {drafts.length > 0 && !id && <Note tone="l" title="You have a listing you started" action={<Btn small kind="p" to={`/lister/listings/${drafts[0].id}/edit`}>Carry on with it</Btn>}>{drafts[0].title}, {drafts[0].area}</Note>}
        <div><h3>Kind of place</h3><Chips label="Kind of place" value={f.type} onChange={(type) => set({ type })} options={TYPES} /></div>
        {rooms && <>{pick('Bedrooms', 'bedrooms', same('1', '2', '3', '4', '5', '6'))}{pick('Bathrooms', 'bathrooms', same('1', '2', '3', '4', '5', '6'))}</>}
        <Select label="Area" empty="Pick the area" value={f.area} onChange={(area) => set({ area })} options={same(...areas)} error={err('area')} />
        <Field label="Full address" value={f.address} onChange={(address) => set({ address })} hint="Hidden until you say yes to a renter." error={err('address')} autoComplete="street-address" />
      </>}
      {step === 2 && <>
        <Field label="Name renters see" value={title} onChange={(v) => { setAutoTitle(false); set({ title: v }); }} maxLength={80} error={err('title')} />
        {rooms && <>{pick('Water', 'water', same('Borehole', 'Shared borehole', 'Well', 'Public water', 'None'))}{pick('Light', 'light', same('Own prepaid meter', 'Shared meter', 'Estimated bill', 'None'))}{pick('Hours of light most days', 'lightHours', same('20 or more', '12 to 16', 'Under 10'))}</>}
        <div><h3>What else does it have?</h3><div className="k-chips">{FEATURES.map((x) => <button key={x} type="button" className="k-chip" aria-pressed={f.features.includes(x)} onClick={() => set({ features: f.features.includes(x) ? f.features.filter((y) => y !== x) : [...f.features, x] })}>{x}</button>)}</div></div>
        <div><h3>Has it ever flooded?</h3><Chips label="Has it ever flooded?" value={f.flooded} onChange={(flooded) => set({ flooded })} options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]} />{err('flooded') && <span className="k-err" role="alert">{err('flooded')}</span>}</div>
        <Area label="Describe it in your own words" rows={4} maxLength={3000} value={f.description} onChange={(description) => set({ description })} placeholder="Quiet close, five minutes from the main road." />
      </>}
      {step === 3 && <>
        {bad.length > 0 && <Note tone="a" title={`${plural(bad.length, 'photo')} did not upload`} action={<Btn small kind="p" onClick={() => bad.forEach((s) => void send(s))}>Try again</Btn>}>{bad[0].problem} The others are safe.</Note>}
        {shots.length > 0 && <div className="k-thumbs">{shots.map((s, i) => (
          <figure key={s.key}>{s.state === 'bad' ? <div className="bad">Did not upload</div> : <div className={s.state === 'up' ? 'up' : ''}><Photo src={s.preview || s.url} alt={`Photo ${i + 1}`} /></div>}
            <figcaption className="k-mut k-sm">{s.state === 'up' ? 'Uploading…' : i === 0 ? 'Cover' : `Photo ${i + 1}`}</figcaption>
            <Row g={4}>{i > 0 && <Btn small onClick={() => move(i, -i)} label={`Make photo ${i + 1} the cover`}>Cover</Btn>}<Btn small onClick={() => setShots((all) => all.filter((x) => x.key !== s.key))} label={`Remove photo ${i + 1}`}>Remove</Btn></Row></figure>
        ))}</div>}
        {shots.length < MAX_PHOTOS && <label className="k-btn k-pick"><ImagePlus size={18} aria-hidden="true" />{shots.length ? 'Add more photos' : 'Choose photos'}<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>}
        <Mut>{good.length} of {MIN_PHOTOS} needed{good.length < MIN_PHOTOS ? '. You can go on and add the rest later.' : '. Homes with 8 or more get more questions.'}</Mut>
        {show && going.length > 0 && <span className="k-err" role="alert">{problems[3].photos}</span>}
      </>}
      {step === 4 && <>
        <div><h3>The rent is for</h3><Chips label="The rent is for" value={f.per} onChange={(per) => set({ per })} options={[{ value: 'per_year', label: 'One year' }, { value: 'per_month', label: 'One month' }]} /></div>
        {([['rent', `Rent for one ${f.per === 'per_month' ? 'month' : 'year'} (₦)`, ''], ['deposit', 'Caution deposit (₦)', 'You give this back when they leave. Type 0 if there is none.'], ['agreement', 'Agreement (₦)', 'Type 0 if there is none.'], ['service', 'Service charge for a year (₦)', 'Type 0 if there is none.']] as const).map(([k, label, hint]) => <Field key={k} label={label} hint={hint} inputMode="numeric" value={f[k]} onChange={(v) => set({ [k]: grouped(v) } as Partial<Form>)} error={err(k)} />)}
        <Box tone="l"><Facts rows={[['Total to move in', <b>{naira(total)}</b>]]} /></Box>
        <div><h3>When can someone move in?</h3><Chips label="When can someone move in?" value={f.when} onChange={(when) => set({ when })} options={[{ value: 'now', label: 'Now' }, { value: 'date', label: 'From a date' }]} /></div>
        {f.when === 'date' && <Field label="Free from" type="date" value={f.from} onChange={(from) => set({ from })} error={err('from')} />}
      </>}
      {step === 5 && <>
        <Box><Photo src={good[0]?.preview || good[0]?.url} alt={title} style={{ width: '100%', height: 260 }} /><h2>{title}</h2><p>{f.area}. {naira(num(f.rent) || 0)} {f.per === 'per_month' ? 'a month' : 'a year'}. {naira(total)} to move in.</p>
          <Facts rows={[rooms && ['Rooms', `${f.bedrooms} bed, ${f.bathrooms} bath`], ['Address, hidden', f.address], ['Water', f.water], ['Light', f.light], ['Ever flooded', f.flooded === 'yes' ? 'Yes' : f.flooded ? 'No' : ''], ['Photos', String(good.length)], ['Free from', f.when === 'date' ? day(f.from) : 'Now']]} />
          <Row g={8}><Btn small onClick={() => go(1)}>Change the home</Btn><Btn small onClick={() => go(3)}>Change photos</Btn><Btn small onClick={() => go(4)}>Change the money</Btn></Row></Box>
        {broken(3) && <Note tone="a" title={problems[3].photos} action={<Btn small kind="p" onClick={() => go(3)}>Add photos</Btn>} />}
        {!approved && !isLive && <Note tone="l" title="Your papers are not approved yet" action={<Btn small to="/onboarding/lister">Your papers</Btn>}>We keep this listing safe. Send it once you are approved.</Note>}
        {!isLive && <Tick checked={empty} onChange={setEmpty}>This home is empty, or will be on the date I gave</Tick>}
        {show && !empty && !isLive && <span className="k-err" role="alert">Tick this to go on.</span>}
      </>}
      {step < 5 ? <Btn kind="p" full busy={busy === 'next'} onClick={next}>Next</Btn> : <Btn kind="p" full busy={busy === 'send'} onClick={() => { setShow(true); if (empty || isLive) finish(); }}>{isLive ? 'Save changes' : approved ? 'Send for checking' : 'Save this listing'}</Btn>}
      {!isLive && step < 5 && <Btn kind="t" busy={busy === 'later'} onClick={later}>Leave and finish later</Btn>}
    </Stack></Page>
  );
};
