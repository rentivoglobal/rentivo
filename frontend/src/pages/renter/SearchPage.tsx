import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, WifiOff } from 'lucide-react';
import type { Listing } from '../../types';
import { listingsService } from '../../services/listingsService';
import { useSaved } from '../../lib/useSaved';
import { HomeCard } from '../../ui/homes';
import { Box, Btn, Chips, Field, Grid, Head, Mut, Note, Page, Row, Select, Stack, StateView, naira, plural, useLoad } from '../../ui/kit';

const TYPES = [['flat_apartment', 'Flat'], ['self_contain', 'Self-contain'], ['duplex', 'Duplex'], ['bungalow', 'Bungalow'], ['shop', 'Shop'], ['office_space', 'Office'], ['warehouse', 'Warehouse'], ['land', 'Land']].map(([value, label]) => ({ value, label }));
const RENTS = [200000, 400000, 600000, 1000000, 1500000, 2500000, 5000000].map((n) => ({ value: String(n), label: naira(n) }));
const NAMES: Record<string, (v: string) => string> = {
  q: (v) => `“${v}”`, area: (v) => v.split(',').join(' or '), type: (v) => v.split(',').map((x) => TYPES.find((t) => t.value === x)?.label || x).join(' or '), max: (v) => `Up to ${naira(Number(v))}`, beds: (v) => `${v} or more bedrooms`, inspected: () => 'Inspected', dry: () => 'Never flooded', water: () => 'Borehole', prepaid: () => 'Own prepaid meter', kind: (v) => (v === 'commercial' ? 'Shops and offices' : 'Homes only')
};
const yearly = (l: Listing) => (l.pricePeriod === 'per_month' ? l.price * 12 : l.price);
const TESTS: Record<string, (l: Listing, v: string) => boolean> = {
  q: (l, v) => v.toLowerCase().split(/\s+/).every((w) => `${l.title} ${l.area} ${l.type} ${l.description} ${l.amenities.join(' ')}`.toLowerCase().includes(w)),
  area: (l, v) => v.toLowerCase().split(',').includes(l.area.toLowerCase()), type: (l, v) => v.split(',').includes(l.propertyType || ''), max: (l, v) => yearly(l) <= Number(v), beds: (l, v) => (l.bedrooms || 0) >= Number(v),
  inspected: (l) => l.verificationStatus === 'verified', dry: (l) => l.hasFlooded === false, water: (l) => /borehole/i.test(l.water || ''), prepaid: (l) => l.light === 'Own prepaid meter', kind: (l, v) => l.category === v
};
const KEYS = Object.keys(TESTS);

