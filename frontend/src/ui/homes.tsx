import React from 'react';
import { Link } from 'react-router-dom';
import { Check, Heart, ShieldCheck } from 'lucide-react';
import type { Listing } from '../types';
import { listingsService } from '../services/listingsService';
import { getListingPath } from '../utils/slug';
import { Grid, Mut, Photo, Stack, naira, period, useLoad } from './kit';

export function confirmedText(iso?: string): string {
  if (!iso) return '';
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'Confirmed available today' : days === 1 ? 'Confirmed available yesterday' : `Confirmed ${days} days ago`;
}
export const factsLine = (l: Listing) => [l.bedrooms ? `${l.bedrooms} ${l.bedrooms === 1 ? 'bed' : 'beds'}` : '', l.bathrooms ? `${l.bathrooms} ${l.bathrooms === 1 ? 'bath' : 'baths'}` : '', l.water, l.light].filter(Boolean).join(' · ');

export const HomeCard: React.FC<{ home: Listing; saved?: boolean; onSave?: () => void }> = ({ home, saved, onSave }) => (
  <article className="k-hc">
    <div className="pic">
      <Link to={getListingPath(home)} tabIndex={-1} aria-hidden="true"><Photo src={home.photos[0]} alt={home.title} /></Link>
      {onSave && <button type="button" className="heart" aria-pressed={saved} aria-label={saved ? `Remove ${home.title} from saved` : `Save ${home.title}`} onClick={onSave}><Heart size={20} fill={saved ? '#BE89FF' : 'none'} /></button>}
      <div className="tags">{home.featured && <span>Featured</span>}{home.verificationStatus === 'verified' && <span><ShieldCheck size={15} aria-hidden="true" />Inspected</span>}</div>
    </div>
    <p><b>{naira(home.price)}</b> <span className="k-mut">{period(home.pricePeriod)}</span></p>
    <Link className="name" to={getListingPath(home)}>{home.title}</Link>
    <Mut size={14}>{[home.area, factsLine(home)].filter(Boolean).join(' · ')}</Mut>
    {home.confirmedAt && <p className="ok"><Check size={16} aria-hidden="true" />{confirmedText(home.confirmedAt)}</p>}
  </article>
);

/** Homes close to one the person wanted: same area first, then the nearest rent. Shows nothing rather than an error. */
export const SimilarHomes: React.FC<{ to: { id: string; area?: string; price?: number; bedrooms?: number | null }; title?: string }> = ({ to, title = 'Similar homes that are free' }) => {
  const all = useLoad(() => listingsService.getListings(), []);
  const near = (all.data || []).filter((l) => l.id !== to.id).map((l) => ({
    l, far: (l.area === to.area ? 0 : 1) + (to.price ? Math.abs(l.price - to.price) / to.price : 0) + (to.bedrooms ? Math.abs((l.bedrooms || 0) - to.bedrooms) * 0.4 : 0)
  })).filter((x) => x.far < 2.2).sort((a, b) => a.far - b.far).slice(0, 3);
  if (!near.length) return null;
  return <Stack><h2>{title}</h2><Grid min={240} keep>{near.map(({ l }) => <HomeCard key={l.id} home={l} />)}</Grid></Stack>;
};
