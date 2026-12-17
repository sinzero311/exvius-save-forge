"""APK check: read an Android app file and say who made it, which version it is, and whether it would install over another build.

Written from scratch for this editor with the standard library only (no Android SDK needed), so it works in the Windows
app, the website and the Android app alike. It reads the app's binary manifest and its signing certificate and never
changes the file.
"""
from __future__ import annotations

import hashlib
import struct
import zipfile
from datetime import datetime, timezone

# ------------------------------------------------------------------------------------------ binary AndroidManifest.xml
RES_STRING_POOL, RES_XML_START, RES_XML_RESMAP = 0x0001, 0x0102, 0x0180
A_VERSION_CODE, A_VERSION_NAME, A_MIN_SDK, A_TARGET_SDK, A_DEBUGGABLE = 0x0101021B, 0x0101021C, 0x0101020C, 0x01010270, 0x0101000F


def _pool(b, off):
    typ, hsize, size, n, _styles, flags, strs, _sty = struct.unpack_from("<HHIIIIII", b, off)
    utf8 = bool(flags & 0x100)
    offs = struct.unpack_from("<%dI" % n, b, off + hsize)
    out = []
    for o in offs:
        p = off + strs + o
        if utf8:
            # first the character count, then the byte count (each stored in 1 or 2 bytes)
            c = b[p]; p += 2 if c & 0x80 else 1
            bl = b[p]
            if bl & 0x80:
                bl = ((bl & 0x7F) << 8) | b[p + 1]; p += 2
            else:
                p += 1
            out.append(b[p:p + bl].decode("utf-8", "replace"))
        else:
            l = struct.unpack_from("<H", b, p)[0]; p += 2
            if l & 0x8000:
                l = ((l & 0x7FFF) << 16) | struct.unpack_from("<H", b, p)[0]; p += 2
            out.append(b[p:p + 2 * l].decode("utf-16-le", "replace"))
    return out


