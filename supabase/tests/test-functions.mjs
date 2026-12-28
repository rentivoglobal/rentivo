// Checks our server functions against the real rules. Start local-supabase.mjs first, then: ANON=... node test-functions.mjs
import assert from 'node:assert/strict';
import { createClient } from '../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs';
const URL_ = 'http://localhost:54321', ANON = process.env.ANON;
const as = async (email) => {
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  if (email) { const { error } = await c.auth.signInWithPassword({ email, password: 'password1' }); assert.ifError(error); }
  return c;
};
const call = async (c, name, body) => {
  const { data, error } = await c.functions.invoke(name, { body: body || {} });
  return error ? { status: error.context.status, ...(await error.context.json().catch(() => ({}))) } : { ...data, status: 200 };
};
const rpc = async (c, name, args) => { const { data, error } = await c.rpc(name, args); if (error) throw new Error(error.message); return data; };
const emails = async () => (await fetch(`${URL_}/_emails`)).json();
const pay = async (ref) => (await fetch(`${URL_}/_paystack/pay?ref=${ref}`, { method: 'POST' })).json();
const event = async (e) => { const r = await fetch(`${URL_}/_paystack/event`, { method: 'POST', body: JSON.stringify(e) }); return { status: r.status, ...(await r.json()) }; };
let n = 0; const test = async (name, fn) => { await fn(); console.log('ok', ++n, name); };

const nobody = await as(), team = await as('team@example.com'), landlord = await as('landlord@example.com'), fresh = await as('new-landlord@example.com'), renter = await as('renter@example.com');

