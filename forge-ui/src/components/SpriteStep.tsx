import React, { useEffect, useRef, useState } from "react";
import { placeholderSheet, placeholderSprite } from "../engine/art";
import { decodePng, encodePng, flipHorizontal } from "../engine/png";
import { PROMPT_A, PROMPT_B, PROMPT_C, QUICK_FIXES } from "../engine/prompts";
import type { SpriteState, UnitDraft } from "../engine/model";

interface Props {
  draft: UnitDraft;
  onChange: (next: UnitDraft) => void;
  onNext: () => void;
  onBack: () => void;
}

function bytesToDataUrl(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return "data:image/png;base64," + btoa(bin);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function SpritePreviewCanvas({ sp, seed }: { sp: SpriteState; seed: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const t = window.setInterval(() => setFrame((f) => (f + 1) % 6), 360);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 128, 128);
    ctx.imageSmoothingEnabled = false;

    const src = sp.p2 || sp.p1;
    if (!src) {
      const img = sp.flip ? flipHorizontal(placeholderSprite(seed, frame)) : placeholderSprite(seed, frame);
      const id = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
      ctx.putImageData(id, 0, sp.nudgeY);
      return;
    }

    const el = new Image();
    el.onload = () => {
      ctx.clearRect(0, 0, 128, 128);
      ctx.save();
      if (sp.flip) {
        ctx.translate(128, 0);
        ctx.scale(-1, 1);
      }
      if (sp.p2 && el.width >= 600) {
        const cw = Math.round(el.width / 6);
        ctx.drawImage(el, frame * cw, 0, cw, el.height, 0, sp.nudgeY, 128, 128);
      } else {
        ctx.drawImage(el, 0, sp.nudgeY, 128, 128);
      }
      ctx.restore();
    };
    el.src = src;
  }, [sp, seed, frame]);

  return <canvas ref={canvasRef} width={128} height={128} />;
}