def parse_manifest(b: bytes) -> dict:
    if len(b) < 8 or struct.unpack_from("<H", b, 0)[0] != 0x0003:
        raise ValueError("AndroidManifest.xml isn't in Android's binary format")
    hdr, total = struct.unpack_from("<HI", b, 2)
    off = hdr
    pool, resmap = [], []
    info = {"package": "", "versionCode": 0, "versionName": "", "minSdk": "", "targetSdk": "", "debuggable": False}
    while off + 8 <= min(total, len(b)):
        typ, hs, size = struct.unpack_from("<HHI", b, off)
        if size < 8:
            break
        if typ == RES_STRING_POOL:
            pool = _pool(b, off)
        elif typ == RES_XML_RESMAP:
            resmap = list(struct.unpack_from("<%dI" % ((size - hs) // 4), b, off + hs))
        elif typ == RES_XML_START:
            ns, nameix, _astart, _asize, acount = struct.unpack_from("<iiHHH", b, off + 16)
            tag = pool[nameix] if 0 <= nameix < len(pool) else ""
            base = off + 16 + 20
            for k in range(acount):
                ans, aname, araw, _sz, _r0, dtype, ddata = struct.unpack_from("<iiiHBBI", b, base + 20 * k)
                rid = resmap[aname] if 0 <= aname < len(resmap) else 0
                nm = pool[aname] if 0 <= aname < len(pool) else ""
                val = pool[araw] if 0 <= araw < len(pool) else None
                if tag == "manifest":
                    if nm == "package" and val is not None:
                        info["package"] = val
                    elif rid == A_VERSION_CODE or nm == "versionCode":
                        info["versionCode"] = ddata
                    elif rid == A_VERSION_NAME or nm == "versionName":
                        info["versionName"] = val if val is not None else (pool[ddata] if 0 <= ddata < len(pool) else "")
                elif tag == "uses-sdk":
                    if rid == A_MIN_SDK or nm == "minSdkVersion":
                        info["minSdk"] = str(ddata) if dtype in (0x10, 0x11) else (val or "")
                    elif rid == A_TARGET_SDK or nm == "targetSdkVersion":
                        info["targetSdk"] = str(ddata) if dtype in (0x10, 0x11) else (val or "")
                elif tag == "application" and (rid == A_DEBUGGABLE or nm == "debuggable"):
                    info["debuggable"] = ddata != 0
        off += size
    return info


# ------------------------------------------------------------------------------------------ DER (certificates)
def _der(b, p):
    """-> (tag, value_start, value_end, next_pos)"""
    tag = b[p]; p += 1
    l = b[p]; p += 1
    if l & 0x80:
        n = l & 0x7F
        l = int.from_bytes(b[p:p + n], "big"); p += n
    return tag, p, p + l, p + l


def _children(b, s, e):
    out, p = [], s
    while p < e:
        t, vs, ve, nx = _der(b, p)
        out.append((t, vs, ve, p, nx))
        p = nx
    return out


_OIDS = {b"\x55\x04\x03": "CN", b"\x55\x04\x0a": "O", b"\x55\x04\x0b": "OU", b"\x55\x04\x06": "C", b"\x55\x04\x08": "ST", b"\x55\x04\x07": "L"}


def _name(b, s, e):
    parts = []
    for _t, vs, ve, _p, _n in _children(b, s, e):           # RDN SET
        for _t2, vs2, ve2, _p2, _n2 in _children(b, vs, ve):  # AttributeTypeAndValue SEQUENCE
            kids = _children(b, vs2, ve2)
            if len(kids) == 2:
                oid = bytes(b[kids[0][1]:kids[0][2]])
                val = bytes(b[kids[1][1]:kids[1][2]]).decode("utf-8", "replace")
                parts.append((_OIDS.get(oid, "?"), val))
    return parts


def _time(b, t, s, e):
    txt = bytes(b[s:e]).decode("ascii", "replace")
    try:
        if t == 0x17:
            d = datetime.strptime(txt, "%y%m%d%H%M%SZ")
            if d.year < 1950:
                d = d.replace(year=d.year + 100)
        else:
            d = datetime.strptime(txt, "%Y%m%d%H%M%SZ")
        return d.replace(tzinfo=timezone.utc).strftime("%Y-%m-%d")
    except ValueError:
        return txt


def describe_cert(der: bytes) -> dict:
    out = {"sha256": hashlib.sha256(der).hexdigest(), "subject": "", "issuer": "", "validFrom": "", "validTo": ""}
    try:
        _t, s, e, _n = _der(der, 0)
        tbs = _children(der, s, e)[0]
        kids = _children(der, tbs[1], tbs[2])
        i = 1 if kids[0][0] == 0xA0 else 0         # skip the [0] version tag
        issuer, validity, subject = kids[i + 2], kids[i + 3], kids[i + 4]
        nm = lambda x: ", ".join(f"{k}={v}" for k, v in _name(der, x[1], x[2]))
        out["issuer"], out["subject"] = nm(issuer), nm(subject)
        vt = _children(der, validity[1], validity[2])
        out["validFrom"] = _time(der, vt[0][0], vt[0][1], vt[0][2])
        out["validTo"] = _time(der, vt[1][0], vt[1][1], vt[1][2])
    except Exception:  # noqa: BLE001 - the fingerprint is what matters; names are a bonus
        pass
    return out


def _certs_from_pkcs7(b: bytes) -> list[bytes]:
    _t, s, e, _n = _der(b, 0)                              # ContentInfo
    kids = _children(b, s, e)
    signed = _children(b, kids[1][1], kids[1][2])[0]       # [0] EXPLICIT -> SignedData
    for t, vs, ve, p, nx in _children(b, signed[1], signed[2]):
        if t == 0xA0:                                      # [0] IMPLICIT certificates
            return [bytes(b[cp:cn]) for _t2, _a, _b, cp, cn in _children(b, vs, ve)]
    return []


# ------------------------------------------------------------------------------------------ signing block (v2 / v3)
_SIG_IDS = {0x7109871A: "v2", 0xF05368C0: "v3", 0x1B93AD61: "v3.1"}


def _signing_block_certs(f, size):
    """-> ({scheme: [cert der]}, []) read from the APK Signing Block that sits just before the central directory."""
    tail = min(size, 70000)
    f.seek(size - tail)
    t = f.read(tail)
    i = t.rfind(b"PK\x05\x06")
    if i < 0:
        return {}
    cd_off = struct.unpack_from("<I", t, i + 16)[0]
    if cd_off < 32:
        return {}
    f.seek(cd_off - 24)
    hdr = f.read(24)
    if hdr[8:] != b"APK Sig Block 42":
        return {}
    blk = struct.unpack_from("<Q", hdr, 0)[0]
    if blk > 64 * 1024 * 1024 or blk + 8 > cd_off:
        return {}
    f.seek(cd_off - blk - 8)
    data = f.read(blk + 8)
    pairs = data[8:-24]
    out, p = {}, 0
    while p + 12 <= len(pairs):
        ln = struct.unpack_from("<Q", pairs, p)[0]
        pid = struct.unpack_from("<I", pairs, p + 8)[0]
        val = pairs[p + 12:p + 8 + ln]
        p += 8 + ln
        scheme = _SIG_IDS.get(pid)
        if not scheme:
            continue
        try:
            q = 0
            signers_len = struct.unpack_from("<I", val, q)[0]; q += 4
            end = q + signers_len
            certs = []
            while q < end:
                sl = struct.unpack_from("<I", val, q)[0]; q += 4
                signer = val[q:q + sl]; q += sl
                sd_len = struct.unpack_from("<I", signer, 0)[0]
                sd = signer[4:4 + sd_len]
                dl = struct.unpack_from("<I", sd, 0)[0]
                r = 4 + dl
                cl = struct.unpack_from("<I", sd, r)[0]; r += 4
                cend = r + cl
                while r < cend:
                    n = struct.unpack_from("<I", sd, r)[0]; r += 4
                    certs.append(bytes(sd[r:r + n])); r += n
            out[scheme] = certs
        except Exception:  # noqa: BLE001
            continue
    return out


# ------------------------------------------------------------------------------------------ main entry
def inspect(path: str) -> dict:
    """Everything the APK check shows for one file. Never raises: problems come back in 'error'."""
    import os
    res = {"name": os.path.basename(path), "size": 0, "sha256": "", "package": "", "versionCode": 0, "versionName": "", "minSdk": "",
           "targetSdk": "", "debuggable": False, "signers": [], "schemes": [], "error": ""}
    try:
        res["size"] = os.path.getsize(path)
        h = hashlib.sha256()
        with open(path, "rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
        res["sha256"] = h.hexdigest()
        if not zipfile.is_zipfile(path):
            res["error"] = "That isn't an Android app file (an APK is a zip file with AndroidManifest.xml inside)."
            return res
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            if "AndroidManifest.xml" not in names:
                res["error"] = "No AndroidManifest.xml inside, so this isn't a normal APK. (A .xapk, .apks or .aab bundle has to be unpacked first.)"
                return res
            res.update(parse_manifest(z.read("AndroidManifest.xml")))
            certs, schemes = [], []
            with open(path, "rb") as fh:
                blk = _signing_block_certs(fh, res["size"])
            for sc, cs in blk.items():
                if cs:
                    schemes.append(sc)
                    certs = certs or cs
            v1 = [n for n in names if n.startswith("META-INF/") and n.upper().endswith((".RSA", ".DSA", ".EC"))]
            if v1:
                schemes.insert(0, "v1")
                if not certs:
                    certs = _certs_from_pkcs7(z.read(v1[0]))
            res["schemes"] = schemes
            seen = set()
            for c in certs:
                d = describe_cert(c)
                if d["sha256"] not in seen:
                    seen.add(d["sha256"]); res["signers"].append(d)
            if not res["signers"]:
                res["error"] = "This APK isn't signed, so Android won't install it."
    except Exception as exc:  # noqa: BLE001
        res["error"] = f"Couldn't read this file as an APK ({type(exc).__name__}: {exc})"
    return res


def compare(new: dict, installed: dict | None) -> dict:
    """Would 'new' install over 'installed' and keep the app's data (your saves and downloaded packs)?"""
    checks = []

    def add(ok, label, detail):
        checks.append({"ok": ok, "label": label, "detail": detail})
    if not installed or installed.get("error") and not installed.get("package"):
        return {"checks": [], "verdict": "unknown", "summary": (installed or {}).get("error") or "Nothing to compare with yet."}
    same_pkg = bool(new.get("package")) and new.get("package") == installed.get("package")
    add(same_pkg, "Same app name", f"New: {new.get('package') or '?'} · Installed: {installed.get('package') or '?'}")
    nv, iv = int(new.get("versionCode") or 0), int(installed.get("versionCode") or 0)
    add(nv >= iv, "Not older than the installed one", f"New build number {nv} · Installed build number {iv}" + ("" if nv >= iv else " (Android refuses to go backwards)"))
    ns = {s["sha256"] for s in new.get("signers", [])}
    isg = {s["sha256"] for s in installed.get("signers", [])}
    same_sig = bool(ns) and bool(isg) and bool(ns & isg)
    add(same_sig, "Signed by the same maker", ("Same signing key" if same_sig else "Different signing key. Android only lets an update replace an app if it was signed with the same key, so you would have to uninstall first and lose the app's data"))
    ok = same_pkg and nv >= iv and same_sig
    if ok and not new.get("debuggable"):
        note = "It will install over the current one and keep the data. (It isn't a debug build, so direct phone editing with 'run-as' won't work on it.)"
    elif ok:
        note = "It will install over the current one and keep the data."
    elif not same_pkg:
        note = "That is a different app, so it would install next to the current one, not over it."
    elif not same_sig:
        note = "It will NOT install over the current one. You would have to uninstall first, and that erases the app's data. Export your saves first."
    else:
        note = "It will NOT install over the current one because it's older than the one on the phone."
    return {"checks": checks, "verdict": "ok" if ok else "blocked", "summary": note,
            "installed": {k: installed.get(k) for k in ("package", "versionCode", "versionName", "debuggable")}}
