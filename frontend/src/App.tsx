import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { AuthPage } from './pages/AuthPage';
import { VerifyPage } from './pages/VerifyPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { SearchPage } from './pages/renter/SearchPage';
import { HomeDetailPage } from './pages/renter/HomeDetailPage';
import { AskPage, EnquiriesPage, EnquiryPage } from './pages/renter/EnquiryPages';
import { SavedPage } from './pages/renter/SavedPage';
import { MyReportPage, ReportPage } from './pages/renter/ReportPages';
import { AccountPage, NotificationsPage } from './pages/renter/AccountPages';
import { CostsPage, HelpPage, HowItWorksPage, NotFoundPage, PageCrash, SafetyPage } from './pages/InfoPages';
import { PrivacyPage, TermsPage } from './pages/LegalPages';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Shell } from './ui/Shell';
import { Loading } from './ui/kit';
import { getListingPath } from './utils/slug';
import type { Listing, NavigationTab } from './types';
import { listingsService } from './services/listingsService';
import { useAuth } from './contexts/AuthContext';
import { HASH_TO_PATH, pathForTab } from './lib/navigation';

/* Renters never download the landlord and team pages. */
type Pages = Record<string, React.ComponentType<never>>;
const page = <M extends Pages, K extends keyof M>(load: () => Promise<M>, name: K) => lazy(async () => ({ default: (await load())[name] as unknown as React.ComponentType<Record<string, unknown>> }));
const application = () => import('./pages/landlord/ApplicationPage') as unknown as Promise<Pages>;
const days = () => import('./pages/landlord/DayPages') as unknown as Promise<Pages>;
const listing = () => import('./pages/landlord/ListingPages') as unknown as Promise<Pages>;
const form = () => import('./pages/landlord/ListingFormPage') as unknown as Promise<Pages>;
const billing = () => import('./pages/landlord/BillingPages') as unknown as Promise<Pages>;
const teamLandlords = () => import('./pages/team/LandlordPages') as unknown as Promise<Pages>;
const teamReports = () => import('./pages/team/ReportPages') as unknown as Promise<Pages>;
const teamWork = () => import('./pages/team/WorkPages') as unknown as Promise<Pages>;

const ApplicationPage = page(application, 'ApplicationPage');
const [TodayPage, InboxPage, AnswerPage, EmailAnswerPage] = ['TodayPage', 'InboxPage', 'AnswerPage', 'EmailAnswerPage'].map((n) => page(days, n));
const [ListingsPage, ManageListingPage, CloseListingPage, InspectionPage, KeepPage, BoostPage] = ['ListingsPage', 'ManageListingPage', 'CloseListingPage', 'InspectionPage', 'KeepPage', 'BoostPage'].map((n) => page(listing, n));
const ListingFormPage = page(form, 'ListingFormPage');
const [PlansPage, PlanPayPage, PaymentResultPage, BillingPage, CancelPlanPage] = ['PlansPage', 'PlanPayPage', 'PaymentResultPage', 'BillingPage', 'CancelPlanPage'].map((n) => page(billing, n));
const [TeamLandlordsPage, TeamLandlordPage, TeamAskPage, TeamStopPage] = ['TeamLandlordsPage', 'TeamLandlordPage', 'TeamAskPage', 'TeamStopPage'].map((n) => page(teamLandlords, n));
const [TeamReportsPage, TeamReportPage] = ['TeamReportsPage', 'TeamReportPage'].map((n) => page(teamReports, n));
const [TeamTodayPage, TeamListingsPage, TeamListingPage, TeamLatePage, TeamVisitsPage, TeamVisitPage, TeamPaymentsPage, TeamRefundPage, TeamMorePage] = ['TeamTodayPage', 'TeamListingsPage', 'TeamListingPage', 'TeamLatePage', 'TeamVisitsPage', 'TeamVisitPage', 'TeamPaymentsPage', 'TeamRefundPage', 'TeamMorePage'].map((n) => page(teamWork, n));
const RenterOnboardingPage = page(() => import('./pages/RenterOnboardingPage') as unknown as Promise<Pages>, 'RenterOnboardingPage');
const FieldInspectionPage = page(() => import('./pages/FieldInspectionPage') as unknown as Promise<Pages>, 'FieldInspectionPage');
const AdminInviteAcceptPage = page(() => import('./pages/AdminInviteAcceptPage') as unknown as Promise<Pages>, 'AdminInviteAcceptPage');

