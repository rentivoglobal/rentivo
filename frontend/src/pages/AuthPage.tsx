import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { destinationFor, safeNextPath, withNext } from '../lib/authFlow';
import { AuthShell, AuthState } from '../components/auth/AuthShell';
import { ForgotPasswordForm } from '../components/auth/ForgotPasswordForm';
import { SignInForm } from '../components/auth/SignInForm';
import { SignUpForm } from '../components/auth/SignUpForm';

type Mode = 'signin' | 'signup' | 'forgot';

const ART: Record<Mode, { src: string; alt: string }> = {
  signin: { src: 'https://ik.imagekit.io/3unwhixxd/sign%20in.png', alt: '' },
  signup: { src: 'https://ik.imagekit.io/3unwhixxd/sign%20uup.png', alt: '' },
  forgot: { src: 'https://ik.imagekit.io/3unwhixxd/forget%20password.png', alt: '' }
};

export const AuthPage: React.FC<{ mode: Mode }> = ({ mode }) => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, signOut } = useAuth();
  const next = safeNextPath(params.get('next'));
  const roleParam = params.get('role') === 'lister' ? 'lister' : 'renter';
  const [role, setRole] = useState<'renter' | 'lister'>(roleParam);
  const [working, setWorking] = useState(false);

  useEffect(() => setRole(roleParam), [roleParam]);

  const copy: Record<Mode, [string, string]> = {
    signin: ['Welcome back to Rentivo.', 'Your saved places, access requests and listings are where you left them.'],
    signup: role === 'lister'
      ? ['Let your property to people who are ready.', 'List in Ibadan and hear directly from renters.']
      : ['Find a verified place in Ibadan.', 'Browsing is free. You only pay once a property is confirmed available.'],
    forgot: ['Let us get you back in.', 'Your saved places and requests stay exactly as they are.']
  };

  // Someone already signed in has no use for the sign-in form.
  if (user && mode === 'signin') return <Navigate to={destinationFor(user, { next })} replace />;

  return (
    <AuthShell
      headline={copy[mode][0]}
      subtext={copy[mode][1]}
      image={ART[mode]}
      back={mode === 'forgot' ? { label: 'Back to sign in', to: withNext('/login', next) } : undefined}
    >
      {user && mode === 'signup' && !working ? (
        <AuthState
          tone="info"
          icon={<UserCheck size={28} />}
          title="You are already signed in"
          message={<>You are using <strong>{user.email}</strong>. To create another account, sign out first.</>}
        >
          <button type="button" className="auth-btn-primary" onClick={() => navigate(destinationFor(user, { next }))}>Continue to my account</button>
          <button type="button" className="auth-btn-outline" onClick={() => void signOut()}>Sign out and create a new account</button>
        </AuthState>
      ) : mode === 'signin' ? (
        <SignInForm next={next} />
      ) : mode === 'signup' ? (
        <SignUpForm role={role} onRole={setRole} next={next} onWorking={setWorking} />
      ) : (
        <ForgotPasswordForm next={next} />
      )}
    </AuthShell>
  );
};

export default AuthPage;
