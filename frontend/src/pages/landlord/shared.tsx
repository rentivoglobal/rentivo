import React from 'react';
import { Check, Clock, Pause } from 'lucide-react';
import type { Listing } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { listingsService } from '../../services/listingsService';
import { Badge, Loaded, StateView, Btn, useLoad } from '../../ui/kit';
import { House } from 'lucide-react';

export type Group = 'live' | 'checking' | 'draft' | 'paused' | 'taken' | 'removed';
export const groupOf = (l: Listing): Group => l.moderationStatus === 'active' ? 'live' : l.moderationStatus === 'pending_approval' ? 'checking' : l.moderationStatus === 'draft' || l.moderationStatus === 'rejected' ? 'draft' : l.moderationStatus === 'removed' ? 'removed' : l.pausedReason === 'taken' ? 'taken' : 'paused';
const WHY: Record<string, string> = { plan: 'Over your plan limit', no_reply: 'A renter waited 72 hours for an answer', reconfirm: 'You had not said it is still free', owner: 'You paused it', taken: 'You marked it as taken', report: 'Paused by Rentivo after a report' };
export const whyPaused = (l: Listing) => (l.moderationStatus === 'suspended' ? 'Paused by Rentivo. Contact us about it.' : WHY[l.pausedReason || ''] || 'Not in search');

export const ListingBadge: React.FC<{ l: Listing }> = ({ l }) => {
  if (l.moderationStatus === 'rejected') return <Badge tone="r">Sent back</Badge>;
  switch (groupOf(l)) {
    case 'live': return l.askedToConfirm ? <Badge tone="a" icon={Clock}>Live, confirm it is free</Badge> : <Badge tone="g" icon={Check}>Live</Badge>;
    case 'checking': return <Badge tone="l" icon={Clock}>Being checked</Badge>;
    case 'draft': return <Badge tone="n">Not finished</Badge>;
    case 'taken': return <Badge tone="n" icon={Check}>Taken</Badge>;
    case 'removed': return <Badge tone="n">Deleted</Badge>;
    default: return <Badge tone={l.moderationStatus === 'suspended' ? 'r' : 'n'} icon={Pause}>Paused</Badge>;
  }
};

/** Loads one of the landlord's own homes, or says plainly that it is not theirs. */
export const WithListing: React.FC<{ id: string; children: (l: Listing, reload: () => Promise<void>) => React.ReactNode }> = ({ id, children }) => {
  const { user } = useAuth();
  const one = useLoad(() => listingsService.getMyListing(id), [id, user?.id]);
  return <Loaded of={one}>{(l) => l ? children(l, () => one.reload(true)) : <StateView tone="n" icon={House} title="We cannot find that listing" text="It may belong to another account." actions={<Btn kind="p" to="/lister/listings">Your listings</Btn>} />}</Loaded>;
};
