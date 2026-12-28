export type RarityId = "1*" | "2*" | "3*" | "4*" | "5*" | "6*" | "7*" | "NV" | "NVA" | "NV+";
export type EraId = "classic" | "golden" | "early_nv" | "modern_nva" | "current_nvp";
export type RoleId = "phys_atk" | "mag_atk" | "tank" | "healer" | "support" | "finisher";

export interface RaritySpec {
  id: RarityId;
  label: string;
  era: EraId;
  eraLabel: string;
  statScale: number;
  maxLv: number;
  lbCap: number;
  activeCap: number;
  passiveCap: number;
  chaining: string;
  hasLeaderSkill: boolean;
  hasOverdrive: boolean;
  hasTmr: boolean;
  hasStmr: boolean;
  theme: "slate" | "amber" | "rainbow" | "crimson" | "gold-crimson";
  hpRange: string;
}

export const RARITY_SPECS: RaritySpec[] = [
  { id: "1*", label: "1★", era: "classic", eraLabel: "Starter", statScale: 0.15, maxLv: 15, lbCap: 5, activeCap: 2, passiveCap: 1, chaining: "Single-hit / none", hasLeaderSkill: false, hasOverdrive: false, hasTmr: true, hasStmr: false, theme: "slate", hpRange: "600–900" },
  { id: "2*", label: "2★", era: "classic", eraLabel: "Starter", statScale: 0.22, maxLv: 30, lbCap: 10, activeCap: 3, passiveCap: 2, chaining: "Single-hit / basic magic", hasLeaderSkill: false, hasOverdrive: false, hasTmr: true, hasStmr: false, theme: "slate", hpRange: "900–1,300" },
  { id: "3*", label: "3★", era: "classic", eraLabel: "Classic", statScale: 0.30, maxLv: 40, lbCap: 15, activeCap: 4, passiveCap: 2, chaining: "Basic multi-hit", hasLeaderSkill: false, hasOverdrive: false, hasTmr: true, hasStmr: false, theme: "slate", hpRange: "1,600–2,300" },
  { id: "4*", label: "4★", era: "classic", eraLabel: "Classic", statScale: 0.42, maxLv: 60, lbCap: 20, activeCap: 5, passiveCap: 3, chaining: "Occasional DR / HE", hasLeaderSkill: false, hasOverdrive: false, hasTmr: true, hasStmr: false, theme: "amber", hpRange: "2,400–3,200" },
  { id: "5*", label: "5★", era: "golden", eraLabel: "Early Rainbow", statScale: 0.55, maxLv: 80, lbCap: 25, activeCap: 6, passiveCap: 4, chaining: "DR / early AMoE", hasLeaderSkill: false, hasOverdrive: false, hasTmr: true, hasStmr: false, theme: "rainbow", hpRange: "3.3k–4.2k" },
  { id: "6*", label: "6★", era: "golden", eraLabel: "Rainbow Era", statScale: 0.70, maxLv: 100, lbCap: 25, activeCap: 8, passiveCap: 5, chaining: "DR / AMoE / early BS", hasLeaderSkill: false, hasOverdrive: false, hasTmr: true, hasStmr: false, theme: "rainbow", hpRange: "4.4k–5.6k" },
  { id: "7*", label: "7★", era: "golden", eraLabel: "Golden Meta", statScale: 0.85, maxLv: 120, lbCap: 30, activeCap: 10, passiveCap: 6, chaining: "AMoE / BS / SR / CWA", hasLeaderSkill: false, hasOverdrive: false, hasTmr: true, hasStmr: true, theme: "rainbow", hpRange: "6.8k–9.5k" },
  { id: "NV", label: "NV", era: "early_nv", eraLabel: "Base Neo Vision", statScale: 1.00, maxLv: 120, lbCap: 40, activeCap: 12, passiveCap: 8, chaining: "BS / SR / AMoE / EN / CWA", hasLeaderSkill: true, hasOverdrive: false, hasTmr: true, hasStmr: true, theme: "crimson", hpRange: "10k–16k" },
  { id: "NVA", label: "NVA", era: "modern_nva", eraLabel: "Neo Vision Awakened", statScale: 0.96, maxLv: 120, lbCap: 40, activeCap: 12, passiveCap: 8, chaining: "BS / SR / AMoE / CWA", hasLeaderSkill: true, hasOverdrive: false, hasTmr: true, hasStmr: true, theme: "crimson", hpRange: "9.5k–15k" },
  { id: "NV+", label: "NV+", era: "current_nvp", eraLabel: "Endgame NV+", statScale: 1.25, maxLv: 130, lbCap: 40, activeCap: 14, passiveCap: 10, chaining: "EN / BS / AMoE / CWA / Finisher", hasLeaderSkill: true, hasOverdrive: true, hasTmr: true, hasStmr: true, theme: "gold-crimson", hpRange: "14k–22k+" },
];

