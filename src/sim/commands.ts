// Plain serializable commands: every state mutation goes through sim.dispatch().
import type { DistrictId, Settings } from '../types';

export type Command =
  | { t: 'move'; x: number; y: number }
  | { t: 'interact' }
  | { t: 'holdInteract'; held: boolean }
  | { t: 'teleport'; district: DistrictId }
  | { t: 'place'; defId: string; x: number; y: number; rot: 0 | 1 | 2 | 3 }
  | { t: 'remove'; furnitureId: number }
  | { t: 'undo' }
  | { t: 'customizeSession'; open: boolean }
  | { t: 'buyIngredient'; id: string; qty: number }
  | { t: 'stockCooler' }
  | { t: 'buyShopItem'; id: string; qty: number }
  | { t: 'toggleMenuDish'; dishId: string }
  | { t: 'setPriceMult'; value: number }
  | { t: 'buyUpgrade'; id: string }
  | { t: 'redeemCode'; code: string }
  | { t: 'setTentColor'; color: string }
  | { t: 'applyCounterSkin'; id: string }
  | { t: 'applyTableTop'; tableId: number; topId: string | null }
  | { t: 'setApron'; color: string }
  | { t: 'setHat'; hat: string }
  | { t: 'sleep' }
  | { t: 'ackDaySummary' }
  | { t: 'setSettings'; settings: Partial<Settings> }
  | { t: 'markIndexSeen' }
  | { t: 'skipToOpening' };

export type CommandResult = { ok: true; msg?: string } | { ok: false; msg: string };
