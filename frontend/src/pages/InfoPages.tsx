import React from 'react';
import { Search, ShieldCheck, CircleAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { SUPPORT_EMAIL } from '../lib/config';
import { destinationFor } from '../lib/authFlow';
import { Box, Btn, Facts, Grid, Head, Item, Mut, Note, Page, Row, Stack, StateView } from '../ui/kit';

const Card: React.FC<{ n?: number; title: string; text: string }> = ({ n, title, text }) => <Box>{n && <span className="k-num">{n}</span>}<h3>{title}</h3><Mut>{text}</Mut></Box>;

export const HowItWorksPage: React.FC = () => (
  <Page><Stack g={34}>
    <Head title="How Rentivo works" sub="You deal with the landlord. We check who they are and chase them for an answer." />
    <Stack><h2>If you are looking for a home</h2><Grid min={230}><Card n={1} title="Ask" text="It is free. We ask the landlord if the home is still available, and remind them if they are slow." /><Card n={2} title="Get their number" text="When they say yes, you see their phone, WhatsApp and the full address." /><Card n={3} title="See the home" text="Arrange a visit with the landlord. Nobody may charge you for it." /><Card n={4} title="Move in" text="Sign and pay the landlord directly. Rentivo never holds your rent." /></Grid></Stack>
    <Stack><h2>If you have a home to let</h2><Grid min={260}><Card title="Get checked once" text="We look at your ID, your bank name and proof that you may let the home. It usually takes two working days." /><Card title="List it" text="3 homes are free. A person looks at each one before it goes live." /><Card title="Answer renters" text="Yes or no, in one tap from your email." /></Grid></Stack>
    <Stack g={8}><h2>What “Inspected” means</h2><p>Someone from Rentivo visited the home and checked the photos, address, water, light and condition on the date shown. It is not a promise about repairs or neighbours.</p></Stack>
    <Row><Btn kind="p" to="/search">Find a home</Btn><Btn to="/list-property">List a home</Btn></Row>
  </Stack></Page>
);

export const CostsPage: React.FC = () => (
  <Page narrow><Stack g={20}>
    <Head title="What Rentivo costs" sub="Renters pay us nothing. Landlords pay for more listings." />
    <Box><h2>If you are renting</h2><Facts rows={[['Search, save and ask', 'Free'], ['Phone and address of the landlord', 'Free, once they say yes'], ['Viewing', 'Free, always']]} /></Box>
    <Box><h2>If you are letting</h2><Facts rows={[['First 3 homes', 'Free'], ['More homes', 'From ₦3,000 a month'], ['Enquiries', 'Free, no limit']]} /><Btn to="/pricing">See plans</Btn></Box>
    <Note tone="l" title="What you pay the landlord">Rent, deposit and any agreement fee go straight to them. Each listing shows the total the landlord gave us.</Note>
  </Stack></Page>
);

export const SafetyPage: React.FC = () => (
  <Page narrow><Stack g={20}>
    <Head title="Stay safe when you rent" sub="Five habits that stop most rental scams." />
    <Box><div><Item title="Never pay to view" sub="No landlord on Rentivo may charge for a viewing." /><Item title="See the home yourself" sub="Or send someone you trust. Photos can be copied." /><Item title="Match the names" sub="The bank account should carry the same name as the landlord or their agency." /><Item title="Get it in writing" sub="Ask for an agreement before you pay and a receipt after." /><Item title="Be wary of a rent that is far too low" sub="Copied listings are often cheaper than the real one." /></div></Box>
    <Note tone="r" title="Already paid someone?">Call your bank first. Then open the home on Rentivo and choose “Report this home”, or <a href={`mailto:${SUPPORT_EMAIL}`}>email us</a>.</Note>
  </Stack></Page>
);

export const HelpPage: React.FC = () => (
  <Page><Stack g={26}>
    <Head title="How can we help?" />
    <Grid>
      <Box><h2>Looking for a home</h2><div><Item title="The landlord has not answered" sub="We remind them after 24 hours, show you similar homes after 48, and pause the listing after 72." right={<Btn small to="/account/enquiries">Your enquiries</Btn>} /><Item title="What I pay, and to whom" right={<Btn small to="/costs">Read</Btn>} /></div></Box>
      <Box><h2>Letting a home</h2><div><Item title="Getting approved" right={<Btn small to="/onboarding/lister">Open</Btn>} /><Item title="Why is my listing paused?" sub="Your listings page says why, and how to bring it back." right={<Btn small to="/lister/listings">Open</Btn>} /></div></Box>
      <Box><h2>Something is wrong</h2><div><Item title="Someone asked me for money" right={<Btn small to="/safety">Read</Btn>} /><Item title="I cannot sign in" right={<Btn small to="/forgot-password">Reset password</Btn>} /></div></Box>
    </Grid>
    <Note tone="l" title="Still stuck?" action={<Btn small kind="p" href={`mailto:${SUPPORT_EMAIL}`}>Email us</Btn>}>Write to {SUPPORT_EMAIL}. A person answers.</Note>
  </Stack></Page>
);

export const NotFoundPage: React.FC = () => <StateView tone="l" icon={Search} title="We cannot find that page" text="The link may be old, or typed wrong." actions={<><Btn kind="p" to="/search">Find a home</Btn><Btn to="/help">Get help</Btn></>} />;

export const NoAccessPage: React.FC<{ onSwitch: () => void; landlord?: boolean }> = ({ onSwitch, landlord }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  return <StateView tone="n" icon={ShieldCheck} title={landlord ? 'This page is for landlords and agents' : 'This page is for the Rentivo team'} text={`You are signed in as ${user?.email}. ${landlord ? 'Use your landlord account to open it.' : 'If you work with us, sign in with your team email.'}`} actions={<><Btn kind="p" onClick={() => navigate(destinationFor(user), { replace: true })}>Go to my page</Btn><Btn onClick={onSwitch}>Use another account</Btn></>} />;
};

/** Catches a crash in any page, so nobody is left with a blank screen. */
export class PageCrash extends React.Component<{ children: React.ReactNode; at: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.error(err); }
  componentDidUpdate(before: { at: string }) { if (before.at !== this.props.at && this.state.failed) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <StateView tone="r" icon={CircleAlert} title="Something broke on our side" text="It is not you. Try again, and if it keeps happening tell us what you were doing." actions={<><Btn kind="p" onClick={() => window.location.reload()}>Try again</Btn><Btn href="/search">Find a home</Btn></>} />;
  }
}
