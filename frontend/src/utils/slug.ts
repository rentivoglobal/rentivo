/** Web addresses for homes. The id at the end keeps two homes with the same title apart. */

export function slugifyPropertyTitle(title: string): string {
  if (!title) return '';
  return title
    .toLowerCase()
    .trim()
    .replace(/['’"]/g, '') // remove quotes/apostrophes
    .replace(/[^a-z0-9]+/g, '-') // replace non-alphanumeric with hyphens
    .replace(/^-+|-+$/g, ''); // strip leading/trailing hyphens
}

export function getListingPath(listing: { title: string; id?: string }): string {
  const slug = slugifyPropertyTitle(listing.title) || 'home';
  return listing.id ? `/property/${slug}-${listing.id}` : `/property/${slug}`;
}

export const listingIdFrom = (address: string): string | null => address.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)?.[0] || null;
