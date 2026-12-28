import React, { useMemo, useState } from "react";
import type { FFBERepository } from "../data/FFBERepository";
import {
  CHAIN_COLORS,
  ELEMENTS,
  ELEMENT_LABELS,
  ERAS,
  ROLES,
  computeSynergyAlerts,
  getRaritySpec,
  type EraId,
  type KitSlotItem,
  type RarityId,
  type RoleId,
  type UnitDraft,
} from "../engine/model";

interface Props {
  repo: FFBERepository;
  draft: UnitDraft;
  onChange: (next: UnitDraft) => void;
  onBack: () => void;
  onPreview: () => void;
  onExportNow: () => void;
  exporting: boolean;
}

type BuilderMode = "clone" | "reroll" | "mix";
type DrawerKind = "active" | "magic" | "passive" | "lb" | "shiftLb" | "tmr" | "stmr" | "vc" | "ls" | "od";

export const KitBuilderStep: React.FC<Props> = ({
  repo,
  draft,
  onChange,
  onBack,
  onPreview,
  onExportNow,
  exporting,
}) => {
  const [mode, setMode] = useState<BuilderMode>("clone");
  // Mode A filters
  const [unitQuery, setUnitQuery] = useState("");
  const [unitRarity, setUnitRarity] = useState<RarityId | "ALL">("ALL");
  const [unitRole, setUnitRole] = useState<RoleId | "ALL">("ALL");
  const [unitChain, setUnitChain] = useState("ALL");

  // Mode B reroll controls
  const spec = getRaritySpec(draft.rarity);
  const [rerollEra, setRerollEra] = useState<EraId>(spec.era);
  const [rerollRole, setRerollRole] = useState<RoleId>(draft.roles[0] || "phys_atk");
  const [rerollElem, setRerollElem] = useState<string>(draft.elements[0] || "ANY");

  // Mode C searchable drawer
  const [drawer, setDrawer] = useState<{ kind: DrawerKind; replaceUid?: string } | null>(null);
  const [drawerQuery, setDrawerQuery] = useState("");
  const [drawerChain, setDrawerChain] = useState("ALL");
  const [renameTarget, setRenameTarget] = useState<{
    list: "actives" | "magic" | "passives" | "lb" | "shiftLb" | "tmr" | "stmr" | "vc" | "ls" | "od";
    uid?: string;
    name: string;
    desc: string;
  } | null>(null);

  const unitResults = useMemo(
    () => repo.searchUnits({ query: unitQuery, rarity: unitRarity, role: unitRole, chain: unitChain, limit: 30 }),
    [repo, unitQuery, unitRarity, unitRole, unitChain]
  );

  const synergyAlerts = useMemo(() => computeSynergyAlerts(draft), [draft]);

  const openDrawer = (kind: DrawerKind, replaceUid?: string) => {
    setDrawer({ kind, replaceUid });
    setDrawerQuery("");
    setDrawerChain("ALL");
  };

  const togglePinList = (listKey: "actives" | "magic" | "passives", uid: string) => {
    onChange({
      ...draft,
      [listKey]: draft[listKey].map((item) => (item.uid === uid ? { ...item, pinned: !item.pinned } : item)),
    });
  };

  const removeList = (listKey: "actives" | "magic" | "passives", uid: string) => {
    onChange({
      ...draft,
      [listKey]: draft[listKey].filter((item) => item.uid !== uid),
    });
  };

  const togglePinSingle = (key: "lb" | "shiftLb" | "tmr" | "stmr" | "visionCard" | "leader" | "overdrive") => {
    const cur = draft[key];
    if (!cur) return;
    onChange({ ...draft, [key]: { ...cur, pinned: !cur.pinned } });
  };

  const applyDrawerPick = (item: KitSlotItem) => {
    if (!drawer) return;
    const { kind, replaceUid } = drawer;
    if (kind === "active" || kind === "magic" || kind === "passive") {
      const key = kind === "active" ? "actives" : kind === "magic" ? "magic" : "passives";
      const cap = kind === "active" ? spec.activeCap : kind === "passive" ? spec.passiveCap : 8;
      const list = [...draft[key]];
      if (replaceUid) {
        const idx = list.findIndex((x) => x.uid === replaceUid);
        if (idx >= 0) list[idx] = item;
      } else {
        if (list.length >= cap) list.pop();
        list.push(item);
      }
      onChange({ ...draft, [key]: list });
    } else if (kind === "lb") onChange({ ...draft, lb: item });
    else if (kind === "shiftLb") onChange({ ...draft, shiftLb: item });
    else if (kind === "tmr") onChange({ ...draft, tmr: item });
    else if (kind === "stmr") onChange({ ...draft, stmr: item });
    else if (kind === "vc") onChange({ ...draft, visionCard: item });
    else if (kind === "ls") onChange({ ...draft, leader: item });
    else if (kind === "od") onChange({ ...draft, overdrive: item });
    setDrawer(null);
  };

  const saveRename = () => {
    if (!renameTarget) return;
    const { list, uid, name, desc } = renameTarget;
    if (list === "actives" || list === "magic" || list === "passives") {
      onChange({
        ...draft,
        [list]: draft[list].map((x) => (x.uid === uid ? { ...x, name: name.trim() || x.origName, desc } : x)),
      });
    } else {
      const mapKey = list === "vc" ? "visionCard" : list === "ls" ? "leader" : list === "od" ? "overdrive" : list;
      const cur = draft[mapKey];
      if (cur) {
        onChange({ ...draft, [mapKey]: { ...cur, name: name.trim() || cur.origName, desc } });
      }
    }
    setRenameTarget(null);
  };

  const renderSingleSlot = (
    label: string,
    drawerKind: DrawerKind,
    draftKey: "lb" | "shiftLb" | "tmr" | "stmr" | "visionCard" | "leader" | "overdrive",
    renameKey: "lb" | "shiftLb" | "tmr" | "stmr" | "vc" | "ls" | "od",
    lockedText?: string
  ) => {
    const item = draft[draftKey];
    if (lockedText) {
      return (
        <div className="kit-row" style={{ opacity: 0.6 }}>
          <div>
            <div className="kit-row-title">
              <span>{label}</span>
              <span className="pill">Locked for {spec.label}</span>
            </div>
            <div className="kit-row-sub">{lockedText}</div>
          </div>
        </div>
      );
    }
    return (
      <div className={`kit-row ${item?.pinned ? "pinned" : ""}`}>
        <div>
          <div className="kit-row-title">
            <span style={{ color: "#fde68a", fontSize: 12, textTransform: "uppercase" }}>{label}:</span>
            <span>{item ? item.name : "Not assigned"}</span>
            {item?.chain && (
              <span className="chain-badge" style={{ background: CHAIN_COLORS[item.chain] || "#22d3ee" }}>
                {item.chain}
              </span>
            )}
            {item?.boostPct && <span className="pill pill-gold">{item.boostPct}%</span>}
            {item?.pinned && <span className="pill pill-gold">Pinned</span>}
          </div>
          <div className="kit-row-sub">
            {item
              ? `FFBE ID ${item.sourceId}${item.origName !== item.name ? ` (was ${item.origName})` : ""} · ${item.desc || "Real FFBE mechanics"}`
              : `Tap Swap to pick a real FFBE ${label} from the local database.`}
          </div>
        </div>
        <div className="kit-row-actions">
          <button type="button" className="btn btn-sm" onClick={() => openDrawer(drawerKind)}>
            Swap
          </button>
          {item && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setRenameTarget({ list: renameKey, name: item.name, desc: item.desc })}
              >
                Rename
              </button>
              <button
                type="button"
                className={`btn btn-sm ${item.pinned ? "btn-gold" : ""}`}
                onClick={() => togglePinSingle(draftKey)}
              >
                {item.pinned ? "Pinned" : "Pin"}
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div>
      {/* 3-Tab Mode Control */}
      <div className="seg-3" role="tablist" aria-label="Kit Builder Mode">
        <button
          type="button"
          className={`seg-btn ${mode === "clone" ? "active" : ""}`}
          onClick={() => setMode("clone")}
          data-testid="mode-clone"
        >
          Clone Unit
        </button>
        <button
          type="button"
          className={`seg-btn ${mode === "reroll" ? "active" : ""}`}
          onClick={() => setMode("reroll")}
          data-testid="mode-reroll"
        >
          Reroll
        </button>
        <button
          type="button"
          className={`seg-btn ${mode === "mix" ? "active" : ""}`}
          onClick={() => setMode("mix")}
          data-testid="mode-mix"
        >
          Mix &amp; Match
        </button>
      </div>

      {/* Mode A: Clone Unit */}
      {mode === "clone" && (
        <div className="card card-crimson" style={{ marginBottom: 16 }}>
          <div className="card-eyebrow">Mode A · Clone Real FFBE Unit</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
            <input
              className="input"
              style={{ flex: "1 1 220px" }}
              placeholder="Search FFBE unit (e.g. Rain, Sephiroth, Cloud, Esther, BS)..."
              value={unitQuery}
              onChange={(e) => setUnitQuery(e.target.value)}
              data-testid="clone-unit-search"
            />
            <select className="select" style={{ width: 120 }} value={unitRarity} onChange={(e) => setUnitRarity(e.target.value as RarityId | "ALL")}>
              <option value="ALL">Rarity: All</option>
              <option value="NV+">NV+</option>
              <option value="NV">NV</option>
              <option value="NVA">NVA</option>
              <option value="7*">7★</option>
              <option value="6*">6★</option>
              <option value="5*">5★</option>
              <option value="4*">4★</option>
              <option value="3*">3★</option>
            </select>
            <select className="select" style={{ width: 140 }} value={unitRole} onChange={(e) => setUnitRole(e.target.value as RoleId | "ALL")}>
              <option value="ALL">Role: All</option>
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.short}</option>)}
            </select>
          </div>
          <div className="chip-row" style={{ marginBottom: 12 }}>
            {["ALL", "BS", "AMoE", "EN", "CWA", "SR", "DR"].map((cf) => (
              <button
                key={cf}
                type="button"
                className={`chip ${unitChain === cf ? "active" : ""}`}
                onClick={() => setUnitChain(cf)}
              >
                {cf === "ALL" ? "All Chains" : cf}
              </button>
            ))}
          </div>
          <div style={{ maxHeight: 240, overflowY: "auto", paddingRight: 4 }}>
            {unitResults.map((u) => (
              <div key={u.id} className="kit-row">
                <div>
                  <div className="kit-row-title">
                    <span>{u.name}</span>
                    <span className="pill pill-gold">{u.rarity}</span>
                    {u.chains.map((c) => (
                      <span key={c} className="chain-badge" style={{ background: CHAIN_COLORS[c] || "#22d3ee" }}>{c}</span>
                    ))}
                  </div>
                  <div className="kit-row-sub">
                    {u.actives.length} actives · {u.passives.length} passives · {u.elements.join(", ") || "non-elemental"}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-testid={`clone-btn-${u.id}`}
                  onClick={() => onChange(repo.cloneUnitIntoDraft(draft, u.id))}
                >
                  Clone Kit
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mode B: Reroll by Era/Tier */}
      {mode === "reroll" && (
        <div className="card card-gold" style={{ marginBottom: 16 }}>
          <div className="card-eyebrow">Mode B · Synergistic Kit Reroller</div>
          <div className="field">
            <label>Era / Power Tier</label>
            <div className="chip-row">
              {ERAS.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className={`chip ${rerollEra === e.id ? "active" : ""}`}
                  onClick={() => setRerollEra(e.id)}
                >
                  {e.label}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Primary Role</label>
            <div className="chip-row">
              {ROLES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`chip ${rerollRole === r.id ? "active" : ""}`}
                  onClick={() => setRerollRole(r.id)}
                >
                  {r.short}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Element Lock (Optional)</label>
            <div className="chip-row">
              <button type="button" className={`chip ${rerollElem === "ANY" ? "active" : ""}`} onClick={() => setRerollElem("ANY")}>
                Any Element
              </button>
              {ELEMENTS.map((el) => (
                <button
                  key={el}
                  type="button"
                  className={`chip ${rerollElem === el ? "active" : ""}`}
                  onClick={() => setRerollElem(el)}
                >
                  {ELEMENT_LABELS[el]}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-gold"
            data-testid="reroll-kit-btn"
            onClick={() =>
              onChange(
                repo.rollSynergisticKit(draft, {
                  era: rerollEra,
                  rarity: draft.rarity,
                  role: rerollRole,
                  elementLock: rerollElem,
                })
              )
            }
          >
            Reroll Kit (Keep Pinned)
          </button>
        </div>
      )}

      {/* Mode C: Quick Mix & Match Launchers */}
      {mode === "mix" && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-eyebrow">Mode C · Mix &amp; Match Drawers</div>
          <div className="muted" style={{ marginBottom: 10 }}>
            Tap any slot below to open its searchable real FFBE database drawer:
          </div>
          <div className="chip-row">
            <button type="button" className="btn btn-primary btn-sm" data-testid="drawer-active" onClick={() => openDrawer("active")}>+ Active Ability</button>
            <button type="button" className="btn btn-sm" onClick={() => openDrawer("magic")}>+ Magic Spell</button>
            <button type="button" className="btn btn-sm" onClick={() => openDrawer("passive")}>+ Passive</button>
            <button type="button" className="btn btn-sm" onClick={() => openDrawer("lb")}>Pick Limit Burst</button>
            <button type="button" className="btn btn-sm" onClick={() => openDrawer("tmr")}>Pick TMR</button>
            {spec.hasStmr && <button type="button" className="btn btn-sm" onClick={() => openDrawer("stmr")}>Pick STMR</button>}
            {spec.hasLeaderSkill && <button type="button" className="btn btn-sm" onClick={() => openDrawer("ls")}>Pick Leader Skill</button>}
            {(spec.hasOverdrive || draft.enableOverdriveOptIn) && <button type="button" className="btn btn-sm" onClick={() => openDrawer("od")}>Pick Overdrive</button>}
            {spec.hasLeaderSkill && <button type="button" className="btn btn-sm" onClick={() => openDrawer("vc")}>Pick Vision Card</button>}
          </div>
        </div>
      )}

      {/* Synergy Alerts */}
      {draft.cloneSourceName && (
        <div className="alert alert-ok">
          Source: <strong>{draft.cloneSourceName}</strong> · Tap any item below to Swap, Rename, or Pin.
        </div>
      )}
      {synergyAlerts.map((a, i) => (
        <div key={i} className={`alert ${a.level === "ok" ? "alert-ok" : "alert-warn"}`}>
          <span>{a.level === "ok" ? "Synergy OK:" : "Synergy Tip:"}</span>
          <span>{a.text}</span>
        </div>
      ))}

      {/* Core Kit Slots (LB, TMR, STMR, LS, OD, VC) */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-eyebrow">Signature Kit · {spec.label} ({spec.eraLabel})</div>
        {renderSingleSlot("Limit Burst", "lb", "lb", "lb")}
        {draft.braveShift && renderSingleSlot("Brave Shift LB", "shiftLb", "shiftLb", "shiftLb")}
        {renderSingleSlot("TMR", "tmr", "tmr", "tmr")}
        {renderSingleSlot("STMR", "stmr", "stmr", "stmr", spec.hasStmr ? undefined : "Unlocks at 7★, NV, NVA, or NV+")}
        {renderSingleSlot("Leader Skill", "ls", "leader", "ls", spec.hasLeaderSkill ? undefined : "Unlocks at NV, NVA, or NV+")}
        {renderSingleSlot(
          "Overdrive",
          "od",
          "overdrive",
          "od",
          spec.hasOverdrive || draft.enableOverdriveOptIn ? undefined : "Unlocks at NV+ (or enable opt-in under Advanced Mode)"
        )}
        {spec.hasLeaderSkill && renderSingleSlot("Vision Card", "vc", "visionCard", "vc")}
      </div>

      {/* Active Abilities */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div>
            <div className="card-eyebrow">Active Abilities ({draft.actives.length} / {spec.activeCap})</div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openDrawer("active")}>
            + Add Ability
          </button>
        </div>
        {draft.actives.length === 0 && (
          <div className="muted">No active abilities yet. Clone a unit, Reroll a kit, or tap "+ Add Ability".</div>
        )}
        {draft.actives.map((a) => (
          <div key={a.uid} className={`kit-row ${a.pinned ? "pinned" : ""}`}>
            <div>
              <div className="kit-row-title">
                <span>{a.name}</span>
                {a.chain && (
                  <span className="chain-badge" style={{ background: CHAIN_COLORS[a.chain] || "#22d3ee" }}>{a.chain}</span>
                )}
                {a.hits ? <span className="pill">{a.hits} hits</span> : null}
                {a.mp ? <span className="pill pill-cyan">{a.mp} MP</span> : null}
                {a.pinned && <span className="pill pill-gold">Pinned</span>}
              </div>
              <div className="kit-row-sub">
                ID {a.sourceId}{a.origName !== a.name ? ` (orig: ${a.origName})` : ""} · {a.desc || "Real FFBE active skill"}
              </div>
            </div>
            <div className="kit-row-actions">
              <button type="button" className="btn btn-sm" onClick={() => openDrawer("active", a.uid)}>Swap</button>
              <button type="button" className="btn btn-sm" onClick={() => setRenameTarget({ list: "actives", uid: a.uid, name: a.name, desc: a.desc })}>Rename</button>
              <button type="button" className={`btn btn-sm ${a.pinned ? "btn-gold" : ""}`} onClick={() => togglePinList("actives", a.uid)}>
                {a.pinned ? "Pinned" : "Pin"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeList("actives", a.uid)}>×</button>
            </div>
          </div>
        ))}
      </div>

      {/* Magic Spells & Passives */}
      <div className="grid-2">
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div className="card-eyebrow">Magic Spells ({draft.magic.length} / 8)</div>
            <button type="button" className="btn btn-sm" onClick={() => openDrawer("magic")}>+ Add Spell</button>
          </div>
          {draft.magic.length === 0 && <div className="muted">Optional real FFBE White/Black/Green magic.</div>}
          {draft.magic.map((m) => (
            <div key={m.uid} className={`kit-row ${m.pinned ? "pinned" : ""}`}>
              <div>
                <div className="kit-row-title">
                  <span>{m.name}</span>
                  {m.mp ? <span className="pill pill-cyan">{m.mp} MP</span> : null}
                </div>
                <div className="kit-row-sub">ID {m.sourceId} · {m.desc}</div>
              </div>
              <div className="kit-row-actions">
                <button type="button" className="btn btn-sm" onClick={() => togglePinList("magic", m.uid)}>{m.pinned ? "Pinned" : "Pin"}</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeList("magic", m.uid)}>×</button>
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div className="card-eyebrow">Passives ({draft.passives.length} / {spec.passiveCap})</div>
            <button type="button" className="btn btn-sm" onClick={() => openDrawer("passive")}>+ Add Passive</button>
          </div>
          {draft.passives.length === 0 && <div className="muted">Add real FFBE stat %, killer, TDH/TDW, or resist passives.</div>}
          {draft.passives.map((p) => (
            <div key={p.uid} className={`kit-row ${p.pinned ? "pinned" : ""}`}>
              <div>
                <div className="kit-row-title"><span>{p.name}</span></div>
                <div className="kit-row-sub">ID {p.sourceId} · {p.desc}</div>
              </div>
              <div className="kit-row-actions">
                <button type="button" className="btn btn-sm" onClick={() => togglePinList("passives", p.uid)}>{p.pinned ? "Pinned" : "Pin"}</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeList("passives", p.uid)}>×</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Collapsible Advanced Mode */}
      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div className="card-eyebrow">Advanced Mode (Optional)</div>
            <div className="muted">Raw Custom Unit ID (778000001+), stat tuning %, Overdrive opt-in, and export JSON preview.</div>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${draft.advanced ? "btn-gold" : ""}`}
            onClick={() => onChange({ ...draft, advanced: !draft.advanced })}
          >
            {draft.advanced ? "Hide Advanced" : "Open Advanced"}
          </button>
        </div>

        {draft.advanced && (
          <div style={{ marginTop: 14, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div className="grid-2">
              <div className="field">
                <label>Custom Unit ID (778000001+)</label>
                <input
                  className="input"
                  value={draft.unitId}
                  onChange={(e) => onChange({ ...draft, unitId: e.target.value.replace(/[^0-9]/g, ""), idOverride: true })}
                />
              </div>
              <div className="field">
                <label>Overdrive Opt-In (for &lt; NV+)</label>
                <button
                  type="button"
                  className={`btn btn-sm ${draft.enableOverdriveOptIn ? "btn-gold" : ""}`}
                  onClick={() => onChange({ ...draft, enableOverdriveOptIn: !draft.enableOverdriveOptIn })}
                >
                  {draft.enableOverdriveOptIn ? "Overdrive Enabled" : "Enable Overdrive Slot"}
                </button>
              </div>
            </div>

            <div className="grid-4" style={{ marginBottom: 12 }}>
              {(["hp", "mp", "atk", "def", "mag", "spr"] as const).map((st) => (
                <div key={st} className="field">
                  <label>{st.toUpperCase()} ({draft.statTune[st]}%)</label>
                  <input
                    type="range"
                    min={60}
                    max={150}
                    value={draft.statTune[st]}
                    onChange={(e) =>
                      onChange({
                        ...draft,
                        statTune: { ...draft.statTune, [st]: Number(e.target.value) },
                      })
                    }
                  />
                </div>
              ))}
            </div>

            <details>
              <summary style={{ cursor: "pointer", fontSize: 12.5, color: "#67e8f9", fontWeight: 700 }}>
                Inspect Read-Only Export JSON Preview
              </summary>
              <pre style={{ maxHeight: 200, overflow: "auto", fontSize: 11, background: "#060917", padding: 10, borderRadius: 8 }}>
                {JSON.stringify(
                  {
                    custom_unit_id: draft.unitId,
                    rarity: draft.rarity,
                    actives: draft.actives.map((a) => ({ id: a.sourceId, name: a.name, chain: a.chain })),
                    lb: draft.lb?.sourceId || null,
                    tmr: draft.tmr?.sourceId || null,
                    stmr: draft.stmr?.sourceId || null,
                    leader: draft.leader?.sourceId || null,
                    overdrive: draft.overdrive?.sourceId || null,
                  },
                  null,
                  2
                )}
              </pre>
            </details>
          </div>
        )}
      </div>

      {/* Bottom Sheet Searchable Picker Drawer */}
      {drawer && (
        <div className="drawer-backdrop" onClick={() => setDrawer(null)}>
          <div className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <strong>
                Pick Real FFBE{" "}
                {drawer.kind === "active"
                  ? "Active Ability"
                  : drawer.kind === "passive"
                  ? "Passive"
                  : drawer.kind === "magic"
                  ? "Magic Spell"
                  : drawer.kind.toUpperCase()}
              </strong>
              <button type="button" className="btn btn-sm" onClick={() => setDrawer(null)}>Done</button>
            </div>
            <div className="drawer-body">
              <input
                className="input"
                style={{ marginBottom: 10 }}
                placeholder="Search by name, effect, chain family, or FFBE ID..."
                value={drawerQuery}
                onChange={(e) => setDrawerQuery(e.target.value)}
                autoFocus
              />
              {(drawer.kind === "active" || drawer.kind === "lb" || drawer.kind === "shiftLb") && (
                <div className="chip-row" style={{ marginBottom: 12 }}>
                  {["ALL", "AMoE", "BS", "EN", "CWA", "SR", "DR", "FIN"].map((cf) => (
                    <button
                      key={cf}
                      type="button"
                      className={`chip ${drawerChain === cf ? "active" : ""}`}
                      onClick={() => setDrawerChain(cf)}
                    >
                      {cf}
                    </button>
                  ))}
                </div>
              )}

              {(drawer.kind === "active" || drawer.kind === "passive") &&
                repo.searchSkills({ query: drawerQuery, kind: drawer.kind, chain: drawer.kind === "active" ? drawerChain : "ALL", limit: 50 }).map((s) => (
                  <div key={s.id} className="kit-row">
                    <div>
                      <div className="kit-row-title">
                        <span>{s.name}</span>
                        {s.chain && <span className="chain-badge" style={{ background: CHAIN_COLORS[s.chain] || "#22d3ee" }}>{s.chain}</span>}
                        {s.mp > 0 && <span className="pill pill-cyan">{s.mp} MP</span>}
                      </div>
                      <div className="kit-row-sub">ID {s.id} · {s.desc}</div>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyDrawerPick(repo.toSkillSlot(s))}>
                      Select
                    </button>
                  </div>
                ))}

              {drawer.kind === "magic" &&
                repo.searchMagic(drawerQuery, 50).map((m) => (
                  <div key={m.id} className="kit-row">
                    <div>
                      <div className="kit-row-title">
                        <span>{m.name}</span>
                        <span className="pill pill-cyan">{m.school}</span>
                        <span className="pill">{m.mp} MP</span>
                      </div>
                      <div className="kit-row-sub">ID {m.id} · {m.desc}</div>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyDrawerPick(repo.toMagicSlot(m))}>
                      Select
                    </button>
                  </div>
                ))}

              {(drawer.kind === "lb" || drawer.kind === "shiftLb") &&
                repo.searchLbs(drawerQuery, drawerChain, 50).map((l) => (
                  <div key={l.id} className="kit-row">
                    <div>
                      <div className="kit-row-title">
                        <span>{l.name}</span>
                        {l.chain && <span className="chain-badge" style={{ background: CHAIN_COLORS[l.chain] || "#22d3ee" }}>{l.chain}</span>}
                        <span className="pill">{l.hits} hits</span>
                      </div>
                      <div className="kit-row-sub">ID {l.id} · {l.desc}</div>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyDrawerPick(repo.toLbSlot(l))}>
                      Select
                    </button>
                  </div>
                ))}

              {(drawer.kind === "tmr" || drawer.kind === "stmr") &&
                repo.searchEquipment(drawerQuery, drawer.kind, 50).map((e) => (
                  <div key={e.id} className="kit-row">
                    <div>
                      <div className="kit-row-title">
                        <span>{e.name}</span>
                        <span className="pill pill-gold">{e.slot}</span>
                      </div>
                      <div className="kit-row-sub">
                        ID {e.id} · {e.desc || `ATK ${e.stats[2]} · DEF ${e.stats[3]} · MAG ${e.stats[4]} · SPR ${e.stats[5]}`}
                      </div>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyDrawerPick(repo.toEquipSlot(e, drawer.kind as "tmr" | "stmr"))}>
                      Select
                    </button>
                  </div>
                ))}

              {drawer.kind === "ls" &&
                repo.searchLeaderSkills(drawerQuery, 50).map((l) => (
                  <div key={l.id} className="kit-row">
                    <div>
                      <div className="kit-row-title">
                        <span>{l.name}</span>
                        <span className="pill pill-gold">{l.boostPct}%</span>
                      </div>
                      <div className="kit-row-sub">ID {l.id} · {l.desc}</div>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyDrawerPick(repo.toLsSlot(l))}>
                      Select
                    </button>
                  </div>
                ))}

              {drawer.kind === "od" &&
                repo.searchOverdrives(drawerQuery, 50).map((o) => (
                  <div key={o.id} className="kit-row">
                    <div>
                      <div className="kit-row-title">
                        <span>{o.name}</span>
                        {o.unitName && <span className="pill pill-crimson">{o.unitName}</span>}
                      </div>
                      <div className="kit-row-sub">ID {o.id} · {o.desc}</div>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyDrawerPick(repo.toOdSlot(o))}>
                      Select
                    </button>
                  </div>
                ))}

              {drawer.kind === "vc" &&
                repo.searchVisionCards(drawerQuery, 50).map((v) => (
                  <div key={v.id} className="kit-row">
                    <div>
                      <div className="kit-row-title">
                        <span>{v.name}</span>
                        <span className="pill pill-gold">Lv {v.maxLv}</span>
                      </div>
                      <div className="kit-row-sub">Vision Card ID {v.id}</div>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyDrawerPick(repo.toVcSlot(v))}>
                      Select
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Rename / Flavor Text Modal */}
      {renameTarget && (
        <div className="drawer-backdrop" onClick={() => setRenameTarget(null)}>
          <div className="drawer-sheet" style={{ maxHeight: 360 }} onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <strong>Custom Display Name &amp; Flavor Text</strong>
              <button type="button" className="btn btn-sm" onClick={() => setRenameTarget(null)}>Cancel</button>
            </div>
            <div className="drawer-body">
              <div className="muted" style={{ marginBottom: 10 }}>
                Underlying FFBE mechanics ID stays 100% intact. Only the display label in kit_overrides.json changes.
              </div>
              <div className="field">
                <label>Display Name</label>
                <input
                  className="input"
                  value={renameTarget.name}
                  onChange={(e) => setRenameTarget({ ...renameTarget, name: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Flavor Description</label>
                <input
                  className="input"
                  value={renameTarget.desc}
                  onChange={(e) => setRenameTarget({ ...renameTarget, desc: e.target.value })}
                />
              </div>
              <button type="button" className="btn btn-gold" onClick={saveRename}>Save Custom Label</button>
            </div>
          </div>
        </div>
      )}

      <div className="sticky-bar">
        <button type="button" className="btn" onClick={onBack}>Back: Sprites</button>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-primary" onClick={onPreview} data-testid="btn-preview-card">
            Preview Card
          </button>
          <button type="button" className="btn btn-gold" onClick={onExportNow} disabled={exporting} data-testid="btn-export-step3">
            {exporting ? "Exporting..." : "Export .zip"}
          </button>
        </div>
      </div>
    </div>
  );
};
