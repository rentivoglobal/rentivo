import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, Flag, Heart, House, MessageSquare, Pencil, Share2, ShieldCheck } from 'lucide-react';
import type { Listing } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { useSaved } from '../../lib/useSaved';
import { listingsService, type ListingState } from '../../services/listingsService';
import { enquiriesService, isWaiting, isYes, type MyEnquiry } from '../../services/enquiriesService';
import { getListingPath, listingIdFrom } from '../../utils/slug';
import { SimilarHomes, confirmedText } from '../../ui/homes';
import { Avatar, Back, Badge, Box, Btn, Facts, Head, Loaded, Mut, Note, Page, Photo, Row, Stack, StateView, Two, day, naira, period, useLoad } from '../../ui/kit';

export const HomeDetailPage: React.FC = () => {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const page = useLoad(async (): Promise<{ home?: Listing; state?: ListingState }> => {
    const home = await listingsService.getListingById(slug);
    const id = listingIdFrom(slug);
    return home ? { home } : { state: id ? await listingsService.stateOf(id) : { state: 'gone' } };
  }, [slug]);
  const home = page.data?.home;
  useEffect(() => {
    if (!home) return;
    document.title = `${home.title}, ${home.area} | Rentivo`;
    const right = getListingPath(home);
    if (window.location.pathname !== right) navigate(right, { replace: true });
  }, [home, navigate]);
  return <Loaded of={page} what="Loading this home">{(d) => d.home ? <OneHome key={d.home.id} home={d.home} /> : <NotInSearch id={listingIdFrom(slug) || ''} s={d.state as ListingState} />}</Loaded>;
};

const NotInSearch: React.FC<{ id: string; s: ListingState }> = ({ id, s }) => {
  const saved = useSaved();
  if (s.state === 'gone' || s.state === 'live') return <StateView tone="n" icon={House} title="This home is no longer on Rentivo" text="The link may be old, or the landlord took it down." actions={<Btn kind="p" to="/search">Find a home</Btn>}><SimilarHomes to={{ id }} title="Homes that are free" /></StateView>;
  return (
    <Page><Stack g={28}>
      <Two>
        <Stack g={12}><Back to="/search">Back to homes</Back><Photo src={s.photo} alt={s.title || 'Home'} style={{ width: '100%', height: 340, filter: 'grayscale(1)', opacity: 0.75 }} /><h1>{s.title}</h1><Mut size={16}>{s.area}. {naira(s.price || 0)} {period(s.period)}</Mut></Stack>
        <Box>{s.state === 'taken' ? <><h2>This home has been taken</h2><Mut>The link still works, but you can no longer ask about it.</Mut><Btn kind="p" to={`/search?area=${encodeURIComponent(s.area || '')}`}>See homes in {s.area}</Btn></>
          : <><h2>Not taking enquiries right now</h2><Mut>It may come back. Here are homes you can ask about today.</Mut><Btn kind={saved.has(id) ? undefined : 'p'} icon={Heart} onClick={() => saved.toggle(id)}>{saved.has(id) ? 'Saved' : 'Save this home'}</Btn></>}</Box>
      </Two>
      <SimilarHomes to={{ id, area: s.area, price: s.price, bedrooms: s.bedrooms }} />
    </Stack></Page>
  );
};

