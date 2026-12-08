/**
 * Maximum number of physical product units allowed in a single proposed shipment.
 */
export const MAX_UNITS_PER_SHIPMENT = 4;

/**
 * Determines whether a cart line represents a shippable physical product
 * with a positive integer quantity.
 *
 * @param {unknown} line - Candidate cart line object.
 * @returns {boolean} True when the line is eligible for physical shipment.
 */
export function isEligiblePhysicalLine(line) {
  if (!line || typeof line !== 'object') {
    return false;
  }

  const candidate = /** @type {Record<string, any>} */ (line);
  const quantity = candidate.quantity;
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    return false;
  }

  return candidate.merchandise?.requiresShipping === true;
}

/**
 * Resolves a human-readable variant title from merchandise metadata,
 * returning null when no meaningful variant label is present.
 *
 * @param {Record<string, any> | undefined} merchandise - Cart line merchandise.
 * @returns {string | null} Variant title or null.
 */
function resolveVariantTitle(merchandise) {
  if (!merchandise) {
    return null;
  }

  if (typeof merchandise.subtitle === 'string' && merchandise.subtitle.trim() !== '') {
    const trimmed = merchandise.subtitle.trim();
    if (trimmed !== 'Default Title') {
      return trimmed;
    }
  }

  if (Array.isArray(merchandise.selectedOptions) && merchandise.selectedOptions.length > 0) {
    const optionValues = merchandise.selectedOptions
      .map((opt) => (typeof opt?.value === 'string' ? opt.value.trim() : ''))
      .filter((val) => val !== '' && val !== 'Default Title');

    if (optionValues.length > 0) {
      return optionValues.join(' / ');
    }
  }

  return null;
}

/**
 * Extracts normalized, immutable display metadata from a cart line.
 *
 * @param {Record<string, any>} line - Eligible cart line.
 * @returns {{
 *   lineId: string,
 *   merchandiseId: string | null,
 *   title: string,
 *   variantTitle: string | null,
 *   imageUrl: string | null,
 *   imageAlt: string,
 *   quantity: number
 * }} Normalized line metadata.
 */
function normalizeCartLine(line) {
  const merchandise = line.merchandise || {};
  const title =
    typeof merchandise.title === 'string' && merchandise.title.trim() !== ''
      ? merchandise.title.trim()
      : 'Product';
  const variantTitle = resolveVariantTitle(merchandise);
  const imageUrl =
    typeof merchandise.image?.url === 'string' && merchandise.image.url.trim() !== ''
      ? merchandise.image.url
      : null;
  const imageAlt =
    typeof merchandise.image?.altText === 'string' && merchandise.image.altText.trim() !== ''
      ? merchandise.image.altText.trim()
      : title;

  return {
    lineId: String(line.id),
    merchandiseId: typeof merchandise.id === 'string' ? merchandise.id : null,
    title,
    variantTitle,
    imageUrl,
    imageAlt,
    quantity: Math.floor(line.quantity),
  };
}

/**
 * Extracts the selected delivery option summary from a Shopify DeliveryGroup
 * without fabricating prices or delivery dates.
 *
 * @param {Record<string, any> | null | undefined} group - Shopify DeliveryGroup.
 * @returns {{ handle: string, title: string | null, description: string | null, type: string | null } | null}
 */
function resolveSelectedDeliveryOption(group) {
  if (!group || !group.selectedDeliveryOption?.handle || !Array.isArray(group.deliveryOptions)) {
    return null;
  }

  const selectedHandle = group.selectedDeliveryOption.handle;
  const matchedOption = group.deliveryOptions.find((option) => option?.handle === selectedHandle);
  if (!matchedOption) {
    return null;
  }

  return {
    handle: String(matchedOption.handle),
    title: typeof matchedOption.title === 'string' && matchedOption.title.trim() !== '' ? matchedOption.title.trim() : null,
    description:
      typeof matchedOption.description === 'string' && matchedOption.description.trim() !== ''
        ? matchedOption.description.trim()
        : null,
    type: typeof matchedOption.type === 'string' ? matchedOption.type : null,
  };
}

