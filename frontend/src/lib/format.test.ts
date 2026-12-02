import { expect, test } from 'vitest';
import { formatRelativeTime } from './format';

const NOW = new Date('2026-11-26T12:00:00.000Z');

test('formatRelativeTime: the same calendar day reads as today', () => {
  expect(formatRelativeTime('2026-11-26T01:00:00.000Z', NOW)).toBe('today');
});

test('formatRelativeTime: the previous calendar day reads as yesterday, even close to midnight', () => {
  expect(formatRelativeTime('2026-11-25T23:30:00.000Z', NOW)).toBe('yesterday');
});

test('formatRelativeTime: buckets by calendar day, not a raw 24h divide', () => {
  // Only 13 hours before NOW, but crosses a calendar-day boundary -- still
  // "yesterday", not "0 days ago".
  expect(formatRelativeTime('2026-11-25T23:00:00.000Z', NOW)).toBe('yesterday');
});

test('formatRelativeTime: several days back reads as "N days ago"', () => {
  expect(formatRelativeTime('2026-11-21T12:00:00.000Z', NOW)).toBe('5 days ago');
});

test('formatRelativeTime: a future or malformed-into-"now" timestamp never reads as negative days', () => {
  expect(formatRelativeTime('2026-11-27T12:00:00.000Z', NOW)).toBe('today');
});

test('formatRelativeTime: an unparseable timestamp is returned as-is', () => {
  expect(formatRelativeTime('not-a-date', NOW)).toBe('not-a-date');
});