export function getRaritySpec(id: RarityId): RaritySpec {
  return RARITY_SPECS.find((r) => r.id === id) || RARITY_SPECS[RARITY_SPECS.length - 1];
}

export const ROLES: { id: RoleId; label: string; short: string; code: string; blurb: string }[] = [
  { id: "phys_atk", label: "Physical Attacker", short: "Phys ATK", code: "1", blurb: "Physical chaining & burst damage." },
  { id: "mag_atk", label: "Magic Attacker", short: "Mag ATK", code: "2", blurb: "Magic chains, evokes, and elemental spells." },
  { id: "tank", label: "Tank", short: "Tank", code: "3", blurb: "Cover, provoke, mitigation, and survival." },
  { id: "healer", label: "Healer", short: "Healer", code: "5", blurb: "Heals, revives, reraise, and ailment cures." },
  { id: "support", label: "Support / Breaker", short: "Support", code: "7", blurb: "Breaks, imperils, imbues, and party buffs." },
  { id: "finisher", label: "Finisher", short: "Finisher", code: "1", blurb: "Massive single-hit burst capping a chain." },
];

export const ERAS: { id: EraId; label: string; sub: string }[] = [
  { id: "classic", label: "Classic 1–4★", sub: "Starter & retro" },
  { id: "golden", label: "Golden 5–7★", sub: "Rainbow meta" },
  { id: "early_nv", label: "Early NV", sub: "Base Neo Vision" },
  { id: "modern_nva", label: "Modern NVA", sub: "Awakened & LS" },
  { id: "current_nvp", label: "Current NV+", sub: "Endgame + OD" },
];

export const ELEMENTS = ["fire", "ice", "lightning", "water", "wind", "earth", "light", "dark"] as const;
export const ELEMENT_LABELS: Record<string, string> = {
  fire: "Fire", ice: "Ice", lightning: "Lightning", water: "Water",
  wind: "Wind", earth: "Earth", light: "Light", dark: "Dark",
};

export const ELEMENT_CAT: Record<string, string> = {
  fire: "10000001", ice: "10000002", lightning: "10000003", water: "10000004",
  wind: "10000005", earth: "10000006", light: "10000007", dark: "10000008",
};

export const CHAIN_COLORS: Record<string, string> = {
  AMoE: "#FB7185",
  BS: "#22D3EE",
  EN: "#F5B942",
  CWA: "#A78BFA",
  SR: "#34D399",
  DR: "#60A5FA",
  AR: "#F472B6",
  AZ: "#38BDF8",
  TAG: "#FBBF24",
  MB: "#C084FC",
  FIN: "#F97316",
};

export interface KitSlotItem {
  uid: string;
  sourceId: string;
  origName: string;
  name: string;
  desc: string;
  kind: "active" | "magic" | "passive" | "lb" | "tmr" | "stmr" | "ls" | "od" | "vc";
  chain?: string;
  hits?: number;
  el?: string;
  mp?: number;
  slot?: string;
  stats?: number[];
  boostPct?: number;
  pinned?: boolean;
  /** Optional Advanced Mode overrides */
  modOverride?: number;
  hitsOverride?: number;
}

export interface SpriteState {
  placeholder: boolean;
  p1: string | null;
  p2: string | null;
  portrait: string | null;
  card: string | null;
  flip: boolean;
  nudgeY: number;
}

