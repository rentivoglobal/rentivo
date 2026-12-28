import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, CircleCheck, Clock, CreditCard } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { withNext } from '../../lib/authFlow';
import { billingService, paidFor, type Payment, type PlanNow } from '../../services/billingService';
import { Badge, Box, Btn, Facts, Grid, Head, Item, Loaded, Mut, Note, Page, Row, Stack, StateView, Table, Two, day, naira, plural, useAction, useLoad } from '../../ui/kit';

const FOR: Record<string, string> = { lister_free: 'For a landlord with a few homes', lister_starter: 'For a busy landlord', lister_growth: 'For a working agent', lister_pro: 'For an agency' };
export const PaymentBadge: React.FC<{ s: Payment['status'] }> = ({ s }) => s === 'success' ? <Badge tone="g">Paid</Badge> : s === 'refunded' ? <Badge tone="n">Refunded</Badge> : s === 'failed' ? <Badge tone="r">Did not work</Badge> : <Badge tone="a">Checking</Badge>;
const paying = (p?: PlanNow | null) => Boolean(p && p.planCode !== 'lister_free');

export const PlansPage: React.FC = () => {
  const { user, isLister } = useAuth();
  const page = useLoad(async () => ({ plans: await billingService.plans(), boost: await billingService.boostOffer(), now: user && isLister ? await billingService.now(user.id) : null }), [user?.id, isLister]);
  return (
    <Loaded of={page} what="Loading plans">
      {({ plans, boost, now }) => (
        <Page><Stack g={26}>
          <Head title="Pay for more listings, never for enquiries" sub="Every renter who asks about your property reaches you, on every plan. Renters never pay Rentivo." />
          <Grid min={220}>{plans.map((p) => {
            const mine = now?.planCode === p.code && now.status !== 'cancelled' && now.status !== 'non-renewing';
            const href = !user ? withNext('/signup?role=lister', p.amount ? `/lister/plan/${p.code}` : '/lister') : p.amount ? `/lister/plan/${p.code}` : paying(now) ? '/lister/plan/cancel' : '/lister';
            return (
              <section key={p.code} className={`k-box k-plan${p.code === 'lister_growth' ? ' on' : ''}`}>
                <h2>{p.name}</h2><Mut size={14}>{FOR[p.code]}</Mut><p><b>{naira(p.amount)}</b> <span className="k-mut">a month</span></p>
                <ul>{[plural(p.listings, 'live listing'), 'Unlimited enquiries', p.featured ? `${plural(p.featured, 'featured spot')} a month` : 'Questions by email'].map((t) => <li key={t}><Check size={17} aria-hidden="true" />{t}</li>)}</ul>
                {(!user || isLister) && (mine ? <Btn full disabled>Your plan now</Btn> : <Btn full kind={p.code === 'lister_growth' ? 'p' : undefined} to={href}>{p.amount ? `Choose ${p.name}` : now ? 'Move to Free' : 'Start free'}</Btn>)}
              </section>
            );
          })}</Grid>
          <Note tone="l" title={`Only letting one home? Boost it once for ${naira(boost.price)}`} action={<Btn small kind="p" to={user && isLister ? '/lister/listings' : withNext('/signup?role=lister', '/lister/listings')}>Boost a listing</Btn>}>It moves to the top of its area for {plural(boost.days, 'day')}. No subscription.</Note>
          <Grid min={240}>{[['What if a payment fails?', 'Your listings stay live for 7 days while we remind you.'], ['What happens after that?', `You move to Free and choose ${plans[0]?.listings || 3} listings to keep. The rest are paused, not deleted.`], ['Do renters see that I have not paid?', 'No. A paused listing only says it is not taking enquiries right now.']].map(([q, a]) => <div key={q}><h3>{q}</h3><Mut>{a}</Mut></div>)}</Grid>
        </Stack></Page>
      )}
    </Loaded>
  );
};

