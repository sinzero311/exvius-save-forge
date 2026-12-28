import {
  type EraId,
  type KitSlotItem,
  type RarityId,
  type RoleId,
  type UnitDraft,
  getRaritySpec,
  newUid,
} from "../engine/model";

export interface DbManifest {
  dbVersion: string;
  gameData: string;
  unitCount: number;
  skillCount: number;
  magicCount: number;
  lbCount: number;
  equipCount: number;
  leaderSkillCount: number;
  overdriveCount: number;
  visionCardCount: number;
}

export interface ChainFamilyRecord {
  id: string;
  code: string;
  name: string;
  hits: number;
}

export interface UnitRecord {
  id: string;
  name: string;
  rarity: RarityId;
  era: EraId;
  roles: RoleId[];
  elements: string[];
  chains: string[];
  hasBs: boolean;
  stats: number[];
  lbId: string;
  tmrId: string;
  stmrId: string;
  lsId: string;
  odId: string;
  actives: string[];
  passives: string[];
  magic: string[];
}

export interface SkillRecord {
  id: string;
  kind: "active" | "passive";
  name: string;
  desc: string;
  mp: number;
  chain: string;
  hits: number;
  el: string;
  tags: string[];
}

export interface MagicRecord {
  id: string;
  name: string;
  desc: string;
  mp: number;
  school: string;
  el: string;
}

export interface LbRecord {
  id: string;
  name: string;
  desc: string;
  hits: number;
  el: string;
  chain: string;
}

export interface EquipRecord {
  id: string;
  name: string;
  rarity: number;
  slot: string;
  rewardType: "tmr" | "stmr" | "gear";
  stats: number[];
  desc: string;
}

export interface LeaderSkillRecord {
  id: string;
  abilityId: string;
  categoryId: string;
  name: string;
  desc: string;
  boostPct: number;
}

export interface OverdriveRecord {
  id: string;
  seriesId: string;
  categoryId: string;
  name: string;
  desc: string;
  unitName: string;
}

export interface VisionCardRecord {
  id: string;
  name: string;
  rarity: number;
  maxLv: number;
}

export interface FFBEIndexBundle {
  manifest: DbManifest;
  chainFamilies: ChainFamilyRecord[];
  units: UnitRecord[];
  skills: SkillRecord[];
  magic: MagicRecord[];
  lbs: LbRecord[];
  equipment: EquipRecord[];
  leaderSkills: LeaderSkillRecord[];
  overdrives: OverdriveRecord[];
  visionCards: VisionCardRecord[];
}

export interface UnitSearchFilters {
  query?: string;
  rarity?: RarityId | "ALL";
  era?: EraId | "ALL";
  role?: RoleId | "ALL";
  element?: string | "ALL";
  chain?: string | "ALL";
  limit?: number;
}

export interface SkillSearchFilters {
  query?: string;
  kind?: "active" | "passive";
  chain?: string | "ALL";
  element?: string | "ALL";
  limit?: number;
}

export interface RerollOptions {
  era: EraId;
  rarity: RarityId;
  role: RoleId;
  elementLock: string | "ANY";
}

export class FFBERepository {
  readonly bundle: FFBEIndexBundle;
  readonly unitById: Map<string, UnitRecord>;
  readonly skillById: Map<string, SkillRecord>;
  readonly magicById: Map<string, MagicRecord>;
  readonly lbById: Map<string, LbRecord>;
  readonly equipById: Map<string, EquipRecord>;
  readonly lsById: Map<string, LeaderSkillRecord>;
  readonly odById: Map<string, OverdriveRecord>;
  readonly vcById: Map<string, VisionCardRecord>;

