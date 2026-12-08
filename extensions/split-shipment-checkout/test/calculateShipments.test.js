import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateShipments,
  isEligiblePhysicalLine,
  MAX_UNITS_PER_SHIPMENT,
} from '../src/calculateShipments.js';

function makeLine({
  id = 'gid://shopify/CartLine/1',
  title = 'Test Product',
  subtitle = 'Default',
  requiresShipping = true,
  quantity = 1,
  imageUrl = 'https://cdn.shopify.com/example.jpg',
  altText = 'Product image',
  selectedOptions = [],
} = {}) {
  return {
    id,
    quantity,
    merchandise: {
      id: `gid://shopify/ProductVariant/${id}`,
      type: 'variant',
      title,
      subtitle,
      requiresShipping,
      selectedOptions,
      image: imageUrl ? {url: imageUrl, altText} : undefined,
    },
  };
}

describe('MAX_UNITS_PER_SHIPMENT', () => {
  it('is set to 4', () => {
    assert.equal(MAX_UNITS_PER_SHIPMENT, 4);
  });
});

describe('isEligiblePhysicalLine', () => {
  it('returns true for physical lines with positive quantity', () => {
    assert.equal(isEligiblePhysicalLine(makeLine({requiresShipping: true, quantity: 1})), true);
  });

  it('returns false for digital lines', () => {
    assert.equal(isEligiblePhysicalLine(makeLine({requiresShipping: false, quantity: 3})), false);
  });

  it('returns false for zero or negative quantities and invalid inputs', () => {
    assert.equal(isEligiblePhysicalLine(makeLine({quantity: 0})), false);
    assert.equal(isEligiblePhysicalLine(makeLine({quantity: -2})), false);
    assert.equal(isEligiblePhysicalLine(null), false);
    assert.equal(isEligiblePhysicalLine(undefined), false);
  });
});

describe('calculateShipments - quantity scenarios', () => {
  it('returns empty allocation for an empty cart (0 units)', () => {
    const result = calculateShipments([]);
    assert.equal(result.totalUnits, 0);
    assert.equal(result.totalShipments, 0);
    assert.equal(result.isSplit, false);
    assert.deepEqual(result.shipments, []);
  });

  const singleLineCases = [
    {qty: 1, expectedTotals: [1], expectedSplit: false},
    {qty: 2, expectedTotals: [2], expectedSplit: false},
    {qty: 3, expectedTotals: [3], expectedSplit: false},
    {qty: 4, expectedTotals: [4], expectedSplit: false},
    {qty: 5, expectedTotals: [4, 1], expectedSplit: true},
    {qty: 8, expectedTotals: [4, 4], expectedSplit: true},
    {qty: 9, expectedTotals: [4, 4, 1], expectedSplit: true},
    {qty: 12, expectedTotals: [4, 4, 4], expectedSplit: true},
  ];

  for (const {qty, expectedTotals, expectedSplit} of singleLineCases) {
    it(`allocates quantity ${qty} into [${expectedTotals.join(', ')}]`, () => {
      const result = calculateShipments([makeLine({quantity: qty})]);
      assert.equal(result.totalUnits, qty);
      assert.equal(result.totalShipments, expectedTotals.length);
      assert.equal(result.isSplit, expectedSplit);
      assert.deepEqual(
        result.shipments.map((s) => s.totalUnits),
        expectedTotals,
      );
      for (const shipment of result.shipments) {
        assert.ok(shipment.totalUnits <= MAX_UNITS_PER_SHIPMENT);
      }
    });
  }
});

