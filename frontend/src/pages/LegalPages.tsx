import React from 'react';
import { SUPPORT_EMAIL } from '../lib/config';
import { Head, Mut, Page, Stack } from '../ui/kit';

type Part = [title: string, ...text: string[]];
const Doc: React.FC<{ title: string; sub: string; parts: Part[] }> = ({ title, sub, parts }) => (
  <Page narrow><Stack g={26}>
    <Head title={title} sub={sub} />
    {parts.map(([heading, ...text], i) => <Stack g={8} key={heading}><h2>{i + 1}. {heading}</h2>{text.map((t) => <p key={t}>{t}</p>)}</Stack>)}
    <Mut>Questions? <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></Mut>
  </Stack></Page>
);

/* These say what the site really does. The wording still needs a lawyer's approval. */
export const TermsPage: React.FC = () => <Doc title="Terms of service" sub="The agreement between you and Rentivo Technologies Ltd." parts={[
  ['What Rentivo is', 'Rentivo helps people in Ibadan find homes and business space, and puts them in touch with the landlord or agent. We are not an estate agent, we do not manage homes, and we are not a party to your tenancy.'],
  ['What it costs', 'Searching, saving homes and asking about them is free for renters. Once a landlord says a home is available, their phone number and the address are shown to you at no charge.', 'Landlords and agents may list a number of homes for free, and pay for a plan if they want to list more. Paid plans renew every month until cancelled. A cancelled plan runs to the end of the month already paid for.', 'If a plan payment fails, the listings stay live for 7 days while we remind the landlord. After that the account returns to the free plan and the extra listings are paused, not deleted.', 'Money you pay Rentivo is never rent, a deposit or an agreement fee.'],
  ['If you list a home', 'You must own it or have written permission to let it. Your photos must be recent and of that home. The rent, deposit and other fees you show must be the full amounts.', 'You must answer enquiries. We remind you after 24 hours and pause the listing after 72 hours without an answer. You may not charge anyone to view a home.', 'We may ask for identity papers and proof that you may let the home, and we may refuse or remove a listing that breaks these terms.'],
  ['Inspected homes', '“Inspected” means someone from Rentivo visited the home on the date shown. It is not a promise about its condition today. See a home yourself before you pay anyone.'],
  ['Refunds', 'If we charge you by mistake, or a paid service was not delivered, contact us and we will put it right. Refunds go back to the card or account that paid.'],
  ['Reports', 'You can report any home. We may pause a listing while we look into it.'],
  ['The law', 'These terms follow the laws of the Federal Republic of Nigeria and Oyo State. We will first try to settle any disagreement by mediation in Ibadan.']
]} />;

export const PrivacyPage: React.FC = () => <Doc title="Privacy" sub="What we keep about you, who sees it, and what you can ask for." parts={[
  ['What we collect', 'From everyone: your name, email address and phone number.', 'From renters: the homes you save and ask about, and what you tell landlords about your move.', 'From landlords and agents: identity papers, bank account name and number, proof that you may let the home, the address and photos of each home.', 'We also keep technical records, such as sign-in times, to protect accounts.'],
  ['Who sees your phone number', 'A landlord’s phone number and the full address are never shown on a listing. A renter sees them only after the landlord says that the home is available.', 'When a renter sends an enquiry, the landlord sees their name and what they wrote.'],
  ['Who sees your papers', 'Only the Rentivo team, to check who you are. They are never shown to renters.'],
  ['Payments', 'Paystack takes card payments. We never see or keep your card number.'],
  ['Companies that work for us', 'Supabase keeps our database, private papers and sign-in. ImageKit stores listing photos. Paystack takes payments. Brevo sends our emails. Vercel runs the website.'],
  ['Your rights', 'Under the Nigeria Data Protection Act you may ask for a copy of what we hold about you, ask us to correct it, ask us to delete it, or say no to messages you do not need. Write to us and we will answer.']
]} />;
