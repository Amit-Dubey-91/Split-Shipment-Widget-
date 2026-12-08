import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useMemo} from 'preact/hooks';
import {calculateShipments, MAX_UNITS_PER_SHIPMENT} from './calculateShipments.js';

export default async () => {
  render(<SplitShipmentExtension />, document.body);
};

/**
 * Formats a localized unit count label.
 *
 * @param {number} count - Number of units in a shipment.
 * @returns {string} Localized unit count text.
 */
function formatUnitCount(count) {
  return count === 1
    ? shopify.i18n.translate('unitSingular', {count})
    : shopify.i18n.translate('unitPlural', {count});
}

/**
 * Renders a single allocated product line inside a proposed shipment card.
 *
 * @param {{
 *   item: {
 *     key: string,
 *     title: string,
 *     variantTitle: string | null,
 *     imageUrl: string | null,
 *     imageAlt: string,
 *     allocatedQuantity: number
 *   }
 * }} props - Component props.
 */
function ShipmentLineItem({item}) {
  return (
    <s-grid gridTemplateColumns="auto 1fr auto" gap="base" alignItems="center">
      <s-grid-item>
        {item.imageUrl ? (
          <s-product-thumbnail
            src={item.imageUrl}
            alt={item.imageAlt}
            size="small"
          />
        ) : (
          <s-box
            border="base"
            borderRadius="base"
            padding="small"
            background="subdued"
          >
            <s-icon type="image" size="small" tone="neutral" />
          </s-box>
        )}
      </s-grid-item>

      <s-grid-item>
        <s-stack direction="block" gap="small-100">
          <s-text type="strong">{item.title}</s-text>
          {item.variantTitle ? (
            <s-text type="small" color="subdued">
              {item.variantTitle}
            </s-text>
          ) : null}
        </s-stack>
      </s-grid-item>

      <s-grid-item>
        <s-text type="strong">
          {shopify.i18n.translate('quantityLabel', {
            quantity: item.allocatedQuantity,
          })}
        </s-text>
      </s-grid-item>
    </s-grid>
  );
}

/**
 * Renders a proposed shipment card with its heading, total units, and items.
 *
 * @param {{
 *   shipment: {
 *     id: string,
 *     shipmentNumber: number,
 *     totalUnits: number,
 *     selectedDeliveryOption: { title: string | null } | null,
 *     items: Array<{
 *       key: string,
 *       title: string,
 *       variantTitle: string | null,
 *       imageUrl: string | null,
 *       imageAlt: string,
 *       allocatedQuantity: number
 *     }>
 *   },
 *   showDeliveryMethod: boolean
 * }} props - Component props.
 */
function ShipmentCard({shipment, showDeliveryMethod}) {
  const shipmentLabel = shopify.i18n.translate('shipmentHeading', {
    number: shipment.shipmentNumber,
  });
  const unitCountLabel = formatUnitCount(shipment.totalUnits);
  const selectedMethodTitle = shipment.selectedDeliveryOption?.title;

  return (
    <s-box
      border="base"
      borderRadius="base"
      padding="base"
      background="base"
      accessibilityLabel={`${shipmentLabel}, ${unitCountLabel}`}
    >
      <s-stack direction="block" gap="small">
        <s-stack
          direction="inline"
          justifyContent="space-between"
          alignItems="center"
          gap="small"
        >
          <s-heading>{shipmentLabel}</s-heading>
          <s-badge tone="neutral" size="small">
            {unitCountLabel}
          </s-badge>
        </s-stack>

        {showDeliveryMethod && selectedMethodTitle ? (
          <s-text type="small" color="subdued">
            {shopify.i18n.translate('selectedShippingMethod', {
              title: selectedMethodTitle,
            })}
          </s-text>
        ) : null}

        <s-divider />

        <s-stack direction="block" gap="small">
          {shipment.items.map((item) => (
            <ShipmentLineItem key={item.key} item={item} />
          ))}
        </s-stack>
      </s-stack>
    </s-box>
  );
}

/**
 * Main Checkout UI Extension component for `purchase.checkout.shipping-option-list.render-after`.
 * Reactively reads checkout cart lines and delivery groups via Preact signals.
 */
function SplitShipmentExtension() {
  const lines = shopify.lines.value;
  const targetDeliveryGroups = shopify.target?.value?.deliveryGroups;
  const deliveryGroups = targetDeliveryGroups ?? shopify.deliveryGroups.value;

  const allocation = useMemo(
    () => calculateShipments(lines, deliveryGroups),
    [lines, deliveryGroups],
  );

  if (allocation.totalUnits === 0 || allocation.shipments.length === 0) {
    return null;
  }

  const noticeMessage = allocation.isSplit
    ? shopify.i18n.translate('splitShipmentNotice', {
        max: MAX_UNITS_PER_SHIPMENT,
      })
    : shopify.i18n.translate('singleShipmentNotice', {
        max: MAX_UNITS_PER_SHIPMENT,
      });

  // Track which delivery groups have already displayed their native shipping method label
  // so shipping method info is shown at the delivery-group scope rather than duplicated.
  const shownDeliveryGroups = new Set();

  return (
    <s-section
      heading={shopify.i18n.translate('sectionHeading')}
      accessibilityLabel={shopify.i18n.translate('sectionAccessibilityLabel')}
    >
      <s-stack direction="block" gap="base">
        {allocation.isSplit ? (
          <s-banner tone="info">{noticeMessage}</s-banner>
        ) : (
          <s-text type="small" color="subdued">
            {noticeMessage}
          </s-text>
        )}

        <s-stack direction="block" gap="base">
          {allocation.shipments.map((shipment) => {
            const groupKey = shipment.deliveryGroupId ?? 'default';
            const showDeliveryMethod =
              Boolean(shipment.selectedDeliveryOption?.title) &&
              !shownDeliveryGroups.has(groupKey);
            if (showDeliveryMethod) {
              shownDeliveryGroups.add(groupKey);
            }

            return (
              <ShipmentCard
                key={shipment.id}
                shipment={shipment}
                showDeliveryMethod={showDeliveryMethod}
              />
            );
          })}
        </s-stack>
      </s-stack>
    </s-section>
  );
}
