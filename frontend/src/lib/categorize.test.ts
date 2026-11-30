import { expect, test } from 'vitest';
import { categorizeListing, categoryRank } from './categorize';

function listing(commonName: string, description = '') {
  return { commonName, description };
}

test('categorizes a genuine fish listing as fish', () => {
  expect(categorizeListing(listing('Neon Tetra'))).toBe('fish');
});

test('categorizes shrimp and other non-snail invertebrates as fish', () => {
  expect(categorizeListing(listing('Bamboo Shrimp'))).toBe('fish');
  expect(categorizeListing(listing('Hermit Crab'))).toBe('fish');
  expect(categorizeListing(listing('Frogspawn Coral'))).toBe('fish');
});

test('categorizes snails into their own tier, separate from fish', () => {
  expect(categorizeListing(listing('Mystery Snail'))).toBe('snail');
  expect(categorizeListing(listing('Nerite Snail'))).toBe('snail');
  expect(categorizeListing(listing('Assassin Snail'))).toBe('snail');
});

test('categorizes a plant listing as plant', () => {
  expect(categorizeListing(listing('Amazon Sword Plant'))).toBe('plant');
});

test('categorizes an accessory/junk listing as other', () => {
  expect(categorizeListing(listing('Item Customizations'))).toBe('other');
  expect(categorizeListing(listing('Reverse Osmosis Water'))).toBe('other');
});

test('a themed container product is classified as other, not the themed species', () => {
  expect(categorizeListing(listing('Betta Cup'))).toBe('other');
  expect(categorizeListing(listing('Betta Bowl'))).toBe('other');
});

test('a branded novelty item themed around a store name is classified as other', () => {
  expect(categorizeListing(listing('The Wet Spot Tropical Fish® Condom'))).toBe('other');
});

test('shipping/net accessories are classified as other, including plurals', () => {
  expect(categorizeListing(listing('Fish Nets'))).toBe('other');
  expect(categorizeListing(listing('4" Fish Bags - 4" x 16" x .003 - Heavy Duty Bags'))).toBe('other');
  expect(categorizeListing(listing('Filter Wool'))).toBe('other');
});

test('a branded treatment themed around a species name is classified as other', () => {
  expect(categorizeListing(listing('Aquarium Solutions Betta Revive 0.08 oz'))).toBe('other');
});

test('a bulk-fish listing packaged in a bag is still classified as fish, not other', () => {
  expect(categorizeListing(listing('Bag of Danios'))).toBe('fish');
  expect(categorizeListing(listing('Bag of Loaches'))).toBe('fish');
  expect(categorizeListing(listing('Bag of Schooling Fish'))).toBe('fish');
});

test('category rank orders fish above snail above plant above other', () => {
  expect(categoryRank('fish')).toBeLessThan(categoryRank('snail'));
  expect(categoryRank('snail')).toBeLessThan(categoryRank('plant'));
  expect(categoryRank('plant')).toBeLessThan(categoryRank('other'));
});
