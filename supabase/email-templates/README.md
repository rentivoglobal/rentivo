# Rentivo emails

Every email shares one design: `supabase/functions/_shared/email.ts`. The pictures are drawn by `art.mjs` into `frontend/public/email`.

- **Messages about homes, enquiries, plans and papers** are sent by the `send-notifications` and `escalate-requests` functions through Brevo.
- **Team invitations** are sent by `send-admin-invitation` through Brevo.
- **Sign-up, sign-in, password and invite emails** are sent by Supabase. Their design lives in the Supabase dashboard, so it has to be pasted in.

After changing the design run `node build.mjs`, deploy the three functions above, and paste the files below again.

## Pasting into Supabase

Authentication → Email Templates. The website must be live with the same version first.

| Tab | Subject | File |
| --- | --- | --- |
| Confirm signup | `{{ .Token }} is your Rentivo code` | `confirm-signup.html` |
| Magic Link | `{{ .Token }} is your Rentivo sign-in code` | `magic-link.html` |
| Reset Password | `Choose a new Rentivo password` | `reset-password.html` |
| Change Email Address | `Confirm your new email for Rentivo` | `change-email.html` |
| Invite user | `You are invited to Rentivo` | `invite-user.html` |

The code must be 6 digits and last one hour: Authentication → Providers → Email.

## Reaching the inbox

- Brevo → Settings → Security → Authorized IPs: blocking must be off. Our functions have no fixed address, so Brevo refuses them with a 401 otherwise.
- `info@rentivos.com.ng` must be a real inbox (MX records), because every email says replies are welcome there.
- Pictures and links stay on `www.rentivos.com.ng`, the same domain as the sender. Listing photos come from ImageKit.
