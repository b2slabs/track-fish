import { Loader2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { FilterBar, type FilterState } from '@/components/FilterBar';
import { LastUpdated } from '@/components/LastUpdated';
import { ListingCard } from '@/components/ListingCard';
import { Skeleton } from '@/components/ui/skeleton';
import { useIndex } from '@/hooks/useIndex';
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll';
import { categorizeListing, categoryRank } from '@/lib/categorize';
import { isRecentChange } from '@/lib/change-badge';
import { groupListingsByCanonicalFish } from '@/lib/group-listings';
import { displayListingStatus } from '@/lib/listing-freshness';
import { selectPrimaryListing } from '@/lib/select-primary-image';
import { sortGroups } from '@/lib/sort-groups';

const PAGE_SIZE = 24;

const DEFAULT_FILTERS: FilterState = {
  search: '',
  storeSlug: 'all',
  availability: 'all',
  changeFilter: 'all',
  sort: 'price-asc',
};

export function BrowsePage() {
  const { data: index, loading, error } = useIndex();
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Store/availability filters run on individual Listings, same as before
  // grouping was introduced. Filtering is intentionally done BEFORE grouping
  // (not after) — see group-listings.ts — so e.g. a store filter naturally
  // keeps a grouped card iff at least one of its Listings is from that
  // Store, without any group-aware filter logic of its own.
  //
  // Search is the one exception, and deliberately so (issue #74): a plain
  // per-Listing commonName filter applied before grouping — the same
  // pattern used for store/availability — looked right but wasn't, because
  // different Stores title the exact same Canonical Fish differently. See
  // the comment inside the `search` branch below for the full story.
  const filteredListings = useMemo(() => {
    if (!index) return [];
    const search = filters.search.trim().toLowerCase();
    let listings = index.listings;

    if (search) {
      // Match at the Canonical Fish level, not per-Listing (issue #74:
      // "Cory Hastatus" showed "In stock 1/3 stores" via search, when the
      // real count is 2/4). Different Stores title the same Canonical Fish
      // differently — e.g. one Store's Listing is "Cory Hastatus" while
      // another's is just "Tail Spot Pygmy Cory", no "hastatus" in sight —
      // so filtering individual Listings by their own commonName before
      // grouping silently dropped a Store's Listing whenever that Store's
      // title happened not to use the searched word, even though another
      // Listing sharing the exact same canonicalFishId matched. Since
      // group-listings.ts derives storeCount/inStockStoreCount only from
      // the Listings that survive this filter, that under-filtering showed
      // up downstream as an undercounted badge. Fix: first find every
      // canonicalFishId with at least one matching Listing, then keep ALL
      // Listings sharing one of those ids — so the group a card renders
      // from still contains every real Store carrying that fish, exactly
      // like the store filter already does for store-level filtering (see
      // module doc above).
      const matchingFishIds = new Set(
        listings
          .filter((l) => l.commonName.toLowerCase().includes(search))
          .map((l) => l.canonicalFishId),
      );
      listings = listings.filter((l) => matchingFishIds.has(l.canonicalFishId));
    }
    if (filters.storeSlug !== 'all') {
      listings = listings.filter((l) => l.storeSlug === filters.storeSlug);
    }
    if (filters.availability !== 'all') {
      const wantAvailable = filters.availability === 'available';
      // issue #86: the availability filter must agree with what the card
      // itself displays — a stale or $0.00-placeholder-priced Listing
      // should never show up under "Available" just because its own raw
      // `available` flag still says true.
      const now = new Date();
      listings = listings.filter(
        (l) => displayListingStatus(l, index.stores, now).available === wantAvailable,
      );
    }

    // issue #140 (problem 3): same per-Listing-before-grouping approach as
    // store/availability above, applied to `lastChangeType`/`lastChangedAt`
    // (see `change-badge.ts`'s `isRecentChange` -- the exact same recency
    // rule the browse card's own badge uses, so a card showing up under
    // e.g. "Recently restocked" always also carries that badge). Unlike
    // search, this doesn't need the group-level "match any Listing sharing
    // this canonicalFishId" treatment -- a group's `representative` is
    // chosen by group-listings.ts from the Listings that already survived
    // this filter, so filtering individual Listings here naturally keeps
    // whichever Stores' Listings actually changed.
    if (filters.changeFilter !== 'all') {
      const now = new Date();
      listings = listings.filter((l) => {
        if (!isRecentChange(l, now)) return false;
        if (filters.changeFilter === 'new') return l.lastChangeType === 'first-observed';
        if (filters.changeFilter === 'restocked') return l.lastChangeType === 'restocked';
        return l.lastChangeType === 'price-increase' || l.lastChangeType === 'price-decrease';
      });
    }

    return listings;
  }, [index, filters.search, filters.storeSlug, filters.availability, filters.changeFilter]);

  // One card per Canonical Fish (issue #20): group the filtered Listings by
  // canonicalFishId, then sort groups by:
  //   1. category tier (issue #54) — fish above snails above plants,
  //      derived from the group's representative Listing since that's the
  //      same Listing already driving the card's name/price/image. This
  //      runs ahead of availability/price so a cheap, in-stock accessory
  //      (e.g. "Item Customizations" $0.01) can never outrank a genuine
  //      fish the way it could before this sort key existed. `other`-tier
  //      groups never reach this sort at all — see the filter below.
  //   2. in-stock first (regardless of sort direction) within a tier,
  //   3. the user's chosen sort within an availability tier: price
  //      (low-to-high or high-to-low) or "Recently changed" — the latter
  //      ranks by most-recently-changed `lastChangedAt` first, falling
  //      back to price-asc as its own tiebreaker. These are mutually
  //      exclusive sort *modes*, not stacked tiebreakers — recency isn't
  //      silently applied ahead of a chosen price sort, or price sort
  //      would barely ever get to compare price at all.
  // This same pipeline runs for both the default browse order and search
  // results, since search only affects `filteredListings` upstream — so
  // tiering applies identically either way.
  const groups = useMemo(() => {
    if (!index) return [];
    const grouped = groupListingsByCanonicalFish(filteredListings, index.stores);
    // Precompute each group's category rank once (O(n)) instead of calling
    // the (string-scanning, description-fallback) categorizeListing() twice
    // per comparison inside the sort below — a plain Array.sort comparator
    // runs O(n log n) times, which turned "re-sort ~8k groups on every
    // BrowsePage mount" into a multi-second cost on its own, independent of
    // and in addition to the index.json fetch/parse cost fixed by caching
    // in useIndex (issue #60).
    const categoryByFishId = new Map<string, ReturnType<typeof categorizeListing>>();
    for (const group of grouped) {
      categoryByFishId.set(group.canonicalFishId, categorizeListing(group.representative));
    }
    // Accessories, fees, and other non-livestock/plant junk never belong
    // on the browse page at all — unlike fish/snail/plant, this tier isn't
    // just sorted last, it's excluded outright (issue #130).
    const livestockOrPlant = grouped.filter(
      (group) => categoryByFishId.get(group.canonicalFishId) !== 'other',
    );
    return sortGroups(livestockOrPlant, categoryByFishId, categoryRank, filters.sort);
  }, [filteredListings, filters.sort, index]);

  function handleFilterChange(next: FilterState) {
    setFilters(next);
    setVisibleCount(PAGE_SIZE);
  }

  const hasMore = visibleCount < groups.length;

  const loadMore = useCallback(() => {
    setVisibleCount((c) => Math.min(c + PAGE_SIZE, groups.length));
  }, [groups.length]);

  const { sentinelRef, isLoadingMore } = useInfiniteScroll({
    hasMore,
    onLoadMore: loadMore,
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <header className="mb-6 space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Track Fish</h1>
        <p className="text-muted-foreground">
          Browse fish tracked across aquarium stores, with price and availability history.
        </p>
      </header>

      {loading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-80 w-full" />
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Failed to load live data from the <code>data</code> branch: {error}
        </div>
      )}

      {index && (
        <>
          <div className="mb-6 rounded-lg border bg-card p-4">
            <FilterBar stores={index.stores} value={filters} onChange={handleFilterChange} />
          </div>

          <p className="mb-4 text-sm text-muted-foreground">
            {groups.length} {groups.length === 1 ? 'fish matches' : 'fish match'}
          </p>

          {groups.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground">No fish match your filters.</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {groups.slice(0, visibleCount).map((group) => (
                  <ListingCard
                    key={group.canonicalFishId}
                    listing={group.representative}
                    storeCount={group.storeCount}
                    available={group.available}
                    inStockStoreCount={group.inStockStoreCount}
                    imageUrl={selectPrimaryListing(group.listings)?.imageUrl}
                  />
                ))}
              </div>
              {hasMore && (
                <div ref={sentinelRef} className="mt-8 flex justify-center py-4">
                  {isLoadingMore && (
                    <span role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Loading more…
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}

      {index && (
        <footer className="mt-10 border-t pt-4">
          <LastUpdated index={index} />
        </footer>
      )}
    </div>
  );
}
