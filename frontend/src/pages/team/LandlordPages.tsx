import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, CircleAlert, FileText, Users } from 'lucide-react';
import { applicationsService, CONNECTIONS, MISMATCH_REASONS, PAPER_NAMES, type LandlordDetail, type LandlordRow, type PaperKey } from '../../services/applicationsService';
import { papersService } from '../../services/papersService';
import { Area, Badge, Box, Btn, Chips, Facts, Field, Grid, Head, Item, Loaded, Mut, Note, Page, Radios, Row, Stack, StateView, Table, Tick, Timeline, Two, ago, day, useAction, useLoad } from '../../ui/kit';

type Show = 'pending' | 'changes_requested' | 'approved' | 'rejected' | 'stopped';
const bucket = (r: LandlordRow): Show => (!r.person.is_active ? 'stopped' : (r.status as Show));
const NAMES: Record<PaperKey, string> = { ...PAPER_NAMES, id: 'ID', right_to_let: 'Proof they may let the home', utility_bill: 'Utility bill', bank_letter: 'Letter about the bank name' };

const BankBadge: React.FC<{ r: LandlordRow }> = ({ r }) => r.bank_matched ? <Badge tone="g" icon={Check}>Matches</Badge> : r.bank_matched === false ? <Badge tone="a" icon={CircleAlert}>Different</Badge> : <Badge tone="n">Letter instead</Badge>;

