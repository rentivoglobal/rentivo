import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { passwordProblem } from '../lib/authFlow';
import { adminService } from '../services/adminService';
import { Btn, Field, Head, Loaded, Mut, Note, Page, Stack, StateView, day, useAction, useLoad } from '../ui/kit';

type Invite = NonNullable<Awaited<ReturnType<typeof adminService.verifyInvitationToken>>['invitation']>;

const Join: React.FC<{ token: string; invite: Invite }> = ({ token, invite }) => {
  const navigate = useNavigate();
  const { user, refresh, signOut } = useAuth();
  const [name, setName] = useState(invite.fullName), [password, setPassword] = useState(''), [show, setShow] = useState(false);
  const { busy, error, run } = useAction();
  const here = `/admin/invite?token=${encodeURIComponent(token)}`;
  const mine = user?.email.toLowerCase() === invite.email.toLowerCase();
  if (user && !mine) return <StateView tone="a" icon={Clock} title="This invite is for another email" text={`It was sent to ${invite.email}. You are signed in as ${user.email}.`} actions={<><Btn kind="p" onClick={() => void signOut()}>Sign out and carry on</Btn><Btn to="/">Stay signed in</Btn></>} />;
  const nameBad = name.trim().length < 2 ? 'Add your name.' : '', passBad = mine ? '' : passwordProblem(password) || '';
  const join = (e: React.FormEvent) => {
    e.preventDefault(); setShow(true);
    if (nameBad || passBad) return;
    void run('join', async () => {
      const r = await adminService.acceptInvitation(token, { password: mine ? undefined : password, fullName: name.trim() });
      if (r.needsCode) { navigate(`/verify?email=${encodeURIComponent(invite.email)}&next=${encodeURIComponent(here)}`); return; }
      if (!r.success) throw new Error(r.error || 'You were not added. Try again.');
      await refresh();
      navigate('/admin', { replace: true });
    });
  };
  return (
    <Page narrow><form onSubmit={join} noValidate><Stack g={20}>
      <Head title="Join the Rentivo team" sub={`${invite.invitedByName || 'Someone on the team'} invited you. You will be able to check landlords, listings, reports and payments.`} />
      {error && <Note tone="r" title="You were not added">{error}</Note>}
      {!mine && <Field label="Your name" autoComplete="name" value={name} onChange={setName} error={show ? nameBad : ''} />}
      <Field label="Email" type="email" autoComplete="username" value={invite.email} onChange={() => undefined} readOnly />
      {!mine && <Field label="Password" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint="At least 8 characters. If you already have a Rentivo account, use its password." error={show ? passBad : ''} />}
      <Btn kind="p" full submit busy={busy === 'join'}>Join the team</Btn>
      {!mine && <Mut size={14}>Forgot the password you had? <Link to={`/forgot-password?next=${encodeURIComponent(here)}`}>Choose a new one</Link>, then open this invite again.</Mut>}
      <Mut size={14}>This invite works until {day(invite.expiresAt)}.</Mut>
    </Stack></form></Page>
  );
};

export const AdminInviteAcceptPage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const check = useLoad(() => adminService.verifyInvitationToken(token), [token]);
  return <Loaded of={check} what="Opening your invite">{(r) => r.valid && r.invitation ? <Join token={token} invite={r.invitation} />
    : <StateView tone="a" icon={Clock} title="This invite does not work" text={`${r.error || 'It may have expired.'} Invites last 7 days. Ask the person who invited you to send a new one.`} actions={<Btn kind="p" to="/">Go to Rentivo</Btn>} />}</Loaded>;
};