const OneHome: React.FC<{ home: Listing }> = ({ home }) => {
  const { user, isLister, isAdmin } = useAuth();
  const saved = useSaved();
  const [photos, setPhotos] = useState(false);
  const [copied, setCopied] = useState(false);
  const [asked, setAsked] = useState<MyEnquiry>();
  const mine = home.ownerUserId === user?.id;
  const live = home.moderationStatus === 'active';
  useEffect(() => {
    if (user && !isLister && !isAdmin) void enquiriesService.mine().then((all) => setAsked(all.find((e) => e.listingId === home.id && (isWaiting(e.status) || isYes(e.status))))).catch(() => undefined);
  }, [user, isLister, isAdmin, home.id]);
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: home.title, url });
      else { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 2500); }
    } catch { /* They closed the share sheet. */ }
  };
  const total = home.price + (home.deposit || 0) + (home.agreement || 0) + (home.serviceCharge || 0);
  const known = home.deposit !== undefined && home.agreement !== undefined && home.serviceCharge !== undefined;
  const cost = (v?: number) => (v === undefined ? 'Ask the landlord' : v === 0 ? 'None' : naira(v));
  const spec = ([['Bedrooms', home.bedrooms], ['Bathrooms', home.bathrooms], ['Water', home.water], ['Light', home.light], ['Hours of light most days', home.lightHours], ['Ever flooded', home.hasFlooded === undefined ? '' : home.hasFlooded ? 'Yes' : 'No'], ['Free from', home.availableFrom && new Date(home.availableFrom) > new Date() ? day(home.availableFrom) : 'Now']] as Array<[string, React.ReactNode]>).filter(([, v]) => v);
  const first = home.lister.fullName.split(' ')[0];

  if (photos) return <Page narrow><Stack g={16}><Head title={`${home.photos.length} photos`} back={{ onClick: () => { setPhotos(false); window.scrollTo(0, 0); }, label: 'Back to the home' }} /><div className="k-photos">{home.photos.map((p, i) => <img key={p} src={p} alt={`${home.title}, photo ${i + 1}`} loading="lazy" />)}</div></Stack></Page>;
  const openPhotos = () => { setPhotos(true); window.scrollTo(0, 0); };
  return (
    <Page><Stack g={22}>
      <Row g={8}><Back to="/search">Back to homes</Back></Row>
      {mine && !live && <Note tone="a" title="Only you can see this page" action={<Btn small to={`/lister/listings/${home.id}`}>Open your listing</Btn>}>This home is not in search right now.</Note>}
      {home.photos.length > 0 && <div className={`k-gal${home.photos.length < 3 ? ' one' : ''}`}>
        {home.photos.slice(0, home.photos.length < 3 ? 1 : 3).map((p, i) => <button key={p} type="button" onClick={openPhotos} aria-label={`Open photo ${i + 1}`}><Photo src={p} alt={`${home.title}, photo ${i + 1}`} /></button>)}
        {home.photos.length > 1 && <button type="button" className="all" onClick={openPhotos}>See all {home.photos.length} photos</button>}
      </div>}
      <Two>
        <Stack g={24}>
          <Stack g={8}>
            <Row g={8}>{live && home.confirmedAt && <Badge tone="g" icon={Check}>{confirmedText(home.confirmedAt)}</Badge>}{home.verificationStatus === 'verified' && <Badge tone="l" icon={ShieldCheck}>Inspected by Rentivo{home.verifiedAt ? `, ${day(home.verifiedAt)}` : ''}</Badge>}{home.featured && <Badge tone="n">Featured</Badge>}</Row>
            <h1>{home.title}</h1>
            <Mut size={16}>{home.area}, Ibadan. The landlord shares the exact address once they say yes.</Mut>
            <div className="k-early"><p><b>{naira(home.price)}</b> <span className="k-mut">{period(home.pricePeriod)}</span></p>{mine ? null : asked ? <Btn kind="p" full to={`/account/enquiries/${asked.id}`}>See your enquiry</Btn> : !isAdmin && <Btn kind="p" full icon={MessageSquare} to={`/ask/${home.id}`}>Ask if it is available</Btn>}</div>
          </Stack>
          <Stack><h2>The home</h2><dl className="k-specs">{spec.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{home.amenities.length > 0 && <div className="k-chips">{home.amenities.map((a) => <Badge key={a} tone="n">{a}</Badge>)}</div>}</Stack>
          {home.description && <Stack g={8}><h2>What the landlord says</h2><p style={{ whiteSpace: 'pre-line' }}>{home.description}</p></Stack>}
          <Stack g={8}><h2>What you pay to move in</h2><Mut>The landlord gave these figures. Rentivo does not charge renters.</Mut>
            <Facts rows={[[`Rent, ${home.pricePeriod === 'per_month' ? 'one month' : 'one year'}`, naira(home.price)], ['Caution deposit, returned when you leave', cost(home.deposit)], ['Agreement', cost(home.agreement)], ['Service charge', cost(home.serviceCharge)], [known ? 'Total' : 'Total of what we know', <b style={{ fontSize: 18, color: '#000052' }}>{naira(total)}</b>]]} /></Stack>
        </Stack>
        <Box>
          <p className="k-late"><b style={{ fontSize: 26, color: '#000052' }}>{naira(home.price)}</b> <span className="k-mut">{period(home.pricePeriod)}</span></p>
          {mine ? <Btn kind="p" full icon={Pencil} to={`/lister/listings/${home.id}`}>This is your listing</Btn>
            : asked ? <><Btn kind="p" full to={`/account/enquiries/${asked.id}`}>{isYes(asked.status) ? 'See the landlord’s number' : 'See your enquiry'}</Btn><Mut size={14}>You asked on {day(asked.askedAt)}.</Mut></>
            : !isAdmin && <Btn kind="p" full icon={MessageSquare} to={`/ask/${home.id}`}>Ask if it is available</Btn>}
          {!mine && <Btn icon={Heart} onClick={() => saved.toggle(home.id)}>{saved.has(home.id) ? 'Saved' : 'Save for later'}</Btn>}
          {saved.error && <span className="k-err">{saved.error}</span>}
          <Btn icon={Share2} onClick={() => void share()}>{copied ? 'Link copied' : 'Share this home'}</Btn>
          {!mine && !asked && <Stack g={10}>{['We ask the landlord if it is still free.', 'If yes, you get their phone, WhatsApp and address.', 'You arrange a visit with them directly. It is free.'].map((t, i) => <div key={t} style={{ display: 'flex', gap: 12 }}><span className="k-num">{i + 1}</span><span className="k-md">{t}</span></div>)}</Stack>}
          <Row g={12}><Avatar name={home.lister.fullName} /><div><strong>{home.lister.agencyName || first}</strong><Mut size={14}>{home.listerRole === 'agent' ? 'Agent' : 'Landlord'}</Mut></div></Row>
          {!mine && <Link className="k-link k-md" to={`/report/${home.id}`}><Flag size={16} aria-hidden="true" />Report this home</Link>}
        </Box>
      </Two>
      <SimilarHomes to={{ id: home.id, area: home.area, price: home.price, bedrooms: home.bedrooms }} title="More like this" />
    </Stack></Page>
  );
};
