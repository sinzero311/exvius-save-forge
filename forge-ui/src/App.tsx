import React, { useEffect, useRef, useState } from "react";
import { loadFFBERepository, type FFBERepository } from "./data/FFBERepository";
import { exportCustomVisionZip } from "./engine/exporter";
import {
  CHAIN_COLORS,
  ELEMENTS,
  ELEMENT_LABELS,
  RARITY_SPECS,
  ROLES,
  createEmptyDraft,
  getRaritySpec,
  type RarityId,
  type RoleId,
  type UnitDraft,
} from "./engine/model";
import { SpriteStep } from "./components/SpriteStep";
import { KitBuilderStep } from "./components/KitBuilderStep";
import { DatabaseTab } from "./components/DatabaseTab";

type TopTab = "home" | "save-forge" | "vision-forge" | "database";
type WizardStep = 1 | 2 | 3 | 4;

interface SaveStatus {
  filename: string | null;
  rank: number | null;
  unitCount: number | null;
}

declare global {
  interface Window {
    ForgeAndroid?: {
      saveFile?: (filename: string, base64Data: string) => void;
    };
  }
}

function detectPlatform(): string {
  if (typeof window === "undefined") return "Web";
  if (window.ForgeAndroid) return "Android APK";
  const ua = navigator.userAgent || "";
  if (/Windows/i.test(ua)) return "Windows · Web PWA";
  if (/Android/i.test(ua)) return "Android · Web";
  return "Web · Cloudflare";
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

const DRAFT_KEY = "exvius_forge_v3_draft";

export const App: React.FC = () => {
  const [tab, setTab] = useState<TopTab>("home");
  const [step, setStep] = useState<WizardStep>(1);
  const [step1Incomplete, setStep1Incomplete] = useState(false);
  const [repo, setRepo] = useState<FFBERepository | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ filename: null, rank: null, unitCount: null });
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<Event & { prompt?: () => Promise<void> } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportToast, setExportToast] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [saveForgeMounted, setSaveForgeMounted] = useState(false);

  const [draft, setDraft] = useState<UnitDraft>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as UnitDraft;
        if (parsed && parsed.version === 3) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return createEmptyDraft(1);
  });

  // Persist draft (excluding large sprite data URLs if quota exceeded)
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ ...draft, sprites: { ...draft.sprites, p1: null, p2: null }, shiftSprites: { ...draft.shiftSprites, p1: null, p2: null } })
        );
      } catch {
        // ignore
      }
    }
  }, [draft]);

  // Load shared local FFBE database
  useEffect(() => {
    loadFFBERepository()
      .then((r) => {
        setRepo(r);
        // Seed initial default draft with a real FFBE kit if empty
        setDraft((prev) => {
          if (prev.actives.length === 0 && !prev.lb && r.bundle.units.length > 0) {
            const rain = r.bundle.units.find((u) => u.name.includes("Crimson Blade Rain")) || r.bundle.units[0];
            return r.cloneUnitIntoDraft(prev, rain.id);
          }
          return prev;
        });
      })
      .catch((err) => setDbError(String(err)));
  }, []);

  // PWA install prompt capture (Windows Desktop / Chrome / Edge)
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as Event & { prompt?: () => Promise<void> });
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  // Listen to Save Forge iframe postMessage status updates
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data;
      if (d && d.type === "SAVE_FORGE_STATUS") {
        setSaveStatus({
          filename: d.filename || null,
          rank: typeof d.rank === "number" ? d.rank : null,
          unitCount: typeof d.unitCount === "number" ? d.unitCount : null,
        });
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // Mount Save Forge iframe on first visit and keep alive
  useEffect(() => {
    if (tab === "save-forge" && !saveForgeMounted) setSaveForgeMounted(true);
  }, [tab, saveForgeMounted]);

  const sendSaveForgeCmd = (cmd: string) => {
    setSaveForgeMounted(true);
    setTab("save-forge");
    setTimeout(() => {
      iframeRef.current?.contentWindow?.postMessage({ type: "EXVIUS_FORGE_CMD", cmd }, window.location.origin);
    }, 350);
  };

  const handleExportZip = async () => {
    setExporting(true);
    setExportToast(null);
    try {
      const res = await exportCustomVisionZip(draft);
      if (window.ForgeAndroid?.saveFile) {
        window.ForgeAndroid.saveFile(res.filename, bytesToBase64(res.bytes));
      } else {
        const blob = new Blob([res.bytes.buffer as ArrayBuffer], { type: "application/zip" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = res.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      setExportToast(`Exported ${res.filename} (${res.fileCount} files · Unit ID ${res.unitIds[0]})`);
    } catch (err) {
      setExportToast(`Export failed: ${String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const toggleRole = (role: RoleId) => {
    const has = draft.roles.includes(role);
    if (has) {
      if (draft.roles.length <= 1) return;
      onDraftChange({ ...draft, roles: draft.roles.filter((r) => r !== role) });
    } else if (draft.roles.length < 3) {
      onDraftChange({ ...draft, roles: [...draft.roles, role] });
    }
  };

  const toggleElement = (el: string) => {
    const has = draft.elements.includes(el);
    if (has) {
      if (draft.elements.length <= 1) return;
      onDraftChange({ ...draft, elements: draft.elements.filter((e) => e !== el) });
    } else if (draft.elements.length < 3) {
      onDraftChange({ ...draft, elements: [...draft.elements, el] });
    }
  };

  const onDraftChange = (next: UnitDraft) => {
    setDraft(next);
    if (step1Incomplete && next.name.trim()) setStep1Incomplete(false);
  };

  const handleCloneFromDb = (unitId: string) => {
    if (!repo) return;
    setDraft((prev) => repo.cloneUnitIntoDraft(prev, unitId));
    setTab("vision-forge");
    setStep(3);
  };

  const handleStartWithSprite = () => {
    setStep1Incomplete(true);
    setTab("vision-forge");
    setStep(2);
  };

  const spec = getRaritySpec(draft.rarity);
  const manifest = repo?.getManifest();
  const platformLabel = detectPlatform();

  return (
    <div className="app-shell">
      {/* Desktop Left Sidebar Rail */}
      <aside className="sidebar" aria-label="Main Navigation">
        <div className="brand-lockup">
          <img src="./icon-192.png" alt="Exvius Forge Companion" className="brand-icon" />
          <div>
            <div className="brand-title">Exvius Forge</div>
            <div className="brand-sub">Unified Companion v3.0</div>
          </div>
        </div>

        <nav className="nav-list">
          <button type="button" className={`nav-btn ${tab === "home" ? "active" : ""}`} onClick={() => setTab("home")} data-testid="nav-home">
            <span>🏠</span> Home
          </button>
          <button type="button" className={`nav-btn ${tab === "save-forge" ? "active" : ""}`} onClick={() => setTab("save-forge")} data-testid="nav-save-forge">
            <span>💾</span> Save Forge
          </button>
          <button type="button" className={`nav-btn ${tab === "vision-forge" ? "active" : ""}`} onClick={() => setTab("vision-forge")} data-testid="nav-vision-forge">
            <span>⚒️</span> Vision Forge
          </button>
          <button type="button" className={`nav-btn ${tab === "database" ? "active" : ""}`} onClick={() => setTab("database")} data-testid="nav-database">
            <span>📚</span> Database / Library
          </button>
        </nav>

        <div className="sidebar-footer">
          <div><strong>Local FFBE DB v3.0</strong></div>
          {manifest ? (
            <div>
              {manifest.unitCount.toLocaleString()} Units · {manifest.skillCount.toLocaleString()} Skills<br />
              {manifest.equipCount.toLocaleString()} Gear · 100% Local
            </div>
          ) : (
            <div>{dbError ? "DB load error" : "Loading local FFBE DB..."}</div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-col">
        {/* Consistent Top Header */}
        <header className="top-header">
          <div className="header-left">
            <img src="./icon-192.png" alt="" className="mobile-brand-img" />
            <div className="header-active-badge">
              Active:{" "}
              <strong>{saveStatus.filename || "No save loaded"}</strong>
              <span className="hide-mobile"> · Draft #{draft.unitId} ({draft.rarity})</span>
            </div>
          </div>
          <div className="header-pills">
            {deferredPrompt && (
              <button
                type="button"
                className="btn btn-gold btn-sm"
                onClick={async () => {
                  await deferredPrompt.prompt?.();
                  setDeferredPrompt(null);
                }}
              >
                Install App
              </button>
            )}
            <span className="pill hide-mobile">{platformLabel}</span>
            <span className="pill pill-green">
              <span className="dot-green" />
              {manifest ? `Offline Ready (DB v${manifest.dbVersion})` : "Loading DB..."}
            </span>
          </div>
        </header>

        {/* Content Area */}
        <main className="content-area">
          {/* Persistent Save Forge Iframe (kept alive in DOM so Pyodide never reloads!) */}
          {saveForgeMounted && (
            <div className="save-forge-frame-wrap" style={{ display: tab === "save-forge" ? "block" : "none" }}>
              <iframe
                ref={iframeRef}
                src="./save-forge.html?embedded=1"
                title="Exvius Save Forge"
                className="save-forge-frame"
                data-testid="save-forge-iframe"
              />
            </div>
          )}

          {/* Tab 1: Unified Home */}
          {tab === "home" && (
            <div className="scroll-pane">
              <div className="home-hero">
                <div className="home-hero-left">
                  <img src="./icon-192.png" alt="Exvius Forge" className="home-hero-icon" />
                  <div>
                    <div className="card-eyebrow">Exvius Forge Companion v3.0</div>
                    <h1 style={{ margin: "0 0 4px", fontSize: 24 }}>Save Forge &amp; Vision Creation Station</h1>
                    <div className="muted">
                      One unified companion app powered by a shared local FFBE Global r54 database. Runs 100% offline on Web, Windows Desktop, and Android.
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-primary" onClick={() => { setTab("vision-forge"); setStep(1); }}>
                    Start New Vision
                  </button>
                  <button type="button" className="btn btn-gold" onClick={handleStartWithSprite}>
                    Start with Sprite
                  </button>
                </div>
              </div>

              <div className="grid-2">
                {/* Resume Save Forge Card */}
                <div className="card card-gold">
                  <div className="card-eyebrow">Resume Save Forge</div>
                  <h2>Exvius Save Forge</h2>
                  <p className="muted">
                    {saveStatus.filename
                      ? `Loaded: ${saveStatus.filename} · Rank ${saveStatus.rank ?? "?"} · ${saveStatus.unitCount ?? "?"} Units · Backup safe`
                      : "Visual save editor for Exvius Offline & Exvius Eternal. Edit units, gil, lapis, gear, materia, and Vision Cards completely offline."}
                  </p>
                  <div className="btn-row">
                    <button type="button" className="btn btn-gold" onClick={() => setTab("save-forge")} data-testid="home-open-save-forge">
                      Open Save Editor
                    </button>
                    <button type="button" className="btn" onClick={() => sendSaveForgeCmd("open-save")}>
                      Open Save File
                    </button>
                  </div>
                </div>

                {/* Resume Vision Forge Card */}
                <div className="card card-crimson">
                  <div className="card-eyebrow">Resume Vision Forge</div>
                  <h2>Vision Creation Station v3</h2>
                  <p className="muted">
                    Draft: <strong>{draft.name}</strong> ({draft.unitId}) · <span className="pill pill-gold">{draft.rarity}</span> · Step {step} of 4 ·{" "}
                    {draft.actives.length} active skills wired
                  </p>
                  <div className="btn-row">
                    <button type="button" className="btn btn-primary" onClick={() => setTab("vision-forge")} data-testid="home-continue-vision">
                      Continue Forging
                    </button>
                    <button type="button" className="btn" onClick={handleExportZip} disabled={exporting}>
                      {exporting ? "Exporting..." : "Export .zip"}
                    </button>
                  </div>
                </div>
              </div>

              {exportToast && (
                <div className="alert alert-ok" style={{ marginBottom: 16 }}>
                  {exportToast}
                </div>
              )}

              <div className="card-eyebrow" style={{ marginBottom: 10 }}>1-Tap Quick Shortcuts</div>
              <div className="grid-4">
                <button type="button" className="shortcut-tile" onClick={() => sendSaveForgeCmd("open-save")}>
                  <span className="shortcut-title">📂 Open Save File</span>
                  <span className="shortcut-sub">Edit units, gil, lapis, gear</span>
                </button>
                <button
                  type="button"
                  className="shortcut-tile"
                  onClick={() => {
                    setDraft(createEmptyDraft(Math.floor(Math.random() * 800) + 2));
                    setTab("vision-forge");
                    setStep(1);
                  }}
                >
                  <span className="shortcut-title">⚒️ Forge New Vision</span>
                  <span className="shortcut-sub">Start Step 1 wizard (1★–NV+)</span>
                </button>
                <button type="button" className="shortcut-tile" onClick={() => setTab("database")}>
                  <span className="shortcut-title">📚 Browse FFBE Database</span>
                  <span className="shortcut-sub">
                    {manifest ? `${manifest.unitCount.toLocaleString()} units, chains, TMR/STMR` : "Units, chains, TMR/STMR"}
                  </span>
                </button>
                <button type="button" className="shortcut-tile" onClick={() => setInstallGuideOpen(true)}>
                  <span className="shortcut-title">💻 Install Guide</span>
                  <span className="shortcut-sub">Windows Desktop &amp; Android APK</span>
                </button>
              </div>
            </div>
          )}

          {/* Tab 3: Vision Forge (4-Step Wizard) */}
          {tab === "vision-forge" && (
            <div className="scroll-pane">
              <div className={`crystal-banner theme-${spec.theme}`}>
                <div>
                  <div className="card-eyebrow">Vision Creation Station v3 · Step {step} of 4</div>
                  <h2 style={{ margin: 0 }}>{draft.name || "Untitled Vision"}</h2>
                  <div className="muted">
                    {spec.label} ({spec.eraLabel}) · Max Lv {spec.maxLv} · LB Cap {spec.lbCap} · ID #{draft.unitId}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span className="pill pill-gold">{spec.label}</span>
                  {draft.elements.map((e) => (
                    <span key={e} className="pill pill-cyan">{ELEMENT_LABELS[e] || e}</span>
                  ))}
                </div>
              </div>

              {exportToast && <div className="alert alert-ok">{exportToast}</div>}

              {/* 4-Step Top Stepper */}
              <div className="stepper">
                {[
                  { n: 1 as WizardStep, label: step1Incomplete ? "Identity (Check)" : "Identity & Rarity" },
                  { n: 2 as WizardStep, label: "Sprites & Art" },
                  { n: 3 as WizardStep, label: "FFBE Kit Builder" },
                  { n: 4 as WizardStep, label: "Review & Export" },
                ].map((s) => (
                  <button
                    key={s.n}
                    type="button"
                    className={`step-pill ${step === s.n ? "active" : ""}`}
                    onClick={() => setStep(s.n)}
                    data-testid={`wizard-step-${s.n}`}
                  >
                    <span className="step-num">{s.n}</span>
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>

              {/* Step 1: Identity & Full Rarity Picker */}
              {step === 1 && (
                <div>
                  <div className="card card-gold" style={{ marginBottom: 16 }}>
                    <div className="card-eyebrow">Full Rarity Picker (1★ through NV+)</div>
                    <div className="rarity-grid">
                      {RARITY_SPECS.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className={`rarity-btn ${draft.rarity === r.id ? "active" : ""}`}
                          data-testid={`rarity-${r.id}`}
                          onClick={() => onDraftChange({ ...draft, rarity: r.id })}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                    <div className="muted">
                      <strong>{spec.label} ({spec.eraLabel}):</strong> Scale {spec.statScale}x (HP {spec.hpRange}) · Max Lv {spec.maxLv} ·{" "}
                      Caps: {spec.activeCap} active / {spec.passiveCap} passive · STMR: {spec.hasStmr ? "Yes" : "Locked"} ·{" "}
                      Leader Skill: {spec.hasLeaderSkill ? "Yes" : "Locked"} · Overdrive: {spec.hasOverdrive ? "Yes" : "Locked"}
                    </div>
                  </div>

                  <div className="card">
                    <div className="grid-2">
                      <div className="field">
                        <label>Unit Name</label>
                        <input
                          className="input"
                          value={draft.name}
                          onChange={(e) => onDraftChange({ ...draft, name: e.target.value })}
                          data-testid="input-unit-name"
                        />
                      </div>
                      <div className="field">
                        <label>Title / Subtitle</label>
                        <input
                          className="input"
                          value={draft.title}
                          onChange={(e) => onDraftChange({ ...draft, title: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="field">
                      <label>Roles (Pick up to 3 — FFBE Standard)</label>
                      <div className="chip-row">
                        {ROLES.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            className={`chip ${draft.roles.includes(r.id) ? "active" : ""}`}
                            onClick={() => toggleRole(r.id)}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="field">
                      <label>Elements (Pick up to 3)</label>
                      <div className="chip-row">
                        {ELEMENTS.map((el) => (
                          <button
                            key={el}
                            type="button"
                            className={`chip ${draft.elements.includes(el) ? "active" : ""}`}
                            onClick={() => toggleElement(el)}
                          >
                            {ELEMENT_LABELS[el]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="field">
                      <label>Short Unit Lore / Bio</label>
                      <textarea
                        className="textarea"
                        rows={2}
                        value={draft.bio}
                        onChange={(e) => onDraftChange({ ...draft, bio: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="sticky-bar">
                    <span className="muted">ID #{draft.unitId} · {spec.label}</span>
                    <button type="button" className="btn btn-primary" onClick={() => setStep(2)} data-testid="btn-next-step2">
                      Next: Sprites &amp; Art
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2: Sprites & Art */}
              {step === 2 && (
                <SpriteStep
                  draft={draft}
                  onChange={onDraftChange}
                  onBack={() => setStep(1)}
                  onNext={() => setStep(3)}
                />
              )}

              {/* Step 3: Real FFBE Kit Builder */}
              {step === 3 && repo && (
                <KitBuilderStep
                  repo={repo}
                  draft={draft}
                  onChange={onDraftChange}
                  onBack={() => setStep(2)}
                  onPreview={() => setStep(4)}
                  onExportNow={handleExportZip}
                  exporting={exporting}
                />
              )}

              {/* Step 4: Review & One-Tap .zip Export */}
              {step === 4 && (
                <div>
                  <div className={`vision-card-preview theme-${spec.theme}`}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                      <span className="pill pill-gold">{spec.label} · Lv {spec.maxLv}</span>
                      <span className="pill">ID #{draft.unitId}</span>
                    </div>
                    <h2 style={{ margin: "0 0 2px", fontSize: 22 }}>{draft.name}</h2>
                    <div className="muted" style={{ marginBottom: 12 }}>{draft.title}</div>

                    <div className="sprite-stage" style={{ height: 140, marginBottom: 12 }}>
                      {draft.sprites.p1 ? (
                        <img src={draft.sprites.p1} alt={draft.name} style={{ transform: draft.sprites.flip ? "scaleX(-1)" : undefined }} />
                      ) : (
                        <div className="muted">Auto-generated pixel sprite ready</div>
                      )}
                    </div>

                    <div className="chip-row" style={{ marginBottom: 10 }}>
                      {draft.roles.map((r) => (
                        <span key={r} className="pill pill-crimson">{ROLES.find((x) => x.id === r)?.short}</span>
                      ))}
                      {draft.elements.map((e) => (
                        <span key={e} className="pill pill-cyan">{ELEMENT_LABELS[e]}</span>
                      ))}
                    </div>

                    <div style={{ fontSize: 12.5, lineHeight: 1.6, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                      <div><strong>LB:</strong> {draft.lb ? draft.lb.name : "None"}</div>
                      <div><strong>TMR:</strong> {draft.tmr ? draft.tmr.name : "None"}</div>
                      {spec.hasStmr && <div><strong>STMR:</strong> {draft.stmr ? draft.stmr.name : "None"}</div>}
                      {spec.hasLeaderSkill && <div><strong>Leader Skill:</strong> {draft.leader ? `${draft.leader.name} (${draft.leader.boostPct || 500}%)` : "None"}</div>}
                      {(spec.hasOverdrive || draft.enableOverdriveOptIn) && (
                        <div><strong>Overdrive:</strong> {draft.overdrive ? draft.overdrive.name : "None"}</div>
                      )}
                      <div style={{ marginTop: 6 }}>
                        <strong>Active Kit ({draft.actives.length}):</strong>{" "}
                        {draft.actives.slice(0, 5).map((a) => (
                          <span key={a.uid} style={{ marginRight: 6 }}>
                            {a.name}{" "}
                            {a.chain && (
                              <span className="chain-badge" style={{ background: CHAIN_COLORS[a.chain] || "#22d3ee" }}>{a.chain}</span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: "center" }}>
                    <button
                      type="button"
                      className="btn btn-gold"
                      style={{ padding: "13px 28px", fontSize: 16 }}
                      onClick={handleExportZip}
                      disabled={exporting}
                      data-testid="btn-export-zip-final"
                    >
                      {exporting ? "Building Custom Vision .zip..." : "One-Tap Export .zip for Exvius Eternal"}
                    </button>
                    <div className="muted" style={{ marginTop: 8 }}>
                      Exports unit.json, kit_overrides.json, meta.json, sprites/, and Exvius Eternal vision-pack/ mount tables.
                    </div>
                  </div>

                  <div className="sticky-bar">
                    <button type="button" className="btn" onClick={() => setStep(3)}>Back: Edit Kit</button>
                    <button type="button" className="btn btn-gold" onClick={handleExportZip} disabled={exporting}>
                      Export .zip
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Shared FFBE Database / Library */}
          {tab === "database" && repo && <DatabaseTab repo={repo} onCloneUnit={handleCloneFromDb} />}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        <button type="button" className={`mobile-tab ${tab === "home" ? "active" : ""}`} onClick={() => setTab("home")}>
          <span>🏠</span><span>Home</span>
        </button>
        <button type="button" className={`mobile-tab ${tab === "save-forge" ? "active" : ""}`} onClick={() => setTab("save-forge")}>
          <span>💾</span><span>Save Forge</span>
        </button>
        <button type="button" className={`mobile-tab ${tab === "vision-forge" ? "active" : ""}`} onClick={() => setTab("vision-forge")}>
          <span>⚒️</span><span>Vision Forge</span>
        </button>
        <button type="button" className={`mobile-tab ${tab === "database" ? "active" : ""}`} onClick={() => setTab("database")}>
          <span>📚</span><span>Database</span>
        </button>
      </nav>

      {/* Install Guide Modal */}
      {installGuideOpen && (
        <div className="drawer-backdrop" onClick={() => setInstallGuideOpen(false)}>
          <div className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <strong>Install Exvius Forge Companion (Windows &amp; Android)</strong>
              <button type="button" className="btn btn-sm" onClick={() => setInstallGuideOpen(false)}>Close</button>
            </div>
            <div className="drawer-body">
              <div className="card" style={{ marginBottom: 12 }}>
                <div className="card-eyebrow">Windows Desktop (Standalone App)</div>
                <p className="muted">
                  Open this site in Microsoft Edge or Google Chrome on Windows, click the <strong>Install App</strong> icon in the address bar
                  (or menu → Apps → Install Exvius Forge Companion). It pins to your Start Menu and Desktop with our crimson-gold anvil icon
                  and works 100% offline with the full local FFBE database.
                </p>
              </div>
              <div className="card">
                <div className="card-eyebrow">Android APK</div>
                <p className="muted">
                  Install <strong>Exvius.Forge.v3.0.0.apk</strong> directly on your Android phone. The complete FFBE database and Pyodide Save Forge
                  runtime are bundled inside the APK for instant offline use and native save/zip file picking.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
