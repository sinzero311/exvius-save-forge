"""Built-in save checks (written from scratch for this editor).

They mirror the rules Exvius Offline's own loader enforces on campaign.json (the import screen's shape
check and the engine's coherence audit), using the shipped catalog instead of the game's tables, so a
save the editor writes should never be one the game refuses. engine_check.py can additionally run
Elvlin's real loader when its source and data are available on this computer.
"""
from __future__ import annotations

from .model import Catalog, _i, vc_ref, UNIT_ROW_KEYS, ROSTER_SOFT_LIMIT

SCHEMA_VERSION = 2
TOP_OBJECTS = ("meta", "identity", "rank", "currencies", "inventory", "party", "progress")
BEAST_DECK_SLOTS = 5


def check(state: dict, cat: Catalog) -> dict:
    errors: list[str] = []
    warnings: list[str] = []
    E, W = errors.append, warnings.append
    if not isinstance(state, dict):
        return {"ok": False, "errors": ["The file is not a save (not a JSON object)."], "warnings": []}
    # --- the shape the in-app importer checks
    for k in TOP_OBJECTS:
        if not isinstance(state.get(k), dict):
            E(f"missing section '{k}'")
    if not isinstance(state.get("roster"), list):
        E("missing unit list 'roster'")
        return {"ok": False, "errors": errors, "warnings": warnings}
    grown = (state.get("exvius_equipment_growth") or {}).get("items") or {}
    if not isinstance(grown, dict):
        grown = {}
    if not isinstance(state.get("version"), int) or state.get("version") != SCHEMA_VERSION:
        E(f"save version is {state.get('version')!r}, expected {SCHEMA_VERSION}")

    # --- roster
    by_iid = {}
    for pos, u in enumerate(state["roster"]):
        if not isinstance(u, dict):
            E(f"unit #{pos + 1} is not an object")
            continue
        iid, mid = str(u.get("instance_id") or ""), str(u.get("master_id") or "")
        name = (cat.units.get(mid) or {}).get("n") or mid
        if not iid.isdigit():
            E(f"unit #{pos + 1} ({name}) has a bad instance id {iid!r}")
        elif iid in by_iid:
            E(f"two units share the instance id {iid}")
        else:
            by_iid[iid] = u
        missing = [k for k in UNIT_ROW_KEYS if k not in u]
        if missing:
            E(f"unit {iid} ({name}) is missing fields: {', '.join(missing)}")
        m = cat.units.get(mid)
        if m is None:
            E(f"unit {iid} has an unknown unit id {mid!r}")
            continue
        lv, exp, tot = _i(u.get("level")), _i(u.get("exp")), _i(u.get("total_exp"))
        if lv < 1 or lv > m["ml"]:
            E(f"{name} ({iid}) is level {lv}, allowed 1..{m['ml']}")
        if exp < 0 or tot < 0 or tot < exp:
            E(f"{name} ({iid}) has inconsistent exp ({exp}/{tot})")
        step = cat.need_unit_exp(mid, lv + 1)
        if step > 0 and not (0 <= exp < step):
            E(f"{name} ({iid}) exp {exp} is outside 0..{step - 1} for level {lv}")
        lb = _i(u.get("lb_level"))
        if m["lb"] and lb < 1:
            E(f"{name} ({iid}) has a Limit Burst but LB level 0 (this crashes the game)")
        if m["lb"] and lb > m["lb"]:
            W(f"{name} ({iid}) LB level {lb} is above its max {m['lb']}")
        ex = _i(u.get("nv_ex_level"))
        if ex and (m["f"] not in ("nv", "nva") or ex > m["nvx"]):
            W(f"{name} ({iid}) EX rank {ex} is not valid for this form")
        eq = u.get("equipment")
        if not isinstance(eq, dict):
            E(f"{name} ({iid}) equipment is not an object")
        else:
            for slot, item in eq.items():
                if str(slot) not in {"1", "2", "3", "4", "5", "6"}:
                    E(f"{name} ({iid}) has an invalid equipment slot {slot!r}")
                if str(item) not in ("", "0") and str(item) not in cat.equipment:
                    g = grown.get(str(item))
                    if g is not None and str(g.get("item_id")) in cat.equipment:
                        W(f"{name} ({iid}) wears grown weapon {item} (a grown {cat.equipment[str(g['item_id'])]['n'] or g['item_id']}). "
                          "The game build that made it knows it, but Elvlin's public v0.2.11 loader does not, and refuses such saves.")
                    else:
                        E(f"{name} ({iid}) wears an unknown item {item}")
        if not isinstance(u.get("materia"), list):
            E(f"{name} ({iid}) materia is not a list")
        fg = str(u.get("first_get_unit_id") or "")
        if fg and fg not in cat.units:
            E(f"{name} ({iid}) names an unknown first_get_unit_id {fg}")
    if len(state["roster"]) > ROSTER_SOFT_LIMIT:
        W(f"{len(state['roster']):,} units. Elvlin has tested about 1,461; very large rosters may be slow.")

    # --- parties
    party = state.get("party") or {}
    decks = party.get("decks")
    deck_ids = set()
    if not isinstance(decks, list):
        E("party.decks is not a list")
        decks = []
    for d in decks:
        if not isinstance(d, dict):
            E("a party deck is not an object")
            continue
        did = str(d.get("id", ""))
        if not did or did in deck_ids:
            E(f"duplicate/empty party deck id {did!r}")
        deck_ids.add(did)
        members = d.get("members") or []
        if len(members) > 5:
            E(f"party {did} has {len(members)} members (max 5)")
        orders, seen = set(), set()
        for mem in members:
            iid = str(mem.get("instance_id") or "")
            if iid not in by_iid:
                E(f"party {did} uses a unit that is not in the roster ({iid})")
            if _i(mem.get("member_type"), -1) not in (0, 1):
                E(f"party {did} member {iid} has an invalid member type")
            if iid in seen:
                E(f"party {did} lists unit {iid} twice")
            seen.add(iid)
            o = _i(mem.get("disp_order"), -1)
            if o < 0 or o >= 5 or o in orders:
                E(f"party {did} has an invalid/duplicate slot {o}")
            orders.add(o)
    if decks and str(party.get("active_deck", "")) not in deck_ids:
        E(f"active party {party.get('active_deck')!r} does not exist")

    # --- counts the engine derives
    counts = state.get("counts") or {}
    want = {"unit": len(state["roster"]),
            "storage": sum(1 for u in state["roster"] if isinstance(u, dict) and _i(u.get("storage_state")) != 0)}
    for k, v in want.items():
        if _i(counts.get(k)) != v:
            E(f"counts.{k} is {counts.get(k)!r}, should be {v}")

    # --- inventory
    inv = state.get("inventory") or {}
    seen = set()
    for r in inv.get("items") or []:
        t, iid, n = _i(r.get("item_type")), str(r.get("item_id")), _i(r.get("count"))
        kind = {20: "item", 22: "materia", 23: "important"}.get(t)
        if kind is None:
            W(f"bag row with item type {t} (id {iid}) is kept as-is but the editor does not show it")
            continue
        x = cat.bag(kind).get(iid)
        if x is None:
            E(f"unknown {kind} id {iid} in the bag")
            continue
        if (t, iid) in seen:
            E(f"{x['n'] or iid} appears twice in the bag")
        seen.add((t, iid))
        if n < 0 or n > 2_000_000_000:
            E(f"{x['n'] or iid} count {n} is not a valid amount")
        elif n > max(1, _i(x.get("cap"), 999)):
            W(f"{x['n'] or iid} count {n:,} is above the usual stack limit {x.get('cap')} (the game loads it)")
    seen = set()
    for r in inv.get("equipment") or []:
        iid, n = str(r.get("item_id")), _i(r.get("count"))
        x = cat.equipment.get(iid)
        if x is None:
            E(f"unknown equipment id {iid}")
            continue
        if iid in seen:
            E(f"{x['n'] or iid} appears twice in the equipment list")
        seen.add(iid)
        if n < 0 or n > 2_000_000_000:
            E(f"{x['n'] or iid} count {n} is not a valid amount")
        elif n > max(1, _i(x.get("cap"), 999)):
            W(f"{x['n'] or iid} count {n:,} is above the usual stack limit {x.get('cap')} (the game loads it)")

    # --- vision cards
    vc_ids = set()
    for c in state.get("vision_cards") or []:
        uid, vid = str(c.get("user_vc_id") or ""), str(c.get("vc_id") or "")
        x = cat.vision_cards.get(vid)
        if not uid:
            E("a vision card has no id")
        elif uid in vc_ids:
            E(f"two vision cards share the id {uid}")
        vc_ids.add(uid)
        if x is None:
            E(f"unknown vision card {vid}")
        elif not (1 <= _i(c.get("level"), 1) <= x["ml"]):
            E(f"{x['n'] or vid} level {c.get('level')} is outside 1..{x['ml']}")
    for u in state["roster"]:
        vc = vc_ref((u or {}).get("vision_card"))
        if vc and vc not in vc_ids:
            E(f"unit {u.get('instance_id')} wears vision card {vc}, which is not owned")

    # --- espers
    beast_ids = set()
    for b in state.get("beasts") or []:
        eid, rr = str(b.get("esper_id", "")), str(b.get("rarity", ""))
        e = cat.espers.get(eid)
        if eid in beast_ids:
            E(f"esper {eid} is listed twice")
        beast_ids.add(eid)
        if e is None or rr not in e["rar"]:
            E(f"esper {eid!r} has an unknown awakening {rr!r}")
        elif not (1 <= _i(b.get("level"), 1) <= e["rar"][rr]["ml"]):
            E(f"{e['n']} level {b.get('level')} is outside 1..{e['rar'][rr]['ml']}")
    for did, slots in (state.get("beast_decks") or {}).items():
        if str(did) not in deck_ids:
            E(f"esper party for missing party {did!r}")
        if not isinstance(slots, list) or len(slots) != BEAST_DECK_SLOTS:
            E(f"esper party {did} does not have exactly {BEAST_DECK_SLOTS} slots")
            continue
        for eid in slots:
            if str(eid) not in ("", "0") and str(eid) not in beast_ids:
                E(f"esper party {did} uses esper {eid}, which is not owned")

    # --- training-point bank (Enhance Unit screen)
    up = state.get("exvius_unit_points")
    if up is not None:
        if not isinstance(up, dict) or not isinstance(up.get("banks", {}), dict):
            E("the training-point bank (exvius_unit_points) has the wrong shape")
        else:
            for series, bank in (up.get("banks") or {}).items():
                if not isinstance(bank, dict):
                    E(f"training-point bank {series!r} is not a table")
                    continue
                for tok, v in bank.items():
                    if isinstance(v, bool) or not isinstance(v, int) or v < 0 or v > 9_223_372_036_854_775_807:
                        E(f"training points {tok} in bank {series!r} is {v!r}, must be a whole number from 0 to 9,223,372,036,854,775,807")

    # --- currencies
    for k, v in (state.get("currencies") or {}).items():
        if not isinstance(v, int) or v < 0:
            E(f"currency {k} is {v!r}")
        elif v > 2_147_483_647:
            E(f"currency {k} is above the game's 32-bit limit")
    return {"ok": not errors, "errors": errors, "warnings": warnings}
