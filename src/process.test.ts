import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { processStoreRun, type StoreConfig } from './process.js';
import { readIndexFile, readHistoryFile } from './lib/data-branch.js';
import type { CanonicalFishHistory } from './types/listing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(__dirname, 'lib/__fixtures__/shopify-sample.json');
const rawFixture = JSON.parse(readFileSync(fixturePath, 'utf-8'));

const store: StoreConfig = {
  name: 'Aquatic Arts',
  slug: 'aquatic-arts',
  domain: 'aquaticarts.com',
  platform: 'shopify',
};

function withTempDataDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(tmpdir(), 'track-fish-process-test-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function cloneRaw(): typeof rawFixture {
  return JSON.parse(JSON.stringify(rawFixture));
}

test('first run: every Listing is a Change Event tagged first-observed, index.json is populated', () => {
  withTempDataDir((dataDir) => {
    const result = processStoreRun({
      store,
      rawData: cloneRaw(),
      dataDir,
      now: new Date('2026-11-18T00:00:00.000Z'),
    });

    assert.equal(result.accepted, true);
    assert.equal(result.listingCount, 4);
    assert.equal(result.changeCount, 4);
    assert.equal(result.unchangedCount, 0);

    const index = readIndexFile(dataDir);
    assert.equal(index.listings.length, 4);
    assert.equal(index.stores['aquatic-arts'].lastSuccessfulListingCount, 4);

    const guppy = index.listings.find((l) => l.productIdentifier === '15109197660527')!;
    assert.equal(guppy.firstObservedAt, '2026-11-18T00:00:00.000Z');
    assert.equal(guppy.lastObservedAt, '2026-11-18T00:00:00.000Z');

    const history = readHistoryFile(dataDir, guppy.canonicalFishId)!;
    assert.equal(history.events.length, 1);
    assert.equal(history.events[0].type, 'change');
    assert.deepEqual(history.events[0].changedFields, ['first-observed']);
    assert.equal(
      history.listings.find((l) => l.listingId === guppy.listingId)?.lastCheckedAt,
      '2026-11-18T00:00:00.000Z'
    );
  });
});

test('second run with no real-world change: no new events, lastCheckedAt advances, firstObservedAt is preserved', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });
    const second = processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-19T00:00:00.000Z') });

    assert.equal(second.changeCount, 0);
    assert.equal(second.unchangedCount, 4);

    const index = readIndexFile(dataDir);
    const guppy = index.listings.find((l) => l.productIdentifier === '15109197660527')!;
    assert.equal(guppy.firstObservedAt, '2026-11-18T00:00:00.000Z');
    assert.equal(guppy.lastObservedAt, '2026-11-19T00:00:00.000Z');

    const history = readHistoryFile(dataDir, guppy.canonicalFishId)!;
    // No Heartbeat event was appended -- still just the one first-observed
    // Change Event -- but lastCheckedAt on the Listing metadata advanced.
    assert.equal(history.events.length, 1);
    assert.equal(
      history.listings.find((l) => l.listingId === guppy.listingId)?.lastCheckedAt,
      '2026-11-19T00:00:00.000Z'
    );
  });
});