export const SpriteStep: React.FC<Props> = ({ draft, onChange, onNext, onBack }) => {
  const [promptOpen, setPromptOpen] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const updateSprites = (isShift: boolean, patch: Partial<SpriteState>) => {
    if (isShift) {
      onChange({ ...draft, shiftSprites: { ...draft.shiftSprites, ...patch } });
    } else {
      onChange({ ...draft, sprites: { ...draft.sprites, ...patch } });
    }
  };

  const handleUpload = async (isShift: boolean, slot: "p1" | "p2", file: File | null) => {
    if (!file) return;
    const url = await readFileAsDataUrl(file);
    updateSprites(isShift, { [slot]: url, placeholder: false });
  };

  const loadSamplePlaceholder = (isShift: boolean) => {
    const seed = isShift ? 9 : 3;
    const p1 = bytesToDataUrl(encodePng(placeholderSprite(seed, 0)));
    const p2 = bytesToDataUrl(encodePng(placeholderSheet(seed)));
    updateSprites(isShift, { p1, p2, placeholder: true });
  };

  const charDesc = `${draft.name || "Heroic RPG Knight"} (${draft.rarity} ${draft.elements.join("/")} ${draft.roles.join("/")})`;
  const filledPrompts = [
    { key: "p1", title: "Standing Sprite (128x128 P1)", text: PROMPT_A.replace("[CHARACTER DESCRIPTION]", charDesc) },
    { key: "photo", title: "Photo to Pixel Sprite (128x128)", text: PROMPT_B },
    { key: "p2", title: "6-Frame Action Sheet (768x128 P2)", text: PROMPT_C.replace("[CHARACTER DESCRIPTION]", charDesc) },
  ];

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedIdx(key);
    setTimeout(() => setCopiedIdx(null), 1600);
  };

  return (
    <div>
      <div className="grid-2">
        <div className="card card-gold">
          <div className="card-eyebrow">Base Form Pedestal</div>
          <h3>Battle Preview (Facing Left)</h3>
          <div className="sprite-stage" style={{ marginTop: 10 }}>
            <SpritePreviewCanvas sp={draft.sprites} seed={3} />
          </div>
          <div className="btn-row">
            <label className="btn btn-primary btn-sm" style={{ cursor: "pointer" }}>
              Upload P1 (128x128)
              <input
                type="file"
                accept="image/png"
                data-testid="upload-p1-base"
                style={{ display: "none" }}
                onChange={(e) => handleUpload(false, "p1", e.target.files?.[0] || null)}
              />
            </label>
            <label className="btn btn-sm" style={{ cursor: "pointer" }}>
              Upload P2 Sheet (768x128)
              <input
                type="file"
                accept="image/png"
                data-testid="upload-p2-base"
                style={{ display: "none" }}
                onChange={(e) => handleUpload(false, "p2", e.target.files?.[0] || null)}
              />
            </label>
            <button
              type="button"
              className={`btn btn-sm ${draft.sprites.flip ? "btn-gold" : ""}`}
              onClick={() => updateSprites(false, { flip: !draft.sprites.flip })}
            >
              Flip Left {draft.sprites.flip ? "(ON)" : ""}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => loadSamplePlaceholder(false)}>
              Use Sample Sprite
            </button>
          </div>
          <div className="muted" style={{ marginTop: 8 }}>
            Status: {draft.sprites.p1 ? "P1 loaded" : "Using auto placeholder"} · {draft.sprites.p2 ? "P2 1x6 sheet loaded" : "P2 optional"}
          </div>
        </div>

        <div className="card">
          <div className="card-eyebrow">Brave Shift Form</div>
          <h3>{draft.braveShift ? "Brave Shift Sprites" : "Optional Brave Shift"}</h3>
          {!draft.braveShift ? (
            <div>
              <p className="muted">
                Enable Brave Shift to upload a second battle form (128x128 P1 + 768x128 P2 sheet) and a Shift Limit Burst.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onChange({ ...draft, braveShift: true })}
              >
                Enable Brave Shift Form
              </button>
            </div>
          ) : (
            <div>
              <div className="sprite-stage" style={{ marginTop: 10 }}>
                <SpritePreviewCanvas sp={draft.shiftSprites} seed={9} />
              </div>
              <div className="btn-row">
                <label className="btn btn-primary btn-sm" style={{ cursor: "pointer" }}>
                  Upload BS P1
                  <input
                    type="file"
                    accept="image/png"
                    style={{ display: "none" }}
                    onChange={(e) => handleUpload(true, "p1", e.target.files?.[0] || null)}
                  />
                </label>
                <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                  Upload BS P2
                  <input
                    type="file"
                    accept="image/png"
                    style={{ display: "none" }}
                    onChange={(e) => handleUpload(true, "p2", e.target.files?.[0] || null)}
                  />
                </label>
                <button
                  type="button"
                  className={`btn btn-sm ${draft.shiftSprites.flip ? "btn-gold" : ""}`}
                  onClick={() => updateSprites(true, { flip: !draft.shiftSprites.flip })}
                >
                  Flip Left
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onChange({ ...draft, braveShift: false })}
                >
                  Disable BS
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Need to make a sprite?</div>
          <div className="muted">Open pre-filled AI sprite prompts for {draft.name || "your Vision"} (128x128 P1 & 768x128 1x6 P2).</div>
        </div>
        <button type="button" className="btn btn-gold btn-sm" onClick={() => setPromptOpen(true)}>
          Get AI Prompt
        </button>
      </div>

      {promptOpen && (
        <div className="drawer-backdrop" onClick={() => setPromptOpen(false)}>
          <div className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <strong>AI Sprite Prompts (Pre-filled for {draft.name})</strong>
              <button type="button" className="btn btn-sm" onClick={() => setPromptOpen(false)}>Close</button>
            </div>
            <div className="drawer-body">
              {filledPrompts.map((p) => (
                <div key={p.key} className="card" style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <strong>{p.title}</strong>
                    <button type="button" className="btn btn-gold btn-sm" onClick={() => copyText(p.key, p.text)}>
                      {copiedIdx === p.key ? "Copied!" : "Copy Prompt"}
                    </button>
                  </div>
                  <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, color: "#cbd5e1", margin: 0 }}>{p.text}</pre>
                </div>
              ))}
              <div className="card">
                <strong>Quick Fix Follow-ups</strong>
                {QUICK_FIXES.map((q) => (
                  <div key={q.title} style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fde68a" }}>{q.title}</div>
                    <div className="muted">{q.text}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="sticky-bar">
        <button type="button" className="btn" onClick={onBack}>Back: Identity</button>
        <button type="button" className="btn btn-primary" onClick={onNext}>Next: Real FFBE Kit Builder</button>
      </div>
    </div>
  );
};