export interface UnitDraft {
  version: 3;
  name: string;
  title: string;
  unitId: string;
  idOverride: boolean;
  rarity: RarityId;
  elements: string[];
  roles: RoleId[]; // up to 3 roles per unit
  bio: string;
  braveShift: boolean;
  shiftName: string;
  sprites: SpriteState;
  shiftSprites: SpriteState;
  cloneSourceId: string | null;
  cloneSourceName: string | null;
  actives: KitSlotItem[];
  magic: KitSlotItem[];
  passives: KitSlotItem[];
  lb: KitSlotItem | null;
  shiftLb: KitSlotItem | null;
  tmr: KitSlotItem | null;
  stmr: KitSlotItem | null;
  visionCard: KitSlotItem | null;
  leader: KitSlotItem | null;
  overdrive: KitSlotItem | null;
  advanced: boolean;
  enableOverdriveOptIn: boolean;
  statTune: { hp: number; mp: number; atk: number; def: number; mag: number; spr: number };
}

export const COMMUNITY_START = 778000117;

export function creationOf(unitId: string): number {
  const n = Number(unitId);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.floor((n % 1000000) / 100));
}

export function idsFor(unitId: string) {
  const creation = creationOf(unitId);
  const nv = String(778000000 + creation * 100 + 17);
  const nvp = String(778000000 + creation * 100 + 27);
  const bs = String(778000000 + creation * 100 + 37);
  const bsp = String(778000000 + creation * 100 + 47);
  return { creation, nv, nvp, bs, bsp };
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");
  return cleaned || "Custom.Vision";
}

let uidSeq = 1;
export function newUid(): string {
  uidSeq += 1;
  return "k" + uidSeq + "_" + Math.random().toString(36).slice(2, 6);
}

export function emptySprites(): SpriteState {
  return { placeholder: false, p1: null, p2: null, portrait: null, card: null, flip: false, nudgeY: 0 };
}

export function createEmptyDraft(slot = 1): UnitDraft {
  return {
    version: 3,
    name: "Solar Blade Vanguard",
    title: "Crimson Crystal Knight",
    unitId: String(778000000 + slot * 100 + 17),
    idOverride: false,
    rarity: "NV+",
    elements: ["fire"],
    roles: ["phys_atk"],
    bio: "A custom Vision forged in Exvius Forge Companion.",
    braveShift: false,
    shiftName: "Solar Blade Vanguard (BS)",
    sprites: emptySprites(),
    shiftSprites: emptySprites(),
    cloneSourceId: null,
    cloneSourceName: null,
    actives: [],
    magic: [],
    passives: [],
    lb: null,
    shiftLb: null,
    tmr: null,
    stmr: null,
    visionCard: null,
    leader: null,
    overdrive: null,
    advanced: false,
    enableOverdriveOptIn: false,
    statTune: { hp: 100, mp: 100, atk: 100, def: 100, mag: 100, spr: 100 },
  };
}

export function computeSynergyAlerts(draft: UnitDraft): { level: "ok" | "warn"; text: string }[] {
  const alerts: { level: "ok" | "warn"; text: string }[] = [];
  const spec = getRaritySpec(draft.rarity);
  const chains = draft.actives.map((a) => a.chain).filter(Boolean) as string[];
  const counts = new Map<string, number>();
  for (const c of chains) counts.set(c, (counts.get(c) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];

  if (top && top[1] >= 2) {
    alerts.push({ level: "ok", text: `${top[1]} ${top[0]} chaining skills matched` });
  } else if (["6*", "7*", "NV", "NVA", "NV+"].includes(draft.rarity) && draft.roles.some((r) => r === "phys_atk" || r === "mag_atk")) {
    alerts.push({ level: "warn", text: "No matching chaining family pair yet (add 2+ skills from the same family like BS, AMoE, EN, or CWA)." });
  }

  if (draft.braveShift && (draft.shiftSprites.p1 || draft.shiftSprites.p2) && !draft.shiftLb) {
    alerts.push({ level: "warn", text: "Brave Shift sprite uploaded with no BS Limit Burst set." });
  }

  if (spec.hasLeaderSkill && !draft.leader) {
    alerts.push({ level: "warn", text: `${spec.label} unit has no Leader Skill assigned yet.` });
  }

  if (spec.hasOverdrive && !draft.overdrive) {
    alerts.push({ level: "warn", text: "NV+ unit has no Overdrive assigned yet." });
  }

  if (draft.leader && draft.elements.length > 0) {
    const ld = (draft.leader.name + " " + draft.leader.desc).toLowerCase();
    const matchedEl = draft.elements.find((e) => ld.includes(e));
    if (matchedEl) {
      alerts.push({ level: "ok", text: `Leader Skill synergizes with ${ELEMENT_LABELS[matchedEl] || matchedEl}` });
    }
  }

  return alerts;
}
