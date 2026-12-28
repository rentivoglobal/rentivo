import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, CircleAlert, CircleCheck, Clock, House, MessageSquare, Phone } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { withNext } from '../../lib/authFlow';
import { listingsService } from '../../services/listingsService';
import { enquiriesService, isWaiting, isYes, whatsappLink, type LandlordContact, type MyEnquiry } from '../../services/enquiriesService';
import { getListingPath } from '../../utils/slug';
import { SimilarHomes } from '../../ui/homes';
import { Area, Avatar, Badge, Box, Btn, Facts, Field, Grid, Head, HomeLine, Loaded, Mut, Note, Page, Photo, Row, Stack, StateView, Timeline, Two, ago, errorText, naira, period, useAction, useLoad } from '../../ui/kit';

/* A question typed before signing in waits on this device until they are back. */
const draftKey = (id: string) => `rentivo:question:${id}`;
const draft = {
  get(id: string): { name?: string; phone?: string; message?: string } { try { return JSON.parse(localStorage.getItem(draftKey(id)) || '{}'); } catch { return {}; } },
  set(id: string, value: object | null) { try { if (value) localStorage.setItem(draftKey(id), JSON.stringify(value)); else localStorage.removeItem(draftKey(id)); } catch { /* It still works, it just will not survive a refresh. */ } }
};

export const AskPage: React.FC = () => {
  const { id = '' } = useParams();
  const { user, isLister } = useAuth();
  const home = useLoad(async () => (await listingsService.getListingById(id)) || null, [id]);
  const kept = draft.get(id);
  const [name, setName] = useState(kept.name || user?.name || '');
  const [phone, setPhone] = useState(kept.phone || user?.phone || '');
  const [message, setMessage] = useState(kept.message || '');
  const [show, setShow] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [sent, setSent] = useState('');
  const { busy, error, run } = useAction();
  useEffect(() => { if (!sent) draft.set(id, { name, phone, message }); }, [id, name, phone, message, sent]);
  useEffect(() => { if (user) { setName((n) => n || user.name); setPhone((p) => p || user.phone); } }, [user]);

  const nameBad = name.trim().length < 2 ? 'Add your name.' : '';
  const phoneBad = phone.replace(/\D/g, '').length < 10 ? 'Enter a full phone number, like 0803 000 0000.' : '';
  const send = (e: React.FormEvent) => {
    e.preventDefault(); setShow(true);
    if (nameBad || phoneBad) return;
    if (!user) { setSignIn(true); window.scrollTo(0, 0); return; }
    void run('send', async () => { const made = await enquiriesService.ask(id, name, phone, message); setSent(made); draft.set(id, null); window.scrollTo(0, 0); }, 'Your question did not send.');
  };
  return (
    <Loaded of={home}>
      {(h) => {
        if (!h || h.moderationStatus !== 'active') return <StateView tone="n" icon={House} title="This home is not taking enquiries right now" text="Nothing was sent. Here are homes you can ask about today." actions={<Btn kind="p" to="/search">Find a home</Btn>}><SimilarHomes to={{ id, area: h?.area, price: h?.price }} /></StateView>;
        const first = h.lister.fullName.split(' ')[0];
        const line = <HomeLine photo={h.photos[0]} title={h.title} sub={`${h.area}. ${naira(h.price)} ${period(h.pricePeriod)}`} />;
        if (sent) return <StateView tone="g" icon={CircleCheck} title="The landlord has your question" text="We will email you when they answer. You can keep looking while you wait." actions={<><Btn kind="p" to={`/account/enquiries/${sent}`}>See this enquiry</Btn><Btn to="/search">Keep looking</Btn></>}><SimilarHomes to={{ id: h.id, area: h.area, price: h.price, bedrooms: h.bedrooms }} title="While you wait" /></StateView>;
        if (signIn && !user) return (
          <Page narrow><Stack g={20}>
            <Head title="Create an account to send your question" sub="Your question is saved. You come straight back here to send it." back={{ onClick: () => setSignIn(false), label: 'Back to my question' }} />
            <Box>{line}{message.trim() && <p>“{message.trim()}”</p>}</Box>
            <Row><Btn kind="p" to={withNext('/signup', `/ask/${id}`)}>Create an account</Btn><Btn to={withNext('/login', `/ask/${id}`)}>I have an account</Btn></Row>
            <Mut size={14}>We ask for an account so landlords know they are talking to a real person.</Mut>
          </Stack></Page>
        );
        return (
          <Page><Two>
            <form onSubmit={send} noValidate><Stack g={20}>
              <Head title={`Ask ${first} if it is still free`} back={{ to: getListingPath(h), label: 'Back to the home' }} />
              {isLister && <Note tone="l" title="You are signed in as a landlord">You can still ask. This question goes out under your name.</Note>}
              {error && <Note tone="r" title="Your question did not send">{error} Nothing you typed is lost.</Note>}
              <Field label="Your name" autoComplete="name" value={name} onChange={setName} error={show ? nameBad : ''} />
              <Field label="Your phone" type="tel" autoComplete="tel" value={phone} onChange={setPhone} hint="Shared only with this landlord." error={show ? phoneBad : ''} />
              <Area label="Your question, if you have one" rows={3} value={message} onChange={setMessage} placeholder="Can I see it on Saturday?" />
              <Btn kind="p" full submit busy={busy === 'send'}>{error ? 'Try again' : 'Send my question'}</Btn>
              <Mut size={14}>Free to ask. No card needed.</Mut>
            </Stack></form>
            <Box>{line}<h2>What happens next</h2><Timeline steps={[{ state: 'n', title: 'We ask the landlord', sub: 'We remind them after 24 hours.' }, { state: 't', title: 'You hear back by email', sub: 'Yes or no. After 48 hours, similar homes too.' }, { state: 't', title: 'You get their number and address', sub: 'You arrange a visit together.' }]} /></Box>
          </Two></Page>
        );
      }}
    </Loaded>
  );
};

