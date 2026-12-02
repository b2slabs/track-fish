import { expect, test } from 'vitest';
import { describeLastChange, isRecentChange } from './change-badge';

const NOW = new Date('2026-11-26T12:00:00.000Z');

test('describeLastChange: no lastChangeType yet (old data) shows nothing', () => {
  const listing = { lastChangedAt: '2026-11-25T12:00:00.000Z' };
  expect(describeLastChange(listing, NOW)).toBeNull();
});

test('describeLastChange: a change older than the recency threshold shows nothing', () => {
  const listing = { lastChangeType: 'price-decrease' as const, lastChangedAt: '2026-11-01T12:00:00.000Z' };
  expect(describeLastChange(listing, NOW)).toBeNull();
});

test('describeLastChange: restocked within the threshold', () => {
  const listing = { lastChangeType: 'restocked' as const, lastChangedAt: '2026-11-24T12:00:00.000Z' };
  expect(describeLastChange(listing, NOW)).toBe('Restocked 2 days ago');
});

test('describeLastChange: price drop reads "Price dropped"', () => {
  const listing = { lastChangeType: 'price-decrease' as const, lastChangedAt: '2026-11-21T12:00:00.000Z' };
  expect(describeLastChange(listing, NOW)).toBe('Price dropped 5 days ago');
});

test('describeLastChange: price increase reads "Price went up", yesterday', () => {
  const listing = { lastChangeType: 'price-increase' as const, lastChangedAt: '2026-11-25T12:00:00.000Z' };
  expect(describeLastChange(listing, NOW)).toBe('Price went up yesterday');
});

test('describeLastChange: first-observed reads "New · added"', () => {
  const listing = { lastChangeType: 'first-observed' as const, lastChangedAt: '2026-11-23T12:00:00.000Z' };
  expect(describeLastChange(listing, NOW)).toBe('New · added 3 days ago');
});

test('describeLastChange: out-of-stock and variants-changed also get badges', () => {
  expect(
    describeLastChange({ lastChangeType: 'out-of-stock', lastChangedAt: '2026-11-25T12:00:00.000Z' }, NOW),
  ).toBe('Out of stock yesterday');
  expect(
    describeLastChange({ lastChangeType: 'variants-changed', lastChangedAt: '2026-11-25T12:00:00.000Z' }, NOW),
  ).toBe('Variants updated yesterday');
});

test('isRecentChange: exactly at the 14-day boundary is still recent', () => {
  const listing = { lastChangeType: 'restocked' as const, lastChangedAt: '2026-11-12T12:00:00.000Z' };
  expect(isRecentChange(listing, NOW)).toBe(true);
});

test('isRecentChange: just past the 14-day boundary is no longer recent', () => {
  const listing = { lastChangeType: 'restocked' as const, lastChangedAt: '2026-11-12T11:00:00.000Z' };
  expect(isRecentChange(listing, NOW)).toBe(false);
});