export const TeamLandlordsPage: React.FC = () => {
  const list = useLoad(() => applicationsService.list(), []);
  const [show, setShow] = useState<Show>('pending');
  const [q, setQ] = useState('');
  return (
    <Loaded of={list}>
      {(rows) => {
        const count = (s: Show) => rows.filter((r) => bucket(r) === s).length;
        const find = q.trim().toLowerCase();
        // Searching looks everywhere, so nobody is missed because of the filter.
        const shown = rows.filter((r) => find ? [r.person.full_name, r.person.email, r.phone, r.person.agency_name || ''].some((v) => v.toLowerCase().includes(find)) : bucket(r) === show);
        return (
          <Page wide><Stack g={20}>
            <Head title="Landlords" sub={count('pending') ? `${count('pending')} to check. Oldest first.` : 'Nobody is waiting.'} />
            <Row g={16}><Field label="Find a landlord" type="search" placeholder="Name, phone or email" value={q} onChange={setQ} /></Row>
            <Chips label="Show" value={show} onChange={(v) => { setShow(v); setQ(''); }} options={[{ value: 'pending', label: 'To check', count: count('pending') }, { value: 'changes_requested', label: 'Sent back', count: count('changes_requested') }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Turned down' }, { value: 'stopped', label: 'Stopped' }]} />
            {shown.length ? <Table name="Landlords" heads={['Name', 'They are', 'Sent', 'Bank name', 'Papers', '']} rows={shown.map((r) => ({ key: r.user_id, cells: [r.person.full_name, r.connection ? CONNECTIONS[r.connection] : '', ago(r.submitted_at), <BankBadge r={r} />, `${Object.keys(r.papers).length} added`, <Btn small kind={bucket(r) === 'pending' ? 'p' : undefined} to={`/admin/landlords/${r.user_id}`} label={`${bucket(r) === 'pending' ? 'Check' : 'Open'} ${r.person.full_name}`}>{bucket(r) === 'pending' ? 'Check' : 'Open'}</Btn>] }))} />
              : <Box><h2>{find ? 'Nobody matches that' : 'Nobody here'}</h2><Mut>{find ? 'Try part of the name, or the phone number.' : 'New ones show up as soon as they are sent.'}</Mut></Box>}
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

const HISTORY: Record<string, string> = { lister_application_sent: 'Sent papers', lister_application_approved: 'Approved', lister_application_changes_requested: 'Asked for something', lister_application_rejected: 'Turned down', lister_application_reopened: 'Asked us to look again', account_stopped: 'Account stopped', account_reopened: 'Account opened again' };
const Missing = () => <StateView tone="l" icon={Users} title="We cannot find that landlord" text="They may not have sent their papers yet." actions={<Btn kind="p" to="/admin/landlords">All landlords</Btn>} />;

export const TeamLandlordPage: React.FC = () => {
  const { id = '' } = useParams();
  const detail = useLoad(() => applicationsService.detail(id), [id]);
  return <Loaded of={detail}>{(d) => d ? <OneLandlord d={d} reload={() => detail.reload(true)} /> : <Missing />}</Loaded>;
};

const OneLandlord: React.FC<{ d: LandlordDetail; reload: () => Promise<void> }> = ({ d, reload }) => {
  const { row: r } = d;
  const { busy, error, run } = useAction();
  const [ticks, setTicks] = useState([false, false, false]);
  const tick = (i: number) => (v: boolean) => setTicks((t) => t.map((x, n) => (n === i ? v : x)));
  const checks = ['ID photo is readable and in date', 'Bank name matches, or the reason is clear', r.connection === 'owner' ? 'The papers show they own it' : 'The owner confirmed by phone'];
  return (
    <Page wide><Stack g={16}>
      <Head title={r.person.full_name} sub={`${r.connection ? CONNECTIONS[r.connection] : ''}. Sent ${ago(r.submitted_at).toLowerCase()}.`} back={{ to: '/admin/landlords', label: 'Landlords' }} />
      {!r.person.is_active && <Note tone="r" title="This account is stopped" action={<Btn small busy={busy === 'open'} onClick={() => void run('open', async () => { await applicationsService.setActive(r.user_id, true); await reload(); })}>Open it again</Btn>}>Their listings stay hidden until you put each one back.</Note>}
      {error && <Note tone="r" title="That did not work">{error}</Note>}
      <Two>
        <Stack g={16}>
          {r.bank_matched === false && <Note tone="a" title="Bank name is different">The bank says “{r.account_name}”. They signed up as “{r.person.full_name}”. {MISMATCH_REASONS[r.bank_mismatch_reason] ? `Their reason: ${MISMATCH_REASONS[r.bank_mismatch_reason].toLowerCase()}.` : ''}</Note>}
          {r.bank_matched === null && <Note tone="a" title="The bank check did not run">They sent a letter instead. Read it before you approve.</Note>}
          <Box><h2>Papers</h2><div>{(Object.keys(NAMES) as PaperKey[]).map((k) => { const p = r.papers[k]; return (p || k === 'utility_bill') && <Item key={k} left={<FileText size={22} aria-hidden="true" />} title={NAMES[k]} sub={p ? p.name : 'Not added. It is optional.'} right={p && <Btn small onClick={() => void run('paper', () => papersService.open(p.path))} label={`Open ${NAMES[k]}`}>Open</Btn>} />; })}</div></Box>
          <Box><h2>Details</h2><Facts rows={[['Email', r.person.email], ['Phone', <a href={`tel:${r.phone}`}>{r.phone}</a>], ['WhatsApp', r.on_whatsapp ? 'Same number' : 'No'], ['Best time to call', r.best_time_to_call], r.person.agency_name ? ['Agency', r.person.agency_name] : null, ['Bank', r.account_number ? `${r.bank_name}, ${r.account_number}` : 'Letter instead'], ['Live listings', d.liveListings], ['Reports about them', d.reports]]} /></Box>
          <Box><h2>History</h2><Timeline steps={[...d.history.filter((h) => HISTORY[h.action]).map((h) => ({ state: 'd' as const, title: HISTORY[h.action], sub: [ago(h.created_at), String(h.metadata?.note || h.metadata?.reason || '')].filter(Boolean).join('. ') })), { state: 'd', title: 'Signed up', sub: day(r.person.created_at) }]} /></Box>
        </Stack>
        {r.status === 'pending' ? <Box>
          <h2>Decide</h2>
          <div>{checks.map((c, i) => <Tick key={c} checked={ticks[i]} onChange={tick(i)}>{c}</Tick>)}</div>
          <Btn kind="p" full disabled={!ticks.every(Boolean)} busy={busy === 'approve'} onClick={() => void run('approve', async () => { await applicationsService.decide(r.user_id, 'approved'); await reload(); })}>Approve</Btn>
          {!ticks.every(Boolean) && <Mut size={14}>Tick all three to approve.</Mut>}
          <Btn to={`/admin/landlords/${r.user_id}/ask`}>Ask for something</Btn>
          <Btn kind="d" to={`/admin/landlords/${r.user_id}/ask?no=1`}>Turn down</Btn>
          <Mut size={14}>Your name and the time are recorded.</Mut>
        </Box> : <Box>
          <h2>{r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Turned down' : 'Waiting for them'}</h2>
          <Mut>{day(r.reviewed_at)}</Mut>{r.review_note && <p>{r.review_note}</p>}
          {r.person.is_active && r.status === 'approved' && <Btn kind="d" to={`/admin/landlords/${r.user_id}/stop`}>Stop this landlord</Btn>}
        </Box>}
      </Two>
    </Stack></Page>
  );
};

const WRONG: Array<{ value: string; label: string; say: string }> = [
  { value: 'page', label: 'Page missing', say: 'A page is missing. Please add every page.' },
  { value: 'blurry', label: 'Too blurry', say: 'We cannot read it. Please take the photo again in good light.' },
  { value: 'name', label: 'Name does not match', say: 'The names do not match. Please send a letter from the bank, or an affidavit that shows both names.' },
  { value: 'owner', label: 'Owner not reached', say: 'We could not reach the owner. Please send a signed letter from them with a phone number that works.' },
  { value: 'old', label: 'Out of date', say: 'It is out of date. Please send a newer one.' }
];
export const TeamAskPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const no = new URLSearchParams(window.location.search).has('no');
  const detail = useLoad(() => applicationsService.detail(id), [id]);
  const [papers, setPapers] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [show, setShow] = useState(false);
  const { busy, error, run } = useAction();
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <Loaded of={detail}>
      {(d) => !d ? <Missing /> : (
        <Page narrow><Stack g={20}>
          <Head title={no ? `Turn down ${d.row.person.full_name}?` : `Tell ${d.row.person.full_name} what is missing`} sub={no ? 'They get this by email. They can ask us to look again.' : 'They get this by email and in their account.'} back={{ to: `/admin/landlords/${id}`, label: 'Back' }} />
          {!no && <fieldset className="k-set"><legend>Which papers must they send again?</legend><div className="k-chips">{(Object.keys(NAMES) as PaperKey[]).map((k) => <button key={k} type="button" className="k-chip" aria-pressed={papers.includes(k)} onClick={() => setPapers(flip(papers, k))}>{NAMES[k]}</button>)}</div><span className="k-hint">Pick none if it is something other than a paper.</span></fieldset>}
          <fieldset className="k-set"><legend>What is wrong?</legend><div className="k-chips">{WRONG.map((w) => <button key={w.value} type="button" className="k-chip" aria-pressed={text.includes(w.say)} onClick={() => setText(text.includes(w.say) ? text.replace(w.say, '').trim() : `${text} ${w.say}`.trim())}>{w.label}</button>)}</div></fieldset>
          <Area label={no ? 'What we tell them' : 'What should they do?'} value={text} onChange={setText} hint="They read these exact words." error={show && text.trim().length < 5 ? 'Tell them what to do, in a sentence.' : ''} />
          {error && <Note tone="r" title="It was not sent">{error}</Note>}
          <Row><Btn kind={no ? 'dp' : 'p'} busy={busy === 'send'} onClick={() => { setShow(true); if (text.trim().length >= 5) void run('send', async () => { await applicationsService.decide(id, no ? 'rejected' : 'changes_requested', text, papers); navigate('/admin/landlords'); }); }}>{no ? 'Turn down' : 'Send and wait'}</Btn><Btn to={`/admin/landlords/${id}`}>Go back</Btn></Row>
        </Stack></Page>
      )}
    </Loaded>
  );
};

const STOP_REASONS = [{ value: 'asked_to_pay', label: 'Asked for money before viewing', say: 'You asked a renter for money before a viewing. That is never allowed on Rentivo.' }, { value: 'not_theirs', label: 'Listing was not theirs', say: 'You listed a home you do not have the right to let.' }, { value: 'other', label: 'Something else', say: '' }];
export const TeamStopPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const detail = useLoad(() => applicationsService.detail(id), [id]);
  const [reason, setReason] = useState('');
  const [text, setText] = useState('');
  const [show, setShow] = useState(false);
  const [done, setDone] = useState<{ listings: number; renters: number }>();
  const { busy, error, run } = useAction();
  return (
    <Loaded of={detail}>
      {(d) => !d ? <Missing /> : done ? <StateView tone="g" icon={Check} title={`${d.row.person.full_name} is stopped`} text={`${done.listings} ${done.listings === 1 ? 'listing' : 'listings'} taken down. ${done.renters} ${done.renters === 1 ? 'renter' : 'renters'} told.`} actions={<><Btn kind="p" to="/admin/reports">Reports</Btn><Btn to="/admin/payments">Payments, to refund a plan</Btn></>} /> : (
        <Page narrow><Stack g={20}>
          <Head title={`Stop ${d.row.person.full_name}?`} back={{ onClick: () => navigate(-1), label: 'Back' }} />
          <Note tone="r" title="This takes effect straight away">Their {d.liveListings} live {d.liveListings === 1 ? 'listing leaves' : 'listings leave'} search. Renters who are waiting are told and shown other homes. The landlord cannot use their account.</Note>
          <Radios label="Reason" options={STOP_REASONS} value={reason} onChange={(v) => { setReason(v); const s = STOP_REASONS.find((r) => r.value === v)?.say; if (s && !text.trim()) setText(s); }} error={show && !reason ? 'Pick a reason.' : ''} />
          <Area label="What we tell the landlord" value={text} onChange={setText} error={show && text.trim().length < 5 ? 'Say what to tell them, in a sentence.' : ''} />
          {error && <Note tone="r" title="The account was not stopped">{error}</Note>}
          <Row><Btn kind="dp" busy={busy === 'stop'} onClick={() => { setShow(true); if (reason && text.trim().length >= 5) void run('stop', async () => setDone(await applicationsService.setActive(id, false, text))); }}>Stop this account</Btn><Btn onClick={() => navigate(-1)}>Go back</Btn></Row>
        </Stack></Page>
      )}
    </Loaded>
  );
};
