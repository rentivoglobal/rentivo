// Writes the sign-up and password emails from the shared design. Run: node build.mjs, then paste them into Supabase.
import { writeFileSync } from 'node:fs';
import { renderEmail, SITE } from '../functions/_shared/email.ts';
const code = '{{ .Token }}', to = '{{ .Email }}', key = '{{ .TokenHash }}';
const ignore = 'If this was not you, you can ignore this email. Nothing changes.';
const never = 'We never ask for this code by phone, WhatsApp or text.';
const mails = {
  'confirm-signup': { title: 'Confirm your email', preview: 'Your code is inside. It works for one hour.', scene: 'mail', chip: 'Welcome to Rentivo', text: ['Welcome. Type this code on the Rentivo page to open your account.'], code,
    button: { label: 'Enter the code', href: `${SITE}/verify?type=signup&email=${to}` }, after: `The code works for one hour, and only the newest one works. ${ignore}`, tip: never, why: 'You get this because someone signed up to Rentivo with this address.' },
  'magic-link': { title: 'Your sign-in code', preview: 'Use this code to sign in. No password needed.', scene: 'key', chip: 'Sign in', text: ['Type this code on the Rentivo page to sign in. No password needed.'], code,
    button: { label: 'Enter the code', href: `${SITE}/verify?type=login&email=${to}` }, after: `The code works for one hour, and only the newest one works. ${ignore}`, tip: never, why: 'You get this because someone asked to sign in to Rentivo with this address.' },
  'reset-password': { title: 'Choose a new password', preview: 'Tap the button to choose a new password.', scene: 'key', chip: 'Password reset', text: ['You asked to change your Rentivo password. Tap the button to choose a new one.'],
    button: { label: 'Choose a new password', href: `${SITE}/reset-password?type=recovery&token_hash=${key}` }, after: 'The button works once, for one hour, on any phone or computer. If this was not you, ignore this email and your password stays the same.', why: 'You get this because someone asked for a new password for this address.' },
  'change-email': { title: 'Confirm your new email', preview: 'Tap the button to start using this address.', scene: 'mail', chip: 'Email change', text: ['You asked to use {{ .NewEmail }} for your Rentivo account. Tap the button to confirm it.'],
    button: { label: 'Confirm this email', href: '{{ .ConfirmationURL }}' }, after: 'If this was not you, do not tap the button. Your account keeps its old address.', why: 'You get this because of a change asked for on a Rentivo account.' },
  'invite-user': { title: 'You are invited to Rentivo', preview: 'Choose a password to open your account.', scene: 'team', chip: 'Invitation', text: ['Someone on the Rentivo team made an account for you. Choose a password to open it.'],
    button: { label: 'Choose your password', href: `${SITE}/reset-password?type=invite&token_hash=${key}` }, after: 'The button works once. If you were not expecting this, you can ignore it.', why: 'You get this because the Rentivo team invited this address.' }
};
for (const [name, mail] of Object.entries(mails)) writeFileSync(new URL(`${name}.html`, import.meta.url), renderEmail(mail).html + '\n');
