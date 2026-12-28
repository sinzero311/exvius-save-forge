import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { FFBERepository, type FFBEIndexBundle } from "../src/data/FFBERepository";
import { RARITY_SPECS, createEmptyDraft } from "../src/engine/model";
import { exportCustomVisionZip } from "../src/engine/exporter";

const indexPath = "/workspace/exvius-save-forge-public/exvius_editor/data/ffbe_forge_index.json";
const bundle = JSON.parse(readFileSync(indexPath, "utf-8")) as FFBEIndexBundle;
const repo = new FFBERepository(bundle);

describe("Exvius Forge Companion v3", () => {
  it("loads the full real FFBE database across all 10 rarity tiers", () => {
    const m = repo.getManifest();
    expect(m.unitCount).toBeGreaterThan(1000);
    expect(m.skillCount).toBeGreaterThan(10000);
    expect(m.magicCount).toBeGreaterThan(200);
    expect(m.lbCount).toBeGreaterThan(1000);
    expect(m.equipCount).toBeGreaterThan(2000);
    expect(m.leaderSkillCount).toBeGreaterThan(300);
    expect(m.overdriveCount).toBeGreaterThan(100);
    expect(m.visionCardCount).toBeGreaterThan(300);
    expect(RARITY_SPECS.map((r) => r.id)).toEqual(["1*", "2*", "3*", "4*", "5*", "6*", "7*", "NV", "NVA", "NV+"]);
    for (const r of RARITY_SPECS) {
      expect(repo.searchUnits({ rarity: r.id, limit: 5 }).length).toBeGreaterThan(0);
    }
  });

  it("clones a real FFBE NV+ unit and preserves real FFBE IDs", () => {
    const rain = repo.searchUnits({ query: "Crimson Blade Rain", rarity: "NV+", limit: 5 })[0];
    expect(rain).toBeDefined();
    const draft = repo.cloneUnitIntoDraft(createEmptyDraft(1), rain.id);
    expect(draft.cloneSourceId).toBe(rain.id);
    expect(draft.actives.length).toBeGreaterThan(0);
    expect(draft.lb?.sourceId).toBeTruthy();
    expect(draft.tmr?.sourceId).toBeTruthy();
    expect(draft.stmr?.sourceId).toBeTruthy();
    expect(draft.leader?.sourceId).toBeTruthy();
    expect(draft.overdrive?.sourceId).toBeTruthy();
  });

  it("rerolls a synergistic kit while preserving pinned items", () => {
    const rain = repo.searchUnits({ rarity: "NV+", limit: 1 })[0];
    let draft = repo.cloneUnitIntoDraft(createEmptyDraft(2), rain.id);
    const pinnedSkill = { ...draft.actives[0], pinned: true };
    draft = { ...draft, actives: [pinnedSkill, ...draft.actives.slice(1)] };
    const rerolled = repo.rollSynergisticKit(draft, {
      era: "current_nvp",
      rarity: "NV+",
      role: "phys_atk",
      elementLock: "fire",
    });
    expect(rerolled.actives.some((a) => a.sourceId === pinnedSkill.sourceId && a.pinned)).toBe(true);
    expect(rerolled.actives.length).toBeGreaterThanOrEqual(2);
  });

  it("exports a valid v3 Custom Vision .zip with real sample sprites and Exvius Eternal mount tables", async () => {
    const p1 = "data:image/png;base64," + readFileSync("/workspace/vision-creation-station/release/test-samples/Masked_Sinzero_P1_128x128.png").toString("base64");
    const p2 = "data:image/png;base64," + readFileSync("/workspace/vision-creation-station/release/test-samples/Masked_Sinzero_P2_768x128.png").toString("base64");
    const rain = repo.searchUnits({ rarity: "NV+", limit: 1 })[0];
    let draft = repo.cloneUnitIntoDraft(createEmptyDraft(7), rain.id);
    draft = {
      ...draft,
      name: "Masked Sinzero",
      sprites: { ...draft.sprites, p1, p2 },
    };
    const res = await exportCustomVisionZip(draft);
    expect(res.filename).toBe("Custom.Vision.Masked.Sinzero.v3.zip");
    expect(res.bytes.length).toBeGreaterThan(10000);

    const z = await JSZip.loadAsync(res.bytes);
    expect(z.file("unit.json")).toBeTruthy();
    expect(z.file("kit_overrides.json")).toBeTruthy();
    expect(z.file("meta.json")).toBeTruthy();
    expect(z.file("sprites/p1_base.png")).toBeTruthy();
    expect(z.file("sprites/p2_base.png")).toBeTruthy();
    expect(z.file("vision-pack/manifest.json")).toBeTruthy();
    expect(z.file("vision-pack/tables/engine/F_UNIT_MST.ndjson")).toBeTruthy();
    expect(z.file("vision-pack/tables/engine/F_UNIT_SERIES_LV_ACQUIRE_MST.ndjson")).toBeTruthy();

    const unitJson = JSON.parse(await z.file("unit.json")!.async("string"));
    expect(unitJson.custom_unit_id).toBe(778000717);
    expect(unitJson.rarity).toBe("NV+");

    const metaJson = JSON.parse(await z.file("meta.json")!.async("string"));
    expect(metaJson.schema_version).toBe("3.0");
    expect(metaJson.clone_source_id).toBe(Number(rain.id));
  });
});
