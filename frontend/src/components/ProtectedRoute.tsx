import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LockKeyhole, WifiOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { destinationFor, withNext } from '../lib/authFlow';
import { AuthState } from './auth/AuthShell';
import { RenterLandlordGate } from './RenterLandlordGate';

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

  if (listerOnly && user.role !== 'landlord' && user.role !== 'agent') {
    return <RenterLandlordGate userEmail={user.email} />;
  }

  if ((adminOnly && user.role !== 'admin') || (roles && !roles.includes(user.role))) {
    return (
      <div className="auth-gate">
        <AuthState
          tone="danger"
          icon={<LockKeyhole size={28} />}
          title="You do not have access to this page"
          message={<>You are signed in as <strong>{user.email}</strong>, which cannot open this page.</>}
        >
          <button type="button" className="auth-btn-primary" onClick={() => navigate(destinationFor(user), { replace: true })}>Go to my account</button>
          <button type="button" className="auth-btn-outline" onClick={() => { void signOut().then(() => navigate(withNext('/login', here), { replace: true })); }}>
            Use a different account
          </button>
        </AuthState>
      </div>
    );
  }

  return <>{children}</>;
};
