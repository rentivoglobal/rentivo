import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, WifiOff } from 'lucide-react';
import { useOnline } from '../../lib/authFlow';

interface AuthShellProps {
  headline: string;
  subtext: string;
  image?: { src: string; alt: string };
  back?: { label: string; to: string };
  children: React.ReactNode;
}

/** The frame every sign-in, sign-up, code, reset and link screen shares. */
export const AuthShell: React.FC<AuthShellProps> = ({ headline, subtext, image, back, children }) => {
  const online = useOnline();
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [image?.src]);

  return (
    <div className="auth-page-root">
      <aside className="auth-art-side">
        <div className="auth-blob auth-blob-1" />
        <div className="auth-blob auth-blob-2" />
        <Link to="/" className="auth-art-logo" aria-label="Rentivo home">
          <img src="/RENTIVO-lockup.svg" alt="" />
        </Link>
        {image && !imageFailed && (
          <div className="auth-art-figure">
            <div className="auth-art-figure-inner">
              <div key={image.src} className="auth-art-stage">
                <img src={image.src} alt={image.alt} onError={() => setImageFailed(true)} />
              </div>
            </div>
          </div>
        )}
        <div className="auth-art-copy">
          <p className="auth-art-headline">{headline}</p>
          <p>{subtext}</p>
        </div>
      </aside>

      <main className="auth-form-side">
        <div className="auth-form-wrap">
          <Link to={back?.to ?? '/'} className="auth-back">
            <ArrowLeft size={16} aria-hidden="true" />
            {back?.label ?? 'Back to home'}
          </Link>
          {!online && (
            <div className="auth-offline" role="status">
              <WifiOff size={16} aria-hidden="true" />
              You are offline. You can keep typing; we will need a connection to continue.
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
};

interface AuthStateProps {
  tone: 'danger' | 'warning' | 'success' | 'info' | 'busy';
  icon?: React.ReactNode;
  title: string;
  message: React.ReactNode;
  children?: React.ReactNode;
}

/** A whole-screen outcome: finished, failed, or still working. */
export const AuthState: React.FC<AuthStateProps> = ({ tone, icon, title, message, children }) => {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (tone !== 'busy') heading.current?.focus();
  }, [tone, title]);
  return (
    <div className="auth-state" role={tone === 'busy' ? 'status' : undefined}>
      <div className={`auth-state-icon ${tone}`} aria-hidden="true">
        {tone === 'busy' ? <span className="auth-spinner dark" /> : icon}
      </div>
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      <p className="sub">{message}</p>
      {children && <div className="auth-actions">{children}</div>}
    </div>
  );
};