test('second run with a real price change and a restock: those Listings get Change Events, the rest just advance lastCheckedAt', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });

    const changedRaw = cloneRaw();
    // Peugeot Tetra: price increase on its first variant.
    changedRaw.products[0].variants[0].price = '79.99';
    // Chinese Hillstream Loach: restocked.
    changedRaw.products[1].variants[0].available = true;

    const second = processStoreRun({ store, rawData: changedRaw, dataDir, now: new Date('2026-11-19T00:00:00.000Z') });

    assert.equal(second.changeCount, 2);
    assert.equal(second.unchangedCount, 2);

    // "Peugeot Tetra (Hyphessobrycon peugeoti)" has an extractable
    // scientific name, so its Canonical Fish id is derived from that
    // (see issue #3 / src/lib/canonical-fish.ts), not from its own
    // productIdentifier.
    const tetraHistory = readHistoryFile(dataDir, 'cf:sci:hyphessobrycon-peugeoti') as CanonicalFishHistory;
    assert.equal(tetraHistory.events[1].type, 'change');
    // The variant price bump moves both the Listing-level price and the
    // variant itself, so both fields are flagged as changed.
    assert.deepEqual(tetraHistory.events[1].changedFields, ['price', 'variants']);
    assert.equal(tetraHistory.events[1].price, 79.99);

    const loachHistory = readHistoryFile(dataDir, 'cf:sci:pseudogastromyzon-myersi') as CanonicalFishHistory;
    assert.equal(loachHistory.events[1].type, 'change');
    // The loach has a single variant, so restocking it flips both the
    // Listing-level availability and that one variant's own state.
    assert.deepEqual(loachHistory.events[1].changedFields, ['available', 'variants']);
    assert.equal(loachHistory.events[1].available, true);

    // Unaffected listings got no new event at all -- just an advanced
    // lastCheckedAt on their history-file Listing metadata.
    // "Blue Tail Goodeid" carries a detected "blue" variety (issue #34),
    // so its id is suffixed accordingly.
    const goodeidHistory = readHistoryFile(dataDir, 'cf:sci:ataeniobius-toweri:blue') as CanonicalFishHistory;
    assert.equal(goodeidHistory.events.length, 1);
    assert.equal(goodeidHistory.listings[0].lastCheckedAt, '2026-11-19T00:00:00.000Z');
  });
});

test('lastChangedAt only advances on a real change, not on every observation', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });
    processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-19T00:00:00.000Z') });

    const changedRaw = cloneRaw();
    changedRaw.products[0].variants[0].price = '79.99';
    processStoreRun({ store, rawData: changedRaw, dataDir, now: new Date('2026-11-20T00:00:00.000Z') });

    const index = readIndexFile(dataDir);

    const tetra = index.listings.find((l) => l.productIdentifier === rawFixture.products[0].id.toString())!;
    assert.equal(tetra.lastObservedAt, '2026-11-20T00:00:00.000Z');
    // The price change happened on the third run, so lastChangedAt jumps
    // straight there -- not the second run's unchanged re-observation.
    assert.equal(tetra.lastChangedAt, '2026-11-20T00:00:00.000Z');

    const guppy = index.listings.find((l) => l.productIdentifier === '15109197660527')!;
    assert.equal(guppy.lastObservedAt, '2026-11-20T00:00:00.000Z');
    // Never changed after its first observation -- lastChangedAt stays
    // pinned to the run it was first seen in, even though lastObservedAt
    // has advanced twice since.
    assert.equal(guppy.lastChangedAt, '2026-11-18T00:00:00.000Z');
  });
});

test('lastChangeType classifies the last real change, and carries through unchanged runs (issue #140)', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });

    const changedRaw = cloneRaw();
    // Peugeot Tetra: price increase.
    changedRaw.products[0].variants[0].price = '79.99';
    // Chinese Hillstream Loach: restocked.
    changedRaw.products[1].variants[0].available = true;
    processStoreRun({ store, rawData: changedRaw, dataDir, now: new Date('2026-11-19T00:00:00.000Z') });

    const index = readIndexFile(dataDir);

    const tetra = index.listings.find((l) => l.productIdentifier === rawFixture.products[0].id.toString())!;
    assert.equal(tetra.lastChangeType, 'price-increase');

    const loach = index.listings.find((l) => l.productIdentifier === rawFixture.products[1].id.toString())!;
    assert.equal(loach.lastChangeType, 'restocked');

    // Guppy was observed again, unchanged -- lastChangeType stays whatever
    // it was first set to (first-observed), same as lastChangedAt.
    const guppy = index.listings.find((l) => l.productIdentifier === '15109197660527')!;
    assert.equal(guppy.lastChangeType, 'first-observed');

    // A further unchanged run must not clear lastChangeType away.
    processStoreRun({ store, rawData: changedRaw, dataDir, now: new Date('2026-11-20T00:00:00.000Z') });
    const indexAfter = readIndexFile(dataDir);
    const tetraAfter = indexAfter.listings.find((l) => l.productIdentifier === rawFixture.products[0].id.toString())!;
    assert.equal(tetraAfter.lastChangeType, 'price-increase');
  });
});

function cloneRawWithLoachAvailable(): typeof rawFixture {
  const raw = cloneRaw();
  raw.products[1].variants[0].available = true; // Chinese Hillstream Loach starts in stock
  return raw;
}

