# Split Shipment Checkout UI Extension

## Business Requirement

When a checkout contains more than **4 physical product units** in a single shipment, only 4 units can be shipped together. Remaining units must be split into separate proposed shipments, while still allowing customers to purchase any quantity in a single order.

## Implementation Approach

- **Extension-only Shopify app** using Preact, `@shopify/ui-extensions` (`2026-10`), and Shopify Checkout UI web components (`s-section`, `s-stack`, `s-box`, `s-grid`, `s-grid-item`, `s-heading`, `s-text`, `s-badge`, `s-banner`, `s-divider`, `s-product-thumbnail`, `s-icon`).
- Business logic is isolated in [`src/calculateShipments.js`](src/calculateShipments.js), separate from the Preact UI in [`src/Checkout.jsx`](src/Checkout.jsx).

## Extension Target

- **Target:** `purchase.checkout.shipping-option-list.render-after`
- **API Version:** `2026-10`
- Verified against `@shopify/ui-extensions@2026.10.0` type definitions (`ShippingOptionListApi & CheckoutApi & StandardApi`).
- Each rendered target instance scopes its calculation to `shopify.target?.value?.deliveryGroups` (with fallback to `shopify.deliveryGroups.value`) so that if multiple shipping-option lists render (e.g., one-time purchase vs. subscription), each instance displays only its own shipments without duplicate content.

## Shopify APIs Used

- **`shopify.lines`** (`SubscribableSignalLike<CartLine[]>`): Reads current cart lines, quantities, and merchandise metadata (`id`, `title`, `subtitle`, `selectedOptions`, `image`, `requiresShipping`).
- **`shopify.target`** (`SubscribableSignalLike<DeliveryGroupList | undefined>`): Scopes the widget to the delivery group list attached to this `render-after` target.
- **`shopify.deliveryGroups`** (`SubscribableSignalLike<DeliveryGroup[]>`): Fallback delivery group list when `shopify.target` is unavailable.
- **`shopify.i18n.translate`**: Localizes all customer-facing strings via `locales/en.default.json`.

## Shipment Calculation Algorithm

1. Define `MAX_UNITS_PER_SHIPMENT = 4`.
2. Filter `lines` to eligible physical products (`merchandise.requiresShipping === true` and finite positive `quantity`).
3. Group eligible lines by compatible `DeliveryGroup` (`isDeliveryRequired !== false`) using `targetedCartLines` when reliable associations exist, preserving deterministic cart-line order.
4. Pack each compatible group sequentially using a greedy fill: allocate up to `4 - currentShipment.totalUnits` units per line item, opening a new shipment whenever the current shipment reaches 4 units.
5. Return immutable structured shipment data (`shipments`, `totalUnits`, `totalShipments`, `isSplit`, `maxUnitsPerShipment`, `deliveryGroupsCount`) without mutating input objects.

## Multi-Product Handling

- Eligible physical products within the same compatible delivery group are combined into shipments up to 4 total units.
- Example: Product A (3) + Product B (4) + Product C (2) -> Shipment 1 (A: 3, B: 1 = 4), Shipment 2 (B: 3, C: 1 = 4), Shipment 3 (C: 1 = 1).
- Products in incompatible delivery groups (e.g., one-time purchase vs. subscription) are never combined.

## Reactive Update Mechanism

`SplitShipmentExtension` reads `shopify.lines.value`, `shopify.target?.value`, and `shopify.deliveryGroups.value` directly inside the Preact component and memoizes `calculateShipments(lines, deliveryGroups)` with `useMemo`. Because `@shopify/ui-extensions/preact` exposes Preact signals, any cart quantity change, line addition/removal, or delivery group update automatically triggers a re-render without polling, effects, or manual DOM manipulation.

## Testing Scenarios & Results

Unit tests in [`test/calculateShipments.test.js`](test/calculateShipments.test.js) use Node's built-in `node:test` runner (`npm test`):

- Empty cart (`0` units) -> `0` shipments (widget renders `null`)
- Single-SKU quantities `1`, `2`, `3`, `4` -> `[1]`, `[2]`, `[3]`, `[4]`
- Single-SKU quantities `5`, `8`, `9`, `12` -> `[4, 1]`, `[4, 4]`, `[4, 4, 1]`, `[4, 4, 4]`
- Mixed products `3 + 4 + 2` -> `[4, 4, 1]` with exact line splits
- Mixed products `2 + 2` -> `[4]`; `4 + 4` -> `[4, 4]`
- Dynamic quantity increases (`4 -> 5`), decreases (`9 -> 4`), and line removals
- Exclusion of digital/non-shippable items (`requiresShipping: false`)
- Variant distinction, missing optional metadata, input immutability, unique keys, and incompatible delivery groups

## Development-Store Preview Instructions

1. From `split-shipment-widget/`, run:
   ```bash
   npm run dev
   ```
2. Select your personal Shopify Plus development store when prompted and open the Checkout preview URL.
3. Add physical products to the cart, navigate to the Shipping section of Checkout, and verify the widget appears immediately below the shipping options list.
4. Adjust quantities between 0, 1–4, 5, 8, 9, and 12, test mixed products and digital items, and confirm live recalculation without modifying cart totals or shipping rates.

## Shopify Platform Limitations

- **Informational only, not fulfillment enforcement:** Checkout UI Extensions run in the buyer's checkout UI and cannot split Shopify Fulfillment Orders, create custom `DeliveryGroup` objects, or modify shipping rates.
- **No Delivery Customization or Cart Validation Functions:** Per project constraints, Shopify Functions are not used; therefore checkout is never blocked for quantities > 4 and Shopify's native shipping rate calculation remains unchanged.
- **Shipping charges & dates:** Selected shipping method titles are displayed at the delivery-group scope only when provided by Shopify; shipping charges are never divided or duplicated across proposed shipments, and delivery dates are never fabricated.

## Assumptions

- All physical items (`requiresShipping === true`) within the same `DeliveryGroup` are compatible to ship together up to 4 total units per shipment.
- Physical unit count is determined by `CartLine.quantity` (1 cart line unit = 1 physical unit).