/**
 * Packs a list of normalized eligible lines from a single compatible delivery group
 * into proposed shipments of at most `MAX_UNITS_PER_SHIPMENT` units.
 *
 * @param {ReturnType<typeof normalizeCartLine>[]} normalizedLines - Ordered lines in one group.
 * @param {string | null} deliveryGroupId - Optional delivery group ID.
 * @param {string | null} groupType - Optional delivery group type.
 * @param {ReturnType<typeof resolveSelectedDeliveryOption>} selectedDeliveryOption - Selected option metadata.
 * @param {number} startingShipmentNumber - 1-based starting shipment index.
 * @returns {Array<{
 *   id: string,
 *   shipmentNumber: number,
 *   deliveryGroupId: string | null,
 *   groupType: string | null,
 *   selectedDeliveryOption: ReturnType<typeof resolveSelectedDeliveryOption>,
 *   totalUnits: number,
 *   items: Array<{
 *     key: string,
 *     lineId: string,
 *     merchandiseId: string | null,
 *     title: string,
 *     variantTitle: string | null,
 *     imageUrl: string | null,
 *     imageAlt: string,
 *     allocatedQuantity: number
 *   }>
 * }>}
 */
function packGroupLines(
  normalizedLines,
  deliveryGroupId,
  groupType,
  selectedDeliveryOption,
  startingShipmentNumber,
) {
  const shipments = [];
  let shipmentNumber = startingShipmentNumber;

  const createEmptyShipment = () => ({
    id: deliveryGroupId ? `group-${deliveryGroupId}-shipment-${shipmentNumber}` : `shipment-${shipmentNumber}`,
    shipmentNumber,
    deliveryGroupId,
    groupType,
    selectedDeliveryOption,
    totalUnits: 0,
    items: [],
  });

  let currentShipment = createEmptyShipment();

  for (const line of normalizedLines) {
    let remaining = line.quantity;

    while (remaining > 0) {
      if (currentShipment.totalUnits >= MAX_UNITS_PER_SHIPMENT) {
        shipments.push(currentShipment);
        shipmentNumber += 1;
        currentShipment = createEmptyShipment();
      }

      const availableCapacity = MAX_UNITS_PER_SHIPMENT - currentShipment.totalUnits;
      const allocatedQuantity = Math.min(remaining, availableCapacity);

      currentShipment.items.push({
        key: `${currentShipment.id}::${line.lineId}`,
        lineId: line.lineId,
        merchandiseId: line.merchandiseId,
        title: line.title,
        variantTitle: line.variantTitle,
        imageUrl: line.imageUrl,
        imageAlt: line.imageAlt,
        allocatedQuantity,
      });

      currentShipment.totalUnits += allocatedQuantity;
      remaining -= allocatedQuantity;
    }
  }

  if (currentShipment.items.length > 0) {
    shipments.push(currentShipment);
  }

  return shipments;
}

/**
 * Groups eligible physical cart lines by compatible Shopify delivery groups
 * when reliable `targetedCartLines` associations are available.
 *
 * @param {Array<Record<string, any>>} lines - Raw Shopify cart lines.
 * @param {Array<Record<string, any>>} deliveryGroups - Raw Shopify delivery groups.
 * @returns {Array<{
 *   deliveryGroupId: string | null,
 *   groupType: string | null,
 *   selectedDeliveryOption: ReturnType<typeof resolveSelectedDeliveryOption>,
 *   lines: ReturnType<typeof normalizeCartLine>[]
 * }>}
 */