test('issue #113: a change preceded by confirmed-unchanged days stamps confirmedSameUntil with the last such date', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRawWithLoachAvailable(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });
    // Two unchanged runs in between -- each just advances lastCheckedAt,
    // no new event (issue #81) -- before the real change on day 4.
    processStoreRun({ store, rawData: cloneRawWithLoachAvailable(), dataDir, now: new Date('2026-11-19T00:00:00.000Z') });
    processStoreRun({ store, rawData: cloneRawWithLoachAvailable(), dataDir, now: new Date('2026-11-20T00:00:00.000Z') });

    const changedRaw = cloneRawWithLoachAvailable();
    changedRaw.products[1].variants[0].available = false; // goes out of stock

    processStoreRun({ store, rawData: changedRaw, dataDir, now: new Date('2026-11-21T00:00:00.000Z') });

    const loachHistory = readHistoryFile(dataDir, 'cf:sci:pseudogastromyzon-myersi') as CanonicalFishHistory;
    assert.equal(loachHistory.events.length, 2);
    assert.equal(loachHistory.events[0].confirmedSameUntil, undefined); // first-observed: nothing to compare against
    // The real change event's confirmedSameUntil reflects the LAST
    // confirmed-unchanged check (Nov 20), not the change's own date (Nov 21)
    // nor the original first-observed date (Nov 18).
    assert.equal(loachHistory.events[1].confirmedSameUntil, '2026-11-20T00:00:00.000Z');
  });
});

test('issue #113: a change with no intervening confirmed-unchanged day gets no confirmedSameUntil', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRawWithLoachAvailable(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });

    const changedRaw = cloneRawWithLoachAvailable();
    changedRaw.products[1].variants[0].available = false;
    processStoreRun({ store, rawData: changedRaw, dataDir, now: new Date('2026-11-19T00:00:00.000Z') });

    const loachHistory = readHistoryFile(dataDir, 'cf:sci:pseudogastromyzon-myersi') as CanonicalFishHistory;
    assert.equal(loachHistory.events.length, 2);
    assert.equal(loachHistory.events[1].confirmedSameUntil, undefined);
  });
});

test('a Listing that vanishes from the catalog stays in index.json, unchanged, instead of being removed', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });

    const shrunkRaw = cloneRaw();
    shrunkRaw.products = shrunkRaw.products.filter((p: { id: number }) => p.id !== 4741462790); // drop the loach, 4 -> 3 (25%, within tolerance)
    const result = processStoreRun({ store, rawData: shrunkRaw, dataDir, now: new Date('2026-11-19T00:00:00.000Z') });

    assert.equal(result.accepted, true);
    assert.equal(result.listingCount, 3);

    const index = readIndexFile(dataDir);
    assert.equal(index.listings.length, 4); // the vanished Listing is still here
    const loach = index.listings.find((l) => l.productIdentifier === '4741462790')!;
    assert.ok(loach, 'vanished Listing should remain in index.json');
    // Its lastObservedAt is stale -- from the run where it was last actually seen.
    assert.equal(loach.lastObservedAt, '2026-11-18T00:00:00.000Z');

    // No new history event was written for it (it was not observed this run).
    const history = readHistoryFile(dataDir, loach.canonicalFishId)!;
    assert.equal(history.events.length, 1);
  });
});

test('safety net rejects a run whose parsed Listing count drops more than 50%, and leaves prior state untouched', () => {
  withTempDataDir((dataDir) => {
    processStoreRun({ store, rawData: cloneRaw(), dataDir, now: new Date('2026-11-18T00:00:00.000Z') });

    const shrunkRaw = { products: rawFixture.products.slice(0, 1) }; // 4 -> 1, a 75% drop
    const result = processStoreRun({ store, rawData: shrunkRaw, dataDir, now: new Date('2026-11-19T00:00:00.000Z') });

    assert.equal(result.accepted, false);
    assert.match(result.rejectionReason ?? '', /50%/);

    // index.json must be untouched by the rejected run.
    const index = readIndexFile(dataDir);
    assert.equal(index.listings.length, 4);
    assert.equal(index.stores['aquatic-arts'].lastSuccessfulListingCount, 4);
  });
});
