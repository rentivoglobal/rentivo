/**
 * Rentivo Type Definitions
 * Shared types for marketplace listings, auth, verification, and access requests.
 */

export type PropertyCategory = 'residential' | 'commercial' | 'shortlet' | 'land' | (string & {});

export type PropertyType = 
  | 'Self-Contain'
  | 'Flat'
  | 'Duplex'
  | 'Bungalow'
  | 'House'
  | 'Studio Apartment'
  | '1-Bedroom Serviced'
  | '2-Bedroom Serviced'
  | '3-Bedroom Serviced'
  | 'Luxury Villa'
  | 'Shop'
  | 'Office'
  | 'Warehouse'
  | 'Land'
  | (string & {});

export type UserRole = 
  | 'tenant'
  | 'business_renter'
  | 'landlord'
  | 'agent'
  | 'admin';

export type VerificationStatus = 'verified' | 'pending' | 'unverified' | 'rejected';

export type RequestAccessStatus = 
  | 'submitted'
  | 'availability_pending'
  | 'confirmed'
  | 'payment_pending'
  | 'paid'
  | 'unavailable'
  | 'manual_escalation';

export interface InspectionChecklist {
  physicalVisitCompleted: boolean;
  addressMatchesTitle: boolean;
  listerMandateVerified: boolean;
  photosAuthentic: boolean;
  inspectionDate: string;
  inspectorNotes?: string;
}

export interface ListerContact {
  fullName: string;
  phone: string;
  whatsapp: string;
  email?: string;
  agencyName?: string;
  avatarUrl?: string;
  memberSince: string;
  activeListingsCount: number;
  responseRate?: string;
  exactAddress?: string;
}

export interface Listing {
  id: string;
  ownerUserId?: string;
  title: string;
  category: PropertyCategory;
  type: PropertyType;
  city: string; // "Ibadan"
  area: string; // "Bodija", "Akobo", etc.
  addressDescription: string;
  price: number; // in Naira (NGN)
  pricePeriod: 'per_year' | 'per_month' | 'per_sale';
  bedrooms?: number;
  bathrooms?: number;
  areaSqm?: number;
  rating?: number;
  amenities: string[];
  description: string;
  photos: string[];
  verificationStatus: VerificationStatus;
  inspection?: InspectionChecklist;
  lister: ListerContact;
  listerRole?: 'landlord' | 'agent';
  underlyingLandlord?: {
    fullName: string;
    phone: string;
    email?: string;
    mandateConfirmed: boolean;
  };
  commercialSpecs?: {
    floorLevel?: string;
    usableAreaSqm?: number;
    restroomsCount?: number;
    frontageRoad?: string;
  };
  accessRequestsCount?: number;
  inquiriesCount?: number;
  verificationNote?: string;
  createdAt: string;
  isAvailable: boolean;
  isApproved?: boolean;
  moderationStatus?: 'draft' | 'pending_approval' | 'active' | 'unavailable' | 'suspended' | 'rejected' | 'removed';
  moderationNotes?: string;
  verifiedAt?: string; confirmedAt?: string; featured?: boolean; promotedUntil?: string; pausedReason?: string; keepOnFree?: boolean; askedToConfirm?: boolean; rejectionReason?: string; updatedAt?: string;
  /** Exactly as stored, for the listing form. */
  propertyType?: string;
  deposit?: number; agreement?: number; serviceCharge?: number;
  water?: string; light?: string; lightHours?: string; hasFlooded?: boolean; availableFrom?: string;
}

export interface AccessRequest {
  id: string;
  listingId: string;
  listingTitle: string;
  listingArea: string;
  listingPrice: number;
  listingPhoto: string;
  renterName: string;
  renterPhone: string;
  renterEmail: string;
  notes?: string;
  status: RequestAccessStatus;
  feeAmount: number; // 5000 NGN or 0 if waived
  isPromotionWaiverApplied: boolean;
  createdAt: string;
  updatedAt: string;
  unlockedListerContact?: ListerContact;
  resolutionReason?: 'confirmed' | 'unavailable_rented' | 'lister_unresponsive' | 'admin_cancelled';
  resolutionNotes?: string;
  resolvedAt?: string;
}

export interface FilterOptions {
  city?: string;
  category?: PropertyCategory | 'all';
  type?: PropertyType | 'All Types';
  area?: string;
  minPrice?: number;
  maxPrice?: number;
  bedrooms?: number;
  verifiedOnly?: boolean;
  searchQuery?: string;
  sortBy?: 'newest' | 'price_asc' | 'price_desc';
}

export type NavigationTab = 
  | 'home'
  | 'account'
  | 'search'
  | 'detail'
  | 'checkout'
  | 'requests'
  | 'favorites'
  | 'how_it_works'
  | 'list_property'
  | 'terms'
  | 'privacy'
  | 'access_fee_terms'
  | 'profile'
  | 'reset_password'
  | 'availability_action'
  | 'lister'
  | 'listing_editor'
  | 'admin'
  | 'field_inspection'
  | 'auth';

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  agencyName?: string;
  avatarUrl?: string;
  isVerified?: boolean;
  favorites: string[]; // listing IDs
  createdAt?: string;
}

