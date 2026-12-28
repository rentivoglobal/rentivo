import React from 'react';
import { ExternalLink } from 'lucide-react';

const INBOXES: Array<[RegExp, string, string]> = [
  [/@(gmail|googlemail)\.com$/i, 'Gmail', 'https://mail.google.com/'],
  [/@(yahoo\.|ymail\.com)/i, 'Yahoo Mail', 'https://mail.yahoo.com/'],
  [/@(outlook|hotmail|live)\./i, 'Outlook', 'https://outlook.live.com/mail/'],
  [/@icloud\.com$/i, 'iCloud Mail', 'https://www.icloud.com/mail/']
];

/** A shortcut to the inbox, shown only when we know where it is. */
export const InboxLink: React.FC<{ email: string }> = ({ email }) => {
  const match = INBOXES.find(([pattern]) => pattern.test(email));
  if (!match) return null;
  return (
    <a className="auth-btn-outline" href={match[2]} target="_blank" rel="noopener noreferrer">
      Open {match[1]}
      <ExternalLink size={16} aria-hidden="true" />
    </a>
  );
};
