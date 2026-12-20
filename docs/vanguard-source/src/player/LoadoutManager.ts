import {
  CAMO_IDS, EQUIPMENT, LETHAL_IDS, TACTICAL_IDS, WEAPONS,
  type CamoId, type EquipmentId, type WeaponDefinition,
} from '../weapons/WeaponDefinitions';
import { sanitizeAttachments } from '../weapons/GunsmithSystem';
import { PERKS, FIELD_UPGRADES, type FieldUpgradeId, type PerkId } from '../systems/PerkSystem';

export interface LoadoutData {
  primary: string;
  secondary: string;
  attachments: Record<string, string[]>;
  camos: Record<string, CamoId>;
  lethal: EquipmentId;
  tactical: EquipmentId;
  perks: [PerkId, PerkId, PerkId];
  fieldUpgrade: FieldUpgradeId;
}

export const DEFAULT_LOADOUT: LoadoutData = {
  primary: 'm4a1',
  secondary: 'x12',
  attachments: {
    m4a1: ['optic_reflex', 'muzzle_compensator', 'under_merc'],
    ak74m: ['optic_iron', 'muzzle_compensator'],
    scarh: ['optic_holo', 'muzzle_brake'],
    mp5k: ['optic_reflex', 'barrel_cqb'],
    vector45: ['optic_reflex', 'muzzle_suppressor'],
    r870: ['muzzle_breacher', 'under_merc'],
    mcpr300: ['optic_sniper', 'barrel_marksman'],
    x12: ['optic_iron'],
  },
  camos: {},
  lethal: 'frag',
  tactical: 'flash',
  perks: ['scavenger', 'quick_fix', 'fast_hands'],
  fieldUpgrade: 'dead_silence',
};

const STORAGE_KEY = 'pv_loadout_v1';

export function primaryWeaponIds(): string[] {
  return Object.keys(WEAPONS).filter((id) => WEAPONS[id]!.slot === 'primary');
}

export function secondaryWeaponIds(): string[] {
  return Object.keys(WEAPONS).filter((id) => WEAPONS[id]!.slot === 'secondary');
}

export class LoadoutManager {
  data: LoadoutData;

  constructor(data?: Partial<LoadoutData>) {
    this.data = this.sanitize({ ...structuredClone(DEFAULT_LOADOUT), ...(data ?? {}) });
  }

  private sanitize(input: LoadoutData): LoadoutData {
    const primary = WEAPONS[input.primary]?.slot === 'primary' ? input.primary : 'm4a1';
    const secondary = WEAPONS[input.secondary]?.slot === 'secondary' ? input.secondary : 'x12';
    const attachments: Record<string, string[]> = {};
    for (const id of Object.keys(WEAPONS)) {
      const list = input.attachments?.[id] ?? DEFAULT_LOADOUT.attachments[id] ?? [];
      attachments[id] = sanitizeAttachments(id, list);
    }
    const camos: Record<string, CamoId> = {};
    for (const id of Object.keys(WEAPONS)) {
      const c = input.camos?.[id];
      camos[id] = c && (CAMO_IDS as readonly string[]).includes(c) ? c : 'factory';
    }
    const lethal = LETHAL_IDS.includes(input.lethal) ? input.lethal : 'frag';
    const tactical = TACTICAL_IDS.includes(input.tactical) ? input.tactical : 'flash';
    const perks: [PerkId, PerkId, PerkId] = [
      PERKS.find((p) => p.id === input.perks?.[0] && p.tier === 1)?.id ?? 'scavenger',
      PERKS.find((p) => p.id === input.perks?.[1] && p.tier === 2)?.id ?? 'quick_fix',
      PERKS.find((p) => p.id === input.perks?.[2] && p.tier === 3)?.id ?? 'fast_hands',
    ];
    const fieldUpgrade = FIELD_UPGRADES.find((f) => f.id === input.fieldUpgrade)?.id ?? 'dead_silence';
    return { primary, secondary, attachments, camos, lethal, tactical, perks, fieldUpgrade };
  }

  load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<LoadoutData>;
      this.data = this.sanitize({ ...structuredClone(DEFAULT_LOADOUT), ...parsed });
    } catch {
      // Ignore corrupt storage.
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage can be unavailable in private mode.
    }
  }

  get primary(): WeaponDefinition {
    return WEAPONS[this.data.primary] ?? WEAPONS['m4a1']!;
  }

  get secondary(): WeaponDefinition {
    return WEAPONS[this.data.secondary] ?? WEAPONS['x12']!;
  }

  get slots(): [WeaponDefinition, WeaponDefinition] {
    return [this.primary, this.secondary];
  }

  setWeapon(slot: 'primary' | 'secondary', weaponId: string): void {
    const def = WEAPONS[weaponId];
    if (!def || def.slot !== slot) return;
    if (slot === 'primary') this.data.primary = weaponId;
    else this.data.secondary = weaponId;
    if (!this.data.attachments[weaponId]) this.data.attachments[weaponId] = [];
    this.save();
  }

  getAttachments(weaponId: string): string[] {
    return this.data.attachments[weaponId] ?? [];
  }

  toggleAttachment(weaponId: string, attachmentId: string): boolean {
    const current = [...(this.data.attachments[weaponId] ?? [])];
    const idx = current.indexOf(attachmentId);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      // Only one attachment per slot; sanitize handles replacement ordering.
      const targetSlot = attachmentId.split('_')[0];
      const filtered = current.filter((id) => !id.startsWith(`${targetSlot}_`));
      filtered.push(attachmentId);
      current.length = 0;
      current.push(...filtered);
    }
    this.data.attachments[weaponId] = sanitizeAttachments(weaponId, current);
    this.save();
    return this.data.attachments[weaponId]!.includes(attachmentId);
  }

  clearAttachments(weaponId: string): void {
    this.data.attachments[weaponId] = [];
    this.save();
  }

  getCamo(weaponId: string): CamoId {
    return this.data.camos[weaponId] ?? 'factory';
  }

  setCamo(weaponId: string, camo: CamoId): void {
    this.data.camos[weaponId] = camo;
    this.save();
  }

  setEquipment(lethal: EquipmentId, tactical: EquipmentId): void {
    this.data.lethal = lethal;
    this.data.tactical = tactical;
    this.save();
  }

  setPerk(tier: 1 | 2 | 3, perkId: PerkId): void {
    const perk = PERKS.find((p) => p.id === perkId && p.tier === tier);
    if (!perk) return;
    this.data.perks[tier - 1] = perkId;
    this.save();
  }

  setFieldUpgrade(id: FieldUpgradeId): void {
    if (!FIELD_UPGRADES.some((f) => f.id === id)) return;
    this.data.fieldUpgrade = id;
    this.save();
  }

  getEquipmentDef(id: EquipmentId) {
    return EQUIPMENT[id];
  }
}