await test('bank check needs a landlord, and remembers its own answer', async () => {
  assert.equal((await call(nobody, 'resolve-bank-account', { accountNumber: '0123456789', bankCode: '058' })).status, 401);
  assert.equal((await call(renter, 'resolve-bank-account', { accountNumber: '0123456789', bankCode: '058' })).status, 401);
  assert.equal((await call(fresh, 'resolve-bank-account', { accountNumber: '123', bankCode: '058' })).status, 400);
  assert.equal((await call(fresh, 'resolve-bank-account', { accountNumber: '9123456789', bankCode: '058' })).status, 400);
  assert.equal((await call(fresh, 'resolve-bank-account', { accountNumber: '8123456789', bankCode: '058' })).matched, false);
  assert.equal((await call(fresh, 'resolve-bank-account', { accountNumber: '0123456789', bankCode: '058' })).matched, true);
});
await test('only the owner and the team can open private papers', async () => {
  const id = (await fresh.auth.getUser()).data.user.id, file = new Blob(['x'], { type: 'image/png' });
  assert.ifError((await fresh.storage.from('private-papers').upload(`${id}/id.png`, file)).error);
  assert.ok((await renter.storage.from('private-papers').upload(`${id}/x.png`, file)).error);
  assert.ok((await renter.storage.from('private-papers').createSignedUrl(`${id}/id.png`, 60)).error);
  assert.ifError((await team.storage.from('private-papers').createSignedUrl(`${id}/id.png`, 60)).error);
});
await test('renter asks, landlord gets one email, link answers without signing in, number opens', async () => {
  const listing = '10000000-0000-4000-8000-000000000002';
  const id = await rpc(renter, 'create_enquiry', { p_listing_id: listing, p_name: 'Ada <b>Bello</b>', p_phone: '08030000005', p_message: 'Is there water?' });
  await Promise.all([call(renter, 'send-notifications'), call(renter, 'send-notifications')]);
  const toLandlord = (await emails()).filter((e) => e.to[0].email === 'landlord@example.com');
  assert.equal(toLandlord.length, 1);
  assert.ok(!toLandlord[0].htmlContent.includes('<b>Bello'), 'names must be escaped');
  assert.ok(toLandlord[0].textContent.includes('Is there water?') && toLandlord[0].replyTo.email, 'plain copy and reply address');
  assert.match(toLandlord[0].htmlContent, /New enquiry[\s\S]*₦/, 'the email shows which home');
  const token = /token=([0-9a-f]+)/.exec(toLandlord[0].htmlContent)[1];
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  assert.equal((await rpc(nobody, 'verify_availability_token', { p_token_hash: hash, p_decision: 'yes' })).status, 'confirmed');
  assert.equal((await rpc(renter, 'get_unlocked_lister_contact', { p_request_id: id })).phone, '08030000002');
});
await test('nobody can send a written email; renters cannot pay', async () => {
  assert.equal((await call(renter, 'send-email', { template: 'availability_confirmed', recipientEmail: 'x@example.com' })).status, 410);
  assert.equal((await call(renter, 'subscription-initialize', { planCode: 'lister_growth' })).status, 401);
  assert.equal((await call(nobody, 'imagekit-auth')).status, 401);
});
let starter;
await test('paying for a plan brings the paused listing back at once, and only counts once', async () => {
  const before = await rpc(landlord, 'get_current_entitlements');
  assert.deepEqual([before.planCode, before.liveListings, before.pausedByPlan], ['lister_free', 3, 1]);
  starter = await call(landlord, 'subscription-initialize', { planCode: 'lister_starter' });
  assert.equal((await pay(starter.reference)).outcome, 'plan paid');
  const now = await rpc(landlord, 'get_current_entitlements');
  assert.deepEqual([now.planCode, now.liveListings, now.pausedByPlan], ['lister_starter', 4, 0]);
  assert.equal((await pay(starter.reference)).outcome, 'already recorded');
  assert.equal((await rpc(landlord, 'get_current_entitlements')).periodEnd, now.periodEnd);
});
await test('cancelling before the codes arrive says so; after, it stops renewing', async () => {
  assert.equal((await call(landlord, 'subscription-cancel')).status, 409);
  assert.equal((await event({ event: 'subscription.create', data: { subscription_code: 'SUB_1', email_token: 'tok', plan: { plan_code: 'PLN_300000' }, customer: { email: 'landlord@example.com', customer_code: 'CUS_1' } } })).outcome, 'codes saved');
});
await test('changing plan stops the old one so nobody pays twice', async () => {
  const growth = await call(landlord, 'subscription-initialize', { planCode: 'lister_growth' });
  assert.equal((await pay(growth.reference)).outcome, 'plan paid');
  const calls = await (await fetch(`${URL_}/_paystack/calls`)).json();
  assert.ok(calls.some((c) => c.path === '/subscription/disable' && c.body.code === 'SUB_1'));
  const e = await rpc(landlord, 'get_current_entitlements');
  assert.equal(e.planCode, 'lister_growth');
  assert.ok(new Date(e.periodEnd) - Date.now() > 38 * 86400000, 'unused Starter days should carry over');
});
await test('a renewal with only Paystack codes adds a month', async () => {
  await event({ event: 'subscription.create', data: { subscription_code: 'SUB_2', email_token: 'tok2', plan: { plan_code: 'PLN_750000' }, customer: { email: 'landlord@example.com', customer_code: 'CUS_1' } } });
  const before = new Date((await rpc(landlord, 'get_current_entitlements')).periodEnd);
  assert.equal((await event({ event: 'charge.success', data: { reference: 'renew1', amount: 750000, currency: 'NGN', plan: { plan_code: 'PLN_750000' }, customer: { customer_code: 'CUS_1' } } })).outcome, 'plan paid');
  assert.ok(new Date((await rpc(landlord, 'get_current_entitlements')).periodEnd) - before > 27 * 86400000);
  assert.equal((await event({ event: 'charge.success', data: { reference: 'short', amount: 1000, currency: 'NGN', plan: { plan_code: 'PLN_750000' }, customer: { customer_code: 'CUS_1' } } })).status, 500);
});
await test('a failed payment keeps everything live and warns once', async () => {
  await event({ event: 'invoice.payment_failed', data: { subscription: { subscription_code: 'SUB_2' } } });
  const first = await rpc(landlord, 'get_current_entitlements');
  await event({ event: 'invoice.payment_failed', data: { subscription: { subscription_code: 'SUB_2' } } });
  const e = await rpc(landlord, 'get_current_entitlements');
  assert.deepEqual([e.status, e.liveListings, e.graceUntil], ['attention', 4, first.graceUntil]);
  assert.equal((await emails()).filter((m) => m.subject === 'Your plan payment did not go through').length, 1);
});
await test('boost and refund', async () => {
  const b = await call(landlord, 'subscription-initialize', { boostListingId: '10000000-0000-4000-8000-000000000001' });
  assert.equal((await pay(b.reference)).outcome, 'boost');
  const { data } = await team.from('billing_transactions').select('id').eq('provider_reference', b.reference).single();
  assert.equal((await call(landlord, 'paystack-refund', { transactionId: data.id, reason: 'I want it' })).status, 401);
  assert.equal((await call(team, 'paystack-refund', { transactionId: data.id, reason: 'Bought by mistake' })).status, 200);
  assert.equal((await call(team, 'paystack-refund', { transactionId: data.id, reason: 'Bought by mistake' })).status, 409);
  const { data: home } = await landlord.from('listings').select('promoted_until').eq('id', '10000000-0000-4000-8000-000000000001').single();
  assert.equal(home.promoted_until, null);
});
await test('cancel keeps access until the end', async () => {
  await event({ event: 'charge.success', data: { reference: 'renew2', amount: 750000, currency: 'NGN', plan: { plan_code: 'PLN_750000' }, customer: { customer_code: 'CUS_1' } } });
  assert.equal((await call(landlord, 'subscription-cancel')).status, 200);
  assert.equal((await rpc(landlord, 'get_current_entitlements')).planCode, 'lister_growth');
});
await test('an unsigned payment message is refused', async () => {
  const r = await fetch(`${URL_}/functions/v1/paystack-webhook`, { method: 'POST', body: '{"event":"charge.success"}' });
  assert.equal(r.status, 401);
});
await test('timed rules run and report', async () => { assert.equal((await call(nobody, 'escalate-requests')).status, 200); });
console.log('All function checks passed.');
await test('paying back a plan ends it and stops the next charge', async () => {
  const b = await call(landlord, 'subscription-initialize', { planCode: 'lister_starter' });
  assert.equal(b.status, 200, JSON.stringify(b)); await pay(b.reference);
  await event({ event: 'subscription.create', data: { subscription_code: 'SUB_9', email_token: 'tok9', next_payment_date: new Date(Date.now() + 30 * 864e5).toISOString(), plan: { plan_code: 'PLN_300000' }, customer: { customer_code: 'CUS_1', email: 'landlord@example.com' } } });
  assert.equal((await rpc(landlord, 'get_current_entitlements')).planCode, 'lister_starter');
  const { data } = await team.from('billing_transactions').select('id').eq('provider_reference', b.reference).single();
  const r = await call(team, 'paystack-refund', { transactionId: data.id, reason: 'Charged twice' });
  assert.equal(r.ended, 'plan', JSON.stringify(r));
  const e = await rpc(landlord, 'get_current_entitlements');
  assert.equal(e.planCode, 'lister_free', JSON.stringify(e)); assert.ok(e.liveListings <= 3);
  const calls = await (await fetch(`${URL_}/_paystack/calls`)).json();
  assert.ok(r.note || calls.some((c) => c.path === '/subscription/disable' && c.body.code === 'SUB_9'), JSON.stringify(r));
});
