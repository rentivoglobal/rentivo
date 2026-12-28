import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CircleAlert, CircleCheck, Clock, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { applicationsService, PAPER_NAMES, type Connection, type LandlordApplication, type PaperKey } from '../../services/applicationsService';
import { papersService } from '../../services/papersService';
import { NIGERIAN_BANKS } from '../../data/banks';
import { Back, Box, Btn, Facts, Field, Head, Loaded, Mut, Note, Page, Progress, Radios, Select, Stack, StateView, Tick, Timeline, Upload, day, useAction, useLoad } from '../../ui/kit';

const YOU_ARE: Record<Connection, string> = { owner: 'The owner', caretaker: 'Looking after it for the owner', agent: 'An agent' };
const STEP_NAMES = ['who you are', 'how renters reach you', 'matching your name', 'your papers', 'check and send'];

export const ApplicationPage: React.FC = () => {
  const { user } = useAuth();
  const userId = user?.id || '';
  const [params] = useSearchParams();
  const app = useLoad(() => applicationsService.mine(userId), [userId]);
  const [fresh, setFresh] = useState<LandlordApplication | null>(null);
  return (
    <Loaded of={app} what="Loading your details">
      {(loaded) => {
        const a = fresh || loaded;
        const editing = params.has('step');
        if (a?.status === 'pending') return <Waiting a={a} />;
        if (a?.status === 'approved') return <StateView tone="g" icon={CircleCheck} title="You are approved" text="Your papers are fine. Your listings can go live once we have checked them." actions={<><Btn kind="p" to="/lister/listings/new">Add a listing</Btn><Btn to="/lister">Go to Today</Btn></>} />;
        if (a?.status === 'changes_requested' && !editing) return <FixIt a={a} onChange={setFresh} userId={userId} />;
        if (a?.status === 'rejected') return <TurnedDown a={a} onChange={setFresh} />;
        return <Steps a={a} onChange={setFresh} userId={userId} phone={user?.phone || ''} />;
      }}
    </Loaded>
  );
};

const Waiting: React.FC<{ a: LandlordApplication }> = ({ a }) => (
  <StateView tone="l" icon={Clock} title="We are checking your papers" text="This usually takes two working days. We will email you." actions={<><Btn kind="p" to="/lister/listings/new">Prepare your first listing</Btn><Btn to="/lister">Go to Today</Btn></>}>
    <Box><Timeline steps={[{ state: 'd', title: 'You sent your papers', sub: day(a.submitted_at) }, { state: 'n', title: 'We check them' }, { state: 't', title: 'Your listings can go live' }]} /></Box>
  </StateView>
);

const TurnedDown: React.FC<{ a: LandlordApplication; onChange: (a: LandlordApplication) => void }> = ({ a, onChange }) => {
  const { busy, error, run } = useAction();
  const navigate = useNavigate();
  const again = () => run('again', async () => { onChange(await applicationsService.reopen()); navigate('/onboarding/lister?step=4', { replace: true }); });
  return (
    <StateView tone="r" icon={X} title="We could not approve you" text={a.review_note} actions={<><Btn kind="p" busy={busy === 'again'} onClick={() => void again()}>Ask us to look again</Btn><Btn to="/search">Look for a home instead</Btn></>}>
      {error && <Note tone="r" title="That did not work">{error}</Note>}
      <Box><h2>You can send it again</h2><p>Your details are saved. Change what we asked about, add any new paper, and send it.</p></Box>
    </StateView>
  );
};

const FixIt: React.FC<{ a: LandlordApplication; userId: string; onChange: (a: LandlordApplication) => void }> = ({ a, userId, onChange }) => {
  const { busy, error, run } = useAction();
  const keys = a.missing_items.filter((k): k is PaperKey => k in PAPER_NAMES);
  const [changed, setChanged] = useState<string[]>([]);
  const add = async (key: PaperKey, file: File) => {
    const paper = await papersService.upload(userId, file);
    onChange(await applicationsService.save({ papers: { ...a.papers, [key]: paper } }));
    setChanged((c) => [...c, key]);
  };
  const ready = keys.every((k) => changed.includes(k));
  return (
    <StateView tone="a" icon={CircleAlert} title="We need one more thing" text="Everything else is saved. Fix this and send it again.">
      <Box>
        <h2>We wrote</h2><p>{a.review_note}</p>
        {keys.map((k) => <Upload key={k} title={PAPER_NAMES[k]} hint="JPG, PNG or PDF, up to 10 MB" fileName={changed.includes(k) ? a.papers[k]?.name : undefined} upload={(f) => add(k, f)} />)}
      </Box>
      {error && <Note tone="r" title="It was not sent">{error}</Note>}
      <Btn kind="p" full busy={busy === 'send'} disabled={!ready} onClick={() => void run('send', async () => onChange(await applicationsService.submit()))}>Send again</Btn>
      {!ready && <Mut>Add the new {keys.length > 1 ? 'papers' : 'paper'} above, then send.</Mut>}
      <Btn kind="t" to="/onboarding/lister?step=1">Change something else</Btn>
    </StateView>
  );
};

