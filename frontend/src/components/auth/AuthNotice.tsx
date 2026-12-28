import React from 'react';
import { AlertCircle, CheckCircle2, Clock, Info, WifiOff } from 'lucide-react';
import type { AuthFailure } from '../../lib/authErrors';
import { formatWait } from '../../lib/authFlow';

interface AuthNoticeProps {
  tone?: 'danger' | 'warning' | 'success' | 'info';
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}

export const AuthNotice: React.FC<AuthNoticeProps> = ({ tone = 'info', icon, title, children, actions }) => {
  const fallback = tone === 'success' ? <CheckCircle2 size={18} /> : tone === 'info' ? <Info size={18} /> : <AlertCircle size={18} />;
  return (
    <div className={`auth-notice ${tone}`} role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}>
      <span className="auth-notice-icon" aria-hidden="true">{icon ?? fallback}</span>
      <div>
        <strong>{title}</strong>
        {children && <p>{children}</p>}
        {actions && <div className="auth-notice-actions">{actions}</div>}
      </div>
    </div>
  );
};

/** A failure in context, with the way out next to the explanation. */
export const FailureNotice: React.FC<{ failure: AuthFailure; wait?: number; actions?: React.ReactNode }> = ({ failure, wait = 0, actions }) => {
  if (failure.code === 'rate_limited') {
    return (
      <AuthNotice tone="warning" icon={<Clock size={18} />} title={failure.title} actions={actions}>
        {/* The countdown is hidden from screen readers, which would otherwise read every second. */}
        {wait > 0 ? <>For your security, you can try again in <span aria-hidden="true">{formatWait(wait)}</span><span className="sr-only">a moment</span>.</> : 'You can try again now.'}
      </AuthNotice>
    );
  }
  const network = failure.code === 'offline' || failure.code === 'timeout';
  return (
    <AuthNotice tone={network ? 'warning' : 'danger'} icon={network ? <WifiOff size={18} /> : undefined} title={failure.title} actions={actions}>
      {failure.message}
    </AuthNotice>
  );
};