const TITLES: Array<[RegExp, string]> = [
  [/^\/search/, 'Homes to rent in Ibadan'], [/^\/how-it-works/, 'How it works'], [/^\/pricing/, 'Plans for landlords'], [/^\/costs/, 'What it costs'], [/^\/safety/, 'Stay safe'], [/^\/help/, 'Help'], [/^\/terms/, 'Terms'], [/^\/privacy/, 'Privacy'],
  [/^\/login/, 'Sign in'], [/^\/signup/, 'Create an account'], [/^\/verify/, 'Confirm your email'], [/^\/(forgot|reset)-password/, 'Reset your password'], [/^\/ask/, 'Ask about a home'], [/^\/report/, 'Report a home'],
  [/^\/account\/favorites/, 'Saved homes'], [/^\/account\/enquiries/, 'Your enquiries'], [/^\/account/, 'Your account'], [/^\/notifications/, 'Notifications'], [/^\/onboarding\/lister/, 'Your papers'],
  [/^\/lister\/listings/, 'Your listings'], [/^\/lister\/requests/, 'Enquiries'], [/^\/lister\/(subscription|plan|payment|keep)/, 'Plan and billing'], [/^\/lister/, 'Today'], [/^\/admin/, 'Rentivo team'], [/^\/availability/, 'Is it still free?']
];

