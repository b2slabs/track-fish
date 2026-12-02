import { formatRelativeTime } from './format';
import type { LastChangeType } from '@/types/data';

/**
 * How far back a change is still worth flagging on the browse card
 * (issue #140). The "Recently changed" sort mode ranks the whole catalog
 * by `lastChangedAt`, but most of it changed too long ago to be news to a
 * shopper scanning the grid today -- showing a badge on every card
 * regardless of age would just be restating the sort order in words. 14
 * days is roughly "since my last couple of visits to this site", chosen
 * the same way `listing-freshness.ts`'s staleness threshold was: a round
 * number with no data behind it yet, easy to tune later if it's wrong.
 */
const RECENT_CHANGE_THRESHOLD_MS = 14 * 24 * 60 * 60 * 1000;

/** The subset of `Listing` `describeLastChange` needs. */
export interface ChangeBadgeListing {
  lastChangeType?: LastChangeType;
  lastChangedAt: string;
}

/**
 * True when a Listing's last change is recent enough to flag on its
 * browse card -- exported separately from `describeLastChange` (issue
 * #124) so Problem 3's "recently restocked" / "recently changed" browse
 * filters can reuse the exact same recency rule the badge itself uses,
 * instead of each re-deriving its own threshold check that could drift
 * out of sync with what the card actually displays.
 */
export function isRecentChange(listing: ChangeBadgeListing, now: Date = new Date()): boolean {
  if (!listing.lastChangeType) return false;
  const changedAt = new Date(listing.lastChangedAt).getTime();
  if (Number.isNaN(changedAt)) return false;
  return now.getTime() - changedAt <= RECENT_CHANGE_THRESHOLD_MS;
}

/**
 * Human-readable "what changed, how recently" badge text for a browse
 * card (issue #140) -- e.g. "Restocked 2 days ago", "Price dropped 5 days
 * ago", "New · added 3 days ago" -- or `null` when there's nothing to flag
 * (no `lastChangeType` yet, or the change is older than
 * `isRecentChange`'s threshold). Deliberately keyed off the SAME
 * `lastChangeType`/`lastChangedAt` fields the "Recently changed" sort mode
 * already ranks by, so the badge always agrees with why a card is sitting
 * where it is in that sort order.
 */
export function describeLastChange(listing: ChangeBadgeListing, now: Date = new Date()): string | null {
  if (!isRecentChange(listing, now)) return null;
  const relative = formatRelativeTime(listing.lastChangedAt, now);
  switch (listing.lastChangeType) {
    case 'first-observed':
      return `New · added ${relative}`;
    case 'restocked':
      return `Restocked ${relative}`;
    case 'out-of-stock':
      return `Out of stock ${relative}`;
    case 'price-decrease':
      return `Price dropped ${relative}`;
    case 'price-increase':
      return `Price went up ${relative}`;
    case 'variants-changed':
      return `Variants updated ${relative}`;
    default:
      return null;
  }
}
