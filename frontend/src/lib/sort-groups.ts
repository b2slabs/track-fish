import type { SortOrder } from '@/components/FilterBar';
import type { ListingCategory } from './categorize';
import type { GroupedListing } from './group-listings';

/**
 * Sorts browse-page groups by: category tier, then in-stock-first, then
 * the user's chosen `sort` mode. `sort` is a mutually exclusive mode, not
 * a tiebreaker stacked ahead of price — `'recent'` ranks by most-recently-
 * changed `lastChangedAt` first (falling back to price-asc as its own
 * tiebreaker), while `'price-asc'`/`'price-desc'` rank purely by price.
 * Regression guard: an earlier version applied recency ahead of price
 * unconditionally, which meant a price sort rarely got to compare price
 * at all once every group had a distinct `lastChangedAt`.
 */
export function sortGroups(
  groups: GroupedListing[],
  categoryByFishId: Map<string, ListingCategory>,
  categoryRank: (category: ListingCategory) => number,
  sort: SortOrder,
): GroupedListing[] {
  return [...groups].sort((a, b) => {
    const rankDiff =
      categoryRank(categoryByFishId.get(a.canonicalFishId)!) -
      categoryRank(categoryByFishId.get(b.canonicalFishId)!);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    if (a.available !== b.available) {
      return a.available ? -1 : 1;
    }
    if (sort === 'recent') {
      const recencyDiff =
        new Date(b.representative.lastChangedAt).getTime() -
        new Date(a.representative.lastChangedAt).getTime();
      return recencyDiff !== 0 ? recencyDiff : a.representative.price - b.representative.price;
    }
    return sort === 'price-asc'
      ? a.representative.price - b.representative.price
      : b.representative.price - a.representative.price;
  });
}