const HashRedirect: React.FC = () => {
  const navigate = useNavigate();
  useEffect(() => {
    // Broken email links can land on any page; show them as a failure, not a silent no-op.
    const { pathname, search, hash } = window.location;
    if (/[?#&]error_code=/.test(search + hash) && !['/auth/callback', '/reset-password'].includes(pathname)) {
      navigate(`/auth/callback${search}${hash}`, { replace: true });
      return;
    }
    const raw = window.location.hash.replace('#', '').split('?')[0];
    if (raw && HASH_TO_PATH[raw]) {
      navigate(HASH_TO_PATH[raw] + window.location.hash.replace(/^#[^?]*/, ''), { replace: true });
    }
  }, [navigate]);
  return null;
};

/** The frame around every page except the landing page, the sign-in pages and the inspector's checklist. */
const Framed: React.FC<{ who?: 'person' | 'landlord' | 'team' }> = ({ who }) => {
  const { pathname } = useLocation();
  const body = <PageCrash at={pathname}><Suspense fallback={<Loading />}><Outlet /></Suspense></PageCrash>;
  return <Shell>{who ? <ProtectedRoute listerOnly={who === 'landlord'} adminOnly={who === 'team'}>{body}</ProtectedRoute> : body}</Shell>;
};
const Plain: React.FC = () => { const { pathname } = useLocation(); return <PageCrash at={pathname}><Suspense fallback={<Loading />}><Outlet /></Suspense></PageCrash>; };
/** One job, no menu: the inspector's checklist, the team invite and the first questions. */
const Simple: React.FC = () => <Shell bare><Plain /></Shell>;

/** Old addresses still work: they carry their id and filters to the new page. */
const Moved: React.FC<{ to: string }> = ({ to }) => {
  const params = useParams();
  const { search } = useLocation();
  return <Navigate to={Object.entries(params).reduce((path, [k, v]) => path.replace(`:${k}`, v || ''), to) + search} replace />;
};

const Landing: React.FC = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [listings, setListings] = useState<Listing[]>([]);
  useEffect(() => { void listingsService.getListings().then(setListings).catch(() => undefined); }, []);
  const go = (tab: NavigationTab) => { navigate(['listing_editor', 'list_property'].includes(tab) ? '/list-property' : tab === 'lister' && !user ? '/signup?role=lister' : pathForTab(tab)); window.scrollTo(0, 0); };
  const openAuth = (mode: 'signin' | 'signup' = 'signin', role: 'renter' | 'lister' = 'renter') => navigate(pathForTab('auth', { authMode: mode, authRole: role }));
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar currentTab="home" onNavigate={go} currentUser={user} onSignOut={() => { void signOut(); navigate('/'); }} onOpenAuth={openAuth} />
      <main style={{ flex: 1 }}>
        <HomePage listings={listings} onOpenAuth={() => openAuth('signup', 'renter')} onSelectListing={(l) => navigate(getListingPath(l))}
          onNavigateToMarketplace={(area, category) => {
            const params = new URLSearchParams();
            if (area && area !== 'All Ibadan areas') params.set('area', area);
            if (category === 'commercial' || category === 'residential') params.set('kind', category);
            navigate(`/search${params.size ? `?${params}` : ''}`);
          }} />
      </main>
      <Footer onNavigate={go} />
    </div>
  );
};

/** "List your property": straight to the form for landlords, or to a landlord account for everyone else. */
const ListProperty: React.FC = () => {
  const { user, isLister } = useAuth();
  return isLister ? <Navigate to="/lister/listings/new" replace /> : user ? <ProtectedRoute listerOnly><span /></ProtectedRoute> : <Navigate to="/signup?role=lister&next=%2Flister" replace />;
};

export const App: React.FC = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname.startsWith('/property/')) return; // The page names itself after the home.
    const title = TITLES.find(([at]) => at.test(pathname))?.[1];
    document.title = title ? `${title} | Rentivo` : 'Rentivo | Homes to rent in Ibadan';
  }, [pathname]);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <>
      <HashRedirect />
      <Routes>
        <Route path="/" element={<Landing />} />

        <Route element={<Simple />}>
          <Route path="/inspect/:token" element={<FieldInspectionPage />} />
          <Route path="/verify-property/:token" element={<FieldInspectionPage />} />
          <Route path="/onboarding/renter" element={<RenterOnboardingPage />} />
          <Route path="/admin/invite" element={<AdminInviteAcceptPage />} />
          <Route path="/admin/invite/accept" element={<AdminInviteAcceptPage />} />
        </Route>
        <Route element={<Plain />}>
          <Route path="/login" element={<AuthPage key="signin" mode="signin" />} />
          <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/auth/verify" element={<Navigate to="/verify" replace />} />
          <Route path="/forgot-password" element={<AuthPage key="forgot" mode="forgot" />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/onboarding" element={<Navigate to="/onboarding/renter" replace />} />
        </Route>

        <Route element={<Framed />}>
          <Route path="/search" element={<SearchPage />} />
          <Route path="/property/:slug" element={<HomeDetailPage />} />
          <Route path="/ask/:id" element={<AskPage />} />
          <Route path="/report/:id" element={<ReportPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/pricing" element={<PlansPage />} />
          <Route path="/costs" element={<CostsPage />} />
          <Route path="/safety" element={<SafetyPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/list-property" element={<ListProperty />} />
          <Route path="/availability/action" element={<EmailAnswerPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<Framed who="person" />}>
          <Route path="/account" element={<AccountPage />} />
          <Route path="/account/favorites" element={<SavedPage />} />
          <Route path="/account/enquiries" element={<EnquiriesPage />} />
          <Route path="/account/enquiries/:id" element={<EnquiryPage />} />
          <Route path="/account/reports/:id" element={<MyReportPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
        </Route>

        <Route element={<Framed who="landlord" />}>
          <Route path="/onboarding/lister" element={<ApplicationPage />} />
          <Route path="/lister" element={<TodayPage />} />
          <Route path="/lister/listings" element={<ListingsPage />} />
          <Route path="/lister/listings/new" element={<ListingFormPage />} />
          <Route path="/lister/listings/:id" element={<ManageListingPage />} />
          <Route path="/lister/listings/:id/edit" element={<ListingFormPage />} />
          <Route path="/lister/listings/:id/taken" element={<CloseListingPage key="taken" how="taken" />} />
          <Route path="/lister/listings/:id/pause" element={<CloseListingPage key="pause" how="pause" />} />
          <Route path="/lister/listings/:id/delete" element={<CloseListingPage key="delete" how="delete" />} />
          <Route path="/lister/listings/:id/boost" element={<BoostPage />} />
          <Route path="/lister/listings/:id/inspection" element={<InspectionPage />} />
          <Route path="/lister/keep" element={<KeepPage />} />
          <Route path="/lister/requests" element={<InboxPage />} />
          <Route path="/lister/requests/:id" element={<AnswerPage />} />
          <Route path="/lister/subscription" element={<BillingPage />} />
          <Route path="/lister/plan/cancel" element={<CancelPlanPage />} />
          <Route path="/lister/plan/:code" element={<PlanPayPage />} />
          <Route path="/lister/payment" element={<PaymentResultPage />} />
          <Route path="/lister/account" element={<AccountPage />} />
        </Route>

        <Route element={<Framed who="team" />}>
          <Route path="/admin" element={<TeamTodayPage />} />
          <Route path="/admin/landlords" element={<TeamLandlordsPage />} />
          <Route path="/admin/landlords/:id" element={<TeamLandlordPage />} />
          <Route path="/admin/landlords/:id/ask" element={<TeamAskPage />} />
          <Route path="/admin/landlords/:id/stop" element={<TeamStopPage />} />
          <Route path="/admin/listings" element={<TeamListingsPage />} />
          <Route path="/admin/listings/:id" element={<TeamListingPage />} />
          <Route path="/admin/late" element={<TeamLatePage />} />
          <Route path="/admin/reports" element={<TeamReportsPage />} />
          <Route path="/admin/reports/:id" element={<TeamReportPage />} />
          <Route path="/admin/visits" element={<TeamVisitsPage />} />
          <Route path="/admin/visits/:id" element={<TeamVisitPage />} />
          <Route path="/admin/payments" element={<TeamPaymentsPage />} />
          <Route path="/admin/payments/:id/refund" element={<TeamRefundPage />} />
          <Route path="/admin/team" element={<TeamMorePage />} />
        </Route>

        {/* Addresses from the old site */}
        {([['/browse', '/search'], ['/properties', '/search'], ['/account/search', '/search'], ['/properties/:slug', '/property/:slug'], ['/listings/:slug', '/property/:slug'], ['/listings/:id/request', '/ask/:id'], ['/requests', '/account/enquiries'], ['/requests/:id', '/account/enquiries/:id'],
          ['/account/requests', '/account/enquiries'], ['/account/profile', '/account'], ['/account/subscription', '/costs'], ['/access-fee-terms', '/costs'], ['/post-property', '/list-property'], ['/for-owners', '/list-property'], ['/lister/home', '/lister'], ['/lister/profile', '/lister/account'],
          ['/lister/verification', '/lister/listings'], ['/lister/verification/request', '/lister/listings'], ['/admin/verifications/:id', '/admin/visits'], ['/admin/verification/:id', '/admin/visits'], ['/admin/verifications', '/admin/visits'], ['/admin/users', '/admin/landlords'], ['/admin/listers', '/admin/landlords'],
          ['/admin/requests', '/admin/late'], ['/admin/admins', '/admin/team']] as Array<[string, string]>).map(([from, to]) => <Route key={from} path={from} element={<Moved to={to} />} />)}
      </Routes>
    </>
  );
};

export default App;