function buildCompatibleGroups(lines, deliveryGroups) {
  const eligibleLinesById = new Map();
  const orderedEligibleLines = [];

  for (const line of lines) {
    if (!isEligiblePhysicalLine(line) || !line.id) {
      continue;
    }
    const lineId = String(line.id);
    if (!eligibleLinesById.has(lineId)) {
      const normalized = normalizeCartLine(line);
      eligibleLinesById.set(lineId, normalized);
      orderedEligibleLines.push(normalized);
    }
  }

  if (orderedEligibleLines.length === 0) {
    return [];
  }

  if (!Array.isArray(deliveryGroups) || deliveryGroups.length === 0) {
    return [
      {
        deliveryGroupId: null,
        groupType: null,
        selectedDeliveryOption: null,
        lines: orderedEligibleLines,
      },
    ];
  }

  const hasReliableAssociations = deliveryGroups.some(
    (group) => Array.isArray(group?.targetedCartLines) && group.targetedCartLines.length > 0,
  );

  if (!hasReliableAssociations) {
    const firstShippableGroup = deliveryGroups.find((group) => group?.isDeliveryRequired !== false) || deliveryGroups[0];
    return [
      {
        deliveryGroupId: typeof firstShippableGroup?.id === 'string' ? firstShippableGroup.id : null,
        groupType: typeof firstShippableGroup?.groupType === 'string' ? firstShippableGroup.groupType : null,
        selectedDeliveryOption: resolveSelectedDeliveryOption(firstShippableGroup),
        lines: orderedEligibleLines,
      },
    ];
  }

  const assignedLineIds = new Set();
  const compatibleGroups = [];

  for (const group of deliveryGroups) {
    if (!group || group.isDeliveryRequired === false) {
      continue;
    }

    const referencedIds = new Set(
      (Array.isArray(group.targetedCartLines) ? group.targetedCartLines : [])
        .map((ref) => (ref?.id ? String(ref.id) : null))
        .filter(Boolean),
    );

    // Preserve deterministic cart-line order while respecting delivery group membership.
    const groupLines = orderedEligibleLines.filter((line) => {
      if (!referencedIds.has(line.lineId) || assignedLineIds.has(line.lineId)) {
        return false;
      }
      assignedLineIds.add(line.lineId);
      return true;
    });

    if (groupLines.length > 0) {
      compatibleGroups.push({
        deliveryGroupId: typeof group.id === 'string' ? group.id : null,
        groupType: typeof group.groupType === 'string' ? group.groupType : null,
        selectedDeliveryOption: resolveSelectedDeliveryOption(group),
        lines: groupLines,
      });
    }
  }

  return compatibleGroups;
}

/**
 * Calculates proposed shipments from Shopify checkout cart lines, enforcing a
 * maximum of `MAX_UNITS_PER_SHIPMENT` (4) physical units per shipment.
 *
 * Does not mutate input objects. Respects compatible delivery groups when
 * reliable cart-line associations are provided.
 *
 * @param {Array<Record<string, any>> | undefined | null} lines - Checkout cart lines.
 * @param {Array<Record<string, any>> | undefined | null} [deliveryGroups=[]] - Checkout delivery groups.
 * @returns {{
 *   shipments: ReturnType<typeof packGroupLines>,
 *   totalUnits: number,
 *   totalShipments: number,
 *   isSplit: boolean,
 *   maxUnitsPerShipment: number,
 *   deliveryGroupsCount: number
 * }} Structured shipment allocation result.
 */
export function calculateShipments(lines, deliveryGroups = []) {
  const safeLines = Array.isArray(lines) ? lines : [];
  const safeDeliveryGroups = Array.isArray(deliveryGroups) ? deliveryGroups : [];

  const compatibleGroups = buildCompatibleGroups(safeLines, safeDeliveryGroups);
  const shipments = [];
  let nextShipmentNumber = 1;

  for (const group of compatibleGroups) {
    const groupShipments = packGroupLines(
      group.lines,
      group.deliveryGroupId,
      group.groupType,
      group.selectedDeliveryOption,
      nextShipmentNumber,
    );
    shipments.push(...groupShipments);
    nextShipmentNumber += groupShipments.length;
  }

  const totalUnits = shipments.reduce((sum, shipment) => sum + shipment.totalUnits, 0);
  const totalShipments = shipments.length;

  return {
    shipments,
    totalUnits,
    totalShipments,
    isSplit: totalShipments > 1,
    maxUnitsPerShipment: MAX_UNITS_PER_SHIPMENT,
    deliveryGroupsCount: compatibleGroups.length,
  };
}