export const SearchPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const all = useLoad(() => listingsService.getListings(), []);
  const saved = useSaved();
  const [q, setQ] = useState(params.get('q') || '');
  const [more, setMore] = useState(false);
  const [shownCount, setShownCount] = useState(24);
  useEffect(() => { setQ(params.get('q') || ''); setShownCount(24); }, [params]);
  // Filters live in the address, so Back, refresh and sharing all keep them.
  const set = (patch: Record<string, string>) => setParams((old) => { const p = new URLSearchParams(old); Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k))); return p; }, { replace: true });
  const on = KEYS.filter((k) => params.get(k));
  const sort = params.get('sort') || 'new';
  const areas = useMemo(() => [...new Set((all.data || []).map((l) => l.area))].sort(), [all.data]);
  const match = (l: Listing, keys: string[]) => keys.every((k) => TESTS[k](l, params.get(k) as string));
  const homes = useMemo(() => {
    const list = (all.data || []).filter((l) => match(l, on));
    return list.sort((a, b) => Number(b.featured) - Number(a.featured) || (sort === 'low' ? yearly(a) - yearly(b) : sort === 'high' ? yearly(b) - yearly(a) : b.createdAt.localeCompare(a.createdAt)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.data, params]);
  const flip = (k: string) => set({ [k]: params.get(k) ? '' : '1' });
  const yes = (k: string, label: string) => <button key={k} type="button" className="k-chip" aria-pressed={Boolean(params.get(k))} onClick={() => flip(k)}>{label}</button>;
  const hidden = ['area', 'type', 'max'].filter((k) => params.get(k)).length; // On a phone these sit behind More filters.
  const place = params.get('area')?.split(',').join(' or ') || 'Ibadan';

  if (all.error && !all.data) return <StateView tone="a" icon={WifiOff} title="We could not load homes" text={`${all.error} Your search and filters are still here.`} actions={<><Btn kind="p" busy={all.loading} onClick={() => void all.reload()}>Try again</Btn><Btn to="/account/favorites">See saved homes</Btn></>} />;
  return (
    <>
      <div className="k-sbar"><Page>
        <Stack>
          <form className={`k-search${more ? ' open' : ''}`} role="search" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() }); }}>
            <Field label="What are you looking for?" type="search" value={q} onChange={(v) => { setQ(v); if (!v) set({ q: '' }); }} placeholder="Bodija, borehole, near UI…" />
            <Select label="Area" value={params.get('area') || ''} onChange={(v) => set({ area: v })} empty="All of Ibadan" options={[...new Set([...areas, ...(params.get('area') ? [params.get('area') as string] : [])])].map((a) => ({ value: a, label: a.split(',').join(' or ') }))} />
            <Select label="Type of home" value={params.get('type') || ''} onChange={(v) => set({ type: v })} empty="Any" options={params.get('type')?.includes(',') ? [...TYPES, { value: params.get('type') as string, label: NAMES.type(params.get('type') as string) }] : TYPES} />
            <Select label="Yearly rent, up to" value={params.get('max') || ''} onChange={(v) => set({ max: v })} empty="Any amount" options={RENTS} />
            <Btn kind="p" submit icon={Search}>Search</Btn>
          </form>
          <Row g={8}>
            {yes('inspected', 'Inspected by Rentivo')}{yes('dry', 'Never flooded')}
            <button type="button" className="k-chip" aria-pressed={params.get('kind') === 'commercial'} onClick={() => set({ kind: params.get('kind') === 'commercial' ? '' : 'commercial' })}>Shops and offices</button>
            <Btn small icon={SlidersHorizontal} onClick={() => setMore(!more)}>{more ? 'Fewer filters' : 'More filters'}{!more && hidden > 0 && <span className="k-hid">({hidden})</span>}</Btn>
          </Row>
          {more && <Box><Stack g={16}>
            <div><Mut>Bedrooms</Mut><Chips label="Bedrooms" value={params.get('beds') || ''} onChange={(v) => set({ beds: v })} options={[{ value: '', label: 'Any' }, { value: '1', label: '1 or more' }, { value: '2', label: '2 or more' }, { value: '3', label: '3 or more' }, { value: '4', label: '4 or more' }]} /></div>
            <div><Mut>Water and light</Mut><div className="k-chips">{yes('water', 'Borehole')}{yes('prepaid', 'Own prepaid meter')}</div></div>
          </Stack></Box>}
        </Stack>
      </Page></div>
      <Page wide><Stack g={22}>
        <Head title={`Homes to rent in ${place}`} sub={all.data ? `${plural(homes.length, 'home')}. Asking about any home is free.` : 'Asking about any home is free.'}
          action={homes.length > 1 && <Select label="Sort by" value={sort} onChange={(v) => set({ sort: v === 'new' ? '' : v })} options={[{ value: 'new', label: 'Newest first' }, { value: 'low', label: 'Lowest rent' }, { value: 'high', label: 'Highest rent' }]} />} />
        {saved.error && <Note tone="r" title="That was not saved">{saved.error}</Note>}
        {!all.data ? <div className="k-load" role="status" aria-label="Loading homes"><i /><i /><i /><i /></div> : homes.length ? <>
          <Grid min={260} keep>{homes.slice(0, shownCount).map((h) => <HomeCard key={h.id} home={h} saved={saved.has(h.id)} onSave={() => saved.toggle(h.id)} />)}</Grid>
          {homes.length > shownCount && <Btn onClick={() => setShownCount((n) => n + 24)}>Show more homes</Btn>}
        </> : on.length ? <Stack g={16}>
          <Box><h2>Nothing matches all of that yet</h2><Mut>Take one off to see more.</Mut>
            <div className="k-chips">{on.map((k) => { const n = (all.data || []).filter((l) => match(l, on.filter((x) => x !== k))).length; return <button key={k} type="button" className="k-chip" onClick={() => set({ [k]: '' })}>Without {NAMES[k](params.get(k) as string)}{n ? `: ${plural(n, 'home')}` : ''}</button>; })}</div>
            <Row><Btn kind="p" onClick={() => setParams({}, { replace: true })}>Clear all filters</Btn></Row></Box>
        </Stack> : <Box><h2>No homes are listed right now</h2><Mut>New ones are added as landlords are approved. Have a home to let?</Mut><Row><Btn kind="p" to="/list-property">List your property</Btn></Row></Box>}
      </Stack></Page>
    </>
  );
};