export const PlanPayPage: React.FC = () => {
  const { code = '' } = useParams();
  const { user } = useAuth();
  const { busy, error, run } = useAction();
  const page = useLoad(async () => ({ plan: (await billingService.plans()).find((p) => p.code === code && p.amount > 0), now: await billingService.now(user!.id) }), [code, user?.id]);
  return (
    <Loaded of={page}>
      {({ plan, now }) => {
        if (!plan) return <StateView tone="n" icon={CreditCard} title="We cannot find that plan" actions={<Btn kind="p" to="/pricing">See plans</Btn>} />;
        const next = new Date(); next.setMonth(next.getMonth() + 1);
        const smaller = paying(now) && now.liveListings > plan.listings;
        return (
          <Page><Two>
            <Stack g={20}>
              <Head title={`${plan.name} plan`} back={{ to: '/pricing', label: 'Plans' }} />
              {error && <Note tone="r" title="The payment page did not open">{error}</Note>}
              <Box><Facts rows={[['Live listings', `${plan.listings} at a time`], ['Enquiries', 'No limit'], plan.featured ? ['Featured spots', `${plan.featured} a month`] : null, ['Starts', 'Today'], ['Renews', `${day(next.toISOString())}, then each month until you cancel`]]} /></Box>
              {paying(now) && now.planCode !== plan.code && <Note tone="a" title={`This replaces your ${now.planName} plan today`}>{smaller ? `You have ${now.liveListings} live listings and ${plan.name} allows ${plan.listings}. The oldest ones will pause.` : 'You pay the full month for the new plan now.'}</Note>}
              <Btn kind="p" full busy={busy === 'pay'} onClick={() => void run('pay', () => billingService.pay({ planCode: plan.code }))}>Pay {naira(plan.amount)} with Paystack</Btn>
              <Mut size={14}>Paystack takes the payment. We never see your card.</Mut>
            </Stack>
            <Box><h2>Good to know</h2><div><Item title="Cancel any time" sub="You keep the plan until the month ends." /><Item title="If a payment fails" sub="Your listings stay live for 7 days." /></div></Box>
          </Two></Page>
        );
      }}
    </Loaded>
  );
};

/** Where Paystack sends people back. The payment only counts once our server has heard it from Paystack itself. */
export const PaymentResultPage: React.FC = () => {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const reference = params.get('reference') || params.get('trxref') || '';
  const [found, setFound] = useState<Payment>();
  const [now, setNow] = useState<PlanNow>();
  const [tries, setTries] = useState(0);
  const boost = reference.startsWith('boost_');
  useEffect(() => {
    if (!reference || !user || found || tries >= 20) return;
    const t = window.setTimeout(async () => {
      try {
        const p = await billingService.byReference(reference);
        if (p && p.status !== 'pending') { setNow(await billingService.now(user.id)); setFound(p); return; }
      } catch { /* A dropped connection is not a failed payment. Ask again. */ }
      setTries((n) => n + 1);
    }, tries ? 3000 : 200);
    return () => window.clearTimeout(t);
  }, [reference, user, found, tries]);
  if (!reference) return <StateView tone="n" icon={CreditCard} title="No payment to show" actions={<Btn kind="p" to="/lister/subscription">Plan and billing</Btn>} />;
  if (found?.status === 'failed') return <StateView tone="r" icon={CreditCard} title="Your payment did not go through" text="You have not been charged, and nothing about your listings has changed." actions={<Btn kind="p" to={boost ? '/lister/listings' : '/pricing'}>Try again</Btn>}><Box><h2>Bank says you were charged?</h2><p>It usually comes back within a day. If it does not, send us this reference: {reference}</p><Btn to="/help">Contact us</Btn></Box></StateView>;
  if (found) return <StateView tone="g" icon={CircleCheck} title={boost ? 'Your home is shown first' : `You are on the ${now?.planName} plan`} text={boost ? 'It is at the top of searches it matches, marked “Featured”.' : now ? `${now.liveListings} of ${now.entitlements.active_listing_limit} listings live.${now.pausedByPlan ? '' : ' Anything your old plan paused is live again.'}` : ''} actions={<><Btn kind="p" to="/lister/listings">Your listings</Btn><Btn to="/lister/subscription">See receipt</Btn></>}><Box><Facts rows={[['Paid', naira(found.amount_kobo / 100)], !boost && now?.periodEnd ? ['Renews', day(now.periodEnd)] : null, ['Reference', reference]]} /></Box></StateView>;
  if (tries >= 20) return <StateView tone="a" icon={Clock} title="We have not heard from Paystack yet" text="If you closed the payment page, nothing was charged. If your bank took the money, your plan starts as soon as we hear, and we will email you." actions={<><Btn kind="p" onClick={() => setTries(0)}>Check again</Btn><Btn to="/lister/subscription">Plan and billing</Btn></>}><Note tone="n" title="Please do not pay twice">Reference: {reference}</Note></StateView>;
  return <StateView tone="l" icon={Clock} title="Checking your payment" text="This usually takes a few seconds. You can close this page. We will email you either way." actions={<span role="status" className="k-mut">Checking…</span>} />;
};

