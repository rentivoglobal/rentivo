import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Building2, Clock, CreditCard, Flag, Heart, House, Info, List, LogIn, Menu, MessageSquare, Plus, Search, ShieldCheck, User as UserIcon, Users, WifiOff, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOnline, withNext } from '../lib/authFlow';
import { notificationsService } from '../services/notificationsService';
import { Btn, initials } from './kit';

type NavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean };
const GUEST: NavItem[] = [{ to: '/search', label: 'Find a home', icon: Search }, { to: '/how-it-works', label: 'How it works', icon: Info }, { to: '/pricing', label: 'For landlords', icon: Building2 }];
const RENTER: NavItem[] = [{ to: '/search', label: 'Find a home', icon: Search }, { to: '/account/favorites', label: 'Saved', icon: Heart }, { to: '/account/enquiries', label: 'Enquiries', icon: MessageSquare }];
const LANDLORD: NavItem[] = [{ to: '/lister', label: 'Today', icon: House, exact: true }, { to: '/lister/listings', label: 'Listings', icon: List }, { to: '/lister/requests', label: 'Enquiries', icon: MessageSquare }, { to: '/lister/subscription', label: 'Plan', icon: CreditCard }];
const TEAM: NavItem[] = [
  { to: '/admin', label: 'Today', icon: House, exact: true }, { to: '/admin/landlords', label: 'Landlords', icon: Users }, { to: '/admin/listings', label: 'Listings', icon: List }, { to: '/admin/late', label: 'Late replies', icon: Clock },
  { to: '/admin/reports', label: 'Reports', icon: Flag }, { to: '/admin/visits', label: 'Visits', icon: ShieldCheck }, { to: '/admin/payments', label: 'Payments', icon: CreditCard }, { to: '/admin/team', label: 'Team', icon: Users }
];

const Header: React.FC = () => {
  const { user, isLister, isAdmin, signOut } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const items = !user ? GUEST : isAdmin ? TEAM : isLister ? LANDLORD : RENTER;
  const current = (i: NavItem) => (i.exact ? pathname === i.to : pathname === i.to || pathname.startsWith(`${i.to}/`)) ? ('page' as const) : undefined;

  useEffect(() => setOpen(false), [pathname, search]);
  useEffect(() => {
    if (!user) { setUnread(0); return; }
    const check = () => void notificationsService.unreadCount().then(setUnread);
    check();
    window.addEventListener('rentivo:notifications', check);
    return () => window.removeEventListener('rentivo:notifications', check);
  }, [user, pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const leave = () => void signOut().then(() => navigate('/'));
  const accountPath = isLister ? '/lister/account' : isAdmin ? '/admin/team' : '/account';
  const addPath = '/lister/listings/new';

  return (
    <>
      <header className={`k-top${isAdmin ? ' team' : ''}`}>
        <div className="k-top-in">
          <Link to={isLister ? '/lister' : isAdmin ? '/admin' : '/'} className="k-logo" aria-label="Rentivo home"><img src="/RENTIVO-lockup.svg" alt="Rentivo" /></Link>
          <nav aria-label="Main" className={`k-nav${isAdmin ? ' many' : ''}`}>{items.map((i) => <Link key={i.to} to={i.to} aria-current={current(i)}><i.icon size={18} aria-hidden="true" />{i.label}</Link>)}</nav>
          <div className="k-nav-r">
            {!user && <><Link className="txt" to={withNext('/login', pathname + search)}>Sign in</Link><Btn small kind="p" to="/signup">Create an account</Btn></>}
            {user && !isLister && !isAdmin && <Btn small to="/list-property">List your property</Btn>}
            {isLister && <Btn small kind="p" icon={Plus} to={addPath}>Add a listing</Btn>}
            {user && <Link to="/notifications" className="k-round" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}><Bell size={22} aria-hidden="true" />{unread > 0 && <span className="k-dot" />}</Link>}
            {user && <Link to={accountPath} className="k-round ava" aria-label="Your account">{initials(user.name)}</Link>}
          </div>
          <button ref={button} type="button" className="k-menu-b" aria-expanded={open} aria-controls="k-menu" onClick={() => setOpen((o) => !o)}>
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}Menu{!open && unread > 0 && <span className="k-count" aria-label={`${unread} new`}>{unread}</span>}
          </button>
        </div>
        {open && (
          <div className="k-drop" id="k-menu">
            <nav aria-label="Main">
              {items.map((i) => <Link key={i.to} to={i.to} aria-current={current(i)}><i.icon size={22} aria-hidden="true" /><span>{i.label}</span></Link>)}
              {user && <Link to="/notifications" aria-current={pathname === '/notifications' ? 'page' : undefined}><Bell size={22} aria-hidden="true" /><span>Notifications</span>{unread > 0 && <span className="k-count">{unread}</span>}</Link>}
              {user && !isAdmin && <Link to={accountPath} aria-current={pathname === accountPath ? 'page' : undefined}><UserIcon size={22} aria-hidden="true" /><span>Your account</span></Link>}
              {!user && <Link to={withNext('/login', pathname + search)}><LogIn size={22} aria-hidden="true" /><span>Sign in</span></Link>}
              <div className="k-stack" style={{ '--g': '10px' } as React.CSSProperties}>
                {!user && <Btn full kind="p" to="/signup">Create an account</Btn>}
                {isLister && <Btn full kind="p" icon={Plus} to={addPath}>Add a listing</Btn>}
                {user && !isLister && !isAdmin && <Btn full to="/list-property">List your property</Btn>}
                {user && <Btn full onClick={leave}>Sign out</Btn>}
              </div>
            </nav>
          </div>
        )}
      </header>
      {open && <div className="k-shade" onClick={() => setOpen(false)} />}
    </>
  );
};

export const Shell: React.FC<{ children: React.ReactNode; tint?: boolean; bare?: boolean }> = ({ children, tint, bare }) => {
  const online = useOnline();
  return (
    <div className="k">
      <a className="k-skip" href="#k-main">Skip to the page</a>
      {bare ? <header className="k-top"><div className="k-top-in"><Link to="/" className="k-logo" aria-label="Rentivo home"><img src="/RENTIVO-lockup.svg" alt="Rentivo" /></Link></div></header> : <Header />}
      {!online && !bare && <div className="k-off k-a" role="status"><WifiOff size={20} aria-hidden="true" />You are offline. What you see may be out of date.</div>}
      <main id="k-main" tabIndex={-1} className={`k-main${tint ? ' tint' : ''}`}>{children}</main>
      <footer className="k-foot"><div><span>Rentivo, Ibadan</span><Link to="/how-it-works">How it works</Link><Link to="/pricing">What it costs</Link><Link to="/help">Help</Link><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link></div></footer>
    </div>
  );
};