describe('calculateShipments - mixed products & dynamic updates', () => {
  it('allocates mixed products 3 + 4 + 2 into 4 + 4 + 1', () => {
    const lines = [
      makeLine({id: 'line-a', title: 'Product A', quantity: 3}),
      makeLine({id: 'line-b', title: 'Product B', quantity: 4}),
      makeLine({id: 'line-c', title: 'Product C', quantity: 2}),
    ];

    const result = calculateShipments(lines);
    assert.equal(result.totalUnits, 9);
    assert.deepEqual(
      result.shipments.map((s) => s.totalUnits),
      [4, 4, 1],
    );

    assert.deepEqual(
      result.shipments[0].items.map((i) => [i.title, i.allocatedQuantity]),
      [
        ['Product A', 3],
        ['Product B', 1],
      ],
    );
    assert.deepEqual(
      result.shipments[1].items.map((i) => [i.title, i.allocatedQuantity]),
      [
        ['Product B', 3],
        ['Product C', 1],
      ],
    );
    assert.deepEqual(
      result.shipments[2].items.map((i) => [i.title, i.allocatedQuantity]),
      [['Product C', 1]],
    );
  });

  it('combines mixed products 2 + 2 into a single shipment of 4', () => {
    const lines = [
      makeLine({id: 'line-1', title: 'Shirt', quantity: 2}),
      makeLine({id: 'line-2', title: 'Hat', quantity: 2}),
    ];
    const result = calculateShipments(lines);
    assert.deepEqual(
      result.shipments.map((s) => s.totalUnits),
      [4],
    );
    assert.equal(result.isSplit, false);
  });

  it('allocates mixed products 4 + 4 into two shipments of 4 + 4', () => {
    const lines = [
      makeLine({id: 'line-1', title: 'Shirt', quantity: 4}),
      makeLine({id: 'line-2', title: 'Hat', quantity: 4}),
    ];
    const result = calculateShipments(lines);
    assert.deepEqual(
      result.shipments.map((s) => s.totalUnits),
      [4, 4],
    );
    assert.equal(result.isSplit, true);
  });

  it('recalculates when quantity increases (4 -> 5), decreases (9 -> 4), or product is removed', () => {
    const initial = calculateShipments([makeLine({id: 'line-1', quantity: 4})]);
    assert.deepEqual(
      initial.shipments.map((s) => s.totalUnits),
      [4],
    );

    const increased = calculateShipments([makeLine({id: 'line-1', quantity: 5})]);
    assert.deepEqual(
      increased.shipments.map((s) => s.totalUnits),
      [4, 1],
    );

    const fromNine = calculateShipments([
      makeLine({id: 'line-1', quantity: 5}),
      makeLine({id: 'line-2', quantity: 4}),
    ]);
    assert.deepEqual(
      fromNine.shipments.map((s) => s.totalUnits),
      [4, 4, 1],
    );

    const removedLine = calculateShipments([makeLine({id: 'line-2', quantity: 4})]);
    assert.deepEqual(
      removedLine.shipments.map((s) => s.totalUnits),
      [4],
    );
  });
});