const RESULT = ['Date', 'What for', 'Amount', 'Result', 'Reference'];
export const BillingPage: React.FC = () => {
  const { user } = useAuth();
  const page = useLoad(async () => { const [now, payments] = await Promise.all([billingService.now(user!.id), billingService.mine(user!.id)]); return { now, payments }; }, [user?.id]);
  return (
    <Loaded of={page}>
      {({ now, payments }) => {
        const limit = now.entitlements.active_listing_limit || 0, ending = now.status === 'non-renewing' || now.status === 'cancelled';
        return (
          <Page><Stack g={24}>
            <Head title="Plan and billing" />
            {now.status === 'attention' && <Note tone="r" title="We could not renew your plan" action={<Btn small kind="p" to={`/lister/plan/${now.planCode}`}>Pay {naira(now.amountKobo / 100)}</Btn>}>Pay by {day(now.graceUntil)} and nothing changes. After that you move to Free. <a href="/lister/keep">Choose which listings to keep</a>.</Note>}
            <Grid min={320}>
              <Box><Row><h2>{now.planName}</h2><Badge tone={now.status === 'attention' ? 'r' : ending ? 'a' : 'g'}>{now.status === 'attention' ? 'Payment late' : ending ? `Ends ${day(now.periodEnd)}` : 'Active'}</Badge></Row>
                <p>{now.liveListings} of {limit} listings live.{paying(now) && !ending && now.status !== 'attention' ? ` Renews on ${day(now.periodEnd)} for ${naira(now.amountKobo / 100)}.` : ''}</p>
                {Number(now.entitlements.featured_spots) > 0 && <Mut>{now.featuredUsed} of {now.entitlements.featured_spots} featured spots used this month.</Mut>}
                <Row><Btn kind="p" to="/pricing">{paying(now) ? 'Change plan' : 'See plans'}</Btn>{paying(now) && !ending && <Btn to="/lister/plan/cancel">Cancel</Btn>}</Row></Box>
              {(now.pausedByPlan > 0 || (paying(now) && (ending || now.status === 'attention'))) && <Box><h2>{now.pausedByPlan ? `${plural(now.pausedByPlan, 'listing')} paused` : 'If you move to Free'}</h2><p>Choose which listings stay live.</p><Btn to="/lister/keep">Choose</Btn></Box>}
            </Grid>
            <Stack><h2>Payments</h2>{payments.length ? <Table name="Payments" heads={RESULT} rows={payments.map((p) => ({ key: p.id, cells: [day(p.paid_at || p.created_at), paidFor(p), naira(p.amount_kobo / 100), <PaymentBadge s={p.status} />, <span className="k-ref">{p.provider_reference}</span>] }))} /> : <Mut>You have not paid for anything.</Mut>}</Stack>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const CancelPlanPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [until, setUntil] = useState('');
  const { busy, error, run } = useAction();
  const now = useLoad(() => billingService.now(user!.id), [user?.id]);
  return (
    <Loaded of={now}>
      {(p) => {
        if (until) return <StateView tone="g" icon={CircleCheck} title="Your plan is cancelled" text={`Everything stays as it is until ${day(until)}. We will not take another payment.`} actions={<Btn kind="p" to="/lister/keep">Choose which listings to keep</Btn>} />;
        if (!paying(p)) return <StateView tone="n" icon={CreditCard} title="You are on the Free plan" text="There is nothing to cancel." actions={<Btn kind="p" to="/lister">Go to your page</Btn>} />;
        return (
          <Page narrow><Stack g={20}>
            <Head title={`Cancel your ${p.planName} plan?`} back={{ to: '/lister/subscription', label: 'Keep my plan' }} />
            {error && <Note tone="r" title="Your plan was not cancelled">{error}</Note>}
            <Box><div><Item title={`Until ${day(p.graceUntil || p.periodEnd)}`} sub="Everything stays as it is." /><Item title="After that" sub="You move to Free, with 3 live listings." />{p.liveListings > 3 && <Item title={`Your other ${p.liveListings - 3}`} sub="They pause. Nothing is deleted, and paying brings them back." />}</div></Box>
            <Row><Btn kind="p" busy={busy === 'cancel'} onClick={() => void run('cancel', async () => setUntil((await billingService.cancel()) || p.periodEnd || ''))}>Cancel plan</Btn><Btn onClick={() => navigate('/lister/subscription')}>Keep my plan</Btn></Row>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};
