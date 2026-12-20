import type { WeaponClass } from './WeaponDefinitions';
import {
  ATTACHMENTS, ATTACHMENT_BY_ID, ATTACHMENT_SLOTS, IRON_OPTIC, WEAPONS,
  type AttachmentDef, type AttachmentSlot, type ResolvedWeaponStats, type WeaponDefinition,
} from './WeaponDefinitions';

export interface StatBar {
  label: string;
  value: number; // 0..1 normalized
  raw: number;
  unit: string;
  delta: number; // difference from base normalized, for comparison arrows
}

export interface GunsmithSlotView {
  slot: AttachmentSlot;
  label: string;
  options: AttachmentDef[];
}

export function sanitizeAttachments(weaponId: string, attachmentIds: string[]): string[] {
  const weapon = WEAPONS[weaponId];
  if (!weapon) return [];
  const bySlot = new Map<AttachmentSlot, string>();
  for (const id of attachmentIds) {
    const att = ATTACHMENT_BY_ID[id];
    if (!att) continue;
    if (!isAttachmentCompatible(att, weapon)) continue;
    if (bySlot.has(att.slot)) continue;
    bySlot.set(att.slot, id);
    if (bySlot.size >= 5) break;
  }
  return ATTACHMENT_SLOTS.map((s) => bySlot.get(s)).filter((v): v is string => Boolean(v));
}

export function isAttachmentCompatible(att: AttachmentDef, weapon: WeaponDefinition): boolean {
  if (att.allowedClasses && !att.allowedClasses.includes(weapon.cls)) return false;
  if (att.slot === 'muzzle' && att.id === 'muzzle_breacher' && weapon.cls !== 'shotgun') return false;
  return true;
}

export function getAttachmentOptions(weaponId: string, slot: AttachmentSlot): AttachmentDef[] {
  const weapon = WEAPONS[weaponId];
  if (!weapon) return [];
  return ATTACHMENTS.filter((a) => a.slot === slot && isAttachmentCompatible(a, weapon));
}

export function getGunsmithSlots(weaponId: string): GunsmithSlotView[] {
  const labels: Record<AttachmentSlot, string> = {
    optic: 'OPTIC', muzzle: 'MUZZLE', barrel: 'BARREL', underbarrel: 'UNDERBARREL', magazine: 'MAGAZINE',
  };
  return ATTACHMENT_SLOTS.map((slot) => ({
    slot,
    label: labels[slot],
    options: getAttachmentOptions(weaponId, slot),
  }));
}

/** Resolve base weapon + up to five attachments into runtime stats. */
export function resolveWeapon(weaponId: string, attachmentIds: string[] = []): ResolvedWeaponStats {
  const def = WEAPONS[weaponId] ?? WEAPONS['m4a1']!;
  const clean = sanitizeAttachments(def.id, attachmentIds);
  const chosen = clean.map((id) => ATTACHMENT_BY_ID[id]!).filter(Boolean);
  const mods = chosen.map((a) => a.mods);

  const product = (pick: (m: (typeof mods)[number]) => number | undefined): number =>
    mods.reduce((acc, m) => acc * (pick(m) ?? 1), 1);
  const sum = (pick: (m: (typeof mods)[number]) => number | undefined): number =>
    mods.reduce((acc, m) => acc + (pick(m) ?? 0), 0);

  const opticAtt = chosen.find((a) => a.slot === 'optic');
  const optic = opticAtt?.optic ?? IRON_OPTIC;

  const adsMs = Math.max(60, (def.adsMs + sum((m) => m.adsMsAdd)) * product((m) => m.adsMult));
  const reloadMs = Math.max(600, (def.reloadMs + sum((m) => m.reloadMsAdd)) * product((m) => m.reloadMult));
  const magSize = Math.max(1, Math.round(def.magSize * product((m) => m.magMult)));
  const swapMs = Math.max(120, def.swapMs * product((m) => m.reloadMult) * 0.0 + def.swapMs);
  const damageMult = product((m) => m.damageMult);
  const suppressed = mods.some((m) => m.suppressed);
  const loudnessMult = product((m) => m.loudnessMult);

  const stats: ResolvedWeaponStats = {
    def,
    id: def.id,
    name: def.name,
    shortName: def.shortName,
    className: def.className,
    slot: def.slot,
    fireModes: [...def.fireModes],
    burstCount: def.burstCount,
    rpm: def.rpm,
    magSize,
    reserveAmmo: def.reserveAmmo,
    damage: {
      head: Math.round(def.damage.head * damageMult),
      chest: Math.round(def.damage.chest * damageMult),
      limb: Math.round(def.damage.limb * damageMult),
    },
    pellets: def.pellets + Math.round(sum((m) => m.pelletsAdd)),
    adsMs,
    reloadMs,
    swapMs,
    hipSpread: def.hipSpread * product((m) => m.hipSpreadMult),
    adsSpread: def.adsSpread * product((m) => m.adsSpreadMult),
    recoilV: def.recoilV * product((m) => m.recoilVMult),
    recoilH: def.recoilH * product((m) => m.recoilHMult),
    muzzleVelocity: def.muzzleVelocity * product((m) => m.velocityMult),
    range: def.range * product((m) => m.rangeMult),
    moveSpeedMult: def.moveSpeedMult * product((m) => m.moveSpeedMult),
    sprintToFireMult: product((m) => m.sprintToFireMult),
    penetrationBonus: def.penetrationBonus + sum((m) => m.penetrationBonus),
    suppressed,
    loudnessMult,
    optic,
    zoom: optic.zoom,
    attachments: chosen,
    attachmentIds: clean,
  };
  return stats;
}