export type SubscriptionAudience = 'renter' | 'lister';

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  audience: SubscriptionAudience;
  amountKobo: number;
  currencyCode: string;
  interval: 'monthly' | 'annual';
  paystackPlanCode?: string;
  entitlements: Record<string, number | boolean | null>;
  isFree: boolean;
  sortOrder: number;
}

export interface SubscriptionEntitlements {
  audience: SubscriptionAudience;
  planCode: string;
  planName: string;
  subscriptionId?: string;
  status: string;
  periodStart?: string;
  periodEnd?: string;
  graceUntil?: string;
  entitlements: Record<string, number | boolean | null>;
}

export interface UsageSummary {
  entitlements: SubscriptionEntitlements;
  period?: {
    renter_unlocks_used: number;
    lister_leads_used: number;
    active_listings_count: number;
    period_start: string;
    period_end: string;
  };
}

export interface AreaLocation {
  id: string;
  cityId: string;
  name: string;
  slug: string;
  isActive: boolean;
  listingCount?: number;
}

export interface CityLocation {
  id: string;
  name: string;
  slug?: string;
  state: string;
  isActive: boolean;
  isPilot: boolean;
  areas: string[];
  areaItems?: AreaLocation[];
  listingCount?: number;
}

export interface ReportItem {
  id: string;
  listingId: string;
  listingTitle: string;
  listingArea: string;
  listingPhoto: string;
  listerName: string;
  listerPhone: string;
  reason: 'Already Rented' | 'Price Changed' | 'Misleading Photos' | 'Suspected Fraud' | 'Other';
  details?: string;
  reporterEmail?: string;
  reporterName?: string;
  reportedAt: string;
  status: 'pending' | 'investigating' | 'resolved' | 'dismissed';
}

export interface MarketplaceListing extends Listing {
  isNew?: boolean;
}

export const PROPERTY_TYPES = [
  'All Types',
  'Self-Contain',
  'Flat',
  'Duplex',
  'Bungalow',
  'Shop',
  'Office',
  'Warehouse',
  'Land'
] as const;

export const IBADAN_AREAS = [
  'All Ibadan areas',
  'Bodija',
  'Akobo',
  'Jericho',
  'Ring Road',
  'UI area',
  'Agodi',
  'Iwo Road',
  'Dugbe',
  'Oluyole',
  'Samonda',
  'Challenge',
  'Ikolaba',
  'Eleyele',
  'Moniya',
  'Apata',
  'Ologuneru'
] as const;

export type RentalGoal = 'relocating' | 'upgrading' | 'work_proximity' | 'student' | 'family';
export type MoveInTimeline = 'immediate' | 'within_2_weeks' | 'this_month' | 'exploring';

export interface RenterProfile {
  id?: string;
  userId?: string;
  rentalGoal: RentalGoal | string;
  preferredAreas: string[];
  propertyTypes: string[];
  budgetMin: number;
  budgetMax: number;
  bedrooms?: number | null;
  moveInTimeline: MoveInTimeline | string;
  mustHaves: string[];
  onboardingCompleted: boolean;
  onboardingSkipped?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type AdminRoleTier = 'admin' | 'super_admin' | 'auditor';

export interface AdminInvitation {
  id: string;
  email: string;
  fullName: string;
  role: AdminRoleTier;
  token: string;
  invitedBy?: string;
  invitedByName?: string;
  notes?: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  acceptedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export type ListerOnboardingRole = 'owner' | 'caretaker' | 'agent';

export interface ListerResidentialAddress {
  street: string;
  landmark?: string;
  area: string;
  city: string;
  state: string;
}

export type UtilityBillType = 'ibedc_electricity' | 'water_board' | 'waste_oyowma' | 'tenancy_receipt';

export interface ListerUtilityBill {
  billType: UtilityBillType;
  referenceNumber?: string;
  documentUrl?: string;
  documentName?: string;
  uploadedAt?: string;
  status: 'submitted' | 'approved' | 'rejected';
}

export type ListerApprovalStatus = 'not_submitted' | 'pending' | 'approved' | 'rejected';

export interface ListerOnboardingData {
  userId: string;
  userEmail?: string;
  userName?: string;
  role: ListerOnboardingRole;
  phone: string;
  whatsapp: string;
  bankName: string;
  bankCode?: string;
  accountNumber: string;
  accountName: string;
  bankMatched: boolean;
  trustLevel: 1 | 2 | 3;
  residentialAddress: ListerResidentialAddress;
  utilityBill: ListerUtilityBill;
  isFamilyProperty?: boolean;
  familyHeadName?: string;
  familyHeadPhone?: string;
  localReferenceName?: string;
  localReferencePhone?: string;
  localReferenceRole?: string;
  localReferenceConsent?: boolean;
  declarationAccepted?: boolean;
  completed: boolean;
  status: ListerApprovalStatus;
  rejectionReason?: string;
  submittedAt?: string;
  completedAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  updatedAt?: string;
}

