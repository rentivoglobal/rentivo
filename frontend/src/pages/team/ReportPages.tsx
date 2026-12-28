import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { FileText, Flag } from 'lucide-react';
import { papersService } from '../../services/papersService';
import { reasonLabel, reportsService, type ReportAction, type TeamReport } from '../../services/reportsService';
import { Area, Badge, Box, Btn, Chips, Facts, Head, Item, Loaded, Mut, Note, Page, Stack, StateView, Table, Two, ago, day, useAction, useLoad } from '../../ui/kit';

type Show = 'pending' | 'investigating' | 'closed';
const bucket = (r: TeamReport): Show => (r.status === 'pending' || r.status === 'investigating' ? r.status : 'closed');
const urgent = (r: TeamReport) => r.reason === 'asked_to_pay' && bucket(r) !== 'closed';

export const TeamReportsPage: React.FC = () => {
  const list = useLoad(() => reportsService.list(), []);
  const [show, setShow] = useState<Show>('pending');
  return (
    <Loaded of={list}>
      {(rows) => {
        const count = (s: Show) => rows.filter((r) => bucket(r) === s).length;
        const shown = rows.filter((r) => bucket(r) === show).sort((a, b) => Number(urgent(b)) - Number(urgent(a)) || (show === 'closed' ? -1 : 1) * a.created_at.localeCompare(b.created_at));
        return (
          <Page wide><Stack g={20}>
            <Head title="Reports" sub={count('pending') ? `${count('pending')} nobody has picked up. Money first, then oldest.` : 'Everything has been picked up.'} />
            <Chips label="Show" value={show} onChange={setShow} options={[{ value: 'pending', label: 'New', count: count('pending') }, { value: 'investigating', label: 'Being looked at', count: count('investigating') }, { value: 'closed', label: 'Closed' }]} />
            {shown.length ? <Table name="Reports" heads={['What', 'Home', 'From', 'When', 'Who has it', '']} rows={shown.map((r) => ({ key: r.id, cells: [reasonLabel(r.reason), `${r.listing_title}, ${r.listing_area}`, r.reporter?.full_name || 'Not signed in', ago(r.created_at), r.assignee?.full_name || <Badge tone={urgent(r) ? 'r' : 'a'}>Nobody</Badge>, <Btn small kind={show === 'pending' ? 'p' : undefined} to={`/admin/reports/${r.id}`} label={`Open report: ${reasonLabel(r.reason)}`}>Open</Btn>] }))} />
              : <Box><h2>Nothing here</h2><Mut>New reports show up the moment a renter sends one.</Mut></Box>}
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};

export const TeamReportPage: React.FC = () => {
  const { id = '' } = useParams();
  const detail = useLoad(() => reportsService.detail(id), [id]);
  const { busy, error, run } = useAction();
  const [reply, setReply] = useState('');
  const [said, setSaid] = useState('');
  const act = (action: ReportAction, message = '', done = '') => run(action, async () => { await reportsService.act(id, action, message); await detail.reload(true); setSaid(done); if (action === 'reply') setReply(''); });
  return (
    <Loaded of={detail}>
      {(d) => {
        if (!d) return <StateView tone="l" icon={Flag} title="We cannot find that report" actions={<Btn kind="p" to="/admin/reports">All reports</Btn>} />;
        const r = d.report;
        const closed = bucket(r) === 'closed';
        const who = r.reporter?.full_name.split(' ')[0];
        return (
          <Page wide><Stack g={16}>
            <Head title={reasonLabel(r.reason)} sub={`${r.listing_title}, ${r.listing_area}. ${r.reporter ? `From ${r.reporter.full_name}` : 'From someone not signed in'}, ${ago(r.created_at).toLowerCase()}.`} back={{ to: '/admin/reports', label: 'Reports' }} />
            {error && <Note tone="r" title="That did not work">{error}</Note>}
            {said && !error && <Note tone="g" title={said} />}
            <Two>
              <Stack g={16}>
                <Box><p>{r.details ? `“${r.details}”` : 'They did not write anything.'}</p>{r.evidence_path && <Item left={<FileText size={22} aria-hidden="true" />} title="Screenshot" sub={r.evidence_name} right={<Btn small onClick={() => void run('paper', () => papersService.open(r.evidence_path as string))}>Open</Btn>} />}</Box>
                <Box><h2>About this landlord</h2><Facts rows={[['Name', r.lister?.full_name], ['Phone', r.lister ? <a href={`tel:${r.lister.phone}`}>{r.lister.phone}</a> : ''], ['Joined', day(r.lister?.created_at)], ['Live listings', d.liveListings], ['Earlier reports', d.earlier || 'None'], ['Account', r.lister?.is_active === false ? 'Stopped' : 'Open']]} />{r.lister_user_id && <Btn small to={`/admin/landlords/${r.lister_user_id}`}>Open their page</Btn>}</Box>
                {r.reply_to_reporter && <Box tone="l"><h2>We told {who || 'them'}</h2><p>{r.reply_to_reporter}</p></Box>}
                {r.reporter && !closed && <Box><Area label={`Reply to ${who}`} rows={3} value={reply} onChange={setReply} /><Btn kind="p" busy={busy === 'reply'} disabled={reply.trim().length < 2} onClick={() => void act('reply', reply, 'Reply sent')}>Send reply</Btn></Box>}
              </Stack>
              <Box>
                {closed ? <><h2>{r.outcome === 'confirmed' ? 'Closed: it was true' : r.outcome ? 'Closed: could not confirm' : 'Closed'}</h2><Mut>{day(r.resolved_at)}{r.assignee ? `, ${r.assignee.full_name}` : ''}</Mut></> : <>
                  <h2>Do something</h2>
                  {r.assignee ? <Mut>{r.assignee.full_name} has this one.</Mut> : <Btn kind="p" busy={busy === 'take'} onClick={() => void act('take', '', 'You have this one')}>I will take this</Btn>}
                </>}
                {d.listingStatus === 'suspended' ? <Btn busy={busy === 'unpause'} onClick={() => void run('unpause', async () => { await reportsService.unpauseListing(r.listing_id as string); await detail.reload(true); setSaid('The listing is back in search'); })}>Put the listing back</Btn>
                  : !closed && r.listing_id && <Btn busy={busy === 'pause_listing'} onClick={() => void act('pause_listing', '', 'The listing is out of search')}>Pause this listing</Btn>}
                {!closed && <>
                  {r.lister_user_id && r.lister?.is_active && <Btn kind="d" to={`/admin/landlords/${r.lister_user_id}/stop`}>Stop this landlord</Btn>}
                  <h2>Close it</h2>
                  <Btn busy={busy === 'close_confirmed'} onClick={() => void act('close_confirmed', '', 'Closed')}>It was true</Btn>
                  <Btn busy={busy === 'close_not_confirmed'} onClick={() => void act('close_not_confirmed', '', 'Closed')}>Could not confirm</Btn>
                  {who && <Mut size={14}>{who} is told what happened.</Mut>}
                </>}
              </Box>
            </Two>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};
