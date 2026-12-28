import JSZip from "jszip";
import { buildArtPack, placeholderSheet, placeholderSprite } from "./art";
import {
  ELEMENT_CAT,
  ROLES,
  getRaritySpec,
  idsFor,
  safeFileName,
  type KitSlotItem,
  type SpriteState,
  type UnitDraft,
} from "./model";
import { decodePng, encodePng, flipHorizontal, type RgbaImage } from "./png";

const KEY = {
  unit: "w70q4492",
  unitExplain: "u30a6298",
  ability: "36154759",
  abilityExplain: "52142663",
  lb: "64095344",
  lbExplain: "33881115",
  equip: "m3776054",
  equipExplain: "12061273",
  materia: "42785852",
  materiaExplain: "66334422",
  leader: "77442211",
  overdrive: "88553322",
  visionCard: "99664433",
};

const REAL_STAT_BASE = [16500, 720, 560, 420, 560, 420];

function dataUrlToBytes(url: string): Uint8Array {
  const b64 = url.includes(",") ? url.split(",")[1] : url;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function resolveSprites(sp: SpriteState, seed: number): Promise<{ p1: RgbaImage; p2: RgbaImage | null }> {
  let p1 = sp.p1 ? decodePng(dataUrlToBytes(sp.p1)) : placeholderSprite(seed, 0);
  let p2 = sp.p2 ? decodePng(dataUrlToBytes(sp.p2)) : (sp.p1 ? null : placeholderSheet(seed));
  if (sp.flip) {
    p1 = flipHorizontal(p1);
    if (p2) p2 = flipHorizontal(p2);
  }
  return { p1, p2 };
}

function roleCodes(draft: UnitDraft): string {
  const codes: string[] = [];
  for (const role of draft.roles.slice(0, 3)) {
    const code = ROLES.find((r) => r.id === role)?.code || "1";
    if (!codes.includes(code)) codes.push(code);
    if (role === "healer" && !codes.includes("6")) codes.push("6");
  }
  return (codes.length ? codes : ["1"]).slice(0, 3).join(",");
}

function categoryCodes(draft: UnitDraft): string {
  const cats = new Set<string>(["770800001"]); // Player Created category
  for (const el of draft.elements) {
    if (ELEMENT_CAT[el]) cats.add(ELEMENT_CAT[el]);
  }
  const roleCat: Record<string, string> = {
    phys_atk: "20000001",
    mag_atk: "20000002",
    tank: "20000003",
    healer: "20000005",
    support: "20000007",
    finisher: "20000001",
  };
  for (const r of draft.roles) if (roleCat[r]) cats.add(roleCat[r]);
  return [...cats].join(",");
}

function scaledStats(draft: UnitDraft): number[] {
  const spec = getRaritySpec(draft.rarity);
  const tune = [draft.statTune.hp, draft.statTune.mp, draft.statTune.atk, draft.statTune.def, draft.statTune.mag, draft.statTune.spr];
  return REAL_STAT_BASE.map((v, i) => Math.max(10, Math.round(v * spec.statScale * ((tune[i] || 100) / 100))));
}

function summarizeSlot(item: KitSlotItem | null) {
  if (!item) return null;
  return {
    ffbe_id: item.sourceId,
    original_name: item.origName,
    display_name: item.name,
    flavor_text: item.desc,
    kind: item.kind,
    chain_family: item.chain || null,
    hits: item.hitsOverride ?? item.hits ?? null,
    element: item.el || null,
    mp_cost: item.mp ?? null,
    mod_override: item.modOverride ?? null,
  };
}

export interface ExportResult {
  bytes: Uint8Array;
  filename: string;
  unitIds: string[];
  fileCount: number;
  notes: string[];
}

export async function exportCustomVisionZip(draft: UnitDraft, basePackBytes?: Uint8Array): Promise<ExportResult> {
  const zip = new JSZip();
  const ids = idsFor(draft.unitId);
  const spec = getRaritySpec(draft.rarity);
  const stats = scaledStats(draft);
  const unitIds = [ids.nv];
  if (draft.rarity === "NV+") unitIds.push(ids.nvp);
  if (draft.braveShift) {
    unitIds.push(ids.bs);
    if (draft.rarity === "NV+") unitIds.push(ids.bsp);
  }

  // 1. Resolve and bundle clean RGBA PNG sprites (facing LEFT)
  const baseSp = await resolveSprites(draft.sprites, ids.creation);
  const baseArt = buildArtPack(ids.nv, baseSp.p1, baseSp.p2, draft.sprites.nudgeY);

  zip.file("sprites/p1_base.png", encodePng(baseSp.p1));
  if (baseSp.p2) zip.file("sprites/p2_base.png", encodePng(baseSp.p2));

  // Add Exvius Eternal vision-pack sprite assets
  for (const [rel, val] of Object.entries(baseArt.files)) {
    zip.file(`vision-pack/${rel}`, val);
  }

  let bsSpritePaths: { p1?: string; p2?: string } = {};
  if (draft.braveShift) {
    const bsSp = await resolveSprites(draft.shiftSprites, ids.creation + 17);
    const bsArt = buildArtPack(ids.bs, bsSp.p1, bsSp.p2, draft.shiftSprites.nudgeY);
    zip.file("sprites/p1_bs.png", encodePng(bsSp.p1));
    bsSpritePaths.p1 = "sprites/p1_bs.png";
    if (bsSp.p2) {
      zip.file("sprites/p2_bs.png", encodePng(bsSp.p2));
      bsSpritePaths.p2 = "sprites/p2_bs.png";
    }
    for (const [rel, val] of Object.entries(bsArt.files)) {
      zip.file(`vision-pack/${rel}`, val);
    }
  }

  // 2. Gemini v3 Manifest Contract: unit.json, kit_overrides.json, meta.json
  const unitJson = {
    schema_version: "3.0",
    custom_unit_id: Number(ids.nv),
    unit_ids: unitIds.map(Number),
    name: draft.name.trim() || "Custom Vision",
    title: draft.title.trim() || "Forged Vision",
    bio: draft.bio.trim(),
    rarity: draft.rarity,
    era: spec.era,
    max_level: spec.maxLv,
    lb_cap: spec.lbCap,
    roles: draft.roles,
    role_codes: roleCodes(draft),
    elements: draft.elements,
    categories: categoryCodes(draft),
    brave_shift: draft.braveShift,
    shift_name: draft.braveShift ? (draft.shiftName.trim() || `${draft.name} (BS)`) : null,
    base_stats: {
      hp: stats[0],
      mp: stats[1],
      atk: stats[2],
      def: stats[3],
      mag: stats[4],
      spr: stats[5],
    },
    sprites: {
      p1_base: "sprites/p1_base.png",
      p2_base: baseSp.p2 ? "sprites/p2_base.png" : null,
      p1_bs: bsSpritePaths.p1 || null,
      p2_bs: bsSpritePaths.p2 || null,
    },
  };

  const kitOverridesJson = {
    schema_version: "3.0",
    preserve_ffbe_mechanics_ids: true,
    active_abilities: draft.actives.map(summarizeSlot),
    magic_spells: draft.magic.map(summarizeSlot),
    passives: draft.passives.map(summarizeSlot),
    limit_burst: summarizeSlot(draft.lb),
    shift_limit_burst: draft.braveShift ? summarizeSlot(draft.shiftLb) : null,
    tmr: summarizeSlot(draft.tmr),
    stmr: spec.hasStmr ? summarizeSlot(draft.stmr) : null,
    vision_card: spec.hasLeaderSkill ? summarizeSlot(draft.visionCard) : null,
    leader_skill: spec.hasLeaderSkill ? summarizeSlot(draft.leader) : null,
    overdrive: (spec.hasOverdrive || draft.enableOverdriveOptIn) ? summarizeSlot(draft.overdrive) : null,
    advanced_overrides: draft.advanced ? { stat_tune_pct: draft.statTune } : null,
  };

  const metaJson = {
    schema_version: "3.0",
    generator: "Exvius Forge Companion v3.0.0",
    target_engine: "Exvius Eternal (Offline NV+)",
    clone_source_id: draft.cloneSourceId ? Number(draft.cloneSourceId) : null,
    clone_source_name: draft.cloneSourceName,
    exported_at: new Date().toISOString(),
    key_hints: Object.keys(KEY),
  };

  zip.file("unit.json", JSON.stringify(unitJson, null, 2));
  zip.file("kit_overrides.json", JSON.stringify(kitOverridesJson, null, 2));
  zip.file("meta.json", JSON.stringify(metaJson, null, 2));

  // 3. Exvius Eternal Vision Pack engine tables (mountable addon layer)
  const unitRows = unitIds.map((uid, idx) => ({
    "3HriTp6B": uid,
    "G4L0YIB2": idx >= (draft.rarity === "NV+" ? 2 : 1) ? (draft.shiftName || draft.name) : draft.name,
    "woghJa61": ids.nv,
    "rarity": draft.rarity,
    "roles": roleCodes(draft),
    "categories": categoryCodes(draft),
    "stats": stats,
    "lb_id": draft.lb?.sourceId || "",
    "tmr_id": draft.tmr?.sourceId || "",
    "stmr_id": spec.hasStmr ? (draft.stmr?.sourceId || "") : "",
    "ls_id": spec.hasLeaderSkill ? (draft.leader?.sourceId || "") : "",
    "od_id": (spec.hasOverdrive || draft.enableOverdriveOptIn) ? (draft.overdrive?.sourceId || "") : "",
  }));

  const learnRows = [
    ...draft.actives.map((a, i) => ({ "woghJa61": ids.nv, "1Zsh27mS": a.sourceId, "kind": "active", "display_name": a.name, "lv": Math.min(spec.maxLv, 1 + i * 8) })),
    ...draft.passives.map((p, i) => ({ "woghJa61": ids.nv, "1Zsh27mS": p.sourceId, "kind": "passive", "display_name": p.name, "lv": Math.min(spec.maxLv, 1 + i * 10) })),
    ...draft.magic.map((m, i) => ({ "woghJa61": ids.nv, "1Zsh27mS": m.sourceId, "kind": "magic", "display_name": m.name, "lv": Math.min(spec.maxLv, 5 + i * 10) })),
  ];

  const visionManifest = {
    schema: "exvius-eternal-player-vision/3.0",
    name: draft.name.trim() || "Custom Vision",
    version: "3.0.0",
    custom_unit_id: ids.nv,
    unit_ids: unitIds,
    rarity: draft.rarity,
    has_base_pack: Boolean(basePackBytes),
    created_at: metaJson.exported_at,
  };

  zip.file("vision-pack/manifest.json", JSON.stringify(visionManifest, null, 2));
  zip.file("vision-pack/tables/engine/F_UNIT_MST.ndjson", unitRows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  zip.file("vision-pack/tables/engine/F_UNIT_SERIES_LV_ACQUIRE_MST.ndjson", learnRows.map((r) => JSON.stringify(r)).join("\n") + "\n");

  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  const filename = `Custom.Vision.${safeFileName(draft.name)}.v3.zip`;
  const fileCount = Object.keys(zip.files).filter((k) => !zip.files[k].dir).length;

  return {
    bytes,
    filename,
    unitIds,
    fileCount,
    notes: [
      `Custom Unit ID: ${ids.nv} (${draft.rarity})`,
      `${draft.actives.length} active abilities, ${draft.passives.length} passives, ${draft.magic.length} spells wired to real FFBE IDs`,
      `Includes unit.json, kit_overrides.json, meta.json, sprites/, and Exvius Eternal vision-pack/ mount layer`,
    ],
  };
}
