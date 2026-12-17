"""Native Windows open/save dialogs through comdlg32 (no extra packages). Returns None elsewhere."""
from __future__ import annotations

import sys


def _filter(kind):
    if kind == "equip":
        pairs = [("FFBE Equip backup (*.zip;*.json)", "*.zip;*.json"), ("All files", "*.*")]
    elif kind == "apk":
        pairs = [("Android app (*.apk)", "*.apk"), ("All files", "*.*")]
    elif kind == "zip":
        pairs = [("Manage saves zip (*.zip)", "*.zip"), ("All files", "*.*")]
    elif kind == "json":
        pairs = [("campaign.json (*.json)", "*.json"), ("All files", "*.*")]
    else:
        pairs = [("Exvius save (*.zip;*.json)", "*.zip;*.json"), ("All files", "*.*")]
    return "".join(f"{a}\0{b}\0" for a, b in pairs) + "\0"


def ask(mode="open", kind="save", initial_dir="", default_name="", multi=False):
    if sys.platform != "win32":
        return None
    import ctypes
    from ctypes import wintypes

    class OFN(ctypes.Structure):
        _fields_ = [("lStructSize", wintypes.DWORD), ("hwndOwner", wintypes.HWND), ("hInstance", wintypes.HINSTANCE),
                    ("lpstrFilter", wintypes.LPCWSTR), ("lpstrCustomFilter", wintypes.LPWSTR), ("nMaxCustFilter", wintypes.DWORD),
                    ("nFilterIndex", wintypes.DWORD), ("lpstrFile", wintypes.LPWSTR), ("nMaxFile", wintypes.DWORD),
                    ("lpstrFileTitle", wintypes.LPWSTR), ("nMaxFileTitle", wintypes.DWORD), ("lpstrInitialDir", wintypes.LPCWSTR),
                    ("lpstrTitle", wintypes.LPCWSTR), ("Flags", wintypes.DWORD), ("nFileOffset", wintypes.WORD),
                    ("nFileExtension", wintypes.WORD), ("lpstrDefExt", wintypes.LPCWSTR), ("lCustData", wintypes.LPARAM),
                    ("lpfnHook", ctypes.c_void_p), ("lpTemplateName", wintypes.LPCWSTR), ("pvReserved", ctypes.c_void_p),
                    ("dwReserved", wintypes.DWORD), ("FlagsEx", wintypes.DWORD)]

    ctypes.windll.ole32.CoInitializeEx(None, 2)
    buf = ctypes.create_unicode_buffer(default_name or "", 32768)
    ofn = OFN()
    ofn.lStructSize = ctypes.sizeof(OFN)
    ofn.hwndOwner = ctypes.windll.user32.GetForegroundWindow()
    flt = _filter(kind)
    ofn.lpstrFilter = flt
    ofn.lpstrFile = ctypes.cast(buf, wintypes.LPWSTR)
    ofn.nMaxFile = 32768
    ofn.lpstrInitialDir = initial_dir or None
    ofn.lpstrTitle = {"open": "Open an Exvius Offline save", "save": "Save as", "equip": "Pick your FFBE Equip backup", "apk": "Pick an APK to check"}.get(
        kind if kind in ("equip", "apk") else mode)
    ofn.lpstrDefExt = "zip" if kind == "zip" else ("json" if kind == "json" else None)
    OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_OVERWRITEPROMPT, OFN_NOCHANGEDIR, OFN_ALLOWMULTI = 0x80000, 0x1000, 0x2, 0x8, 0x200
    if mode == "open":
        ofn.Flags = OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_NOCHANGEDIR | (OFN_ALLOWMULTI if multi else 0)
        ok = ctypes.windll.comdlg32.GetOpenFileNameW(ctypes.byref(ofn))
    else:
        ofn.Flags = OFN_EXPLORER | OFN_OVERWRITEPROMPT | OFN_NOCHANGEDIR
        ok = ctypes.windll.comdlg32.GetSaveFileNameW(ctypes.byref(ofn))
    if not ok:
        return []
    if mode == "open" and multi:
        raw = ctypes.wstring_at(ctypes.addressof(buf), 32768).split("\0")
        parts = []
        for p in raw:
            if not p:
                break
            parts.append(p)
        if len(parts) > 1:
            import os
            return [os.path.join(parts[0], f) for f in parts[1:]]
        return parts
    return [buf.value]