const status = (e: MyEnquiry) => isYes(e.status) ? <Badge tone="g" icon={Check}>Yes, it is available</Badge>
  : isWaiting(e.status) ? (e.noReplyAt ? <Badge tone="a" icon={CircleAlert}>No answer for 48 hours</Badge> : <Badge tone="a" icon={Clock}>Waiting for the landlord</Badge>)
  : <Badge tone="n">{e.status === 'cancelled' ? 'Cancelled' : 'Already taken'}</Badge>;

export const EnquiriesPage: React.FC = () => {
  const list = useLoad(() => enquiriesService.mine(), []);
  return (
    <Loaded of={list} what="Loading your enquiries">
      {(all) => !all.length ? <StateView tone="l" icon={MessageSquare} title="You have not asked about a home yet" text="When you do, every answer shows up here." actions={<Btn kind="p" to="/search">Find a home</Btn>} /> : (
        <Page><Stack g={16}>
          <Head title="Your enquiries" sub="We email you the moment a landlord answers." />
          {[...all].sort((a, b) => Number(isYes(b.status)) - Number(isYes(a.status)) || Number(isWaiting(b.status)) - Number(isWaiting(a.status))).map((e) => (
            <Box key={e.id}><div className="k-home"><Photo src={e.photo || undefined} alt={e.title} style={{ width: 120, height: 92, flex: 'none' }} /><div><Stack g={4}><span>{status(e)}</span><Link className="k-link" style={{ minHeight: 28 }} to={`/account/enquiries/${e.id}`}>{e.title}</Link><Mut size={14}>{e.area}. {naira(e.price)} {period(e.period)}. You asked {ago(e.askedAt).toLowerCase()}.</Mut></Stack></div><Btn small kind={isYes(e.status) ? 'g' : undefined} to={`/account/enquiries/${e.id}`} label={`Open enquiry about ${e.title}`}>{isYes(e.status) ? 'See their number' : 'Open'}</Btn></div></Box>
          ))}
        </Stack></Page>
      )}
    </Loaded>
  );
};

