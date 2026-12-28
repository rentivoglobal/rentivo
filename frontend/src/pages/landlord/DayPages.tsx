import React, { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Check, CircleCheck, Clock, MessageSquare, Phone, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { withNext } from '../../lib/authFlow';
import { listingsService } from '../../services/listingsService';
import { applicationsService } from '../../services/applicationsService';
import { billingService } from '../../services/billingService';
import { enquiriesService, isWaiting, isYes, whatsappLink, type ReceivedEnquiry } from '../../services/enquiriesService';
import { Avatar, Badge, Box, Btn, Chips, Head, HomeLine, Item, Loaded, Mut, Note, Page, Row, Stack, StateView, Two, ago, day, naira, period, plural, useAction, useLoad } from '../../ui/kit';
import { groupOf } from './shared';

const firstName = (n: string) => n.trim().split(/\s+/)[0] || 'The renter';
const hoursSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
const cover = (e: ReceivedEnquiry) => [...e.listing.listing_photos].sort((a, b) => a.sort_order - b.sort_order)[0]?.url;

export const TodayPage: React.FC = () => {
  const { user } = useAuth();
  const { busy, error, run } = useAction();
  const page = useLoad(async () => {
    const id = user!.id;
    const [app, homes, asked, plan] = await Promise.all([applicationsService.mine(id), listingsService.getMyListings(), enquiriesService.received(id), billingService.now(id)]);
    return { app, homes, waiting: asked.filter((e) => isWaiting(e.status)), plan };
  }, [user?.id]);
  return (
    <Loaded of={page} what="Loading your day">
      {({ app, homes, waiting, plan }) => {
        const live = homes.filter((l) => groupOf(l) === 'live');
        const due = live.filter((l) => l.askedToConfirm);
        const back = homes.filter((l) => l.moderationStatus === 'rejected');
        const silent = homes.filter((l) => ['no_reply', 'reconfirm'].includes(l.pausedReason || '') && groupOf(l) === 'paused');
        const approved = app?.status === 'approved';
        const started = homes.some((l) => groupOf(l) !== 'removed');
        const answer = (e: ReceivedEnquiry, d: 'yes' | 'no') => void run(e.id + d, async () => { await enquiriesService.answer(e.id, d); await page.reload(true); }, 'Your answer did not go through.');
        return (
          <Page><Stack g={20}>
            <Head title={waiting.length ? `${plural(waiting.length, 'renter')} ${waiting.length === 1 ? 'is' : 'are'} waiting for you` : started && approved ? 'No one is waiting for you' : `Welcome, ${firstName(user?.name || '')}`} />
            {error && <Note tone="r" title="That did not work">{error}</Note>}
            {plan.status === 'attention' && <Note tone="a" title={`Your ${plan.planName} payment did not go through`} action={<Btn small kind="p" to={`/lister/plan/${plan.planCode}`}>Pay {naira(plan.amountKobo / 100)}</Btn>}>Everything stays live until {day(plan.graceUntil)}. After that you move to Free. <a href="/lister/keep">Choose which listings to keep</a>.</Note>}
            {!approved && started && <Note tone={app?.status === 'changes_requested' || app?.status === 'rejected' ? 'a' : 'l'} title={app?.status === 'pending' ? 'We are checking your papers' : app?.status === 'changes_requested' ? 'We need one more thing from you' : app?.status === 'rejected' ? 'We could not approve you' : 'Send your papers to add new listings'} action={app?.status !== 'pending' && <Btn small kind="p" to="/onboarding/lister">Open</Btn>}>{app?.status === 'pending' ? 'This usually takes two working days. Your drafts can be sent once you are approved.' : ''}</Note>}
            {back.map((l) => <Note key={l.id} tone="a" title={`${l.title} was sent back`} action={<Btn small kind="p" to={`/lister/listings/${l.id}/edit`}>Fix it</Btn>}>{l.rejectionReason}</Note>)}
            {(!approved || !started) && <Box><h2>First things to do</h2><div>
              <Item title="Send your papers" sub={app?.status === 'pending' ? 'We are checking them' : approved ? 'Approved' : 'Your ID, your bank name and proof that you may let the home'} right={approved ? <Badge tone="g" icon={Check}>Done</Badge> : app?.status === 'pending' ? <Badge tone="l" icon={Clock}>Being checked</Badge> : <Btn small kind="p" to="/onboarding/lister">{app ? 'Carry on' : 'Start'}</Btn>} />
              <Item title="Add your first home" sub="About 10 minutes. You can do this while we check your papers." right={started ? <Badge tone="g" icon={Check}>Done</Badge> : <Btn small kind={approved ? 'p' : undefined} to="/lister/listings/new">Add it</Btn>} />
            </div></Box>}
            {(waiting.length > 0 || due.length > 0) && <Two>
              <Stack>{waiting.length > 0 && <><h2>Answer these first</h2>
                {waiting.slice(0, 6).map((e) => (
                  <Box key={e.id}><HomeLine photo={cover(e)} title={`Is ${e.listing.title} still free?`} sub={`${e.renter_name} asked ${ago(e.created_at).toLowerCase()}`} />{e.request_notes && <p>“{e.request_notes}”</p>}
                    <Row><Btn kind="g" icon={Check} busy={busy === `${e.id}yes`} disabled={Boolean(busy)} onClick={() => answer(e, 'yes')} label={`Yes, ${e.listing.title} is still free`}>Yes, still free</Btn><Btn busy={busy === `${e.id}no`} disabled={Boolean(busy)} onClick={() => answer(e, 'no')} label={`No, ${e.listing.title} is taken`}>No, it is taken</Btn></Row></Box>
                ))}
                {waiting.length > 6 && <Btn to="/lister/requests">See all {waiting.length}</Btn>}
                <Mut size={14}>If you say yes, they see your phone and the address. After 72 hours without an answer we pause the listing.</Mut></>}</Stack>
              {due.length > 0 ? <Stack><h2>Still available?</h2><Box><div>{due.map((l) => <Item key={l.id} title={l.title} sub="Please tell us" right={<Row g={6}><Btn small kind="g" busy={busy === l.id} onClick={() => void run(l.id, async () => { await listingsService.confirmFree(l.id); await page.reload(true); })}>Yes</Btn><Btn small to={`/lister/listings/${l.id}/taken`}>No</Btn></Row>} />)}</div></Box><Mut size={14}>One tap every 14 days keeps a listing marked as confirmed.</Mut></Stack> : <span />}
            </Two>}
            {silent.length > 0 && <Box><h2>Paused because we did not hear from you</h2><div>{silent.map((l) => <Item key={l.id} title={l.title} sub={l.area} right={<Btn small kind="p" busy={busy === l.id} onClick={() => void run(l.id, async () => { await listingsService.makeLive(l.id); await page.reload(true); })}>Still free, make it live</Btn>} />)}</div></Box>}
            {approved && started && !waiting.length && <Box><h2>{plural(live.length, 'home')} live</h2><Mut size={16}>When a renter asks, it shows here and in your email.</Mut><Row><Btn to="/lister/listings">Your listings</Btn><Btn to="/lister/listings/new">Add a listing</Btn></Row></Box>}
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const InboxPage: React.FC = () => {
  const { user } = useAuth();
  const [show, setShow] = useState<'wait' | 'yes' | 'no'>('wait');
  const all = useLoad(() => enquiriesService.received(user!.id), [user?.id]);
  return (
    <Loaded of={all} what="Loading enquiries">
      {(list) => {
        if (!list.length) return <StateView tone="l" icon={MessageSquare} title="No one is waiting for you" text="When a renter asks about one of your homes, it shows here and in your email." actions={<Btn kind="p" to="/lister/listings">Your listings</Btn>} />;
        const groups = { wait: list.filter((e) => isWaiting(e.status)), yes: list.filter((e) => isYes(e.status)).reverse(), no: list.filter((e) => !isWaiting(e.status) && !isYes(e.status)).reverse() };
        return (
          <Page><Stack g={18}>
            <Head title="Enquiries" sub={groups.wait.length ? `${groups.wait.length} ${groups.wait.length === 1 ? 'needs' : 'need'} an answer. Oldest first.` : 'You have answered everyone.'} />
            <Chips label="Show" value={show} onChange={setShow} options={[{ value: 'wait', label: 'Need an answer', count: groups.wait.length }, { value: 'yes', label: 'You said yes', count: groups.yes.length }, { value: 'no', label: 'Closed', count: groups.no.length }]} />
            <Box><div>{groups[show].map((e) => <Item key={e.id} left={<Avatar name={e.renter_name} />} title={e.renter_name} sub={`${e.listing.title}. ${e.request_notes ? `“${e.request_notes}”` : ago(e.created_at)}`} right={<Row g={8}>{show === 'wait' && <Badge tone={hoursSince(e.created_at) >= 24 ? 'a' : 'n'} icon={Clock}>{ago(e.created_at)}</Badge>}<Btn small kind={show === 'wait' ? 'p' : undefined} to={`/lister/requests/${e.id}`} label={`Open the enquiry from ${e.renter_name}`}>{show === 'wait' ? 'Answer' : 'Open'}</Btn></Row>} />)}{!groups[show].length && <Mut>Nothing here.</Mut>}</div></Box>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const AnswerPage: React.FC = () => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [just, setJust] = useState(false);
  const { busy, error, run } = useAction();
  const all = useLoad(() => enquiriesService.received(user!.id), [user?.id]);
  return (
    <Loaded of={all}>
      {(list) => {
        const e = list.find((x) => x.id === id);
        if (!e) return <StateView tone="n" icon={MessageSquare} title="We cannot find that enquiry" text="It may belong to another account." actions={<Btn kind="p" to="/lister/requests">All enquiries</Btn>} />;
        const next = list.find((x) => isWaiting(x.status) && x.id !== id), name = firstName(e.renter_name), yes = isYes(e.status);
        const answer = (d: 'yes' | 'no') => void run(d, async () => { await enquiriesService.answer(e.id, d); setJust(true); await all.reload(true); window.scrollTo(0, 0); }, 'Your answer did not go through.');
        if (yes || !isWaiting(e.status)) return (
          <Page narrow><Stack g={20}>
            <Head title={yes ? `You told ${name} yes` : e.status === 'cancelled' ? `${name} is no longer interested` : `You told ${name} it is taken`} sub={yes ? `${name} can now see your phone and the address.` : e.status === 'cancelled' ? undefined : 'We showed them similar homes.'} back={{ to: '/lister/requests', label: 'Enquiries' }} />
            <HomeLine photo={cover(e)} title={e.listing.title} sub={`${naira(e.listing.price_amount / 100)} ${period(e.listing.billing_period)}`} />
            {yes && <Box><h2>{e.renter_name}</h2>{e.request_notes && <p>“{e.request_notes}”</p>}<Row><Btn kind="g" icon={MessageSquare} href={whatsappLink(e.renter_phone, `Hello ${name}, you asked about "${e.listing.title}" on Rentivo. It is still free. When would you like to see it?`)}>WhatsApp</Btn><Btn icon={Phone} href={`tel:${e.renter_phone}`}>Call {e.renter_phone}</Btn></Row></Box>}
            {!yes && e.status !== 'cancelled' && e.listing.status === 'active' && <Note tone="a" title="This listing is still live" action={<Btn small kind="p" to={`/lister/listings/${e.listing_id}/taken`}>Mark as taken</Btn>}>If the home is gone, mark it as taken so nobody else asks.</Note>}
            <Row>{just && next && <Btn kind="p" to={`/lister/requests/${next.id}`}>Next question</Btn>}<Btn to="/lister/requests">All enquiries</Btn></Row>
          </Stack></Page>
        );
        return (
          <Page narrow><Stack g={20}>
            <Head title={`Is ${e.listing.title} still free?`} back={{ to: '/lister/requests', label: 'Enquiries' }} />
            {error && <Note tone="r" title="Your answer did not go through">{error}</Note>}
            <HomeLine photo={cover(e)} title={e.listing.title} sub={`${e.listing.areas?.name || 'Ibadan'}. ${naira(e.listing.price_amount / 100)} ${period(e.listing.billing_period)}`} />
            <Box><Row g={14}><Avatar name={e.renter_name} /><div><strong>{e.renter_name}</strong><Mut>Asked {ago(e.created_at).toLowerCase()}</Mut></div></Row>{e.request_notes && <p>“{e.request_notes}”</p>}</Box>
            <Row><Btn kind="g" icon={Check} busy={busy === 'yes'} disabled={Boolean(busy)} onClick={() => answer('yes')}>Yes, still free</Btn><Btn icon={X} busy={busy === 'no'} disabled={Boolean(busy)} onClick={() => answer('no')}>No, it is taken</Btn></Row>
            <Mut>If you say yes, {name} sees your phone and the address, and you see theirs. After 72 hours without an answer we pause the listing.</Mut>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

/** From the email: answer without signing in. The link opens this page first, so an email scanner can never answer by itself. */
export const EmailAnswerPage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const { user } = useAuth();
  const [said, setSaid] = useState<'yes' | 'no'>();
  const { busy, error, run } = useAction();
  const one = useLoad(async () => (token ? enquiriesService.byEmailLink(token) : null), [token]);
  const inbox = user ? '/lister/requests' : withNext('/login', '/lister/requests');
  return (
    <Loaded of={one}>
      {(e) => {
        if (!e) return <StateView tone="n" icon={Clock} title="This link does not work" text="It may have been copied only in part. Sign in and the question will be waiting." actions={<Btn kind="p" to={inbox}>{user ? 'Your enquiries' : 'Sign in and answer'}</Btn>} />;
        const name = firstName(e.renterFirstName);
        if (said) return <StateView tone="g" icon={CircleCheck} title={said === 'yes' ? `Thank you. ${name} knows it is still free` : `Thank you. ${name} knows it is taken`} text={said === 'yes' ? `${name} can now see your phone and the address, and may call you.` : 'If nobody else should ask, mark the listing as taken.'} actions={<Btn kind="p" to={inbox}>{said === 'yes' ? `See ${name}’s number` : 'Your listings'}</Btn>} />;
        if (e.answered) return <StateView tone="n" icon={CircleCheck} title={e.status === 'cancelled' ? `${name} is no longer interested` : 'You already answered this one'} text={isYes(e.status) ? `You told ${name} yes. Nothing changed just now.` : 'Nothing changed just now.'} actions={<Btn kind="p" to={inbox}>See your enquiries</Btn>} />;
        if (e.expired) return <StateView tone="a" icon={Clock} title="This link has expired" text="Sign in and the question will be waiting." actions={<Btn kind="p" to={inbox}>{user ? 'Your enquiries' : 'Sign in and answer'}</Btn>} />;
        const answer = (d: 'yes' | 'no') => void run(d, async () => { await enquiriesService.answerByEmailLink(token, d); setSaid(d); }, 'Your answer did not go through.');
        return (
          <Page narrow><Stack g={20}>
            <Head title={`Is ${e.title} still free?`} sub={`${e.area}. ${name} asked ${ago(e.askedAt).toLowerCase()}.`} />
            {error && <Note tone="r" title="Your answer did not go through">{error}</Note>}
            <HomeLine photo={e.photo || undefined} title={e.title} sub={e.area} />
            {e.message && <Box><p>“{e.message}”</p></Box>}
            <Row><Btn kind="g" icon={Check} busy={busy === 'yes'} disabled={Boolean(busy)} onClick={() => answer('yes')}>Yes, still free</Btn><Btn icon={X} busy={busy === 'no'} disabled={Boolean(busy)} onClick={() => answer('no')}>No, it is taken</Btn></Row>
            <Mut>If you say yes, {name} sees your phone and the address. No need to sign in.</Mut>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};
