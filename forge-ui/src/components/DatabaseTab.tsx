import React, { useMemo, useState } from "react";
import type { FFBERepository } from "../data/FFBERepository";
import { CHAIN_COLORS } from "../engine/model";

interface Props {
  repo: FFBERepository;
  onCloneUnit: (unitId: string) => void;
}

type DbSection = "units" | "skills" | "magic" | "lbs" | "equip" | "ls" | "od" | "vc";

export const DatabaseTab: React.FC<Props> = ({ repo, onCloneUnit }) => {
  const [section, setSection] = useState<DbSection>("units");
  const [query, setQuery] = useState("");
  const [chainFilter, setChainFilter] = useState("ALL");
  const manifest = repo.getManifest();

  const units = useMemo(() => repo.searchUnits({ query, chain: chainFilter, limit: 60 }), [repo, query, chainFilter]);
  const skills = useMemo(() => repo.searchSkills({ query, chain: chainFilter, limit: 60 }), [repo, query, chainFilter]);
  const magic = useMemo(() => repo.searchMagic(query, 60), [repo, query]);
  const lbs = useMemo(() => repo.searchLbs(query, chainFilter, 60), [repo, query, chainFilter]);
  const equip = useMemo(() => repo.searchEquipment(query, "ALL", 60), [repo, query]);
  const lsList = useMemo(() => repo.searchLeaderSkills(query, 60), [repo, query]);
  const odList = useMemo(() => repo.searchOverdrives(query, 60), [repo, query]);
  const vcList = useMemo(() => repo.searchVisionCards(query, 60), [repo, query]);

  const sections: { id: DbSection; label: string; count: number }[] = [
    { id: "units", label: "Units", count: manifest.unitCount },
    { id: "skills", label: "Abilities", count: manifest.skillCount },
    { id: "magic", label: "Spells", count: manifest.magicCount },
    { id: "lbs", label: "Limit Bursts", count: manifest.lbCount },
    { id: "equip", label: "TMR / STMR", count: manifest.equipCount },
    { id: "ls", label: "Leader Skills", count: manifest.leaderSkillCount },
    { id: "od", label: "Overdrives", count: manifest.overdriveCount },
    { id: "vc", label: "Vision Cards", count: manifest.visionCardCount },
  ];

  return (
    <div className="scroll-pane">
      <div className="crystal-banner theme-gold-crimson">
        <div>
          <div className="card-eyebrow">Shared Local FFBE Database</div>
          <h2 style={{ margin: 0 }}>FFBE Encyclopedia & Library</h2>
          <div className="muted">
            {manifest.gameData} · {manifest.unitCount.toLocaleString()} Units · {manifest.skillCount.toLocaleString()} Abilities · 100% Local Offline
          </div>
        </div>
        <span className="pill pill-green"><span className="dot-green" /> DB v{manifest.dbVersion}</span>
      </div>

      <div className="chip-row" style={{ marginBottom: 12 }}>
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`chip ${section === s.id ? "active" : ""}`}
            onClick={() => setSection(s.id)}
          >
            {s.label} ({s.count.toLocaleString()})
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <input
          className="input"
          style={{ flex: "1 1 240px" }}
          placeholder={`Search ${section} by name, ID, element, or chaining family...`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {(section === "units" || section === "skills" || section === "lbs") && (
          <div className="chip-row">
            {["ALL", "BS", "AMoE", "EN", "CWA", "SR", "DR"].map((cf) => (
              <button
                key={cf}
                type="button"
                className={`chip ${chainFilter === cf ? "active" : ""}`}
                onClick={() => setChainFilter(cf)}
              >
                {cf}
              </button>
            ))}
          </div>
        )}
      </div>

      {section === "units" && units.map((u) => (
        <div key={u.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{u.name}</span>
              <span className="pill pill-gold">{u.rarity}</span>
              {u.hasBs && <span className="pill pill-crimson">BS</span>}
              {u.chains.map((c) => (
                <span key={c} className="chain-badge" style={{ background: CHAIN_COLORS[c] || "#22d3ee" }}>{c}</span>
              ))}
            </div>
            <div className="kit-row-sub">
              ID {u.id} · Roles: {u.roles.join(", ")} · {u.actives.length} actives / {u.passives.length} passives
              {u.elements.length > 0 ? ` · Elements: ${u.elements.join(", ")}` : ""}
            </div>
          </div>
          <div className="kit-row-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onCloneUnit(u.id)}>
              Clone in Vision Forge
            </button>
          </div>
        </div>
      ))}

      {section === "skills" && skills.map((s) => (
        <div key={s.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{s.name}</span>
              <span className="pill">{s.kind}</span>
              {s.chain && <span className="chain-badge" style={{ background: CHAIN_COLORS[s.chain] || "#22d3ee" }}>{s.chain}</span>}
              {s.mp > 0 && <span className="pill pill-cyan">{s.mp} MP</span>}
            </div>
            <div className="kit-row-sub">ID {s.id} · {s.desc || "Real FFBE ability"}</div>
          </div>
        </div>
      ))}

      {section === "magic" && magic.map((m) => (
        <div key={m.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{m.name}</span>
              <span className="pill pill-cyan">{m.school}</span>
              <span className="pill">{m.mp} MP</span>
            </div>
            <div className="kit-row-sub">ID {m.id} · {m.desc}</div>
          </div>
        </div>
      ))}

      {section === "lbs" && lbs.map((l) => (
        <div key={l.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{l.name}</span>
              {l.chain && <span className="chain-badge" style={{ background: CHAIN_COLORS[l.chain] || "#22d3ee" }}>{l.chain}</span>}
              {l.hits > 0 && <span className="pill">{l.hits} hits</span>}
            </div>
            <div className="kit-row-sub">ID {l.id} · {l.desc}</div>
          </div>
        </div>
      ))}

      {section === "equip" && equip.map((e) => (
        <div key={e.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{e.name}</span>
              <span className={`pill ${e.rewardType === "stmr" ? "pill-gold" : "pill-cyan"}`}>{e.rewardType.toUpperCase()}</span>
              <span className="pill">{e.slot}</span>
            </div>
            <div className="kit-row-sub">
              ID {e.id} · {e.desc || `HP ${e.stats[0]} · ATK ${e.stats[2]} · DEF ${e.stats[3]} · MAG ${e.stats[4]} · SPR ${e.stats[5]}`}
            </div>
          </div>
        </div>
      ))}

      {section === "ls" && lsList.map((l) => (
        <div key={l.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{l.name}</span>
              <span className="pill pill-gold">{l.boostPct}%</span>
            </div>
            <div className="kit-row-sub">ID {l.id} · {l.desc}</div>
          </div>
        </div>
      ))}

      {section === "od" && odList.map((o) => (
        <div key={o.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{o.name}</span>
              {o.unitName && <span className="pill pill-crimson">{o.unitName}</span>}
            </div>
            <div className="kit-row-sub">ID {o.id} · {o.desc}</div>
          </div>
        </div>
      ))}

      {section === "vc" && vcList.map((v) => (
        <div key={v.id} className="kit-row">
          <div>
            <div className="kit-row-title">
              <span>{v.name}</span>
              <span className="pill pill-gold">Lv {v.maxLv}</span>
            </div>
            <div className="kit-row-sub">Vision Card ID {v.id}</div>
          </div>
        </div>
      ))}
    </div>
  );
};