const Steps: React.FC<{ a: LandlordApplication | null; userId: string; phone: string; onChange: (a: LandlordApplication) => void }> = ({ a, userId, phone: accountPhone, onChange }) => {
  const [params, setParams] = useSearchParams();
  const { busy, error, setError, run } = useAction();
  const [connection, setConnection] = useState<Connection | ''>(a?.connection || '');
  const [phone, setPhone] = useState(a?.phone || accountPhone);
  const [whatsapp, setWhatsapp] = useState(a?.on_whatsapp ?? true);
  const [callTime, setCallTime] = useState(a?.best_time_to_call || '');
  const [bankCode, setBankCode] = useState(a?.bank_code || '');
  const [account, setAccount] = useState(a?.account_number || '');
  const [reason, setReason] = useState(a?.bank_mismatch_reason || '');
  const [check, setCheck] = useState<{ accountName?: string; matched?: boolean; unavailable?: boolean; problem?: string } | null>(null);
  const [useLetter, setUseLetter] = useState(false);
  const [truth, setTruth] = useState(false);
  const [noFee, setNoFee] = useState(false);
  const [show, setShow] = useState(false);

  // Nobody can skip ahead by editing the address, or land on a step with nothing before it.
  const furthest = !a?.connection ? 1 : !a.phone ? 2 : !a.account_number && !a.papers.bank_letter ? 3 : !a.papers.id || !a.papers.right_to_let ? 4 : 5;
  const step = Math.min(Math.max(Number(params.get('step')) || furthest, 1), furthest);
  const go = (n: number) => { setShow(false); setError(''); setParams({ step: String(n) }); window.scrollTo(0, 0); };
  const save = (patch: Partial<LandlordApplication>, next: number) => run('next', async () => { onChange(await applicationsService.save(patch)); go(next); }, 'Your answer was not saved.');

  const digits = phone.replace(/\D/g, '');
  const phoneBad = digits.length < 10 || digits.length > 15 ? 'Enter a full phone number, like 0803 000 0000.' : '';
  const accountBad = !/^\d{10}$/.test(account) ? 'Account numbers have 10 digits.' : '';
  const letter = a?.papers.bank_letter;
  const addPaper = async (key: PaperKey, file: File) => {
    const paper = await papersService.upload(userId, file);
    onChange(await applicationsService.save({ papers: { ...a?.papers, [key]: paper } }));
  };

  const next = (e: React.FormEvent) => {
    e.preventDefault();
    setShow(true);
    if (step === 1 && connection) void save({ connection }, 2);
    if (step === 2 && !phoneBad) void save({ phone: phone.trim(), on_whatsapp: whatsapp, best_time_to_call: callTime.trim() }, 3);
    if (step === 3) {
      if (useLetter || check?.unavailable) { if (letter) go(4); return; }
      if (accountBad || !bankCode || (check?.matched === false && !reason)) return;
      void run('next', async () => {
        const bank = { bank_code: bankCode, bank_name: NIGERIAN_BANKS.find((b) => b.code === bankCode)?.name || '', account_number: account };
        let result = check;
        if (!result?.accountName) {
          result = await applicationsService.checkBank(account, bankCode);
          setCheck(result); setShow(false);
          if (result.problem) return;
        }
        if (!result.matched && !reason) return;
        onChange(await applicationsService.save({ ...bank, bank_mismatch_reason: result.matched ? '' : reason }));
        go(4);
      }, 'Your bank details were not saved.');
    }
    if (step === 4 && a?.papers.id && a.papers.right_to_let) go(5);
    if (step === 5 && truth && noFee) void run('next', async () => onChange(await applicationsService.submit()), 'It was not sent.');
  };
  const back = step === 1 ? { to: '/lister', label: 'Finish later' } : { onClick: () => go(step - 1), label: 'Back' };
  const paperRow = (key: PaperKey, title: string, hint: string) => <Upload key={key} title={title} hint={hint} fileName={a?.papers[key]?.name} upload={(f) => addPaper(key, f)} />;
  const proofHint = connection === 'agent' ? 'A letter from the owner, or your agency agreement' : connection === 'caretaker' ? 'A letter from the owner with their phone number' : 'C of O, deed, or a receipt for the land or house';
  const resetBank = () => { setCheck(null); setReason(''); };

  return (
    <Page narrow><form onSubmit={next} noValidate><Stack g={22}>
      <Progress step={step} of={5} name={STEP_NAMES[step - 1]} />
      {step === 1 && <>
        <Head title="How are you connected to the home?" sub="This changes which papers we ask for." back={back} />
        <Radios label="Pick one" value={connection} onChange={setConnection} error={show && !connection ? 'Pick one to carry on.' : undefined} options={[{ value: 'owner', label: 'I own it' }, { value: 'caretaker', label: 'I look after it for the owner', sub: 'Caretaker or family member' }, { value: 'agent', label: 'I am an agent' }]} />
      </>}
      {step === 2 && <>
        <Head title="How should renters reach you?" sub="They see this only after you say yes to them." back={back} />
        <Field label="Phone" type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={setPhone} error={show ? phoneBad : ''} />
        <Tick checked={whatsapp} onChange={setWhatsapp}>This number is on WhatsApp</Tick>
        <Field label="Best time to call" value={callTime} onChange={setCallTime} placeholder="Weekdays after 4pm" hint="You can leave this empty." maxLength={120} />
      </>}
      {step === 3 && <>
        <Head title="Check your bank name" sub="We compare it with your name on Rentivo. We cannot take money from this account." back={back} />
        {!useLetter && <>
          <Select label="Bank" value={bankCode} onChange={(v) => { setBankCode(v); resetBank(); }} empty="Choose your bank" options={NIGERIAN_BANKS.map((b) => ({ value: b.code, label: b.name }))} error={show && !bankCode ? 'Choose your bank.' : ''} />
          <Field label="Account number" inputMode="numeric" autoComplete="off" value={account} onChange={(v) => { setAccount(v.replace(/\D/g, '').slice(0, 10)); resetBank(); }} error={show && accountBad ? accountBad : check?.problem && !check.unavailable ? check.problem : ''} />
        </>}
        {check?.matched && <Note tone="g" title="The names match">{check.accountName}</Note>}
        {check?.matched === false && <>
          <Note tone="a" title="The names do not match yet">The bank says “{check.accountName}”. Rentivo has a different name.</Note>
          <Radios label="What is the reason?" value={reason} onChange={setReason} error={show && !reason ? 'Pick a reason to carry on.' : ''} options={[{ value: 'typed_differently', label: 'I typed my name differently' }, { value: 'name_changed', label: 'My name changed', sub: 'Add a marriage certificate or affidavit on the next page' }, { value: 'company_account', label: 'It is a company account', sub: 'Add the company certificate on the next page' }]} />
        </>}
        {check?.unavailable && !useLetter && <Note tone="a" title="We could not check your bank name">{check.problem} You can send a letter from your bank instead.</Note>}
        {(useLetter || check?.unavailable) && paperRow('bank_letter', 'A letter from your bank', 'It should show your name. JPG, PNG or PDF')}
        {show && (useLetter || check?.unavailable) && !letter && <Note tone="r" title="Add the letter to carry on" />}
      </>}
      {step === 4 && <>
        <Head title="Add your papers" sub="Photos from your phone are fine if every word can be read. Only you and our team can open them." back={back} />
        {paperRow('id', 'Your ID', 'NIN slip, passport, voter’s card or driver’s licence')}
        {paperRow('right_to_let', 'Proof you may let the home', proofHint)}
        {paperRow('utility_bill', 'A utility bill', 'Optional. From the last 3 months')}
        {['name_changed', 'company_account'].includes(a?.bank_mismatch_reason || '') && paperRow('bank_letter', a?.bank_mismatch_reason === 'company_account' ? 'Company certificate' : 'Marriage certificate or affidavit', 'It shows why the bank name is different')}
        {show && (!a?.papers.id || !a.papers.right_to_let) && <Note tone="r" title={!a?.papers.id ? 'Add your ID to carry on' : 'Add proof you may let the home to carry on'} />}
      </>}
      {step === 5 && a && <>
        <Head title="Check it before you send it" back={back} />
        <Box>
          <Facts rows={[['You are', a.connection ? YOU_ARE[a.connection] : ''], ['Phone', a.phone], ['Bank', a.account_number ? `${a.bank_name}, ending ${a.account_number.slice(-4)}` : 'Letter from your bank'], ['Papers', `${Object.keys(a.papers).length} added`]]} />
          <Btn small onClick={() => go(1)}>Change something</Btn>
        </Box>
        <div><Tick checked={truth} onChange={setTruth}>Everything here is true</Tick><Tick checked={noFee} onChange={setNoFee}>I will never charge anyone to view a home</Tick></div>
        {show && !(truth && noFee) && <Note tone="r" title="Tick both boxes to send it" />}
      </>}
      {error && <Note tone="r" title={step === 5 ? 'It was not sent' : 'That did not work'}>{error}</Note>}
      <Btn kind="p" full submit busy={busy === 'next'}>{step === 5 ? 'Send for checking' : step === 3 && !useLetter && !check ? 'Check my name' : 'Next'}</Btn>
      {step === 3 && !check?.unavailable && (useLetter ? <Back onClick={() => setUseLetter(false)}>Check my bank name instead</Back> : <Mut>Bank check not working? <button type="button" className="k-link" onClick={() => setUseLetter(true)}>Send us a bank letter instead</button></Mut>)}
    </Stack></form></Page>
  );
};
