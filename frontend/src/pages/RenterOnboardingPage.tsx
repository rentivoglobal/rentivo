import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { listingsService } from '../services/listingsService';
import { renterProfileService, type RenterWants } from '../services/renterProfileService';
import { Btn, Chips, Head, Loaded, Page, Row, Stack, naira, plural, useAction, useLoad } from '../ui/kit';

const AREAS = ['Bodija', 'Akobo', 'Jericho', 'Ring Road', 'UI / Samonda', 'Oluyole', 'Agodi GRA', 'Challenge'];
const TYPES = [['self_contain', 'Self-contain'], ['flat_apartment', 'Flat'], ['bungalow', 'Bungalow'], ['duplex', 'Duplex'], ['shop', 'Shop']];
const RENTS = [400000, 600000, 1000000, 1500000, 2500000];
const WHEN = [['immediate', 'Right away'], ['nextmonth', 'In a month'], ['later', 'Later'], ['exploring', 'Just looking']];

const Wants: React.FC<{ start: RenterWants | null; areas: string[]; count: (w: RenterWants) => number }> = ({ start, areas, count }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [w, setW] = useState<RenterWants>({ areas: (start?.areas || []).filter((a) => areas.includes(a)), types: (start?.types || []).filter((t) => TYPES.some(([v]) => v === t)), max: RENTS.includes(start?.max || 0) ? start!.max : 0, when: start?.when || '' });
  const { busy, run } = useAction();
  const flip = (key: 'areas' | 'types', v: string) => setW((o) => ({ ...o, [key]: o[key].includes(v) ? o[key].filter((x) => x !== v) : [...o[key], v] }));
  const n = count(w);
  const go = () => run('go', async () => {
    // Remembering the answers is a nicety. If it fails the person still gets their homes.
    await renterProfileService.save(w, user?.id).catch((err) => console.error(err));
    const p = new URLSearchParams();
    if (w.areas.length) p.set('area', w.areas.join(','));
    if (w.types.length) p.set('type', w.types.join(','));
    if (w.max) p.set('max', String(w.max));
    navigate(`/search${p.size ? `?${p}` : ''}`, { replace: true });
  });
  const many = (key: 'areas' | 'types', label: string, options: string[][]) => <div className="k-chips" role="group" aria-label={label}>{options.map(([v, text]) => <button key={v} type="button" className="k-chip" aria-pressed={w[key].includes(v)} onClick={() => flip(key, v)}>{text}</button>)}</div>;
  return (
    <Page narrow><Stack g={26}>
      <Head title="What are you looking for?" sub="We use this to show the right homes first. You can change it any time." />
      <Stack g={10}><h3>Where would you like to live?</h3>{many('areas', 'Areas', areas.map((a) => [a, a]))}</Stack>
      <Stack g={10}><h3>What kind of home?</h3>{many('types', 'Kind of home', TYPES)}</Stack>
      <Stack g={10}><h3>Most you can pay for a year</h3><Chips label="Most you can pay for a year" value={String(w.max)} onChange={(v) => setW({ ...w, max: Number(v) })} options={[...RENTS.map((r) => ({ value: String(r), label: naira(r) })), { value: '0', label: 'Any amount' }]} /></Stack>
      <Stack g={10}><h3>When do you want to move?</h3><Chips label="When do you want to move?" value={w.when} onChange={(when) => setW({ ...w, when })} options={WHEN.map(([value, label]) => ({ value, label }))} /></Stack>
      <Row><Btn kind="p" busy={busy === 'go'} onClick={() => void go()}>{n ? `Show me ${plural(n, 'home')}` : 'Show me what is close'}</Btn><Btn to="/search">Skip for now</Btn></Row>
      {n === 0 && <p className="k-mut" role="status">Nothing matches all of that today. New homes are added every week.</p>}
    </Stack></Page>
  );
};

export const RenterOnboardingPage: React.FC = () => {
  const { user } = useAuth();
  const data = useLoad(async () => {
    const [start, homes] = await Promise.all([renterProfileService.get(user?.id).catch(() => null), listingsService.getListings().catch(() => [])]);
    return { start, homes, areas: [...new Set([...AREAS, ...homes.map((h) => h.area)])] };
  }, [user?.id]);
  return <Loaded of={data}>{(d) => <Wants start={d.start} areas={d.areas} count={(w) => d.homes.filter((h) => (!w.areas.length || w.areas.includes(h.area)) && (!w.types.length || w.types.includes(h.propertyType || '')) && (!w.max || (h.pricePeriod === 'per_month' ? h.price * 12 : h.price) <= w.max)).length} />}</Loaded>;
};
