export interface ScannerIdentity {
  foodName: string;
  description: string;
  foodType?: string;
  brand?: string;
  confidence: 'high' | 'medium' | 'low';
}

const BAD = new Set(['null', 'undefined', 'unknown', 'none', 'nan', 'not food', 'meal', 'food']);
const text = (value: unknown, max: number) => {
  if (typeof value !== 'string') return '';
  const clean = value.replace(/\s+/g, ' ').trim().slice(0, max);
  return clean && !BAD.has(clean.toLowerCase()) ? clean : '';
};

export function isScannerConfidence(value: unknown): value is ScannerIdentity['confidence'] {
  return value === 'high' || value === 'medium' || value === 'low';
}

/** Identity only. Nutrition numbers are deliberately removed here. */
export function cleanScannerIdentity(value: unknown): ScannerIdentity | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (data.food_type === 'not_food' || data.packaged === false && !text(data.food_name, 300)) return null;
  const brand = text(data.brand, 120);
  const variant = text(data.product_variant, 120);
  const foodName = text(data.food_name, 300) || [brand, variant].filter(Boolean).join(' ');
  if (!foodName) return null;
  let description = text(data.description, 220);
  // Early UI must never present estimated macros as facts. Printed claims in
  // the product name remain, but a nutrition sentence waits for stage two.
  if (/\b\d+(?:\.\d+)?\s*(?:kcal|calories?|g|mg)\b|\b(?:protein|carbs?|fat|fiber|sugar|sodium)\b/i.test(description)) {
    description = '';
  }
  if (!description) description = `That looks like ${foodName}. Loading the exact macros in the background.`;
  const confidence = isScannerConfidence(data.confidence) ? data.confidence : 'medium';
  return {
    foodName,
    description,
    ...(text(data.food_type, 40) ? { foodType: text(data.food_type, 40) } : {}),
    ...(brand ? { brand } : {}),
    confidence,
  };
}

export const SCANNER_IDENTITY_PROMPT = `Identify the food in this photo as fast as possible. Do not estimate nutrition, calories, macros, portion weight or pack weight.
First check food is visible. If only a person, animal, object, clothing, scenery, document or screen is visible, return food_type "not_food", food_name "Not food", description "This photo does not show food." and confidence "high". Never guess a dish from colours or clothing. A person near visible food is still food.
For packaged food, food_name must be the exact printed brand, product and variant. For a home meal, name the visible dishes plainly. description is one short friendly sentence about what it is, with no nutrition numbers and no macro claims.
Return only JSON: {"food_type":"packet|back_label|home_meal|mixed|unclear|not_food","food_name":"string","brand":"string","product_variant":"string","description":"string","confidence":"high|medium|low"}. Omit brand and product_variant when none.`;
