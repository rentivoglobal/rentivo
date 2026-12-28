import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { authService } from '../../services/authService';
import { applicationsService } from '../../services/applicationsService';
import { notificationsService } from '../../services/notificationsService';
import { Avatar, Badge, Box, Btn, Field, Grid, Head, Item, Loaded, Note, Page, Row, Stack, StateView, Tick, ago, useAction, useLoad } from '../../ui/kit';

export const AccountPage: React.FC = () => {
  const { user, isLister, isAdmin, refresh, signOut } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [done, setDone] = useState('');
  const { busy, error, run } = useAction();
  const app = useLoad(async () => (isLister && user ? applicationsService.mine(user.id) : null), [user?.id, isLister]);
  if (!user) return null;
  const nameBad = name.trim().length < 2 ? 'Add your name.' : '';
  const phoneBad = phone !== (user.phone || '') && phone.replace(/\D/g, '').length < 10 ? 'Enter a full phone number.' : '';
  const save = () => { if (!nameBad && !phoneBad) void run('save', async () => { setDone(''); await authService.updateProfile(name.trim(), phone.trim()); await refresh(); setDone('Saved'); }, 'Your changes were not saved.'); };
  return (
    <Page><Stack g={24}>
      <Head title="Your account" />
      {error && <Note tone="r" title="That did not work">{error}</Note>}{done && !error && <Note tone="g" title={done} />}
      <Grid min={320}>
        <Box><Row g={14}><Avatar name={user.name} /><h2>{user.name}</h2>{app.data?.status === 'approved' && <Badge tone="g">Approved</Badge>}</Row>
          <Field label={isLister ? 'Name renters see' : 'Your name'} value={name} onChange={setName} error={nameBad} autoComplete="name" />
          <Field label={isLister ? 'Phone renters see after you say yes' : isAdmin ? 'Phone' : 'Phone landlords see when you ask'} type="tel" value={phone} onChange={setPhone} error={phoneBad} autoComplete="tel" />
          <Btn kind="p" busy={busy === 'save'} disabled={name === user.name && phone === user.phone} onClick={save}>Save changes</Btn></Box>
        <Box><div>
          <Item title="Email" sub={user.email} />
          {isLister && <Item title="Your papers" sub={app.data?.status === 'approved' ? 'Approved' : app.data?.status === 'pending' ? 'Being checked' : 'Not finished'} right={<Btn small to="/onboarding/lister">Open</Btn>} />}
          {isLister && <Item title="Plan and billing" right={<Btn small to="/lister/subscription">Open</Btn>} />}
          <Item title="Notifications" right={<Btn small to="/notifications">Open</Btn>} />
          <Item title="Password" sub="We email you a link to change it." right={<Btn small to="/forgot-password">Change</Btn>} />
          {isLister && <Item title="Looking for a home yourself?" right={<Btn small to="/search">Find a home</Btn>} />}
          <Item title="Close your account" sub="Email us and we will do it for you." right={<Btn small to="/help">Contact us</Btn>} />
          <Item title="Sign out" sub="On this device" right={<Btn small busy={busy === 'out'} onClick={() => void run('out', async () => { await signOut(); navigate('/'); })}>Sign out</Btn>} />
        </div></Box>
      </Grid>
    </Stack></Page>
  );
};

export const NotificationsPage: React.FC = () => {
  const list = useLoad(() => notificationsService.list(), []);
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  return (
    <Loaded of={list}>
      {(all) => {
        const unread = all.filter((n) => !n.read_at).map((n) => n.id);
        if (!all.length) return <StateView tone="l" icon={Bell} title="Nothing yet" text="Answers, reminders and changes to your account show up here and in your email." actions={<Btn kind="p" to="/search">Find a home</Btn>} />;
        return (
          <Page narrow><Stack g={18}>
            <Head title="Notifications" action={unread.length > 0 && <Btn small busy={busy === 'all'} onClick={() => void run('all', async () => { await notificationsService.markRead(unread); await list.reload(true); })}>Mark all as read</Btn>} />
            {error && <Note tone="r" title="That did not work">{error}</Note>}
            <Box><div>{all.map((n) => <Item key={n.id} title={<>{n.title} {!n.read_at && <Badge tone="l">New</Badge>}</>} sub={<>{n.body}<br />{ago(n.created_at)}</>} right={n.link && <Btn small label={`${n.link_label || 'Open'}: ${n.title}`} onClick={() => { if (!n.read_at) void notificationsService.markRead([n.id]).catch(() => undefined); navigate(n.link); }}>{n.link_label || 'Open'}</Btn>} />)}</div></Box>
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};