export function buildStatBars(stats: ResolvedWeaponStats): StatBar[] {
  const base = resolveWeapon(stats.id, []);
  const bar = (label: string, raw: number, baseRaw: number, norm: (v: number) => number, unit = ''): StatBar => {
    const v = clamp01(norm(raw));
    const b = clamp01(norm(baseRaw));
    return { label, value: v, raw, unit, delta: v - b };
  };
  const shotsToKill = Math.ceil(100 / Math.max(1, stats.damage.chest * stats.pellets));
  return [
    bar('DAMAGE', stats.damage.chest * stats.pellets, base.damage.chest * base.pellets, (v) => v / 200),
    bar('RANGE', stats.range, base.range, (v) => v / 145),
    bar('FIRE RATE', stats.rpm, base.rpm, (v) => v / 1100),
    bar('MOBILITY', stats.moveSpeedMult * 100, base.moveSpeedMult * 100, (v) => (v - 70) / 45, '%'),
    bar('CONTROL', 100 / (1 + stats.recoilV + stats.recoilH * 0.4), 100 / (1 + base.recoilV + base.recoilH * 0.4), (v) => v / 45),
    bar('HANDLING', 1000 / stats.adsMs, 1000 / base.adsMs, (v) => (v - 1.2) / 13),
    bar('CAPACITY', stats.magSize, base.magSize, (v) => v / 72),
    bar('TTK @100HP', 1 / shotsToKill, 0.5, (v) => v),
  ];
}

export function describeAttachmentMods(att: AttachmentDef): string {
  const parts: string[] = [];
  const m = att.mods;
  if (m.damageMult) parts.push(`${pct(m.damageMult - 1)} damage`);
  if (m.rangeMult) parts.push(`${pct(m.rangeMult - 1)} range`);
  if (m.velocityMult) parts.push(`${pct(m.velocityMult - 1)} velocity`);
  if (m.adsMsAdd) parts.push(`${m.adsMsAdd > 0 ? '+' : ''}${m.adsMsAdd}ms ADS`);
  if (m.reloadMult) parts.push(`${pct(m.reloadMult - 1)} reload`);
  if (m.reloadMsAdd) parts.push(`+${m.reloadMsAdd}ms reload`);
  if (m.recoilVMult) parts.push(`${pct(m.recoilVMult - 1)} vert recoil`);
  if (m.recoilHMult) parts.push(`${pct(m.recoilHMult - 1)} horiz recoil`);
  if (m.hipSpreadMult) parts.push(`${pct(m.hipSpreadMult - 1)} hip spread`);
  if (m.adsSpreadMult) parts.push(`${pct(m.adsSpreadMult - 1)} ADS spread`);
  if (m.moveSpeedMult) parts.push(`${pct(m.moveSpeedMult - 1)} move speed`);
  if (m.sprintToFireMult) parts.push(`${pct(m.sprintToFireMult - 1)} sprint-out`);
  if (m.magMult) parts.push(`${pct(m.magMult - 1)} magazine`);
  if (m.suppressed) parts.push('suppressed');
  if (m.penetrationBonus) parts.push(`+${Math.round(m.penetrationBonus * 100)}% wallbang`);
  return parts.join(' · ');
}

function pct(v: number): string {
  const p = Math.round(v * 100);
  return `${p > 0 ? '+' : ''}${p}%`;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function weaponClassTag(cls: WeaponClass): string {
  switch (cls) {
    case 'ar': return 'AR';
    case 'br': return 'BR';
    case 'smg': return 'SMG';
    case 'shotgun': return 'SG';
    case 'sniper': return 'SR';
    case 'pistol': return 'PT';
  }
}

export function fireModeLabel(mode: string, burstCount = 3): string {
  switch (mode) {
    case 'auto': return 'AUTO';
    case 'semi': return 'SEMI';
    case 'burst': return `${burstCount}-BURST`;
    case 'pump': return 'PUMP';
    case 'bolt': return 'BOLT';
    default: return String(mode).toUpperCase();
  }
}
