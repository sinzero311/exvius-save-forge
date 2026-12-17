"""The save model: catalog lookups + every edit the UI can make, as plain dict edits on campaign.json.

Written from scratch for this editor. Field meanings follow Exvius Offline's save format (campaign.json,
schema version 2) as documented in Elvlin's source: roster rows, inventory bags (type 20 items, 22 materia,
23 important items/tickets), owned equipment rows, vision cards, espers (beasts) and progress switches.
"""
from __future__ import annotations

import copy
import json
import time
from pathlib import Path

from . import equip_convert as ec
from . import vision_catalog

DATA = Path(__file__).resolve().parent / "data"
STARTERS = ("100000102", "100000202")
UNIT_ROW_KEYS = ("instance_id", "master_id", "level", "exp", "total_exp", "lb_exp", "nv_ex_level", "guest",
                 "storage_state", "favourite", "granted_rarity", "first_get_unit_id", "lb_level", "equipment",
                 "materia", "vision_card", "affinity_points", "affinity_info")
CURRENCY_CAP = 999_999_999
ROSTER_SOFT_LIMIT = 1500       # Elvlin reports testing about 1,461 roster rows
GROUP_LIMIT = 999

INT64_MAX = 9_223_372_036_854_775_807
# the Enhance Unit screen's point bank: token, label, group, stat letter (same order the game uses)
POINT_ROWS = (
    ("XeRVw3s2", "Unit EXP", "Levelling", "exp"),
    ("jWS57HG3", "Limit Burst EXP", "Levelling", "lb"),
    ("LD4UJaf0", "HP Pot points", "Stat Pot points (permanent stat boosts)", "hp"),
    ("ui34MYgo", "MP Pot points", "Stat Pot points (permanent stat boosts)", "mp"),
    ("5sNq90o6", "ATK Pot points", "Stat Pot points (permanent stat boosts)", "atk"),
    ("0xgsDY9E", "DEF Pot points", "Stat Pot points (permanent stat boosts)", "def"),
    ("VSL4Wj9z", "MAG Pot points", "Stat Pot points (permanent stat boosts)", "mag"),
    ("y7Z5AmhC", "SPR Pot points", "Stat Pot points (permanent stat boosts)", "spr"),
    ("h5s68EtJ", "HP Limit-raise points", "EX Limit points (raise how far an NV unit's pots can go)", "hp"),
    ("eu2DXK4I", "MP Limit-raise points", "EX Limit points (raise how far an NV unit's pots can go)", "mp"),
    ("8RUQtk4i", "ATK Limit-raise points", "EX Limit points (raise how far an NV unit's pots can go)", "atk"),
    ("8cj19yhb", "DEF Limit-raise points", "EX Limit points (raise how far an NV unit's pots can go)", "def"),
    ("rjK5oB1H", "MAG Limit-raise points", "EX Limit points (raise how far an NV unit's pots can go)", "mag"),
    ("16NCtrGw", "SPR Limit-raise points", "EX Limit points (raise how far an NV unit's pots can go)", "spr"),
)
POINT_TOKENS = tuple(r[0] for r in POINT_ROWS)
# The game stores these as 64-bit numbers and Elvlin's server adds earned points with no limit. I found no cap of its own for training
# points, so the one-click presets use 2,147,483,647 (2^31-1), the number the game's own tables use as their "can't go higher" value
# everywhere else. That keeps clear of any 32-bit reader and leaves room for points you earn later. Typing a number by hand still allows
# anything up to the 64-bit maximum.
PRESET_MAX = 2_147_483_647
BANK_PRESETS = {
    "ninety": ("Nearly full", "90% of the preset maximum. The safe pick: it leaves room for points you earn later in the game", PRESET_MAX * 9 // 10),
    "max": ("Biggest possible", "Sets 2,147,483,647, the preset maximum. Points you earn later in the game could push it over the top, so \"Nearly full\" is safer", PRESET_MAX),
    "zero": ("Empty", "Set to 0", 0),
}


def _parse_big(v):
    """A whole number from a string or int; commas, spaces and underscores are ignored. Never negative."""
    if isinstance(v, bool):
        raise EditError("Type a whole number.")
    if isinstance(v, int):
        n = v
    else:
        s = str(v if v is not None else "").strip().replace(",", "").replace("_", "").replace(" ", "")
        if not s or not s.lstrip("-").isdigit():
            raise EditError("Type a whole number (digits only).")
        n = int(s)
    if n < 0:
        raise EditError("This can't be negative.")
    return n


class EditError(Exception):
    """A refused edit; the message is shown to the player as-is."""


# ------------------------------------------------------------------------------------------------- catalog
class Catalog:
    def __init__(self, path: Path | None = None):
        raw = json.load(open(path or DATA / "catalog.json", encoding="utf-8"))
        if path is None:   # extra units and awakening items from optional unit packs in data/vision/
            raw = vision_catalog.merge_catalog(raw, vision_catalog.load(DATA))
        self.raw = raw
        self.units = {u["id"]: u for u in raw["units"]}
        self.equipment = {x["id"]: x for x in raw["equipment"]}
        self.materia = {x["id"]: x for x in raw["materia"]}
        self.items = {x["id"]: x for x in raw["items"]}
        self.important = {x["id"]: x for x in raw["important"]}
        self.vision_cards = {x["id"]: x for x in raw["vision_cards"]}
        self.espers = {x["id"]: x for x in raw["espers"]}
        self.exp_patterns = raw["exp_patterns"]
        self.team = {t["lv"]: t for t in raw["team_levels"]}
        self.lines = {}
        for u in raw["units"]:
            self.lines.setdefault(u["line"], []).append(u["id"])
        self.max_rank = max(self.team) if self.team else 1

    def bag(self, kind):
        return {"equipment": self.equipment, "materia": self.materia, "item": self.items,
                "important": self.important}[kind]

    # exp: the saved "exp" is the residual within the level; total_exp is the sum of the per-level steps
    def need_unit_exp(self, mid, level):
        p = self.exp_patterns.get((self.units.get(mid) or {}).get("xp", ""), [])
        return p[level] if 0 <= level < len(p) else 0

    def total_exp(self, mid, level):
        p = self.exp_patterns.get((self.units.get(mid) or {}).get("xp", ""), [])
        return sum(p[lv] for lv in range(2, min(level, len(p) - 1) + 1))

    def trust(self, mid, channel, override=""):
        desc = override or (self.units.get(mid) or {}).get("tmr" if channel == 0 else "stmr", "")
        return ec._trust_target(desc), desc

    def family(self, mid):
        """Unit family key: every rarity, 7★, NV and NV+ form of a character shares it."""
        u = self.units.get(str(mid))
        return u["line"] if u else str(mid)

    def form_siblings(self, mid):
        u = self.units.get(mid)
        if not u:
            return []
        sib = [self.units[x] for x in self.lines.get(u["line"], [])]
        order = {"base": 0, "7": 1, "nv": 2, "nva": 3}
        return sorted(sib, key=lambda x: (order.get(x["f"], 9), x.get("p", 0), x["r"], x["id"]))

    def rollable_units(self, rarity=None, src=None, form=None):
        """Units a random roll may give: named, playable (no fodder/NPC), in the game's unit table."""
        rs = {int(r) for r in (rarity or []) if str(r).isdigit()}
        ss = set(src or [])
        fs = set(form or [])
        out = []
        for u in self.raw["units"]:
            if not u.get("n") or u.get("sp") or u["ml"] < 1:
                continue
            if rs and u["r"] not in rs:
                continue
            if ss and u.get("src") not in ss:
                continue
            if fs and u["f"] not in fs:
                continue
            if not fs and u["f"] == "nva":
                continue  # Brave-Shift forms: game saves keep the NV row; only roll them when asked for
            out.append(u)
        return out


# ------------------------------------------------------------------------------------------------ helpers
def vc_ref(v):
    """A unit's vision_card is either '<user_vc_id>' or the newer '0-<user_vc_id>' ('0-0' = none)."""
    v = str(v or "")
    if "-" in v:
        v = v.split("-", 1)[1]
    return "" if v in ("", "0") else v


def _i(v, d=0):
    try:
        return int(v)
    except (TypeError, ValueError):
        try:
            return int(str(v).strip() or d)
        except ValueError:
            return d


def _clamp(v, lo, hi):
    return max(lo, min(hi, v))


def _board_bits(board: str):
    out = set()
    for pos, ch in enumerate(str(board or "")):
        try:
            v = int(ch, 16)
        except ValueError:
            continue
        for b in range(4):
            if v & (1 << (3 - b)):
                out.add(pos * 4 + b)
    return out


def _board_from_bits(bits):
    if not bits:
        return "0"
    s = "0"
    for b in sorted(bits):
        s = ec._board_set_bit(s, b)
    return s


# -------------------------------------------------------------------------------------------------- model
class SaveModel:
    def __init__(self, state: dict, cat: Catalog):
        self.s = state
        self.cat = cat
        self.undo_stack: list[str] = []
        self.redo_stack: list[str] = []
        self.dirty = False
        self.recent: dict[str, int] = {}   # instance_id -> order added this session (not saved)
        self._recent_seq = 0
        self.pin = True

    # ---- undo
    def snapshot(self):
        self.undo_stack.append(json.dumps(self.s, separators=(",", ":")))
        del self.undo_stack[:-30]
        self.redo_stack.clear()
        self.dirty = True

    def undo(self):
        if not self.undo_stack:
            raise EditError("Nothing to undo.")
        self.redo_stack.append(json.dumps(self.s, separators=(",", ":")))
        self.s = json.loads(self.undo_stack.pop())
        self.dirty = True

    def redo(self):
        if not self.redo_stack:
            raise EditError("Nothing to redo.")
        self.undo_stack.append(json.dumps(self.s, separators=(",", ":")))
        self.s = json.loads(self.redo_stack.pop())
        self.dirty = True

    # ---- basic accessors
    @property
    def roster(self):
        return self.s.setdefault("roster", [])

    def _items(self):
        return self.s.setdefault("inventory", {}).setdefault("items", [])

    def _equip_rows(self):
        return self.s.setdefault("inventory", {}).setdefault("equipment", [])

    def _vcs(self):
        return self.s.setdefault("vision_cards", [])

    def _beasts(self):
        return self.s.setdefault("beasts", [])

    def party_ids(self):
        out = {}
        for d in (self.s.get("party") or {}).get("decks") or []:
            for m in d.get("members") or []:
                out.setdefault(str(m.get("instance_id")), []).append(d.get("id"))
        return out

    def _new_ids(self, n, taken):
        nxt = max([int(time.time() * 1000)] + [int(x) + 1 for x in taken if str(x).isdigit()])
        out = []
        while len(out) < n:
            if str(nxt) not in taken:
                out.append(str(nxt))
            nxt += 1
        return out

    def _recount(self):
        c = self.s.setdefault("counts", {})
        c["unit"] = len(self.roster)
        c["storage"] = sum(1 for u in self.roster if _i(u.get("storage_state")) != 0)

    # ================================================================================== UNITS
    def _trust_state(self, u, ch):
        info = u.get("affinity_info") or ["", ""]
        t, desc = self.cat.trust(str(u.get("master_id")), ch, (info + ["", ""])[ch] if isinstance(info, list) else "")
        if not t:
            return {"state": "na"}
        pts = (list(u.get("affinity_points") or ["", ""]) + ["", ""])[ch]
        pts = _i(pts)
        st = "done" if pts >= t[3] else ("none" if pts <= 0 else "partial")
        return {"state": st, "pct": round(100 * min(pts, t[3]) / t[3], 1), "kind": t[0], "id": str(t[1]), "count": t[2], "max": t[3]}

    def _pots_state(self, u):
        cap = (self.cat.units.get(str(u.get("master_id"))) or {}).get("pc") or []
        pots = u.get("stat_pots")
        if not pots or not any(_i(p) for p in pots):
            return "none"
        return "max" if [_i(p) for p in pots][:6] == list(cap)[:6] else "partial"

    def unit_key(self, u):
        t0, t1 = self._trust_state(u, 0), self._trust_state(u, 1)
        return "|".join(str(x) for x in (u.get("master_id"), _i(u.get("level")), _i(u.get("lb_level")),
                                         _i(u.get("nv_ex_level")), t0["state"] + str(t0.get("pct", "")),
                                         t1["state"] + str(t1.get("pct", "")), self._pots_state(u),
                                         _i(u.get("storage_state")), _i(u.get("favourite"))))

    def _mark_recent(self, ids):
        for iid in ids:
            self._recent_seq += 1
            self.recent[str(iid)] = self._recent_seq

    def clear_recent(self):
        self.recent.clear()
        return {"cleared": True}

    def set_pin(self, on):
        self.pin = bool(on)
        return {"pin": self.pin}

    def owned_families(self):
        out = {}
        for u in self.roster:
            f = self.cat.family(u.get("master_id"))
            out[f] = out.get(f, 0) + 1
        return out

    def recent_mids(self):
        live = {str(u.get("instance_id")): str(u.get("master_id")) for u in self.roster}
        seen, out = set(), []
        for iid, _ in sorted(self.recent.items(), key=lambda kv: -kv[1]):
            mid = live.get(iid)
            if mid and mid not in seen:
                seen.add(mid)
                out.append(mid)
        return out

    def unit_groups(self):
        party = self.party_ids()
        groups, order = {}, []
        for u in self.roster:
            k = self.unit_key(u)
            g = groups.get(k)
            if g is None:
                mid = str(u.get("master_id"))
                m = self.cat.units.get(mid) or {}
                g = groups[k] = {"key": k, "mid": mid, "ids": [], "level": _i(u.get("level")), "ml": m.get("ml", 1),
                                 "lb": _i(u.get("lb_level")), "lbmax": m.get("lb", 0), "ex": _i(u.get("nv_ex_level")),
                                 "exmax": m.get("nvx", 0), "tmr": self._trust_state(u, 0), "stmr": self._trust_state(u, 1),
                                 "pots": self._pots_state(u), "fav": _i(u.get("favourite")), "stored": _i(u.get("storage_state")),
                                 "party": 0, "geared": 0}
                order.append(k)
            iid = str(u.get("instance_id"))
            g["ids"].append(iid)
            if iid in party:
                g["party"] += 1
            if any(str(v) not in ("", "0") for v in (u.get("equipment") or {}).values()) or \
                    any(str(v) not in ("", "0") for v in (u.get("materia") or [])) or vc_ref(u.get("vision_card")):
                g["geared"] += 1
        out = []
        for k in order:
            g = groups[k]
            g["count"] = len(g["ids"])
            g["new"] = max([self.recent.get(i, 0) for i in g["ids"]] or [0])
            out.append(g)
        if self.pin and self.recent:
            pinned = sorted([g for g in out if g["new"]], key=lambda g: -g["new"])
            out = pinned + [g for g in out if not g["new"]]
        return out

    def _group_rows(self, key):
        rows = [u for u in self.roster if self.unit_key(u) == key]
        if not rows:
            raise EditError("That unit row no longer exists (the list was refreshed).")
        return rows

    def make_unit(self, mid, iid, level="max", lb="max", ex=0, pots=True):
        m = self.cat.units.get(str(mid))
        if not m:
            raise EditError(f"Unknown unit id {mid}.")
        row = {"instance_id": str(iid), "master_id": str(mid), "level": 1, "exp": 0, "total_exp": 0, "lb_exp": 0,
               "nv_ex_level": 0, "guest": 0, "storage_state": 0, "favourite": 0, "granted_rarity": None,
               "first_get_unit_id": None, "lb_level": 1 if m["lb"] else 0, "equipment": {},
               "materia": ["0"] * m["ms"], "vision_card": "", "affinity_points": ["", ""], "affinity_info": ["", ""]}
        self._apply_level(row, m["ml"] if level == "max" else _i(level, 1))
        if m["lb"]:
            row["lb_level"] = m["lb"] if lb == "max" else _clamp(_i(lb, 1), 1, m["lb"])
        row["nv_ex_level"] = _clamp(_i(ex), 0, m["nvx"]) if m["f"] in ("nv", "nva") else 0
        if pots:
            row["stat_pots"], row["stat_doors"] = list(m["pc"]), [0] * 6
        return row

    def _apply_level(self, row, level):
        m = self.cat.units[str(row["master_id"])]
        level = _clamp(_i(level, 1), 1, max(1, m["ml"]))
        row["level"], row["exp"], row["total_exp"] = level, 0, self.cat.total_exp(m["id"], level)

    def add_units(self, mid, count=1, level="max", lb="max", ex=0, pots=True, tmr=False, stmr=False, grant_trust_items=True):
        count = _clamp(_i(count, 1), 1, GROUP_LIMIT)
        self.snapshot()
        taken = {str(u.get("instance_id")) for u in self.roster}
        new = []
        for iid in self._new_ids(count, taken):
            row = self.make_unit(mid, iid, level, lb, ex, pots)
            self.roster.append(row)
            new.append(row)
        for row in new:
            if tmr:
                self._set_trust(row, 0, True, grant_trust_items)
            if stmr:
                self._set_trust(row, 1, True, grant_trust_items)
        self._recount()
        self._mark_recent([r["instance_id"] for r in new])
        return {"added": count, "key": self.unit_key(new[0])}

    def roll_units(self, count=1, rarity=None, src=None, form=None, seed=None):
        """Pick random units (does NOT change the save; the UI commits the kept ones with add_units_many)."""
        import random
        pool = self.cat.rollable_units(rarity, src, form)
        if not pool:
            raise EditError("No units match those filters.")
        rng = random.Random(seed)
        n = _clamp(_i(count, 1), 1, 100)
        return {"picked": [rng.choice(pool)["id"] for _ in range(n)], "pool": len(pool)}

    def add_units_many(self, mids, level="max", lb="max", pots=True):
        mids = [str(x) for x in (mids or [])]
        if not mids:
            raise EditError("Nothing to add.")
        for mid in mids:
            if mid not in self.cat.units:
                raise EditError(f"Unknown unit id {mid}.")
        self.snapshot()
        taken = {str(u.get("instance_id")) for u in self.roster}
        new = []
        for mid, iid in zip(mids, self._new_ids(len(mids), taken)):
            row = self.make_unit(mid, iid, level, lb, 0, pots)
            self.roster.append(row)
            new.append(row)
            taken.add(iid)
        self._recount()
        self._mark_recent([r["instance_id"] for r in new])
        return {"added": len(new), "key": self.unit_key(new[-1])}

    def set_unit_count(self, key, count):
        rows = self._group_rows(key)
        count = _clamp(_i(count), 0, GROUP_LIMIT)
        if count == len(rows):
            return {"count": count}
        self.snapshot()
        if count > len(rows):
            proto = rows[0]
            taken = {str(u.get("instance_id")) for u in self.roster}
            for iid in self._new_ids(count - len(rows), taken):
                row = copy.deepcopy(proto)
                row.update(instance_id=iid, equipment={}, vision_card="")
                row["materia"] = ["0"] * len(proto.get("materia") or [])
                self.roster.append(row)
            self._recount()
            return {"count": count}
        party = self.party_ids()

        def geared(u):
            return any(str(v) not in ("", "0") for v in (u.get("equipment") or {}).values()) or bool(vc_ref(u.get("vision_card")))
        # remove bare copies first, then geared ones; copies in a party are never removed
        removable = sorted([u for u in rows if str(u.get("instance_id")) not in party], key=geared)
        want = len(rows) - count
        kept_party = max(0, want - len(removable))
        drop = {id(u) for u in removable[:want]}
        self.roster[:] = [u for u in self.roster if id(u) not in drop]
        self._recount()
        msg = None
        if kept_party:
            msg = (f"{kept_party} cop{'y is' if kept_party == 1 else 'ies are'} in a party, so I kept "
                   f"{'it' if kept_party == 1 else 'them'}. Take {'it' if kept_party == 1 else 'them'} out of the party in the game first.")
        return {"count": len(rows) - len(drop), "message": msg}

    def remove_unit_group(self, key):
        return self.set_unit_count(key, 0)

    def edit_unit_group(self, key, field, value):
        rows = self._group_rows(key)
        self.snapshot()
        for u in rows:
            m = self.cat.units[str(u["master_id"])]
            if field == "level":
                self._apply_level(u, m["ml"] if value == "max" else value)
            elif field == "lb":
                if not m["lb"]:
                    raise EditError("This unit has no Limit Burst.")
                u["lb_level"], u["lb_exp"] = (m["lb"] if value == "max" else _clamp(_i(value, 1), 1, m["lb"])), 0
            elif field == "ex":
                if m["f"] not in ("nv", "nva"):
                    raise EditError("EX awakening is only for NV units.")
                u["nv_ex_level"] = _clamp(_i(value), 0, m["nvx"])
            elif field == "pots":
                if value:
                    u["stat_pots"], u["stat_doors"] = list(m["pc"]), [0] * 6
                else:
                    u["stat_pots"], u["stat_doors"] = [0] * 6, [0] * 6
            elif field in ("tmr", "stmr"):
                self._set_trust(u, 0 if field == "tmr" else 1, bool(value), True)
            elif field == "fav":
                u["favourite"] = 1 if value else 0
            elif field in ("form", "unit"):
                self._change_form(u, str(value))
            else:
                raise EditError(f"Unknown field {field}.")
        self._recount()
        return {"key": self.unit_key(rows[0])}

    def _change_form(self, u, new_mid):
        old = self.cat.units[str(u["master_id"])]
        new = self.cat.units.get(new_mid)
        if not new:
            raise EditError(f"Unknown unit id {new_mid}.")
        was_max_lv = _i(u.get("level")) >= old["ml"]
        was_max_lb = old["lb"] and _i(u.get("lb_level")) >= old["lb"]
        pots = self._pots_state(u)
        u["master_id"] = new_mid
        self._apply_level(u, new["ml"] if was_max_lv else min(_i(u.get("level"), 1), new["ml"]))
        if new["lb"]:
            u["lb_level"] = new["lb"] if (was_max_lb or not old["lb"]) else _clamp(_i(u.get("lb_level"), 1), 1, new["lb"])
        else:
            u["lb_level"] = 0
        u["lb_exp"] = 0
        u["nv_ex_level"] = _clamp(_i(u.get("nv_ex_level")), 0, new["nvx"]) if new["f"] in ("nv", "nva") else 0
        mat = list(u.get("materia") or [])
        u["materia"] = (mat + ["0"] * new["ms"])[:new["ms"]]
        if pots == "max":
            u["stat_pots"], u["stat_doors"] = list(new["pc"]), [0] * 6
        elif u.get("stat_pots"):
            u["stat_pots"] = [min(_i(p), c) for p, c in zip(u["stat_pots"], new["pc"])]
        u["granted_rarity"] = None

    def _set_trust(self, u, ch, on, grant):
        info = (list(u.get("affinity_info") or ["", ""]) + ["", ""])[:2]
        t, _ = self.cat.trust(str(u["master_id"]), ch, info[ch])
        if not t:
            if on:
                raise EditError(("This unit has no TMR." if ch == 0 else "Only 7★ and NV units have an STMR."))
            return
        pts = (list(u.get("affinity_points") or ["", ""]) + ["", ""])[:2]
        key = f"{ch}:{t[0]}:{t[1]}:{t[2]}"
        claimed = list(u.get("affinity_reward_claimed") or [])
        if on:
            pts[ch] = str(t[3])
            if key not in claimed:
                claimed.append(key)
                if grant:
                    self._grant(t[0], str(t[1]), t[2])
        else:
            pts[ch] = ""
            claimed = [c for c in claimed if c != key]
        u["affinity_points"] = pts
        if claimed:
            u["affinity_reward_claimed"] = claimed
        else:
            u.pop("affinity_reward_claimed", None)

    def _grant(self, kind, iid, n):
        kind = int(kind)
        target = {21: "equipment", 22: "materia", 20: "item", 23: "important"}.get(kind)
        if target and str(iid) in self.cat.bag(target):
            self._bag_add(target, iid, n)

    # ================================================================================== BAGS
    BAG_TYPE = {"materia": 22, "item": 20, "important": 23}

    def bag_rows(self, kind):
        worn = {}
        if kind == "equipment":
            for u in self.roster:
                for v in (u.get("equipment") or {}).values():
                    if str(v) not in ("", "0"):
                        worn[str(v)] = worn.get(str(v), 0) + 1
            rows = [{"id": str(r.get("item_id")), "count": _i(r.get("count")), "worn": worn.get(str(r.get("item_id")), 0)}
                    for r in self._equip_rows()]
            return rows
        t = self.BAG_TYPE[kind]
        if kind == "materia":
            for u in self.roster:
                for v in u.get("materia") or []:
                    if str(v) not in ("", "0"):
                        worn[str(v)] = worn.get(str(v), 0) + 1
        return [{"id": str(r.get("item_id")), "count": _i(r.get("count")), "worn": worn.get(str(r.get("item_id")), 0)}
                for r in self._items() if _i(r.get("item_type")) == t]

    def _find_bag(self, kind, iid):
        if kind == "equipment":
            return next((r for r in self._equip_rows() if str(r.get("item_id")) == str(iid)), None)
        t = self.BAG_TYPE[kind]
        return next((r for r in self._items() if _i(r.get("item_type")) == t and str(r.get("item_id")) == str(iid)), None)

    def _cap(self, kind, iid):
        x = self.cat.bag(kind).get(str(iid))
        if x is None:
            raise EditError(f"Unknown {kind} id {iid}.")
        cap = max(1, _i(x.get("cap"), 999))
        # never lower a stack the game itself wrote above the table's limit (e.g. QA seeds with 99,999 tickets)
        row = self._find_bag(kind, iid)
        return max(cap, _i(row.get("count")) if row else 0)

    def _bag_set(self, kind, iid, count):
        cap = self._cap(kind, iid)
        count = _clamp(_i(count), 0, cap)
        row = self._find_bag(kind, iid)
        if count == 0:
            if row is not None:
                (self._equip_rows() if kind == "equipment" else self._items()).remove(row)
            return 0
        if row is None:
            if kind == "equipment":
                self._equip_rows().append({"item_id": int(iid), "count": count})
            else:
                self._items().append({"item_type": self.BAG_TYPE[kind], "item_id": int(iid), "count": count})
        else:
            row["count"] = count
        return count

    # ---- Merge Up (awakening using the game's own F_UNIT_CLASS_UP_MST chain; copies are converted with
    # F_SACRIFICE_MST into the luminaires / fragments a step needs, the way the game's unit-convert screen does)
    def _merge_line_plan(self, rows, opts, bag_left, gil_left):
        cat = self.cat
        awk, sac = cat.raw.get("awk") or {}, cat.raw.get("sac") or {}
        party = self.party_ids()

        def remaining(mid):
            n, seen = 0, set()
            while mid in awk and mid not in seen:
                seen.add(mid)
                mid = awk[mid][0]
                n += 1
            return n

        def protected(u):
            return (str(u.get("instance_id")) in party or _i(u.get("favourite")) or
                    any(str(v) not in ("", "0") for v in (u.get("equipment") or {}).values()) or
                    bool(vc_ref(u.get("vision_card"))) or any(str(v) not in ("", "0") for v in (u.get("materia") or [])))
        rows = [u for u in rows if str(u.get("master_id")) in cat.units]
        if not rows:
            return None
        base = min(rows, key=lambda u: (remaining(str(u["master_id"])), 0 if protected(u) else 1, -_i(u.get("level"))))
        start = cur = str(base["master_id"])
        # unit-specific items: anything a copy of this line converts into
        specific, yields = set(), {}
        for u in rows:
            k = cat.units[str(u["master_id"])].get("sk")
            for iid, n in sac.get(k, []) if k else []:
                specific.add(iid)
                yields[iid] = max(yields.get(iid, 0), n)
        fodder = sorted([u for u in rows if u is not base and not protected(u) and cat.units[str(u["master_id"])].get("sk")],
                        key=lambda u: (-remaining(str(u["master_id"])), _i(u.get("level"))))
        pool, from_bag, consumed, steps = {}, {}, [], []
        gil = 0
        generic_used = {}
        short = None
        while cur in awk:
            to, step_gil, mats = awk[cur]
            need = {i: n for i, n in mats if i in specific}
            generic = {i: n for i, n in mats if i not in specific}
            if opts.get("use_bag", True):
                for i, n in need.items():
                    have = pool.get(i, 0)
                    if have < n and bag_left.get(i, 0) > 0:
                        take = min(n - have, bag_left[i])
                        bag_left[i] -= take
                        from_bag[i] = from_bag.get(i, 0) + take
                        pool[i] = have + take
            while any(pool.get(i, 0) < n for i, n in need.items()) and fodder:
                c = fodder.pop()
                consumed.append(c)
                for i, n in sac.get(cat.units[str(c["master_id"])]["sk"], []):
                    pool[i] = pool.get(i, 0) + n
            missing = {i: n - pool.get(i, 0) for i, n in need.items() if pool.get(i, 0) < n}
            if not need and not opts.get("material_only", True):
                short = {"to": to, "reason": "materials only (turned off)"}
                break
            if missing:
                per = [-(-m // yields[i]) if yields.get(i) else None for i, m in missing.items()]
                short = {"to": to, "copies": None if None in per else max(per),
                         "items": [[i, m] for i, m in missing.items()]}
                break
            if opts.get("charge"):
                lack = [[i, n - bag_left.get(i, 0)] for i, n in generic.items() if bag_left.get(i, 0) < n]
                if lack or gil_left[0] < step_gil:
                    short = {"to": to, "materials": lack, "gil": max(0, step_gil - gil_left[0])}
                    break
                for i, n in generic.items():
                    bag_left[i] -= n
                    generic_used[i] = generic_used.get(i, 0) + n
                gil_left[0] -= step_gil
                gil += step_gil
            for i, n in need.items():
                pool[i] -= n
            steps.append({"from": cur, "to": to, "gil": step_gil, "mats": mats, "copies_used": bool(need)})
            cur = to
        # yields from converted copies that a step didn't use go to the bag, like the game's convert screen
        credit = {}
        for i, n in pool.items():
            extra = n - from_bag.get(i, 0) if n > from_bag.get(i, 0) else 0
            back = min(n, from_bag.get(i, 0))
            if back:
                from_bag[i] -= back
            if extra > 0:
                credit[i] = extra
        return {"base": str(base["instance_id"]), "start": start, "end": cur, "steps": steps,
                "consumed": [str(c["instance_id"]) for c in consumed], "consumed_mids": [str(c["master_id"]) for c in consumed],
                "copies": len(rows), "left": len(rows) - 1 - len(consumed), "short": short,
                "bag_used": {i: n for i, n in from_bag.items() if n > 0}, "bag_credit": credit,
                "generic_used": generic_used, "gil": gil,
                "uses_copies": any(s["copies_used"] for s in steps), "max_tier": cur not in awk}

    def merge_plan(self, opts=None, lines=None):
        opts = dict(opts or {})
        awk = self.cat.raw.get("awk") or {}
        by_line = {}
        for u in self.roster:
            m = self.cat.units.get(str(u.get("master_id")))
            if m and not m.get("sp"):
                by_line.setdefault(m["line"], []).append(u)
        bag_left = {}
        for r in self._items():
            if _i(r.get("item_type")) == 20:
                bag_left[str(r.get("item_id"))] = bag_left.get(str(r.get("item_id")), 0) + _i(r.get("count"))
        gil_left = [_i((self.s.get("currencies") or {}).get("gil"))]
        out = []
        for line, rows in by_line.items():
            if lines is not None and line not in lines:
                continue
            if not any(str(u["master_id"]) in awk for u in rows):
                continue
            p = self._merge_line_plan(rows, opts, bag_left, gil_left)
            if p is None or (not p["steps"] and not p["short"]):
                continue
            p["line"] = line
            p["name"] = self.cat.units[p["end"]]["n"] or self.cat.units[p["start"]]["n"]
            p["forms"] = {}
            for u in rows:
                p["forms"][str(u["master_id"])] = p["forms"].get(str(u["master_id"]), 0) + 1
            out.append(p)
        out.sort(key=lambda p: (not p["uses_copies"], not p["steps"], p["name"] or "~"))
        return {"lines": out, "gil": gil_left[0]}

    def merge_apply(self, lines, opts=None):
        lines = [str(x) for x in (lines or [])]
        if not lines:
            raise EditError("Nothing selected.")
        plan = self.merge_plan(opts, set(lines))["lines"]
        plan = [p for p in plan if p["steps"]]
        if not plan:
            raise EditError("None of the selected units can merge up right now.")
        opts = dict(opts or {})
        self.snapshot()
        drop = set()
        for p in plan:
            base = next(u for u in self.roster if str(u["instance_id"]) == p["base"])
            self._change_form(base, p["end"])
            m = self.cat.units[p["end"]]
            if opts.get("max_level", True):
                self._apply_level(base, m["ml"])
                if m["lb"]:
                    base["lb_level"] = m["lb"]
            drop.update(p["consumed"])
            for i, n in p["bag_used"].items():
                self._bag_add_raw(i, -n)
            for i, n in p["generic_used"].items():
                self._bag_add_raw(i, -n)
            for i, n in p["bag_credit"].items():
                self._bag_add_raw(i, n)
            if p["gil"]:
                cur = self.s.setdefault("currencies", {})
                cur["gil"] = max(0, _i(cur.get("gil")) - p["gil"])
        self.s["roster"] = [u for u in self.roster if str(u["instance_id"]) not in drop]
        self._recount()
        self._mark_recent([p["base"] for p in plan])
        return {"merged": len(plan), "removed": len(drop), "message": None}

    def _bag_add_raw(self, iid, n):
        """Change an item stack by n (items type 20); unknown ids are skipped, stacks never go below 0."""
        iid = str(iid)
        if iid not in self.cat.items:
            return
        row = self._find_bag("item", iid)
        have = _i(row.get("count")) if row else 0
        cap = max(self._cap("item", iid), have)
        self._bag_set_free("item", iid, _clamp(have + _i(n), 0, max(cap, have + _i(n)) if n < 0 else cap))

    def _bag_set_free(self, kind, iid, count):
        row = self._find_bag(kind, iid)
        if count <= 0:
            if row is not None:
                self._items().remove(row)
            return
        if row is None:
            self._items().append({"item_type": self.BAG_TYPE[kind], "item_id": int(iid), "count": count})
        else:
            row["count"] = count

    def _bag_add(self, kind, iid, n):
        row = self._find_bag(kind, iid)
        return self._bag_set(kind, iid, (_i(row.get("count")) if row else 0) + _i(n))

    def set_bag(self, kind, iid, count):
        cap = self._cap(kind, iid)
        self.snapshot()
        got = self._bag_set(kind, iid, count)
        msg = f"The stack limit for this one is {cap:,}." if _i(count) > cap else None
        return {"count": got, "cap": cap, "message": msg}

    def add_bag(self, kind, iid, count=1):
        cap = self._cap(kind, iid)
        self.snapshot()
        row = self._find_bag(kind, iid)
        have = _i(row.get("count")) if row else 0
        got = self._bag_set(kind, iid, have + _i(count, 1))
        msg = f"Already at the stack limit ({cap:,})." if have >= cap else None
        return {"count": got, "cap": cap, "message": msg}

    def replace_bag(self, kind, old, new):
        self._cap(kind, new)
        self.snapshot()
        row = self._find_bag(kind, old)
        n = _i(row.get("count")) if row else 1
        self._bag_set(kind, old, 0)
        self._bag_add(kind, new, n)
        return {"id": str(new)}

    # ================================================================================== VISION CARDS
    def _vc_worn(self):
        worn = {vc_ref(u.get("vision_card")) for u in self.roster if vc_ref(u.get("vision_card"))}
        home = str((self.s.get("profile") or {}).get("decorate_home_vc_id") or "")
        if home:
            worn.add(home)
        return worn

    def vc_groups(self):
        worn = self._vc_worn()
        g, order = {}, []
        for c in self._vcs():
            k = f"{c.get('vc_id')}|{_i(c.get('level'), 1)}"
            if k not in g:
                vc = self.cat.vision_cards.get(str(c.get("vc_id"))) or {}
                g[k] = {"key": k, "id": str(c.get("vc_id")), "level": _i(c.get("level"), 1), "ml": vc.get("ml", 1),
                        "ids": [], "worn": 0}
                order.append(k)
            g[k]["ids"].append(str(c.get("user_vc_id")))
            if str(c.get("user_vc_id")) in worn:
                g[k]["worn"] += 1
        out = []
        for k in order:
            g[k]["count"] = len(g[k]["ids"])
            out.append(g[k])
        return out

    def add_vcs(self, vc_id, count=1, level="max", _snap=True):
        vc = self.cat.vision_cards.get(str(vc_id))
        if not vc:
            raise EditError(f"Unknown vision card {vc_id}.")
        if _snap:
            self.snapshot()
        lv = vc["ml"] if level == "max" else _clamp(_i(level, 1), 1, vc["ml"])
        taken = {str(c.get("user_vc_id")) for c in self._vcs()} | {str(u.get("instance_id")) for u in self.roster}
        for nid in self._new_ids(_clamp(_i(count, 1), 1, GROUP_LIMIT), taken):
            self._vcs().append({"user_vc_id": nid, "vc_id": str(vc_id), "level": lv})
        return {"key": f"{vc_id}|{lv}"}

    def _vc_group(self, key):
        vid, lv = key.split("|")
        rows = [c for c in self._vcs() if str(c.get("vc_id")) == vid and _i(c.get("level"), 1) == _i(lv)]
        if not rows:
            raise EditError("That vision card row no longer exists.")
        return rows

    def set_vc_count(self, key, count):
        rows = self._vc_group(key)
        count = _clamp(_i(count), 0, GROUP_LIMIT)
        if count == len(rows):
            return {"count": count}
        self.snapshot()
        if count > len(rows):
            vid, lv = key.split("|")
            self.add_vcs(vid, count - len(rows), _i(lv), _snap=False)
            return {"count": count}
        worn = self._vc_worn()
        rows = sorted(rows, key=lambda c: str(c.get("user_vc_id")) in worn)
        ids = {str(c.get("user_vc_id")) for c in rows[:len(rows) - count]}
        self._vcs()[:] = [c for c in self._vcs() if str(c.get("user_vc_id")) not in ids]
        for u in self.roster:
            if vc_ref(u.get("vision_card")) in ids:
                u["vision_card"] = "0-0" if "-" in str(u.get("vision_card")) else ""
        prof = self.s.get("profile") or {}
        if str(prof.get("decorate_home_vc_id") or "") in ids:
            prof["decorate_home_vc_id"] = ""
        return {"count": count}

    def edit_vc_group(self, key, field, value):
        rows = self._vc_group(key)
        if field == "card" and str(value) not in self.cat.vision_cards:
            raise EditError(f"Unknown vision card {value}.")
        self.snapshot()
        for c in rows:
            vc = self.cat.vision_cards[str(c["vc_id"])]
            if field == "level":
                c["level"] = vc["ml"] if value == "max" else _clamp(_i(value, 1), 1, vc["ml"])
            elif field == "card":
                nv = self.cat.vision_cards[str(value)]
                c["vc_id"], c["level"] = str(value), min(_i(c.get("level"), 1), nv["ml"])
            else:
                raise EditError(f"Unknown field {field}.")
        return {"key": f"{rows[0]['vc_id']}|{rows[0]['level']}"}

    # ================================================================================== ESPERS
    def _esper_cp(self, eid, rarity, level, board):
        e = self.cat.espers[str(eid)]
        r = e["rar"].get(str(rarity)) or {}
        add = r.get("cp_add") or []
        earned = sum(add[lv - 1] for lv in range(2, level + 1) if lv - 1 < len(add))
        bits = _board_bits(board)
        spent = sum(p[2] for p in e["pieces"] if p[0] in bits)
        return max(0, earned - spent), earned, spent

    def esper_rows(self):
        out = []
        for b in self._beasts():
            eid = str(b.get("esper_id"))
            e = self.cat.espers.get(eid) or {"rar": {}, "pieces": []}
            rr = _i(b.get("rarity"), 1)
            bits = _board_bits(b.get("board"))
            avail = [p for p in e["pieces"] if p[1] <= rr]
            out.append({"id": eid, "rarity": rr, "rmax": max([_i(k) for k in e["rar"]] or [1]),
                        "level": _i(b.get("level"), 1), "ml": (e["rar"].get(str(rr)) or {}).get("ml", 1),
                        "nodes": sum(1 for p in avail if p[0] in bits), "nodes_max": len(avail), "cp": _i(b.get("cp"))})
        return out

    def _sync_esper_switches(self, b):
        e = self.cat.espers[str(b["esper_id"])]
        sw = self.s.setdefault("progress", {}).setdefault("switches", {})
        rr = _i(b.get("rarity"), 1)
        for r in range(1, rr + 1):
            info = e["rar"].get(str(r)) or {}
            flags = [info.get("sw")]
            if r < rr or _i(b.get("level"), 1) >= info.get("ml", 1):
                flags.append(info.get("capsw"))
            for f in flags:
                if f:
                    lst = sw.setdefault(str(f[0]), [])
                    if int(f[1]) not in lst:
                        lst.append(int(f[1]))
                        lst.sort()

    def set_esper(self, eid, rarity=None, level=None, board=None, add=False):
        e = self.cat.espers.get(str(eid))
        if not e:
            raise EditError(f"Unknown esper {eid}.")
        b = next((x for x in self._beasts() if str(x.get("esper_id")) == str(eid)), None)
        if b is None and not add:
            raise EditError("You don't own that esper yet.")
        if b is not None and add:
            raise EditError(f"You already own {e['n']}. Espers are one of a kind.")
        self.snapshot()
        if b is None:
            b = {"esper_id": str(eid), "rarity": 1, "level": 1, "exp": 0, "reset_count": 0, "board": "0", "cp": 0}
            self._beasts().append(b)
            rarity = max(_i(k) for k in e["rar"]) if rarity is None else rarity
            level = "max" if level is None else level
            board = "max" if board is None else board
        if rarity is not None:
            b["rarity"] = _clamp(_i(rarity, 1), 1, max(_i(k) for k in e["rar"]))
        rr = b["rarity"]
        ml = (e["rar"].get(str(rr)) or {}).get("ml", 1)
        if level is not None:
            b["level"] = ml if level == "max" else _clamp(_i(level, 1), 1, ml)
        b["level"] = min(_i(b["level"], 1), ml)
        b["exp"] = 0
        valid = {p[0] for p in e["pieces"] if p[1] <= rr}
        bits = _board_bits(b.get("board")) & valid
        if board == "max":
            bits = valid
        elif board == "clear":
            bits = set()
        b["board"] = _board_from_bits(bits)
        b["cp"] = self._esper_cp(eid, rr, b["level"], b["board"])[0]
        self._sync_esper_switches(b)
        return {"id": str(eid)}

    def remove_esper(self, eid):
        self.snapshot()
        self._beasts()[:] = [b for b in self._beasts() if str(b.get("esper_id")) != str(eid)]
        for did, slots in (self.s.get("beast_decks") or {}).items():
            if isinstance(slots, list):
                self.s["beast_decks"][did] = [0 if str(x) == str(eid) else x for x in slots]
        return {"removed": str(eid)}

    # ================================================================================== PROFILE
    def profile(self):
        s = self.s
        rank = s.get("rank") or {}
        cur = s.get("currencies") or {}
        lv = _i(rank.get("level"), 1)
        return {"handle_name": (s.get("identity") or {}).get("handle_name", ""), "rank": lv, "rank_max": self.cat.max_rank,
                "nrg": _i(rank.get("nrg")), "rank_exp": _i(rank.get("exp")), "rank_exp_max": max(0, (self.cat.team.get(lv + 1) or {}).get("need", 0) - 1), "nrg_cap": (self.cat.team.get(lv) or {}).get("nrg", 0),
                "lapis_free": _i(cur.get("lapis_free")), "lapis_paid": _i(cur.get("lapis_paid")),
                "gil": _i(cur.get("gil")), "friend_point": _i(cur.get("friend_point")),
                "user_id": (s.get("identity") or {}).get("user_id", ""), "note": (s.get("meta") or {}).get("note", ""),
                "created": (s.get("meta") or {}).get("created_utc", ""), "currency_cap": CURRENCY_CAP}

    def set_profile(self, field, value):
        s = self.s
        if field == "handle_name" and not str(value).strip():
            raise EditError("The name can't be empty.")
        if field not in ("lapis_free", "lapis_paid", "gil", "friend_point", "handle_name", "rank", "nrg", "rank_exp"):
            raise EditError(f"Unknown field {field}.")
        self.snapshot()
        if field in ("lapis_free", "lapis_paid", "gil", "friend_point"):
            s.setdefault("currencies", {})[field] = _clamp(_i(value), 0, CURRENCY_CAP)
        elif field == "handle_name":
            s.setdefault("identity", {})["handle_name"] = str(value).strip()[:14]
        elif field == "rank":
            lv = _clamp(_i(value, 1), 1, self.cat.max_rank)
            r = s.setdefault("rank", {})
            r["level"], r["exp"] = lv, 0
            r["nrg"] = max(_i(r.get("nrg")), (self.cat.team.get(lv) or {}).get("nrg", 0))
        elif field == "nrg":
            s.setdefault("rank", {})["nrg"] = _clamp(_i(value), 0, 9999)
        elif field == "rank_exp":
            r = s.setdefault("rank", {})
            nxt = (self.cat.team.get(_i(r.get("level"), 1) + 1) or {}).get("need", 0)
            r["exp"] = _clamp(_i(value), 0, max(0, nxt - 1)) if nxt else 0
        return self.profile()

    # ================================================================================== POINT BANK (Enhance Unit points)
    def bank_view(self):
        """The shared enhancement bank ('0') the Enhance Unit screen spends from. Values go out as strings
        because they can be bigger than a browser number can hold exactly."""
        banks = (self.s.get("exvius_unit_points") or {}).get("banks") or {}
        b0 = banks.get("0") if isinstance(banks.get("0"), dict) else {}
        rows = [{"token": t, "label": lab, "group": grp, "stat": stat, "value": str(_i(b0.get(t)))}
                for t, lab, grp, stat in POINT_ROWS]
        other = {k: v for k, v in banks.items() if k != "0"}
        return {"rows": rows, "present": "exvius_unit_points" in self.s, "max": str(INT64_MAX),
                "series_banks": len(other), "preset_max": str(PRESET_MAX), "presets": [{"id": k, "label": v[0], "tip": v[1]} for k, v in BANK_PRESETS.items()]}

    def _bank0(self):
        up = self.s.get("exvius_unit_points")
        if not isinstance(up, dict):
            up = self.s["exvius_unit_points"] = {}
        banks = up.get("banks")
        if not isinstance(banks, dict):
            banks = up["banks"] = {}
        b0 = banks.get("0")
        if not isinstance(b0, dict):
            b0 = banks["0"] = {}
        return b0

    def set_bank(self, token, value):
        if token not in POINT_TOKENS:
            raise EditError("That isn't one of the training points.")
        v = _parse_big(value)
        self.snapshot()
        self._bank0()[token] = min(v, INT64_MAX)
        return self.bank_view()

    def bank_preset(self, preset, tokens=None):
        if preset not in BANK_PRESETS:
            raise EditError("Unknown preset.")
        want = [t for t in (tokens or POINT_TOKENS) if t in POINT_TOKENS]
        self.snapshot()
        b0 = self._bank0()
        for t in POINT_TOKENS:      # a complete table, in the game's own order, so every row is always there
            b0.setdefault(t, 0)
        for t in want:
            b0[t] = BANK_PRESETS[preset][2]
        return self.bank_view()

    # ================================================================================== INDIVIDUAL UNIT COPIES
    def _copy_row(self, u):
        mid = str(u.get("master_id"))
        m = self.cat.units.get(mid) or {}
        iid = str(u.get("instance_id"))
        lv = _i(u.get("level"), 1)
        return {"iid": iid, "mid": mid, "level": lv, "ml": m.get("ml", 1), "exp": _i(u.get("exp")),
                "exp_max": max(0, self.cat.need_unit_exp(mid, lv + 1) - 1), "total_exp": _i(u.get("total_exp")),
                "lb": _i(u.get("lb_level")), "lbmax": m.get("lb", 0), "lb_exp": _i(u.get("lb_exp")),
                "ex": _i(u.get("nv_ex_level")), "exmax": m.get("nvx", 0), "fav": _i(u.get("favourite")),
                "party": iid in self.party_ids(),
                "geared": any(str(v) not in ("", "0") for v in (u.get("equipment") or {}).values())
                or any(str(v) not in ("", "0") for v in (u.get("materia") or [])) or bool(vc_ref(u.get("vision_card"))),
                "new": self.recent.get(iid, 0)}

    def find_copies(self, query="", limit=60, offset=0):
        """Search single unit copies by name, instance id or master (unit) id."""
        q = str(query or "").strip().lower()
        party = self.party_ids()
        out, total = [], 0
        for u in self.roster:
            mid = str(u.get("master_id"))
            iid = str(u.get("instance_id"))
            if q:
                name = ((self.cat.units.get(mid) or {}).get("n") or "").lower()
                if q not in name and q not in iid and q not in mid:
                    continue
            total += 1
            if total > offset and len(out) < limit:
                r = self._copy_row(u)
                r["party"] = iid in party
                out.append(r)
        if self.pin and self.recent:
            out.sort(key=lambda r: -r["new"])
        return {"rows": out, "total": total, "all": len(self.roster)}

    def _copy_by_id(self, iid):
        for u in self.roster:
            if str(u.get("instance_id")) == str(iid):
                return u
        raise EditError("That unit copy no longer exists (the list was refreshed).")

    def set_copy(self, iid, fields):
        """Edit one copy: level, exp (progress inside the level), lb (level), lb_exp, ex (EX rank)."""
        u = self._copy_by_id(iid)
        m = self.cat.units.get(str(u.get("master_id")))
        if not m:
            raise EditError("This unit isn't in the game tables, so it can't be edited here.")
        self.snapshot()
        mid = str(u["master_id"])
        if "level" in fields:
            self._apply_level(u, m["ml"] if fields["level"] == "max" else fields["level"])
        if "exp" in fields:
            lv = _i(u.get("level"), 1)
            step = self.cat.need_unit_exp(mid, lv + 1)
            if lv >= m["ml"] or step <= 0:
                u["exp"] = 0
            else:
                u["exp"] = _clamp(_i(fields["exp"]), 0, step - 1)
            u["total_exp"] = self.cat.total_exp(mid, lv) + u["exp"]
        if "lb" in fields:
            if not m["lb"]:
                raise EditError("This unit has no Limit Burst.")
            u["lb_level"] = m["lb"] if fields["lb"] == "max" else _clamp(_i(fields["lb"], 1), 1, m["lb"])
        if "lb_exp" in fields:
            if not m["lb"]:
                raise EditError("This unit has no Limit Burst.")
            u["lb_exp"] = _clamp(_i(fields["lb_exp"]), 0, 99_999_999)
        if "ex" in fields:
            if m["f"] not in ("nv", "nva"):
                raise EditError("EX rank is only for NV units.")
            u["nv_ex_level"] = _clamp(_i(fields["ex"]), 0, m["nvx"])
        if "fav" in fields:
            u["favourite"] = 1 if fields["fav"] else 0
        return self._copy_row(u)

    def clone_copy(self, iid, count=1, copy_gear=False):
        """Make exact copies of one unit copy (same level, EXP, LB, pots, trust). Gear stays on the original unless asked."""
        src = self._copy_by_id(iid)
        count = _clamp(_i(count, 1), 1, 50)
        self.snapshot()
        taken = {str(u.get("instance_id")) for u in self.roster}
        new = []
        for nid in self._new_ids(count, taken):
            row = copy.deepcopy(src)
            row["instance_id"] = nid
            if not copy_gear:
                row["equipment"] = {}
                row["vision_card"] = ""
                row["materia"] = ["0"] * len(src.get("materia") or [])
            else:
                # one vision card can't be worn twice: the clone keeps the gear but not the card
                row["vision_card"] = ""
            row["guest"] = 0
            self.roster.append(row)
            new.append(nid)
        self._recount()
        self._mark_recent(new)
        return {"added": len(new), "ids": new, "gear_note": "Vision cards stay with the original unit." if copy_gear and vc_ref(src.get("vision_card")) else ""}

    # ================================================================================== EQUIP IMPORT
    def import_equip(self, equip_units, inventory, espers, maps, mode="merge", opts=None):
        opts = dict(opts or {})
        self.snapshot()
        if mode == "replace":
            party = self.party_ids()
            self.roster[:] = [u for u in self.roster if str(u.get("instance_id")) in party or str(u.get("master_id")) in STARTERS]
            for u in self.roster:
                u["equipment"], u["vision_card"] = {}, ""
                u["materia"] = ["0"] * len(u.get("materia") or [])
            inv = self.s.setdefault("inventory", {})
            inv["items"] = [r for r in inv.get("items") or [] if _i(r.get("item_type")) not in (20, 22)]
            inv["equipment"] = []
            inv["carry_items"] = []
            self.s["vision_cards"] = []
            if "profile" in self.s:
                self.s["profile"]["decorate_home_vc_id"] = ""
            self.s["beasts"], self.s["beast_decks"] = [], {}
        o = {"max_level": opts.get("max_level", True), "max_lb": opts.get("max_lb", True),
             "max_pots": opts.get("max_pots", True), "tmr_moogles": opts.get("tmr_moogles", True),
             "reuse_existing": "starters", "max_copies_per_form": opts.get("max_copies_per_form") or None, "_maps": maps}
        unit_plan, unit_report = ec.plan_units(equip_units or {}, maps, o)
        item_plan = ec.plan_items(inventory or {}, maps)
        esper_plan, esper_report = ec.plan_espers(espers or {}, maps)
        st, apply_report = ec.apply_plan(self.s, unit_plan, item_plan, esper_plan, o)
        self.s = st
        for b in self._beasts():
            if str(b.get("esper_id")) in self.cat.espers:
                self._sync_esper_switches(b)
        self._recount()
        return {"units_added": len(unit_plan), "unique_units": len({i["equip_key"] for i in unit_plan if i["kind"] != "tmr_moogle"}),
                "unmapped_units": len(unit_report["unmapped"]), "tmr_moogles": unit_report["moogles"],
                "equipment": sum(item_plan["equipment"].values()), "materia": sum(item_plan["materia"].values()),
                "items": sum(item_plan["item"].values()), "vision_cards": len(item_plan["vision_cards"]),
                "espers": len(esper_plan), "unmapped_items": len(item_plan["unmapped"]),
                "enhancements_not_converted": item_plan["enchantments_not_converted"],
                "reused_starters": apply_report["reused_existing_rows"], "mode": mode}

    # ================================================================================== SUMMARY
    def summary(self):
        bag = lambda t: sum(1 for r in self._items() if _i(r.get("item_type")) == t)
        return {"units": len(self.roster), "equipment": len(self._equip_rows()), "materia": bag(22), "items": bag(20),
                "important": bag(23), "vision_cards": len(self._vcs()), "espers": len(self._beasts()),
                "dirty": self.dirty, "can_undo": bool(self.undo_stack), "can_redo": bool(self.redo_stack),
                "roster_soft_limit": ROSTER_SOFT_LIMIT}
