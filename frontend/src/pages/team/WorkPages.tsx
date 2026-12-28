import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, CircleAlert, CircleCheck, Clock, Copy, House, Phone } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { Listing } from '../../types';
import type { FieldInspectionDossier } from '../../types/inspection';
import { requireSupabase } from '../../lib/supabase';
import { adminService } from '../../services/adminService';
import { applicationsService } from '../../services/applicationsService';
import { listingsService } from '../../services/listingsService';
import { reportsService } from '../../services/reportsService';
import { enquiriesService } from '../../services/enquiriesService';
import { currentLink, visitUrl, visitsService, type TeamVisit } from '../../services/visitsService';
import { billingService, paidFor } from '../../services/billingService';
import { ListingBadge } from '../landlord/shared';
import { PaymentBadge } from '../landlord/BillingPages';
import { Area, Badge, Box, Btn, Chips, Facts, Field, Grid, Head, Item, Loaded, Mut, Note, Page, Photo, Row, Stack, StateView, Table, Tick, Two, ago, day, naira, period, plural, useAction, useLoad } from '../../ui/kit';

const hours = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);

export const TeamTodayPage: React.FC = () => {
  const page = useLoad(async () => {
    const [landlords, listings, reports, late, visits] = await Promise.all([applicationsService.list(), listingsService.getAllListings(), reportsService.list(), enquiriesService.late(), visitsService.list()]);
    return { landlords: landlords.filter((l) => l.status === 'pending'), listings: listings.filter((l) => l.moderationStatus === 'pending_approval'), reports: reports.filter((r) => ['pending', 'investigating'].includes(r.status)), late, visits: visits.filter((v) => v.status === 'pending') };
  }, []);
  return (
    <Loaded of={page} what="Loading today">
      {(d) => {
        const rows = ([['report', d.reports.length, 'Someone reported a home or landlord', '/admin/reports', 'r'], ['late reply', d.late.length, 'Renters have waited over 24 hours', '/admin/late', 'a'], ['landlord', d.landlords.length, 'Sent their papers', '/admin/landlords', 'l'], ['listing', d.listings.length, 'Waiting to go live', '/admin/listings', 'l'], ['inspection', d.visits.length, 'Asked for a visit, or have a report to read', '/admin/visits', 'l']] as Array<[string, number, string, string, 'r' | 'a' | 'l']>).filter((r) => r[1]);
        return <Page><Stack g={20}><Head title="Today" sub={rows.length ? 'Most urgent first.' : undefined} />
          {rows.length ? <Box><div>{rows.map(([what, n, sub, to, tone], i) => <Item key={to} title={plural(n, what, what === 'late reply' ? 'late replies' : undefined)} sub={sub} left={<Badge tone={tone}>{n}</Badge>} right={<Btn small kind={i === 0 ? 'p' : undefined} to={to} label={`Open ${what}s`}>Open</Btn>} />)}</div></Box>
            : <Note tone="g" title="Nothing is waiting">New landlords, listings, reports and visits show up here.</Note>}</Stack></Page>;
      }}
    </Loaded>
  );
};