  constructor(bundle: FFBEIndexBundle) {
    this.bundle = bundle;
    this.unitById = new Map(bundle.units.map((u) => [u.id, u]));
    this.skillById = new Map(bundle.skills.map((s) => [s.id, s]));
    this.magicById = new Map(bundle.magic.map((m) => [m.id, m]));
    this.lbById = new Map(bundle.lbs.map((l) => [l.id, l]));
    this.equipById = new Map(bundle.equipment.map((e) => [e.id, e]));
    this.lsById = new Map(bundle.leaderSkills.map((l) => [l.id, l]));
    this.odById = new Map(bundle.overdrives.map((o) => [o.id, o]));
    this.vcById = new Map(bundle.visionCards.map((v) => [v.id, v]));
  }

  getManifest(): DbManifest {
    return this.bundle.manifest;
  }

  searchUnits(f: UnitSearchFilters = {}): UnitRecord[] {
    const q = (f.query || "").trim().toLowerCase();
    const out: UnitRecord[] = [];
    const lim = f.limit ?? 80;
    for (const u of this.bundle.units) {
      if (f.rarity && f.rarity !== "ALL" && u.rarity !== f.rarity) continue;
      if (f.era && f.era !== "ALL" && u.era !== f.era) continue;
      if (f.role && f.role !== "ALL" && !u.roles.includes(f.role)) continue;
      if (f.element && f.element !== "ALL" && !u.elements.includes(f.element)) continue;
      if (f.chain && f.chain !== "ALL" && !u.chains.includes(f.chain)) continue;
      if (q) {
        const hay = `${u.name} ${u.id} ${u.rarity} ${u.chains.join(" ")} ${u.elements.join(" ")} ${u.roles.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(u);
      if (out.length >= lim) break;
    }
    return out;
  }

  searchSkills(f: SkillSearchFilters = {}): SkillRecord[] {
    const q = (f.query || "").trim().toLowerCase();
    const out: SkillRecord[] = [];
    const lim = f.limit ?? 80;
    for (const s of this.bundle.skills) {
      if (f.kind && s.kind !== f.kind) continue;
      if (f.chain && f.chain !== "ALL") {
        if (f.chain === "FIN") {
          if (s.chain || s.hits > 3) continue;
        } else if (s.chain !== f.chain) continue;
      }
      if (f.element && f.element !== "ALL" && s.el !== f.element) continue;
      if (q) {
        const hay = `${s.name} ${s.desc} ${s.chain} ${s.el} ${s.tags.join(" ")} ${s.id}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(s);
      if (out.length >= lim) break;
    }
    return out;
  }

  searchMagic(query = "", limit = 80): MagicRecord[] {
    const q = query.trim().toLowerCase();
    return this.bundle.magic
      .filter((m) => !q || `${m.name} ${m.desc} ${m.school} ${m.el} ${m.id}`.toLowerCase().includes(q))
      .slice(0, limit);
  }

  searchLbs(query = "", chain = "ALL", limit = 80): LbRecord[] {
    const q = query.trim().toLowerCase();
    const out: LbRecord[] = [];
    for (const l of this.bundle.lbs) {
      if (chain !== "ALL" && l.chain !== chain) continue;
      if (q && !`${l.name} ${l.desc} ${l.chain} ${l.el} ${l.id}`.toLowerCase().includes(q)) continue;
      out.push(l);
      if (out.length >= limit) break;
    }
    return out;
  }

  searchEquipment(query = "", rewardType: "tmr" | "stmr" | "ALL" = "ALL", limit = 80): EquipRecord[] {
    const q = query.trim().toLowerCase();
    const out: EquipRecord[] = [];
    for (const e of this.bundle.equipment) {
      if (rewardType !== "ALL" && e.rewardType !== rewardType) continue;
      if (q && !`${e.name} ${e.slot} ${e.desc} ${e.id}`.toLowerCase().includes(q)) continue;
      out.push(e);
      if (out.length >= limit) break;
    }
    return out;
  }

  searchLeaderSkills(query = "", limit = 80): LeaderSkillRecord[] {
    const q = query.trim().toLowerCase();
    return this.bundle.leaderSkills
      .filter((l) => !q || `${l.name} ${l.desc} ${l.boostPct}% ${l.id}`.toLowerCase().includes(q))
      .slice(0, limit);
  }

  searchOverdrives(query = "", limit = 80): OverdriveRecord[] {
    const q = query.trim().toLowerCase();
    return this.bundle.overdrives
      .filter((o) => !q || `${o.name} ${o.desc} ${o.unitName} ${o.id}`.toLowerCase().includes(q))
      .slice(0, limit);
  }

  searchVisionCards(query = "", limit = 80): VisionCardRecord[] {
    const q = query.trim().toLowerCase();
    return this.bundle.visionCards
      .filter((v) => !q || `${v.name} ${v.id}`.toLowerCase().includes(q))
      .slice(0, limit);
  }

  toSkillSlot(s: SkillRecord): KitSlotItem {
    return {
      uid: newUid(),
      sourceId: s.id,
      origName: s.name,
      name: s.name,
      desc: s.desc,
      kind: s.kind,
      chain: s.chain || undefined,
      hits: s.hits || undefined,
      el: s.el || undefined,
      mp: s.mp || undefined,
    };
  }

  toMagicSlot(m: MagicRecord): KitSlotItem {
    return {
      uid: newUid(),
      sourceId: m.id,
      origName: m.name,
      name: m.name,
      desc: m.desc,
      kind: "magic",
      el: m.el || undefined,
      mp: m.mp || undefined,
    };
  }

  toLbSlot(l: LbRecord): KitSlotItem {
    return {
      uid: newUid(),
      sourceId: l.id,
      origName: l.name,
      name: l.name,
      desc: l.desc,
      kind: "lb",
      chain: l.chain || undefined,
      hits: l.hits || 1,
      el: l.el || undefined,
    };
  }

  toEquipSlot(e: EquipRecord, kind: "tmr" | "stmr"): KitSlotItem {
    return {
      uid: newUid(),
      sourceId: e.id,
      origName: e.name,
      name: e.name,
      desc: e.desc || `Real FFBE ${e.slot} (${e.rarity}★)`,
      kind,
      slot: e.slot,
      stats: e.stats,
    };
  }

  toLsSlot(l: LeaderSkillRecord): KitSlotItem {
    return {
      uid: newUid(),
      sourceId: l.id,
      origName: l.name,
      name: l.name,
      desc: l.desc,
      kind: "ls",
      boostPct: l.boostPct,
    };
  }

  toOdSlot(o: OverdriveRecord): KitSlotItem {
    return {
      uid: newUid(),
      sourceId: o.id,
      origName: o.name,
      name: o.name,
      desc: o.desc,
      kind: "od",
    };
  }

  toVcSlot(v: VisionCardRecord): KitSlotItem {
    return {
      uid: newUid(),
      sourceId: v.id,
      origName: v.name,
      name: v.name,
      desc: `Real FFBE Vision Card (Lv ${v.maxLv})`,
      kind: "vc",
    };
  }

  /** Mode A: Clone any real FFBE unit's kit into a UnitDraft */
  cloneUnitIntoDraft(draft: UnitDraft, unitId: string): UnitDraft {
    const u = this.unitById.get(unitId);
    if (!u) return draft;
    const spec = getRaritySpec(draft.rarity);
    const actives = u.actives
      .map((id) => this.skillById.get(id))
      .filter((x): x is SkillRecord => Boolean(x))
      .slice(0, spec.activeCap)
      .map((s) => this.toSkillSlot(s));
    const passives = u.passives
      .map((id) => this.skillById.get(id))
      .filter((x): x is SkillRecord => Boolean(x))
      .slice(0, spec.passiveCap)
      .map((s) => this.toSkillSlot(s));
    const magic = u.magic
      .map((id) => this.magicById.get(id))
      .filter((x): x is MagicRecord => Boolean(x))
      .slice(0, 6)
      .map((m) => this.toMagicSlot(m));
    const lbRec = u.lbId ? this.lbById.get(u.lbId) : undefined;
    const tmrRec = u.tmrId ? this.equipById.get(u.tmrId) : undefined;
    const stmrRec = u.stmrId ? this.equipById.get(u.stmrId) : undefined;
    const lsRec = u.lsId ? this.lsById.get(u.lsId) : this.bundle.leaderSkills[0];
    const odRec = u.odId ? this.odById.get(u.odId) : this.bundle.overdrives[0];
    const vcRec = this.bundle.visionCards[0];

    return {
      ...draft,
      cloneSourceId: u.id,
      cloneSourceName: u.name,
      elements: u.elements.length ? u.elements.slice(0, 2) : draft.elements,
      roles: u.roles.length ? u.roles.slice(0, 3) : draft.roles,
      actives,
      passives,
      magic,
      lb: lbRec ? this.toLbSlot(lbRec) : draft.lb,
      shiftLb: draft.braveShift && lbRec ? this.toLbSlot(lbRec) : draft.shiftLb,
      tmr: tmrRec ? this.toEquipSlot(tmrRec, "tmr") : draft.tmr,
      stmr: spec.hasStmr && stmrRec ? this.toEquipSlot(stmrRec, "stmr") : null,
      leader: spec.hasLeaderSkill && lsRec ? this.toLsSlot(lsRec) : null,
      overdrive: (spec.hasOverdrive || draft.enableOverdriveOptIn) && odRec ? this.toOdSlot(odRec) : null,
      visionCard: spec.hasLeaderSkill && vcRec ? this.toVcSlot(vcRec) : draft.visionCard,
    };
  }

  /** Mode B: Reroll a synergistic real FFBE kit tuned to Era/Rarity/Role/Element while keeping pinned items */
  rollSynergisticKit(draft: UnitDraft, opts: RerollOptions): UnitDraft {
    const spec = getRaritySpec(opts.rarity);
    const pick = <T,>(arr: T[]): T | undefined => arr.length ? arr[Math.floor(Math.random() * arr.length)] : undefined;
    const shuffle = <T,>(arr: T[]): T[] => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };

    // Find donor units matching era + role (+ optional element)
    let pool = this.bundle.units.filter((u) => u.era === opts.era && u.roles.includes(opts.role));
    if (opts.elementLock !== "ANY") {
      const elPool = pool.filter((u) => u.elements.includes(opts.elementLock));
      if (elPool.length >= 2) pool = elPool;
    }
    if (pool.length < 3) pool = this.bundle.units.filter((u) => u.roles.includes(opts.role));
    if (pool.length < 1) pool = this.bundle.units;

    const anchor = pick(pool)!;
    const targetChain = anchor.chains[0] || (opts.role === "mag_atk" ? "CWA" : "BS");

    // Preserve pinned actives, then fill from matching chain family & role pool
    const pinnedActives = draft.actives.filter((x) => x.pinned);
    const activeCandidates = shuffle(
      this.bundle.skills.filter((s) => {
        if (s.kind !== "active") return false;
        if (opts.elementLock !== "ANY" && s.el && s.el !== opts.elementLock) return false;
        if (s.chain === targetChain) return true;
        if (opts.role === "tank" && s.tags.includes("Tank")) return true;
        if (opts.role === "healer" && s.tags.includes("Heal")) return true;
        if (opts.role === "support" && (s.tags.includes("Break") || s.tags.includes("Buff") || s.tags.includes("Imperil"))) return true;
        return false;
      })
    );
    const targetActiveCount = Math.min(spec.activeCap, Math.max(2, Math.min(6, spec.activeCap)));
    const newActives = [...pinnedActives];
    const usedIds = new Set(newActives.map((x) => x.sourceId));
    // Always prioritize 2+ skills from targetChain for synergy
    for (const s of activeCandidates.filter((x) => x.chain === targetChain)) {
      if (newActives.length >= targetActiveCount) break;
      if (!usedIds.has(s.id)) {
        usedIds.add(s.id);
        newActives.push(this.toSkillSlot(s));
      }
    }
    for (const s of activeCandidates) {
      if (newActives.length >= targetActiveCount) break;
      if (!usedIds.has(s.id)) {
        usedIds.add(s.id);
        newActives.push(this.toSkillSlot(s));
      }
    }

    // Passives
    const pinnedPassives = draft.passives.filter((x) => x.pinned);
    const passivePool = shuffle(
      anchor.passives.map((id) => this.skillById.get(id)).filter((x): x is SkillRecord => Boolean(x))
    );
    const newPassives = [...pinnedPassives];
    const usedP = new Set(newPassives.map((x) => x.sourceId));
    const targetPassiveCount = Math.min(spec.passiveCap, Math.max(1, Math.min(4, spec.passiveCap)));
    for (const p of passivePool) {
      if (newPassives.length >= targetPassiveCount) break;
      if (!usedP.has(p.id)) {
        usedP.add(p.id);
        newPassives.push(this.toSkillSlot(p));
      }
    }

    // Magic for mages/healers
    const pinnedMagic = draft.magic.filter((x) => x.pinned);
    const newMagic = [...pinnedMagic];
    if ((opts.role === "mag_atk" || opts.role === "healer") && newMagic.length < 3) {
      const mPool = shuffle(this.bundle.magic.filter((m) => opts.role === "healer" ? m.school === "White" : m.school === "Black"));
      for (const m of mPool) {
        if (newMagic.length >= 3) break;
        if (!newMagic.some((x) => x.sourceId === m.id)) newMagic.push(this.toMagicSlot(m));
      }
    }

    const lbRec = (anchor.lbId && this.lbById.get(anchor.lbId)) || pick(this.bundle.lbs);
    const tmrPool = this.bundle.equipment.filter((e) => e.rewardType === "tmr");
    const stmrPool = this.bundle.equipment.filter((e) => e.rewardType === "stmr");
    const tmrRec = (anchor.tmrId && this.equipById.get(anchor.tmrId)) || pick(tmrPool);
    const stmrRec = (anchor.stmrId && this.equipById.get(anchor.stmrId)) || pick(stmrPool);
    const lsRec = (anchor.lsId && this.lsById.get(anchor.lsId)) || pick(this.bundle.leaderSkills);
    const odRec = (anchor.odId && this.odById.get(anchor.odId)) || pick(this.bundle.overdrives);
    const vcRec = pick(this.bundle.visionCards);

    return {
      ...draft,
      rarity: opts.rarity,
      cloneSourceId: null,
      cloneSourceName: `Rerolled (${opts.era} · ${anchor.name} seed)`,
      actives: newActives,
      passives: newPassives,
      magic: newMagic,
      lb: draft.lb?.pinned ? draft.lb : (lbRec ? this.toLbSlot(lbRec) : draft.lb),
      tmr: draft.tmr?.pinned ? draft.tmr : (tmrRec ? this.toEquipSlot(tmrRec, "tmr") : draft.tmr),
      stmr: spec.hasStmr ? (draft.stmr?.pinned ? draft.stmr : (stmrRec ? this.toEquipSlot(stmrRec, "stmr") : null)) : null,
      leader: spec.hasLeaderSkill ? (draft.leader?.pinned ? draft.leader : (lsRec ? this.toLsSlot(lsRec) : null)) : null,
      overdrive: (spec.hasOverdrive || draft.enableOverdriveOptIn) ? (draft.overdrive?.pinned ? draft.overdrive : (odRec ? this.toOdSlot(odRec) : null)) : null,
      visionCard: spec.hasLeaderSkill ? (draft.visionCard?.pinned ? draft.visionCard : (vcRec ? this.toVcSlot(vcRec) : null)) : null,
    };
  }
}

let cachedRepo: FFBERepository | null = null;

export async function loadFFBERepository(url = "./data/ffbe_forge_index.json"): Promise<FFBERepository> {
  if (cachedRepo) return cachedRepo;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load FFBE database (${res.status})`);
  const data = (await res.json()) as FFBEIndexBundle;
  cachedRepo = new FFBERepository(data);
  return cachedRepo;
}
