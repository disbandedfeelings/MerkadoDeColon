// Redeemable codes: case-insensitive, one-time per save.
export interface CodeReward {
  cash?: number;
  items?: Record<string, number>;
  label: string;
}

export const CODES: Record<string, CodeReward> = {
  LAMI: { cash: 500, label: '+₱500 cash' },
  SINUGBA: { items: { grill_standard: 1 }, label: '1 Standard Grill' },
  LECHON: { cash: 1000, items: { grill_deluxe: 1 }, label: '1 Deluxe Grill + ₱1,000' },
  SEMENTO: { items: { mat_cement: 10, mat_concrete: 10 }, label: '10 Cement + 10 Concrete' },
  KAHOY: { items: { mat_wood: 20, mat_woodplan: 5 }, label: '20 Wood + 5 Wood Plan' },
  COLON: { items: { tile_terracotta: 6, tile_capiz: 6, top_checkered: 1, top_banana: 1 }, label: '12 floor tiles + 2 Table Tops' },
};

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}
