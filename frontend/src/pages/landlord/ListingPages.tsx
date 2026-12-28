import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowUp, Check, CircleCheck, ExternalLink, House, Pause, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { listingsService } from '../../services/listingsService';
import { enquiriesService, isWaiting } from '../../services/enquiriesService';
import { billingService } from '../../services/billingService';
import { visitsService } from '../../services/visitsService';
import { getListingPath } from '../../utils/slug';
import { confirmedText } from '../../ui/homes';
import { Badge, Box, Btn, Chips, Facts, Field, Head, HomeLine, Loaded, Mut, Note, Page, Photo, Radios, Row, Stack, StateView, Timeline, Two, day, naira, period, plural, useAction, useLoad } from '../../ui/kit';
import { ListingBadge, WithListing, groupOf, whyPaused, type Group } from './shared';

export const ListingsPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [show, setShow] = useState<'all' | Group>('all');
  const { busy, error, run } = useAction();
  const page = useLoad(async () => {
    const [homes, plan, asked] = await Promise.all([listingsService.getMyListings(), billingService.now(user!.id), enquiriesService.received(user!.id)]);
    return { homes, plan, waiting: asked.filter((e) => isWaiting(e.status)) };
  }, [user?.id]);
  return (
    <Loaded of={page} what="Loading your listings">
      {({ homes: every, plan, waiting }) => {
        const homes = every.filter((l) => groupOf(l) !== 'removed');
        const removed = every.filter((l) => groupOf(l) === 'removed' && Date.now() - new Date(l.updatedAt || 0).getTime() < 30 * 86400000);
        if (!homes.length && !removed.length) return <StateView tone="l" icon={House} title="Add your first home" text="It takes about 10 minutes. You can stop and finish later." actions={<Btn kind="p" to="/lister/listings/new">Add a listing</Btn>} />;
        const count = (g: Group) => homes.filter((l) => groupOf(l) === g).length;
        const tabs = ([['live', 'Live'], ['checking', 'Being checked'], ['draft', 'To finish'], ['paused', 'Paused'], ['taken', 'Taken']] as Array<[Group, string]>).filter(([g]) => count(g)).map(([value, label]) => ({ value: value as 'all' | Group, label, count: count(value) }));
        const limit = plan.entitlements.active_listing_limit || 0;
        const act = (id: string, work: () => Promise<void>) => void run(id, async () => { await work(); await page.reload(true); });
        return (
          <Page><Stack g={18}>
            <Head title="Your listings" sub={`${plan.planName} plan: ${plan.liveListings} of ${limit} live.`} action={<Btn kind="p" to="/lister/listings/new">Add a listing</Btn>} />
            {error && <Note tone="r" title="That did not work" action={/plan allows/.test(error) && <Btn small to="/pricing">See plans</Btn>}>{error}</Note>}
            {tabs.length > 1 && <Chips label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All', count: homes.length }, ...tabs]} />}
            {homes.filter((l) => show === 'all' || groupOf(l) === show).map((l) => {
              const g = groupOf(l), n = waiting.filter((e) => e.listing_id === l.id).length;
              return (
                <Box key={l.id}><div className="k-home k-own"><Photo src={l.photos[0]} alt="" style={{ width: 96, height: 76, flex: 'none', filter: g === 'paused' || g === 'taken' ? 'grayscale(1)' : undefined }} />
                  <div><strong>{l.title}</strong><Mut>{l.price ? `${naira(l.price)} ${period(l.pricePeriod)}` : 'No rent yet'}. {l.area}</Mut></div>
                  <div><ListingBadge l={l} /><Mut size={14}>{g === 'live' ? `${confirmedText(l.confirmedAt)}${n ? `. ${plural(n, 'renter')} waiting` : ''}` : g === 'paused' ? whyPaused(l) : g === 'checking' ? 'Usually within one working day' : l.rejectionReason || ''}</Mut></div>
                  <Row g={8}>
                    {n > 0 && <Btn small kind="g" to="/lister/requests">Answer</Btn>}
                    {g === 'live' && l.askedToConfirm && <Btn small kind="g" icon={Check} busy={busy === l.id} onClick={() => act(l.id, () => listingsService.confirmFree(l.id))}>Still free</Btn>}
                    {(g === 'paused' || g === 'taken') && l.moderationStatus !== 'suspended' && <Btn small kind="p" busy={busy === l.id} onClick={() => act(l.id, () => listingsService.makeLive(l.id))} label={`Make ${l.title} live`}>Make live</Btn>}
                    {g === 'draft' ? <Btn small kind="p" to={`/lister/listings/${l.id}/edit`}>{l.moderationStatus === 'rejected' ? 'Fix it' : 'Carry on'}</Btn> : <Btn small to={`/lister/listings/${l.id}`} label={`Manage ${l.title}`}>Manage</Btn>}
                  </Row></div></Box>
              );
            })}
            {plan.pausedByPlan > 0 && <Note tone="l" title={`Bring ${plan.pausedByPlan === 1 ? 'it' : 'them'} back with a bigger plan`} action={<Row g={8}><Btn small kind="p" to="/pricing">See plans</Btn><Btn small to="/lister/keep">Choose which stay live</Btn></Row>}>Paused listings return the moment you pay. Renters only see that you are not taking enquiries.</Note>}
            {removed.length > 0 && show === 'all' && <Box><h2>Deleted in the last 30 days</h2>{removed.map((l) => <HomeLine key={l.id} photo={l.photos[0]} title={l.title} sub={l.area} right={<Btn small busy={busy === l.id} onClick={() => act(l.id, () => listingsService.restore(l.id))}>Bring it back</Btn>} />)}</Box>}
            {homes.length === 0 && <Btn kind="p" onClick={() => navigate('/lister/listings/new')}>Add a listing</Btn>}
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const ManageListingPage: React.FC = () => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { busy, error, run } = useAction();
  const asked = useLoad(async () => (await enquiriesService.received(user!.id)).filter((e) => e.listing_id === id), [id, user?.id]);
  return (
    <WithListing id={id}>
      {(l, reload) => {
        const g = groupOf(l), live = g === 'live', base = `/lister/listings/${l.id}`;
        const waiting = asked.data?.filter((e) => isWaiting(e.status)).length || 0;
        return (
          <Page><Stack g={18}>
            <Head title={l.title} sub={`${l.area}. ${naira(l.price)} ${period(l.pricePeriod)}`} back={{ to: '/lister/listings', label: 'Your listings' }} action={<ListingBadge l={l} />} />
            {error && <Note tone="r" title="That did not work" action={/plan allows/.test(error) && <Btn small to="/pricing">See plans</Btn>}>{error}</Note>}
            <Two>
              <Stack g={16}>
                <Photo src={l.photos[0]} alt={l.title} style={{ width: '100%', height: 300 }} />
                {waiting > 0 && <Note tone="a" title={`${plural(waiting, 'renter')} waiting for your answer`} action={<Btn small kind="p" to="/lister/requests">Answer</Btn>} />}
                {live && <Box><h2>Is it still free?</h2><Mut>{confirmedText(l.confirmedAt)}. We ask every 14 days, so renters can trust it.</Mut><Row><Btn kind="g" icon={Check} busy={busy === 'yes'} onClick={() => void run('yes', async () => { await listingsService.confirmFree(l.id); await reload(); })}>Yes, still free</Btn><Btn to={`${base}/taken`}>It is taken</Btn></Row></Box>}
                {g === 'checking' && <Note tone="l" title="We are looking at it">Most go live within one working day. We will email you.</Note>}
                {g === 'draft' && <Note tone={l.rejectionReason ? 'a' : 'l'} title={l.rejectionReason ? 'Fix this, then send it back' : 'This listing is not finished'} action={<Btn small kind="p" to={`${base}/edit`}>{l.rejectionReason ? 'Fix it' : 'Carry on'}</Btn>}>{l.rejectionReason}</Note>}
                {(g === 'paused' || g === 'taken') && <Box><h2>{g === 'taken' ? 'This home is taken' : 'This listing is paused'}</h2><Mut>{whyPaused(l)}{l.moderationStatus !== 'suspended' ? '. Renters cannot ask about it.' : ''}</Mut>{l.moderationStatus !== 'suspended' ? <Btn kind="p" busy={busy === 'live'} onClick={() => void run('live', async () => { await listingsService.makeLive(l.id); await reload(); })}>It is free, make it live</Btn> : <Btn to="/help">Contact us</Btn>}</Box>}
                {asked.data && <Box><h2>So far</h2><Facts rows={[['Renters who asked', String(asked.data.length)], ['Waiting for you', String(waiting)], l.promotedUntil && l.featured ? ['Shown first until', day(l.promotedUntil)] : null]} /></Box>}
              </Stack>
              <Box>
                {l.moderationStatus !== 'suspended' && <Btn icon={Pencil} to={`${base}/edit`}>Edit</Btn>}
                {live && <><Btn icon={ExternalLink} to={getListingPath(l)}>See it as a renter</Btn><Btn icon={ArrowUp} to={`${base}/boost`}>Show it first in search</Btn><Btn icon={Pause} to={`${base}/pause`}>Pause for a while</Btn></>}
                {(live || g === 'checking') && <Btn icon={ShieldCheck} to={`${base}/inspection`}>{l.verificationStatus === 'verified' ? 'Inspected' : 'Get the Inspected badge'}</Btn>}
                {l.moderationStatus !== 'suspended' && <Btn icon={Trash2} to={`${base}/delete`}>Delete</Btn>}
              </Box>
            </Two>
          </Stack></Page>
        );
      }}
    </WithListing>
  );
};

/** Mark as taken, pause and delete share one shape: say what will happen, then do it. */
export const CloseListingPage: React.FC<{ how: 'taken' | 'pause' | 'delete' }> = ({ how }) => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [done, setDone] = useState<number>();
  const { busy, error, run } = useAction();
  const waiting = useLoad(async () => (await enquiriesService.received(user!.id)).filter((e) => e.listing_id === id && isWaiting(e.status)).length, [id, user?.id]);
  return (
    <WithListing id={id}>
      {(l) => {
        const back = `/lister/listings/${l.id}`, n = waiting.data || 0;
        if (done !== undefined) return <StateView tone="g" icon={CircleCheck} title={how === 'taken' ? 'Marked as taken' : how === 'pause' ? 'It is paused' : 'It is deleted'} text={how === 'pause' ? 'It is out of search. Turn it back on whenever you like.' : `${done ? `We told ${plural(done, 'renter')} who asked, and showed them similar homes. ` : ''}${how === 'delete' ? 'You can bring it back from your listings for 30 days.' : 'It is out of search.'}`} actions={<Btn kind="p" to="/lister/listings">Your listings</Btn>} />;
        const go = () => void run('go', async () => {
          if (how === 'pause') { await listingsService.pause(l.id); setDone(0); } else setDone(await listingsService.close(l.id, how === 'taken' ? 'taken' : 'deleted'));
        });
        return (
          <Page narrow><Stack g={20}>
            <Head title={how === 'taken' ? 'Mark this home as taken?' : how === 'pause' ? 'Pause this listing?' : 'Delete this listing?'} back={{ to: back, label: 'Back' }} />
            <HomeLine photo={l.photos[0]} title={l.title} sub={l.area} />
            {error && <Note tone="r" title="That did not work">{error}</Note>}
            {how === 'pause' ? <p>It leaves search straight away. {n ? `The ${plural(n, 'renter')} already waiting still ${n === 1 ? 'needs' : 'need'} an answer from you.` : 'People you are already talking to stay.'}</p>
              : n > 0 ? <Note tone={how === 'delete' ? 'r' : 'l'} title={`${plural(n, 'renter')} ${n === 1 ? 'is' : 'are'} waiting for you on this home`}>We will tell them it is no longer available and show them similar homes.</Note>
              : <p>It leaves search straight away.</p>}
            {how === 'delete' && <Mut size={16}>You can bring it back within 30 days. If you let it, mark it as taken instead.</Mut>}
            <Row><Btn kind={how === 'delete' ? 'dp' : 'p'} busy={busy === 'go'} onClick={go}>{how === 'taken' ? 'Mark as taken' : how === 'pause' ? 'Pause it' : 'Delete it'}</Btn>{how === 'delete' && groupOf(l) === 'live' && <Btn to={`${back}/taken`}>Mark as taken instead</Btn>}<Btn to={back}>Go back</Btn></Row>
          </Stack></Page>
        );
      }}
    </WithListing>
  );
};

const TIMES = ['Morning', 'Afternoon', 'Evening'].map((v) => ({ value: v, label: v }));
const nextDays = () => Array.from({ length: 10 }, (_, i) => new Date(Date.now() + (i + 2) * 86400000)).filter((d) => d.getDay() !== 0).slice(0, 6)
  .map((d) => ({ value: d.toISOString().slice(0, 10), label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) }));

export const InspectionPage: React.FC = () => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const visit = useLoad(() => visitsService.forListing(id), [id]);
  const days = nextDays();
  const [date, setDate] = useState(days[0].value);
  const [time, setTime] = useState('Morning');
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [show, setShow] = useState(false);
  const { busy, error, run } = useAction();
  const bad = { name: name.trim().length < 2 ? 'Who will be there?' : '', phone: phone.replace(/\D/g, '').length < 10 ? 'Enter a full phone number.' : '' };
  return (
    <WithListing id={id}>
      {(l, reload) => (
        <Loaded of={visit}>
          {(v) => l.verificationStatus === 'verified' ? <StateView tone="g" icon={ShieldCheck} title="This home is inspected" text={`We visited${l.verifiedAt ? ` on ${day(l.verifiedAt)}` : ''}. Renters see the badge on your listing.`} actions={<Btn kind="p" to={`/lister/listings/${l.id}`}>Your listing</Btn>} />
            : v?.status === 'pending' ? (
              <Page narrow><Stack g={20}><Head title="Your inspection" sub={l.title} back={{ to: `/lister/listings/${l.id}`, label: 'Your listing' }} />
                <Box><Timeline steps={[{ state: 'd', title: 'You asked for a visit', sub: day(v.created_at) }, { state: 'n', title: 'We call to confirm, then visit', sub: `${v.scheduled_date ? day(v.scheduled_date) : 'Day to be agreed'}, ${(v.preferred_time || '').toLowerCase()}` }, { state: 't', title: 'You get the result', sub: 'Within one working day of the visit' }]} /></Box>
                <Mut>{v.on_site_contact_name} ({v.on_site_contact_phone}) will let us in. To change the day, <a href="/help">contact us</a>.</Mut></Stack></Page>
            ) : (
              <Page><Two>
                <Stack g={20}>
                  <Head title="Get the Inspected badge" sub="We visit, check the home and take our own photos. It is free." back={{ to: `/lister/listings/${l.id}`, label: 'Your listing' }} />
                  {v?.status === 'rejected' && <Note tone="a" title="The last visit did not get the badge">{v.decision_notes || 'Fix what we told you about, then ask again.'}</Note>}
                  {error && <Note tone="r" title="Your visit was not booked">{error}</Note>}
                  <HomeLine photo={l.photos[0]} title={l.title} sub={l.area} />
                  <div><h3>Which day suits you?</h3><Chips label="Day" value={date} onChange={setDate} options={days} /></div>
                  <div><h3>What time?</h3><Chips label="Time" value={time} onChange={setTime} options={TIMES} /></div>
                  <Field label="Who will let us in?" value={name} onChange={setName} error={show ? bad.name : ''} />
                  <Field label="Their phone" type="tel" value={phone} onChange={setPhone} error={show ? bad.phone : ''} />
                  <Btn kind="p" full busy={busy === 'ask'} onClick={() => { setShow(true); if (!bad.name && !bad.phone) void run('ask', async () => { await visitsService.ask({ listingId: l.id, userId: user!.id, date, time, name, phone }); await visit.reload(true); await reload(); window.scrollTo(0, 0); }); }}>Ask for this visit</Btn>
                </Stack>
                <Box><h2>What we check</h2><Row g={6}>{['The home matches your photos', 'The address is right', 'Water, light and road', 'Leaks, damp and flooding'].map((t) => <Badge key={t} tone="n" icon={Check}>{t}</Badge>)}</Row></Box>
              </Two></Page>
            )}
        </Loaded>
      )}
    </WithListing>
  );
};

/** On Free (or about to be): which homes stay live. */
export const KeepPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [picked, setPicked] = useState<string[]>();
  const { busy, error, run } = useAction();
  const page = useLoad(async () => {
    const [all, plans, plan] = await Promise.all([listingsService.getMyListings(), billingService.plans(), billingService.now(user!.id)]);
    return { homes: all.filter((l) => groupOf(l) === 'live' || l.pausedReason === 'plan'), free: plans[0]?.listings || 3, plan };
  }, [user?.id]);
  return (
    <Loaded of={page}>
      {({ homes, free, plan }) => {
        const chosen = picked ?? homes.filter((l) => l.keepOnFree).map((l) => l.id);
        const later = plan.planCode !== 'lister_free';
        return (
          <Page narrow><Stack g={20}>
            <Head title={`Which ${free} should stay live?`} sub={later ? `This only matters if you move to Free. If you do not choose, we keep your ${free} newest.` : 'The rest stay paused, with their photos, details and open enquiries.'} back={{ to: '/lister/subscription', label: 'Plan and billing' }} />
            {error && <Note tone="r" title="Your choice was not saved">{error}</Note>}
            <Box><fieldset className="k-field"><legend>{chosen.length} of {free} chosen</legend>{homes.map((l) => { const on = chosen.includes(l.id); return <label key={l.id} className="k-check"><input type="checkbox" checked={on} disabled={!on && chosen.length >= free} onChange={() => setPicked(on ? chosen.filter((x) => x !== l.id) : [...chosen, l.id])} /><span>{l.title}, {l.area}</span></label>; })}</fieldset></Box>
            <Row><Btn kind="p" disabled={!chosen.length} busy={busy === 'save'} onClick={() => void run('save', async () => { await listingsService.keepOnFree(chosen); navigate('/lister/listings'); })}>Save my choice</Btn><Btn to="/pricing">See plans</Btn></Row>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const BoostPage: React.FC = () => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [how, setHow] = useState<'spot' | 'pay' | ''>('');
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const offer = useLoad(async () => ({ ...(await billingService.boostOffer()), plan: await billingService.now(user!.id) }), [user?.id]);
  return (
    <WithListing id={id}>
      {(l, reload) => (
        <Loaded of={offer}>
          {(o) => {
            const back = `/lister/listings/${l.id}`, left = Math.max(0, (o.plan.entitlements.featured_spots || 0) - o.plan.featuredUsed);
            if (done) return <StateView tone="g" icon={CircleCheck} title={`${l.title} is shown first`} text={`It sits at the top of matching searches${l.promotedUntil ? ` until ${day(l.promotedUntil)}` : ''}.`} actions={<Btn kind="p" to={back}>Your listing</Btn>} />;
            if (groupOf(l) !== 'live') return <StateView tone="n" icon={House} title="Only a live listing can be shown first" text={whyPaused(l)} actions={<Btn kind="p" to={back}>Your listing</Btn>} />;
            const choice = how || (left ? 'spot' : 'pay');
            return (
              <Page narrow><Stack g={20}>
                <Head title={`Show this home first in ${l.area}`} back={{ to: back, label: 'Your listing' }} />
                {error && <Note tone="r" title="That did not work">{error}</Note>}
                <HomeLine photo={l.photos[0]} title={l.title} sub={`${naira(l.price)} ${period(l.pricePeriod)}`} />
                {l.featured && <Note tone="g" title={`Already shown first until ${day(l.promotedUntil)}`}>Another boost adds {o.days} days.</Note>}
                {left > 0 && <Radios label="How?" value={choice} onChange={setHow} options={[{ value: 'spot', label: 'Use a featured spot from your plan', sub: `${left} left this month` }, { value: 'pay', label: `Pay ${naira(o.price)} once` }]} />}
                <Box><p>It sits at the top of searches it already matches, marked “Featured”. It does not change the Inspected badge.</p><Facts rows={[['Lasts', plural(o.days, 'day')], ['You pay', choice === 'spot' ? 'Nothing' : `${naira(o.price)}, once`]]} /></Box>
                {choice === 'spot' ? <Btn kind="p" full busy={busy === 'spot'} onClick={() => void run('spot', async () => { await billingService.useFeaturedSpot(l.id); await reload(); setDone(true); })}>Use one spot</Btn> : <Btn kind="p" full busy={busy === 'pay'} onClick={() => void run('pay', () => billingService.pay({ boostListingId: l.id }))}>Pay {naira(o.price)} with Paystack</Btn>}
              </Stack></Page>
            );
          }}
        </Loaded>
      )}
    </WithListing>
  );
};
