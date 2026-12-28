/* The inspector's questions. The team reads the answers through the same list, so the words always match. */
export interface Answer { value: string; label: string; look?: boolean }
export interface Question { key: string; ask: string; short: string; options: Answer[] }

export const QUESTIONS: Question[] = [
  { key: 'mandateAndVacancy.matchesListing', ask: 'Is it the home in the listing photos?', short: 'Matches the listing photos', options: [{ value: 'yes', label: 'Yes' }, { value: 'mostly', label: 'Mostly', look: true }, { value: 'no', label: 'No', look: true }] },
  { key: 'utilities.waterSource', ask: 'Water', short: 'Water', options: [{ value: 'dedicated_borehole', label: 'Own borehole' }, { value: 'shared_borehole', label: 'Shared borehole' }, { value: 'deep_well', label: 'Well' }, { value: 'public_water', label: 'Public water' }, { value: 'none', label: 'None', look: true }] },
  { key: 'utilities.waterQuality', ask: 'Open a tap. What comes out?', short: 'Tap water', options: [{ value: 'clean_clear', label: 'Clean' }, { value: 'brown_iron', label: 'Brown', look: true }, { value: 'sediment_particles', label: 'Bits in it', look: true }, { value: 'foul_odor', label: 'Smells', look: true }, { value: 'nothing', label: 'Nothing', look: true }] },
  { key: 'utilities.prepaidMeterType', ask: 'Light meter', short: 'Meter', options: [{ value: 'dedicated_unit', label: 'Own prepaid' }, { value: 'shared_meter', label: 'Shared', look: true }, { value: 'estimated_postpaid', label: 'Estimated bill', look: true }, { value: 'no_meter', label: 'No meter', look: true }] },
  { key: 'utilities.powerFeederBand', ask: 'Hours of light most days', short: 'Hours of light', options: [{ value: 'band_a_20hrs', label: '20 or more' }, { value: 'band_b_c_12_16hrs', label: '12 to 16' }, { value: 'unstable', label: 'Under 10', look: true }] },
  { key: 'utilities.wiringSafety', ask: 'Sockets and wires', short: 'Wiring', options: [{ value: 'clean_safe', label: 'Safe' }, { value: 'exposed_wiring_or_burnt_sockets', label: 'Burnt or bare wires', look: true }] },
  { key: 'neighborhoodAndEnvironment.roadCondition', ask: 'Road', short: 'Road', options: [{ value: 'tarred', label: 'Tarred' }, { value: 'paved_interlock', label: 'Paved' }, { value: 'graded_dirt', label: 'Dirt' }, { value: 'eroded_rough', label: 'Bad', look: true }] },
  { key: 'neighborhoodAndEnvironment.drainageAndFloodRisk', ask: 'Signs of flooding', short: 'Flooding', options: [{ value: 'no_flood_risk', label: 'None' }, { value: 'gutters_clean', label: 'None, gutters clean' }, { value: 'gutters_blocked', label: 'Blocked gutters', look: true }, { value: 'high_water_marks', label: 'Water marks on walls', look: true }, { value: 'severe_flood_risk', label: 'It floods', look: true }] },
  { key: 'interiorAndStructure.roofAndCeiling', ask: 'Ceiling and walls', short: 'Ceiling and walls', options: [{ value: 'dry_intact', label: 'Dry' }, { value: 'leak_stains', label: 'Old stains', look: true }, { value: 'active_leak_or_mold', label: 'Wet or mouldy', look: true }] },
  { key: 'interiorAndStructure.kitchenSinkAndPlumbing', ask: 'Kitchen and toilet', short: 'Kitchen and toilet', options: [{ value: 'clean_no_leaks', label: 'Working, no leaks' }, { value: 'leaks_under_sink', label: 'Something leaks', look: true }, { value: 'does_not_work', label: 'Something does not work', look: true }] },
  { key: 'interiorAndStructure.doorsAndLocks', ask: 'Doors and locks', short: 'Doors and locks', options: [{ value: 'all_functional', label: 'All work' }, { value: 'needs_lock_repairs', label: 'Need repair', look: true }] }
];
export const ACCESS: Answer[] = [{ value: 'yes', label: 'Yes' }, { value: 'nobody', label: 'No, nobody was there', look: true }, { value: 'occupied', label: 'No, people live there', look: true }];
export const VERDICTS: Array<Answer & { sub: string }> = [
  { value: 'RECOMMEND_VERIFIED', label: 'Give the badge', sub: 'The home is as listed' },
  { value: 'RECOMMEND_WITH_REPAIRS', label: 'Fix something first', sub: 'Say what below', look: true },
  { value: 'REJECT_FRAUD_OR_OCCUPIED', label: 'Do not give it', sub: 'The listing is not honest', look: true }
];
const OLD_VERDICTS: Record<string, string> = { REJECT_UNINHABITABLE: 'Do not give it. Nobody could live there' };
export const PHOTOS: Array<{ key: string; label: string; must?: boolean; hint: string }> = [
  { key: 'streetViewUrl', label: 'Street and front', must: true, hint: 'Stand across the road.' },
  { key: 'livingRoomUrl', label: 'Main room', must: true, hint: 'From the door, with the light on.' },
  { key: 'meterProofUrl', label: 'Meter', must: true, hint: 'Close enough to read the number.' },
  { key: 'waterSourceUrl', label: 'Tap running', must: true, hint: 'If nothing comes out, show the open tap.' },
  { key: 'bedroomUrl', label: 'Bedroom', hint: 'If it has one.' }, { key: 'kitchenUrl', label: 'Kitchen', hint: 'If it has one.' },
  { key: 'bathroomUrl', label: 'Toilet and bathroom', hint: 'If it has one.' }, { key: 'compoundUrl', label: 'Compound', hint: 'Optional.' }, { key: 'defectsUrl', label: 'Anything wrong', hint: 'Optional. Stains, cracks, broken things.' }
];

export interface Gps { latitude: number; longitude: number; accuracyMeters: number; capturedAt: string }
export interface Report {
  inspector: { name: string; phone: string };
  gps?: Gps;
  access?: string;
  answers?: Record<string, string>;
  photoEvidence?: Record<string, string>;
  verdict?: { recommendation?: string; notes?: string };
  submittedAt?: string;
  [section: string]: unknown;
}
const words = (v: string) => v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
/** Answers in plain words. Reports sent on the old form keep their answers in sections, so both are read. */
export const readAnswers = (r: Report): Array<{ title: string; text: string; look: boolean }> => QUESTIONS.flatMap((q) => {
  const [section, name] = q.key.split('.');
  const raw = r.answers?.[q.key] ?? (r[section] as Record<string, unknown> | undefined)?.[name];
  if (raw === undefined || raw === null || raw === '') return [];
  const found = q.options.find((o) => o.value === String(raw));
  return [{ title: q.short, text: found?.label || words(String(raw)), look: Boolean(found?.look) }];
});
export const verdictText = (v?: string) => VERDICTS.find((x) => x.value === v)?.label || (v && OLD_VERDICTS[v]) || 'No advice given';
/** The report comes from a link, not an account, so only real pictures are ever shown. */
export const readPhotos = (r: Report): Array<{ label: string; src: string }> => Object.entries(r.photoEvidence || {})
  .filter(([, src]) => typeof src === 'string' && /^(data:image\/(jpeg|png|webp);base64,|https:\/\/)/.test(src))
  .map(([key, src]) => ({ label: PHOTOS.find((p) => p.key === key)?.label || words(key.replace(/Url$/, '')), src }));