describe('calculateShipments - filtering, metadata, immutability, and delivery groups', () => {
  it('excludes digital / non-shippable products', () => {
    const lines = [
      makeLine({id: 'digital-1', title: 'E-Book', requiresShipping: false, quantity: 10}),
      makeLine({id: 'phys-1', title: 'Mug', requiresShipping: true, quantity: 3}),
    ];
    const result = calculateShipments(lines);
    assert.equal(result.totalUnits, 3);
    assert.deepEqual(
      result.shipments.map((s) => s.totalUnits),
      [3],
    );
    assert.equal(result.shipments[0].items.length, 1);
    assert.equal(result.shipments[0].items[0].title, 'Mug');

    const onlyDigital = calculateShipments([
      makeLine({id: 'digital-only', requiresShipping: false, quantity: 5}),
    ]);
    assert.equal(onlyDigital.totalUnits, 0);
    assert.equal(onlyDigital.shipments.length, 0);
  });

  it('keeps multiple variants of the same product distinguishable', () => {
    const lines = [
      makeLine({id: 'var-small', title: 'T-Shirt', subtitle: 'Small / Blue', quantity: 3}),
      makeLine({id: 'var-large', title: 'T-Shirt', subtitle: 'Large / Red', quantity: 3}),
    ];
    const result = calculateShipments(lines);
    assert.deepEqual(
      result.shipments.map((s) => s.totalUnits),
      [4, 2],
    );
    assert.equal(result.shipments[0].items[0].variantTitle, 'Small / Blue');
    assert.equal(result.shipments[0].items[1].variantTitle, 'Large / Red');
    assert.equal(result.shipments[1].items[0].variantTitle, 'Large / Red');
  });

  it('handles missing optional metadata gracefully and never mutates input lines', () => {
    const rawLine = Object.freeze({
      id: 'line-minimal',
      quantity: 2,
      merchandise: Object.freeze({
        id: 'variant-1',
        requiresShipping: true,
        title: 'Minimal Item',
      }),
    });
    const lines = Object.freeze([rawLine]);

    const result = calculateShipments(lines);
    assert.equal(result.totalUnits, 2);
    assert.equal(result.shipments[0].items[0].title, 'Minimal Item');
    assert.equal(result.shipments[0].items[0].variantTitle, null);
    assert.equal(result.shipments[0].items[0].imageUrl, null);
    assert.equal(result.shipments[0].items[0].imageAlt, 'Minimal Item');
  });

  it('respects incompatible delivery groups and does not combine items across them', () => {
    const lines = [
      makeLine({id: 'line-otp', title: 'One-time Item', quantity: 2}),
      makeLine({id: 'line-sub', title: 'Subscription Item', quantity: 2}),
      makeLine({id: 'line-dig', title: 'Digital Item', requiresShipping: false, quantity: 5}),
    ];

    const deliveryGroups = [
      {
        id: 'dg-otp',
        groupType: 'oneTimePurchase',
        isDeliveryRequired: true,
        targetedCartLines: [{id: 'line-otp'}],
        selectedDeliveryOption: {handle: 'standard'},
        deliveryOptions: [{handle: 'standard', title: 'Standard Shipping', type: 'shipping'}],
      },
      {
        id: 'dg-sub',
        groupType: 'subscription',
        isDeliveryRequired: true,
        targetedCartLines: [{id: 'line-sub'}],
        selectedDeliveryOption: {handle: 'sub-ship'},
        deliveryOptions: [{handle: 'sub-ship', title: 'Recurring Delivery', type: 'shipping'}],
      },
      {
        id: 'dg-dig',
        groupType: 'oneTimePurchase',
        isDeliveryRequired: false,
        targetedCartLines: [{id: 'line-dig'}],
        deliveryOptions: [],
      },
    ];

    const result = calculateShipments(lines, deliveryGroups);
    assert.equal(result.totalUnits, 4);
    assert.equal(result.totalShipments, 2);
    assert.deepEqual(
      result.shipments.map((s) => s.totalUnits),
      [2, 2],
    );
    assert.equal(result.shipments[0].deliveryGroupId, 'dg-otp');
    assert.equal(result.shipments[0].selectedDeliveryOption?.title, 'Standard Shipping');
    assert.equal(result.shipments[1].deliveryGroupId, 'dg-sub');
    assert.equal(result.shipments[1].selectedDeliveryOption?.title, 'Recurring Delivery');
  });

  it('produces unique keys for all shipments and allocated items', () => {
    const lines = [
      makeLine({id: 'line-1', quantity: 6}),
      makeLine({id: 'line-2', quantity: 5}),
    ];
    const result = calculateShipments(lines);

    const shipmentKeys = new Set(result.shipments.map((s) => s.id));
    assert.equal(shipmentKeys.size, result.shipments.length);

    const itemKeys = new Set();
    let totalAllocated = 0;
    for (const shipment of result.shipments) {
      for (const item of shipment.items) {
        itemKeys.add(item.key);
        totalAllocated += item.allocatedQuantity;
      }
    }
    assert.equal(totalAllocated, 11);
    assert.equal(
      itemKeys.size,
      result.shipments.reduce((count, s) => count + s.items.length, 0),
    );
  });
});

