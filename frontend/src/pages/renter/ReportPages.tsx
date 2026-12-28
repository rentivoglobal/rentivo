import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CircleCheck, House, Search } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { listingsService } from '../../services/listingsService';
import { papersService, type Paper } from '../../services/papersService';
import { REPORT_REASONS, reasonLabel, reportsService, type ReportReason } from '../../services/reportsService';
import { getListingPath } from '../../utils/slug';
import { Area, Box, Btn, Head, HomeLine, Loaded, Mut, Note, Page, Radios, Stack, StateView, Timeline, Upload, day, naira, period, useAction, useLoad } from '../../ui/kit';

const PaidAlready = () => <Note tone="a" title="Have you already paid someone?">Call your bank now and ask them to stop the transfer. Then tell us, so we can pause the landlord.</Note>;

export const ReportPage: React.FC = () => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const home = useLoad(async () => (await listingsService.getListingById(id)) || null, [id]);
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [evidence, setEvidence] = useState<Paper>();
  const [show, setShow] = useState(false);
  const [sent, setSent] = useState('');
  const { busy, error, run } = useAction();
  const needsWords = reason === 'other' && details.trim().length < 5;

  if (sent) return (
    <StateView tone="g" icon={CircleCheck} title="We have your report" text={`A person on our team will look at it within one working day.${user ? ' We will email you what we did.' : ''}`} actions={<>{user && <Btn kind="p" to={`/account/reports/${sent}`}>Follow this report</Btn>}<Btn to="/search">Back to homes</Btn></>}>
      <PaidAlready />
    </StateView>
  );
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    setShow(true);
    if (reason && !needsWords) void run('send', async () => { setSent(await reportsService.submit(id, reason, details, evidence)); window.scrollTo(0, 0); }, 'Your report did not send.');
  };
  return (
    <Loaded of={home}>
      {(listing) => !listing ? <StateView tone="n" icon={House} title="That home is no longer on Rentivo" text="There is nothing left to report. If you lost money, email us and we will help." actions={<><Btn kind="p" to="/search">Back to homes</Btn><Btn to="/help">Get help</Btn></>} /> : (
        <Page narrow><form onSubmit={send} noValidate><Stack g={22}>
          <Head title="What is wrong with this home?" sub="The landlord will not know who told us." back={{ to: getListingPath(listing), label: 'Back to the home' }} />
          <HomeLine photo={listing.photos[0]} title={listing.title} sub={`${listing.area}, ${naira(listing.price)} ${period(listing.pricePeriod)}`} />
          <Radios label="Pick one" options={REPORT_REASONS} value={reason} onChange={setReason} error={show && !reason ? 'Pick what is wrong.' : ''} />
          {reason === 'asked_to_pay' && <PaidAlready />}
          <Area label="What happened?" value={details} onChange={setDetails} hint="Names, amounts and phone numbers help us act faster." maxLength={2000} error={show && needsWords ? 'Tell us what happened, in a sentence.' : ''} />
          {user ? <Upload title="Add a screenshot or receipt" hint="Optional. JPG, PNG or PDF, up to 10 MB." fileName={evidence?.name} onRemove={() => setEvidence(undefined)} upload={async (f) => setEvidence(await papersService.upload(user.id, f))} />
            : <Mut>You can send this without an account. Sign in first if you want to add a screenshot or hear what we did.</Mut>}
          {error && <Note tone="r" title="Your report did not send">{error}</Note>}
          <Btn kind="p" full submit busy={busy === 'send'}>Send report</Btn>
        </Stack></form></Page>
      )}
    </Loaded>
  );
};

export const MyReportPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const report = useLoad(() => reportsService.mine(id), [id]);
  return (
    <Loaded of={report}>
      {(r) => !r ? <StateView tone="l" icon={Search} title="We cannot find that report" text="It may have been sent from another account." actions={<Btn kind="p" to="/search">Back to homes</Btn>} /> : (
        <Page narrow><Stack g={20}>
          <Head title={reasonLabel(r.reason)} sub={`${r.listing_title}, ${r.listing_area}`} back={{ onClick: () => navigate(-1), label: 'Back' }} />
          <Box><Timeline steps={[
            { state: 'd', title: 'You told us', sub: day(r.created_at) },
            { state: r.status === 'pending' ? 'n' : 'd', title: 'Someone on our team looks at it', sub: r.status === 'pending' ? 'Within one working day' : undefined },
            { state: r.resolved_at ? 'd' : r.status === 'pending' ? 't' : 'n', title: r.outcome === 'confirmed' ? 'You were right, and we dealt with it' : r.outcome ? 'We could not confirm it' : 'We tell you what we did', sub: day(r.resolved_at) }
          ]} /></Box>
          {r.reply && <Box tone="l"><h2>We wrote</h2><p>{r.reply}</p></Box>}
          {r.details && <Box><h2>What you told us</h2><p>{r.details}</p></Box>}
          {!r.resolved_at && r.reason === 'asked_to_pay' && <PaidAlready />}
        </Stack></Page>
      )}
    </Loaded>
  );
};
