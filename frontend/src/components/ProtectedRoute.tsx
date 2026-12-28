import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Building2, WifiOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { withNext } from '../lib/authFlow';
import { AuthState } from './auth/AuthShell';
import { NoAccessPage } from '../pages/InfoPages';
import { Btn, StateView } from '../ui/kit';

interface ProtectedRouteProps {
  children: React.ReactNode;
  roles?: Array<'tenant' | 'business_renter' | 'landlord' | 'agent' | 'admin'>;
  listerOnly?: boolean;
  adminOnly?: boolean;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  roles,
  listerOnly,
  adminOnly
}) => {
  const { user, loading, error, refresh, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const here = location.pathname + location.search;
  const [retrying, setRetrying] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [loading]);

  if (loading) {
    return (
      <div className="auth-gate">
        <AuthState tone="busy" title="Loading your account" message={slow ? 'Still working. Your connection may be slow.' : 'One moment.'} />
      </div>
    );
  }

  // Not knowing who someone is must not be treated as nobody being signed in.
  if (!user && error) {
    return (
      <div className="auth-gate">
        <AuthState tone="warning" icon={<WifiOff size={28} />} title="We could not load your account" message={error.message}>
          <button
            type="button"
            className="auth-btn-primary"
            disabled={retrying}
            onClick={() => { setRetrying(true); void refresh().finally(() => setRetrying(false)); }}
          >
            {retrying ? 'Trying again…' : 'Try again'}
          </button>
          <button type="button" className="auth-btn-outline" onClick={() => navigate('/')}>Go to home page</button>
        </AuthState>
      </div>
    );
  }

  if (!user) return <Navigate to={withNext('/login', here)} replace />;

  const wrong = listerOnly && user.role !== 'landlord' && user.role !== 'agent' ? 'landlord' : (adminOnly && user.role !== 'admin') || (roles && !roles.includes(user.role)) ? 'other' : '';
  const leaveTo = (to: string) => void signOut().then(() => navigate(to, { replace: true }));
  if (wrong === 'landlord' && user.role !== 'admin') {
    return <StateView tone="n" icon={Building2} title="This page is for landlords and agents" text={`${user.email} is a renter account. To let a home, create a landlord account with another email address.`}
      actions={<><Btn kind="p" onClick={() => leaveTo('/signup?role=lister&next=%2Flister')}>Create a landlord account</Btn><Btn onClick={() => leaveTo(withNext('/login', here))}>Sign in to another account</Btn><Btn to="/search">Find a home</Btn></>} />;
  }
  if (wrong) return <NoAccessPage landlord={wrong === 'landlord'} onSwitch={() => leaveTo(withNext('/login', here))} />;

  return <>{children}</>;
};