type ListingTab = 'pending_approval' | 'rejected' | 'active' | 'unavailable' | 'removed';
export const TeamListingsPage: React.FC = () => {
  const [show, setShow] = useState<ListingTab>('pending_approval');
  const [q, setQ] = useState('');
  const all = useLoad(() => listingsService.getAllListings(), []);
  const inTab = (l: Listing, t: ListingTab) => l.moderationStatus === t || (t === 'unavailable' && l.moderationStatus === 'suspended');
  return (
    <Loaded of={all} what="Loading listings">
      {(every) => {
        const n = (t: ListingTab) => every.filter((l) => inTab(l, t)).length;
        const rows = every.filter((l) => inTab(l, show) && `${l.title} ${l.area} ${l.lister.fullName}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (show === 'pending_approval' ? 1 : -1) * a.createdAt.localeCompare(b.createdAt));
        return (
          <Page wide><Stack g={18}>
            <Head title="Listings" sub={`${n('pending_approval')} to check`} />
            <Field label="Find a listing" type="search" value={q} onChange={setQ} placeholder="Name, area or landlord" />
            <Chips label="Show" value={show} onChange={setShow} options={[{ value: 'pending_approval', label: 'To check', count: n('pending_approval') }, { value: 'rejected', label: 'Sent back', count: n('rejected') }, { value: 'active', label: 'Live', count: n('active') }, { value: 'unavailable', label: 'Paused', count: n('unavailable') }, { value: 'removed', label: 'Deleted', count: n('removed') }]} />
            {rows.length ? <Table name="Listings" heads={['Home', 'Landlord', 'Rent', 'Added', 'State', '']} rows={rows.slice(0, 200).map((l) => ({ key: l.id, cells: [`${l.title}, ${l.area}`, l.lister.fullName, `${naira(l.price)} ${period(l.pricePeriod)}`, ago(l.createdAt), <ListingBadge l={l} />, <Btn small kind={show === 'pending_approval' ? 'p' : undefined} to={`/admin/listings/${l.id}`} label={`Open ${l.title}`}>{show === 'pending_approval' ? 'Check' : 'Open'}</Btn>] }))} /> : <Note tone="n" title="Nothing here" />}
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const TeamListingPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [ticks, setTicks] = useState([false, false, false]);
  const [note, setNote] = useState('');
  const [back, setBack] = useState(false);
  const { busy, error, run } = useAction();
  const page = useLoad(async () => {
    const all = await listingsService.getAllListings();
    const l = all.find((x) => x.id === id);
    if (!l) return null;
    const db = requireSupabase();
    const [priv, app] = await Promise.all([db.from('listing_private_details').select('address_full').eq('listing_id', id).maybeSingle(), applicationsService.detail(l.ownerUserId || '')]);
    if (priv.error) throw priv.error;
    const near = all.filter((x) => x.id !== id && x.area === l.area && x.bedrooms === l.bedrooms && x.pricePeriod === l.pricePeriod && x.moderationStatus === 'active').map((x) => x.price).sort((a, b) => a - b);
    const copies = all.filter((x) => x.id !== id && x.photos.some((p) => l.photos.includes(p)));
    return { l, address: priv.data?.address_full as string | undefined, app, near, copies };
  }, [id]);
  return (
    <Loaded of={page}>
      {(d) => {
        if (!d) return <StateView tone="n" icon={House} title="We cannot find that listing" actions={<Btn kind="p" to="/admin/listings">All listings</Btn>} />;
        const { l } = d, checking = l.moderationStatus === 'pending_approval', total = l.price + (l.deposit || 0) + (l.agreement || 0) + (l.serviceCharge || 0);
        const low = d.near.length > 0 && l.price < d.near[0] * 0.6;
        return (
          <Page><Stack g={16}>
            <Head title={`${l.title}, ${l.area}`} sub={`${naira(l.price)} ${period(l.pricePeriod)}. Added ${ago(l.createdAt).toLowerCase()}.`} back={{ to: '/admin/listings', label: 'Listings' }} action={<ListingBadge l={l} />} />
            {error && <Note tone="r" title="That did not work">{error}</Note>}
            <Two>
              <Stack g={16}>
                {d.copies.length > 0 && <Note tone="a" title="A photo here is also on another listing" action={<Btn small to={`/admin/listings/${d.copies[0].id}`}>Compare</Btn>}>{d.copies[0].title}, by {d.copies[0].lister.fullName}</Note>}
                {low && <Note tone="a" title="The rent is much lower than homes nearby">Copied listings are often cheaper than the real one.</Note>}
                {d.app?.row.status !== 'approved' && <Note tone="a" title="This landlord’s papers are not approved" action={<Btn small to={`/admin/landlords/${l.ownerUserId}`}>Check them</Btn>} />}
                <Grid min={180}>{l.photos.map((p, i) => <a key={p} href={p} target="_blank" rel="noreferrer"><Photo src={p} alt={`Photo ${i + 1}`} style={{ width: '100%', aspectRatio: '4 / 3' }} /></a>)}</Grid>
                {!l.photos.length && <Note tone="r" title="No photos" />}
                <Box><Facts rows={[['Landlord', <a className="k-link" href={`/admin/landlords/${l.ownerUserId}`}>{l.lister.fullName}</a>], ['Address', d.address], ['Total to move in', naira(total)], ['Similar homes nearby', d.near.length ? `${naira(d.near[0])} to ${naira(d.near[d.near.length - 1])}` : 'None yet'], ['Rooms', l.bedrooms ? `${l.bedrooms} bed, ${l.bathrooms || 0} bath` : ''], ['Water', l.water], ['Light', l.light], ['Ever flooded', l.hasFlooded === undefined ? '' : l.hasFlooded ? 'Yes' : 'No']]} />{l.description && <p style={{ whiteSpace: 'pre-line' }}>{l.description}</p>}</Box>
              </Stack>
              <Box>{checking ? <>
                <h2>Decide</h2>{['Photos are of this home', 'Address and area agree', 'The rent makes sense'].map((t, i) => <Tick key={t} checked={ticks[i]} onChange={(v) => setTicks(ticks.map((x, j) => (j === i ? v : x)))}>{t}</Tick>)}
                <Btn kind="p" full disabled={!ticks.every(Boolean)} busy={busy === 'ok'} onClick={() => void run('ok', async () => { await listingsService.moderateListing(l.id, 'approve'); navigate('/admin/listings'); })}>Put it live</Btn>
                {back ? <><Area label="What should they fix?" rows={4} value={note} onChange={setNote} hint="They get this by email." /><Btn busy={busy === 'no'} disabled={note.trim().length < 5} onClick={() => void run('no', async () => { await listingsService.moderateListing(l.id, 'reject', note.trim()); navigate('/admin/listings'); })}>Send it back</Btn></> : <Btn onClick={() => setBack(true)}>Send back with notes</Btn>}
              </> : <><h2>Now</h2><Mut>{l.moderationStatus === 'active' ? 'Renters can see this and ask about it.' : l.moderationStatus === 'suspended' ? 'Paused by the team.' : l.rejectionReason || 'Not in search.'}</Mut>
                {l.moderationStatus === 'suspended' && <Btn kind="p" busy={busy === 'un'} onClick={() => void run('un', async () => { await reportsService.unpauseListing(l.id); await page.reload(true); })}>Put it back</Btn>}
                {l.moderationStatus === 'active' && (back ? <><Area label="What should they fix?" rows={4} value={note} onChange={setNote} hint="It leaves search until they do." /><Btn kind="dp" busy={busy === 'no'} disabled={note.trim().length < 5} onClick={() => void run('no', async () => { await listingsService.moderateListing(l.id, 'reject', note.trim()); await page.reload(true); setBack(false); })}>Take it down</Btn></> : <Btn onClick={() => setBack(true)}>Take it down</Btn>)}
              </>}<Mut size={14}>Your name and the time are recorded.</Mut></Box>
            </Two>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const TeamLatePage: React.FC = () => {
  const list = useLoad(() => enquiriesService.late(), []);
  return <Loaded of={list}>{(all) => (
    <Page wide><Stack g={18}><Head title="Late replies" sub="We remind the landlord at 24 hours, show the renter similar homes at 48, and pause the listing at 72." />
      {all.length ? <Table name="Late replies" heads={['Landlord', 'Home', 'Waiting', 'Renter', '']} rows={all.map((e) => { const h = hours(e.created_at), o = e.listing.owner; return { key: e.id, cells: [o?.full_name || 'Unknown', `${e.listing.title}, ${e.listing.areas?.name || ''}`, <Badge tone={h >= 48 ? 'r' : 'a'} icon={Clock}>{h >= 72 ? `${Math.floor(h / 24)} days, paused` : `${h} hours`}</Badge>, e.renter_name, <Row g={6}>{o?.phone && <Btn small kind="p" icon={Phone} href={`tel:${o.phone}`} label={`Call ${o.full_name}`}>Call</Btn>}<Btn small to={`/admin/landlords/${e.listing.owner_user_id}`} label={`Open ${o?.full_name}`}>Open</Btn></Row>] }; })} /> : <Note tone="g" title="Everyone has answered" />}
    </Stack></Page>)}</Loaded>;
};

export const TeamVisitsPage: React.FC = () => {
  const [show, setShow] = useState<'open' | 'done'>('open');
  const [link, setLink] = useState<{ id: string; url: string; copied: boolean }>();
  const { busy, error, run } = useAction();
  const list = useLoad(() => visitsService.list(), []);
  const share = async (id: string, url: string) => { let copied = false; try { await navigator.clipboard.writeText(url); copied = true; } catch { /* The link is shown on screen to copy by hand. */ } setLink({ id, url, copied }); };
  return <Loaded of={list}>{(all) => {
    const open = all.filter((v) => v.status === 'pending'), done = all.filter((v) => v.status === 'verified' || v.status === 'rejected');
    const rows = show === 'open' ? open : done;
    return (
      <Page wide><Stack g={18}><Head title="Inspections" sub="Make a link for the inspector. It opens the checklist on their phone, with no account needed." />
        {error && <Note tone="r" title="That did not work">{error}</Note>}
        {link && <Note tone="g" title={link.copied ? 'Link copied. Send it to the inspector' : 'Send this link to the inspector'}><span className="k-ref">{link.url}</span><br />It works for 7 days.</Note>}
        <Chips label="Show" value={show} onChange={setShow} options={[{ value: 'open', label: 'To do', count: open.length }, { value: 'done', label: 'Finished', count: done.length }]} />
        {rows.length ? <Table name="Inspections" heads={['Home', 'When', 'Who opens', 'Where it is', '']} rows={rows.map((v) => {
          const l = currentLink(v), ready = l?.status === 'submitted';
          return { key: v.id, cells: [`${v.listing?.title || 'A home'}, ${v.listing?.areas?.name || ''}`, `${v.scheduled_date ? day(v.scheduled_date) : 'No day'}, ${(v.preferred_time || '').toLowerCase()}`, <>{v.on_site_contact_name}<br /><span className="k-mut">{v.on_site_contact_phone}</span></>,
            v.status === 'verified' ? <Badge tone="g" icon={Check}>Badge given</Badge> : v.status === 'rejected' ? <Badge tone="n">No badge</Badge> : ready ? <Badge tone="l">Ready to read</Badge> : l ? <Badge tone="n" icon={Clock}>Link sent</Badge> : <Badge tone="a" icon={CircleAlert}>Nobody yet</Badge>,
            ready ? <Btn small kind="p" to={`/admin/visits/${v.id}`}>Read it</Btn> : v.status !== 'pending' ? <span /> : l ? <Row g={6}><Btn small icon={Copy} onClick={() => void share(v.id, visitUrl(l.token))}>Copy link</Btn><Btn small busy={busy === v.id} onClick={() => void run(v.id, async () => { await share(v.id, await visitsService.makeLink(v)); await list.reload(true); })}>New link</Btn></Row>
              : <Btn small kind="p" busy={busy === v.id} onClick={() => void run(v.id, async () => { await share(v.id, await visitsService.makeLink(v)); await list.reload(true); })}>Make inspector link</Btn>] };
        })} /> : <Note tone="n" title="Nothing here" />}
      </Stack></Page>
    );
  }}</Loaded>;
};

/* The inspector's answers use fixed codes. These are the ones that need someone to look twice. */
const WORRY = /blocked|flood_risk|high_water|none|brown|sediment|foul|exposed|leak|mold|cracked|needs|structural|faulty|eroded|shared_meter|estimated|unstable|weak/;
const SAFE = /^(no_flood_risk|clean_no_leaks)$/;
const words = (v: unknown) => (v === true ? 'Yes' : v === false ? 'No' : String(v ?? '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));
const checks = (d: FieldInspectionDossier): Array<[string, unknown]> => [
  ['Home is empty', d.mandateAndVacancy?.isPhysicallyVacant], ['Person there may let it', d.mandateAndVacancy?.authorityConfirmed], ['Road', d.neighborhoodAndEnvironment?.roadCondition], ['Flooding', d.neighborhoodAndEnvironment?.drainageAndFloodRisk],
  ['Water', d.utilities?.waterSource], ['What the tap gave', d.utilities?.waterQuality], ['Meter', d.utilities?.prepaidMeterType], ['Wiring', d.utilities?.wiringSafety], ['Roof and ceiling', d.interiorAndStructure?.roofAndCeiling], ['Walls', d.interiorAndStructure?.wallsCondition],
  ['Locks', d.interiorAndStructure?.doorsAndLocks], ['Kitchen plumbing', d.interiorAndStructure?.kitchenSinkAndPlumbing], ['Bathroom', d.interiorAndStructure?.bathroomSanitary]
];
export const TeamVisitPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  const one = useLoad(async (): Promise<TeamVisit | null> => (await visitsService.list()).find((v) => v.id === id) || null, [id]);
  return <Loaded of={one}>{(v) => {
    const link = v && currentLink(v), d = link?.dossier_json;
    if (!v || !link || !d) return <StateView tone="n" icon={Clock} title="There is no report to read yet" actions={<Btn kind="p" to="/admin/visits">Inspections</Btn>} />;
    const photos = Object.entries(d.photoEvidence || {}).filter(([, u]) => typeof u === 'string' && u) as Array<[string, string]>;
    return (
      <Page><Stack g={16}><Head title={`${v.listing?.title}, ${v.listing?.areas?.name || ''}`} sub={`Visited ${ago(link.submitted_at).toLowerCase()} by ${link.inspector_name || d.inspector?.name}.`} back={{ to: '/admin/visits', label: 'Inspections' }} />
        {error && <Note tone="r" title="That did not work">{error}</Note>}
        <Two><Stack g={16}>
          <Box><div><Item title="Address" sub={v.listing?.private?.address_full} right={link.gps_accuracy_meters ? <Badge tone="g">Location recorded</Badge> : <Badge tone="a">No location</Badge>} />{checks(d).filter(([, x]) => x !== undefined && x !== '').map(([k, x]) => { const bad = x === false || (typeof x === 'string' && WORRY.test(x) && !SAFE.test(x)); return <Item key={k} title={k} sub={words(x)} right={<Badge tone={bad ? 'a' : 'g'} icon={bad ? CircleAlert : Check}>{bad ? 'Look' : 'Good'}</Badge>} />; })}</div></Box>
          {photos.length > 0 && <Grid min={180}>{photos.map(([k, u]) => <a key={k} href={u} target="_blank" rel="noreferrer"><Photo src={u} alt={words(k.replace(/Url$/, ''))} style={{ width: '100%', aspectRatio: '4 / 3' }} /></a>)}</Grid>}
        </Stack><Box><h2>Decide</h2><p>The inspector says: {words(d.verdict?.recommendation).toLowerCase()}.</p>{d.verdict?.notes && <p>“{d.verdict.notes}”</p>}
          {v.status === 'pending' ? <><Btn kind="p" full busy={busy === 'yes'} onClick={() => void run('yes', async () => { await visitsService.giveBadge(v, d.verdict?.notes || ''); navigate('/admin/visits'); })}>Give the badge</Btn>
            <Area label="Or say what must be fixed first" rows={3} value={note} onChange={setNote} hint="The landlord gets this by email." /><Btn busy={busy === 'no'} disabled={note.trim().length < 5} onClick={() => void run('no', async () => { await visitsService.refuse(v, note.trim()); navigate('/admin/visits'); })}>Do not give it yet</Btn></> : <Badge tone="n">{v.status === 'verified' ? 'Badge given' : 'No badge'}</Badge>}</Box></Two>
      </Stack></Page>
    );
  }}</Loaded>;
};

export const TeamPaymentsPage: React.FC = () => {
  const [show, setShow] = useState<'all' | 'success' | 'failed' | 'refunded'>('all');
  const [q, setQ] = useState('');
  const list = useLoad(() => billingService.all(), []);
  return <Loaded of={list}>{(all) => {
    const rows = all.filter((p) => (show === 'all' || p.status === show) && `${p.user?.full_name} ${p.user?.email} ${p.provider_reference}`.toLowerCase().includes(q.toLowerCase()));
    return (
      <Page wide><Stack g={18}><Head title="Payments" sub={`${naira(all.filter((p) => p.status === 'success').reduce((n, p) => n + p.amount_kobo / 100, 0))} received, after refunds.`} />
        <Field label="Find a payment" type="search" value={q} onChange={setQ} placeholder="Name, email or reference" />
        <Chips label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'success', label: 'Paid' }, { value: 'failed', label: 'Did not work' }, { value: 'refunded', label: 'Refunded' }]} />
        {rows.length ? <Table name="Payments" heads={['Reference', 'Who', 'What for', 'Amount', 'When', 'Result', '']} rows={rows.map((p) => ({ key: p.id, cells: [<span className="k-ref">{p.provider_reference}</span>, p.user?.full_name || 'Closed account', paidFor(p), naira(p.amount_kobo / 100), day(p.paid_at || p.created_at), <PaymentBadge s={p.status} />, p.status === 'success' ? <Btn small to={`/admin/payments/${p.id}/refund`} label={`Refund ${p.user?.full_name}`}>Refund</Btn> : <span />] }))} /> : <Note tone="n" title="No payments here" />}
      </Stack></Page>
    );
  }}</Loaded>;
};

export const TeamRefundPage: React.FC = () => {
  const { id = '' } = useParams();
  const [why, setWhy] = useState('');
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const one = useLoad(async () => (await billingService.all()).find((p) => p.id === id) || null, [id]);
  return <Loaded of={one}>{(p) => {
    if (!p) return <StateView tone="n" icon={CircleAlert} title="We cannot find that payment" actions={<Btn kind="p" to="/admin/payments">Payments</Btn>} />;
    const amount = naira(p.amount_kobo / 100), who = p.user?.full_name || 'this person';
    if (done || p.status === 'refunded') return <StateView tone="g" icon={CircleCheck} title={`${amount} is on its way back to ${who}`} text="Paystack usually returns it within a few working days." actions={<Btn kind="p" to="/admin/payments">Payments</Btn>} />;
    return (
      <Page narrow><Stack g={20}><Head title={`Refund ${who}?`} back={{ to: '/admin/payments', label: 'Payments' }} />
        {error && <Note tone="r" title="The refund did not go through">{error}</Note>}
        <Box><Facts rows={[['Payment', <span className="k-ref">{p.provider_reference}</span>], ['For', `${paidFor(p)}, ${day(p.paid_at || p.created_at)}`], ['Paid', amount]]} /></Box>
        <p>All of it goes back, and what it paid for ends today.</p>
        <Area label="Why?" rows={2} value={why} onChange={setWhy} hint="It goes in the record." error={show && why.trim().length < 5 ? 'Write a reason.' : ''} />
        <Row><Btn kind="p" busy={busy === 'go'} onClick={() => { setShow(true); if (why.trim().length >= 5) void run('go', async () => { await billingService.refund(p.id, why.trim()); setDone(true); }); }}>Refund {amount}</Btn><Btn to="/admin/payments">Go back</Btn></Row>
      </Stack></Page>
    );
  }}</Loaded>;
};

const DID: Record<string, string> = {
  lister_application_approved: 'approved a landlord', lister_application_changes_requested: 'asked a landlord for a fix', lister_application_rejected: 'turned down a landlord', listing_approve: 'put a listing live', listing_reject: 'sent a listing back',
  listing_sent: 'sent a listing for checking', listing_changed: 'changed a live listing', listing_taken: 'marked a home as taken', listing_deleted: 'deleted a listing', listing_unpaused: 'put a listing back', lister_application_sent: 'sent their papers', lister_application_reopened: 'started their papers again', home_check_verified: 'gave the Inspected badge', home_check_rejected: 'did not give the badge'
};
export const TeamMorePage: React.FC = () => {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [area, setArea] = useState('');
  const [sure, setSure] = useState('');
  const [said, setSaid] = useState('');
  const { busy, error, setError, run } = useAction();
  const page = useLoad(async () => {
    const db = requireSupabase();
    const [admins, invites, areas, log] = await Promise.all([adminService.getAdmins(), adminService.getInvitations(), db.from('areas').select('id, name, is_active, city_id').order('name'), db.from('audit_logs').select('id, action, created_at, actor_user_id').order('created_at', { ascending: false }).limit(15)]);
    if (areas.error || log.error) throw areas.error || log.error;
    return { admins, invites: invites.filter((i) => i.status === 'pending'), areas: areas.data || [], log: log.data || [] };
  }, []);
  // The older team service answers with { success, error } rather than throwing.
  const does = (key: string, work: () => Promise<{ success: boolean; error?: string } | void>, ok: string) => void run(key, async () => { setSaid(''); const r = await work(); if (r && !r.success) { setError(r.error || 'That did not work.'); return; } setSaid(ok); setSure(''); await page.reload(true); });
  return <Loaded of={page}>{(d) => (
    <Page wide><Stack g={18}><Head title="Team and settings" />
      {error && <Note tone="r" title="That did not work">{error}</Note>}{said && !error && <Note tone="g" title={said} />}
      <Grid min={340}>
        <Box><h2>Team</h2><div>{d.admins.map((a) => <Item key={a.id} title={a.name} sub={a.email} right={a.id === user?.id ? <Badge tone="n">You</Badge> : sure === a.id ? <Row g={6}><Btn small kind="dp" busy={busy === a.id} onClick={() => does(a.id, () => adminService.removeAdmin(a.id), `${a.name} can no longer open the team pages`)}>Yes, remove</Btn><Btn small onClick={() => setSure('')}>Keep</Btn></Row> : <Btn small onClick={() => setSure(a.id)} label={`Remove ${a.name}`}>Remove</Btn>} />)}
          {d.invites.map((i) => <Item key={i.id} title={i.email} sub={new Date(i.expiresAt) < new Date() ? 'Invite expired' : `Invited ${ago(i.createdAt).toLowerCase()}`} right={<Row g={6}><Btn small busy={busy === `s${i.id}`} onClick={() => does(`s${i.id}`, () => adminService.resendInvitation(i.id), 'Invite sent again')}>Send again</Btn><Btn small busy={busy === `c${i.id}`} onClick={() => does(`c${i.id}`, () => adminService.deleteInvitation(i.id), 'Invite cancelled')}>Cancel</Btn></Row>} />)}</div>
          <h3>Invite someone</h3><Field label="Their name" value={name} onChange={setName} /><Field label="Their email" type="email" value={email} onChange={setEmail} hint="They can do everything you can. The invite lasts 7 days." />
          <Btn kind="p" busy={busy === 'invite'} disabled={!name.trim() || !email.trim()} onClick={() => does('invite', async () => { const r = await adminService.createInvitation({ email, fullName: name, role: 'super_admin' }); if (r.success && r.emailError) return { success: false, error: `The invite was made but the email did not send: ${r.emailError}` }; if (r.success) { setName(''); setEmail(''); } return r; }, 'Invite sent')}>Send invite</Btn></Box>
        <Box><h2>Areas</h2><div>{d.areas.map((a) => <Item key={a.id} title={a.name} sub={a.is_active ? undefined : 'Hidden'} right={<Btn small busy={busy === a.id} onClick={() => does(a.id, async () => { const { error: e } = await requireSupabase().from('areas').update({ is_active: !a.is_active }).eq('id', a.id); if (e) throw e; }, a.is_active ? `${a.name} is hidden` : `${a.name} is showing`)} label={`${a.is_active ? 'Hide' : 'Show'} ${a.name}`}>{a.is_active ? 'Hide' : 'Show'}</Btn>} />)}</div>
          <Field label="Add an area" value={area} onChange={setArea} /><Btn busy={busy === 'area'} disabled={area.trim().length < 2 || !d.areas.length} onClick={() => does('area', async () => { const { error: e } = await requireSupabase().from('areas').insert({ name: area.trim(), city_id: d.areas[0].city_id, slug: area.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') }); if (e?.code === '23505') return { success: false, error: 'That area is already there.' }; if (e) throw e; setArea(''); }, 'Area added')}>Add</Btn></Box>
        <Box><h2>What happened lately</h2><div>{d.log.map((x) => <Item key={x.id} title={`${d.admins.find((a) => a.id === x.actor_user_id)?.name || (x.actor_user_id ? 'A user' : 'Rentivo')} ${DID[x.action] || x.action.replace(/_/g, ' ')}`} sub={ago(x.created_at)} />)}</div>{!d.log.length && <Mut>Nothing yet.</Mut>}</Box>
      </Grid>
    </Stack></Page>)}</Loaded>;
};