export const EnquiryPage: React.FC = () => {
  const { id = '' } = useParams();
  const one = useLoad(async () => (await enquiriesService.mine()).find((e) => e.id === id) || null, [id]);
  // Pick up an answer while the page is open, without anyone having to refresh.
  const waiting = Boolean(one.data && isWaiting(one.data.status));
  useEffect(() => { if (!waiting) return; const t = window.setInterval(() => void one.reload(true), 60000); return () => window.clearInterval(t); }, [waiting, one.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Loaded of={one}>{(e) => e ? <OneEnquiry e={e} reload={() => one.reload(true)} /> : <StateView tone="l" icon={MessageSquare} title="We cannot find that enquiry" text="It may belong to another account." actions={<Btn kind="p" to="/account/enquiries">All enquiries</Btn>} />}</Loaded>;
};

const OneEnquiry: React.FC<{ e: MyEnquiry; reload: () => Promise<void> }> = ({ e, reload }) => {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const yes = isYes(e.status), waiting = isWaiting(e.status);
  if (asking) return (
    <Page narrow><Stack g={20}>
      <Head title="Cancel this enquiry?" sub={`${e.landlord} will be told you are no longer interested. You can ask again later.`} back={{ onClick: () => setAsking(false), label: 'Keep it' }} />
      <HomeLine photo={e.photo || undefined} title={e.title} sub={e.area} />
      {error && <Note tone="r" title="It was not cancelled">{error}</Note>}
      <Row><Btn kind="p" busy={busy === 'cancel'} onClick={() => void run('cancel', async () => { await enquiriesService.cancel(e.id); await reload(); setAsking(false); })}>Cancel enquiry</Btn><Btn onClick={() => setAsking(false)}>Keep it</Btn></Row>
    </Stack></Page>
  );
  const title = yes ? 'Yes, it is available' : e.status === 'cancelled' ? 'This enquiry has ended' : !waiting ? 'This home has been taken' : e.noReplyAt ? `${e.landlord} has not answered yet` : `Waiting for ${e.landlord}`;
  return (
    <Page><Stack g={24}><Two>
      <Stack g={18}>
        <Head title={title} back={{ to: '/account/enquiries', label: 'All enquiries' }} />
        <Row>{status(e)}</Row>
        {yes && <Contact e={e} />}
        {e.message && <Box><Mut size={14}>You asked</Mut><p>“{e.message}”</p></Box>}
        {waiting && !e.noReplyAt && <p>We remind {e.landlord} after 24 hours. After 48 hours we show you similar homes. After 72 hours we pause the listing.</p>}
        {waiting && e.noReplyAt && <p>We have reminded them. You do not have to wait: the homes below are close to what you wanted.</p>}
        {!waiting && !yes && e.status !== 'cancelled' && <p>{e.landlord} let it to someone else. Nothing was charged.</p>}
        {(waiting || e.status === 'confirmed') && <Row><Btn onClick={() => setAsking(true)}>Cancel enquiry</Btn></Row>}
      </Stack>
      <Box><HomeLine photo={e.photo || undefined} title={e.title} sub={`${naira(e.price)} ${period(e.period)}`} />{e.open && <Btn small to={getListingPath({ title: e.title, id: e.listingId })}>Open the home</Btn>}
        <h2>Where this stands</h2><Timeline steps={[
          { state: 'd', title: 'You asked', sub: ago(e.askedAt) },
          ...(e.remindedAt && waiting ? [{ state: 'd' as const, title: `We reminded ${e.landlord}`, sub: ago(e.remindedAt) }] : []),
          yes ? { state: 'd', title: `${e.landlord} said yes`, sub: ago(e.answeredAt) } : waiting ? { state: 'n', title: `${e.landlord} answers`, sub: e.pausedAt ? 'We paused the listing until they do' : undefined } : { state: 'x', title: e.status === 'cancelled' ? 'Cancelled' : 'Already taken', sub: ago(e.answeredAt || e.updatedAt) },
          ...(yes || waiting ? [{ state: yes ? 'n' as const : 't' as const, title: 'You visit the home' }] : [])
        ]} /></Box>
    </Two>
    {!yes && (!waiting || e.noReplyAt) && <SimilarHomes to={{ id: e.listingId, area: e.area, price: e.price, bedrooms: e.bedrooms }} />}
    </Stack></Page>
  );
};

const Contact: React.FC<{ e: MyEnquiry }> = ({ e }) => {
  const [c, setC] = useState<LandlordContact>();
  const [error, setError] = useState('');
  const load = () => { setError(''); enquiriesService.contact(e.id).then((x) => x ? setC(x) : setError('This landlord is no longer on Rentivo. Do not send anyone money for this home.')).catch((err) => setError(errorText(err, 'Their number did not load.'))); };
  useEffect(load, [e.id]);
  if (error) return <Note tone="r" title="We could not show their number" action={<Btn small onClick={load}>Try again</Btn>}>{error}</Note>;
  if (!c) return <div className="k-load" role="status" aria-label="Loading their number"><i /><i /></div>;
  const hello = `Hello ${c.fullName.split(' ')[0]}, I asked about "${e.title}" on Rentivo. When can I see it?`;
  return <>
    <Box><Row g={14}><Avatar name={c.fullName} /><div><strong>{c.fullName}</strong><Mut>{c.agencyName || (c.role === 'agent' ? 'Agent' : 'Landlord')}</Mut></div></Row>
      <Facts rows={[['Phone', c.phone], ['Address', c.exactAddress], c.bestTimeToCall ? ['Best time to call', c.bestTimeToCall] : null]} />
      <Grid min={160}><Btn kind="g" icon={MessageSquare} href={whatsappLink(c.whatsapp || c.phone, hello)}>WhatsApp</Btn><Btn icon={Phone} href={`tel:${c.phone}`}>Call</Btn></Grid></Box>
    <Note tone="a" title="Do not pay before you have seen it">No landlord on Rentivo may charge you to view a home. <Link to={`/report/${e.listingId}`}>Tell us if someone asks</Link>.</Note>
  </>;
};
