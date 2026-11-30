import { expect, test } from 'vitest';
import type { ListingCategory } from './categorize';
import { categoryRank } from './categorize';
import type { GroupedListing } from './group-listings';
import type { Listing } from '@/types/data';
import { sortGroups } from './sort-groups';

function group(overrides: Partial<GroupedListing> & { price: number; lastChangedAt: string }): GroupedListing {
  const representative: Listing = {
    productIdentifier: 'id',
    commonName: 'Fish',
    description: '',
    productUrl: '',
    imageUrl: null,
    currency: 'USD',
    price: overrides.price,
    available: true,
    variants: [],
    listingId: 'store:id',
    storeSlug: 'store',
    storeName: 'Store',
    canonicalFishId: overrides.canonicalFishId ?? 'cf:fish',
    scientificName: null,
    firstObservedAt: '2026-01-01T00:00:00.000Z',
    lastObservedAt: '2026-01-01T00:00:00.000Z',
    lastChangedAt: overrides.lastChangedAt,
  };
  return {
    canonicalFishId: overrides.canonicalFishId ?? 'cf:fish',
    representative,
    listings: [representative],
    storeCount: 1,
    available: overrides.available ?? true,
    inStockStoreCount: 1,
  };
}

const categoryByFishId = new Map<string, ListingCategory>([
  ['cf:a', 'fish'],
  ['cf:b', 'fish'],
  ['cf:c', 'fish'],
]);

// Regression test: an earlier version applied the "recently changed"
// comparison unconditionally ahead of price, so a price sort rarely got
// to compare price at all once every group had a distinct lastChangedAt.
test('price-asc sorts purely by price, ignoring lastChangedAt', () => {
  const groups = [
    group({ canonicalFishId: 'cf:a', price: 30, lastChangedAt: '2026-11-01T00:00:00.000Z' }),
    group({ canonicalFishId: 'cf:b', price: 10, lastChangedAt: '2026-01-01T00:00:00.000Z' }),
    group({ canonicalFishId: 'cf:c', price: 20, lastChangedAt: '2026-06-01T00:00:00.000Z' }),
  ];

  const sorted = sortGroups(groups, categoryByFishId, categoryRank, 'price-asc');

  expect(sorted.map((g) => g.canonicalFishId)).toEqual(['cf:b', 'cf:c', 'cf:a']);
});

test('price-desc sorts purely by price, ignoring lastChangedAt', () => {
  const groups = [
    group({ canonicalFishId: 'cf:a', price: 30, lastChangedAt: '2026-01-01T00:00:00.000Z' }),
    group({ canonicalFishId: 'cf:b', price: 10, lastChangedAt: '2026-11-01T00:00:00.000Z' }),
    group({ canonicalFishId: 'cf:c', price: 20, lastChangedAt: '2026-06-01T00:00:00.000Z' }),
  ];

  const sorted = sortGroups(groups, categoryByFishId, categoryRank, 'price-desc');

  expect(sorted.map((g) => g.canonicalFishId)).toEqual(['cf:a', 'cf:c', 'cf:b']);
});

test('recent sorts by most-recently-changed first, falling back to price-asc on a tie', () => {
  const groups = [
    group({ canonicalFishId: 'cf:a', price: 30, lastChangedAt: '2026-01-01T00:00:00.000Z' }),
    group({ canonicalFishId: 'cf:b', price: 10, lastChangedAt: '2026-11-01T00:00:00.000Z' }),
    group({ canonicalFishId: 'cf:c', price: 20, lastChangedAt: '2026-06-01T00:00:00.000Z' }),
  ];

  const sorted = sortGroups(groups, categoryByFishId, categoryRank, 'recent');

  expect(sorted.map((g) => g.canonicalFishId)).toEqual(['cf:b', 'cf:c', 'cf:a']);
});

test('category tier and in-stock-first still take priority over the chosen sort mode', () => {
  const ranked = new Map<string, ListingCategory>([
    ['cf:fish', 'fish'],
    ['cf:snail', 'snail'],
  ]);
  const groups = [
    group({ canonicalFishId: 'cf:snail', price: 1, lastChangedAt: '2026-11-01T00:00:00.000Z' }),
    group({ canonicalFishId: 'cf:fish', price: 100, lastChangedAt: '2026-01-01T00:00:00.000Z' }),
  ];

  const sorted = sortGroups(groups, ranked, categoryRank, 'price-asc');

  expect(sorted.map((g) => g.canonicalFishId)).toEqual(['cf:fish', 'cf:snail']);
});
