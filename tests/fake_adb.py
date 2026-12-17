#!/usr/bin/env python3
"""A pretend 'adb' for tests: one fake phone whose game files live in a folder ($FAKE_ADB_ROOT). Not a real adb."""
import os, shutil, sys
from pathlib import Path
ROOT = Path(os.environ["FAKE_ADB_ROOT"])
PKG = "com.exvius.offline.test"
RELEASE = os.environ.get("FAKE_ADB_RELEASE") == "1"
a = sys.argv[1:]
if a[:1] == ["-s"]:
    a = a[2:]
def app(rel):                       # a path inside the game's private folder
    return ROOT / "app" / PKG / rel
def phone(p):                       # a path anywhere on the phone
    return ROOT / "phone" / p.lstrip("/")
def runas(args):
    if RELEASE:
        print("run-as: package not debuggable: " + PKG, file=sys.stderr); sys.exit(1)
    if args[0] != PKG:
        print("run-as: unknown package: " + args[0], file=sys.stderr); sys.exit(1)
    cmd, rest = args[1], args[2:]
    if cmd == "id": print("uid=10234(u0_a234) gid=10234"); return
    if cmd == "cat":
        f = app(rest[0])
        if os.environ.get("FAKE_ADB_UNREADABLE") == "1" and rest[0].endswith("campaign.json"):
            print("cat: " + rest[0] + ": Permission denied", file=sys.stderr); sys.exit(1)
        if not f.is_file(): print("cat: " + rest[0] + ": No such file or directory", file=sys.stderr); sys.exit(1)
        sys.stdout.buffer.write(f.read_bytes()); return
    if cmd == "cp":
        dst = app(rest[1]); dst.parent.mkdir(parents=True, exist_ok=True); shutil.copy(phone(rest[0]), dst); return
    if cmd == "mv":
        shutil.move(str(app(rest[0])), str(app(rest[1]))); return
    sys.exit(2)
if a[:2] == ["devices", "-l"]:
    print("List of devices attached\nFAKE123  device usb:1-1 product:fake model:Fake_Phone device:fk transport_id:1")
elif a[0] == "shell":
    cmd = a[1]
    if cmd == "pm list packages": print("package:com.android.chrome\npackage:" + PKG + "\npackage:io.github.exviussaveforge")
    elif cmd.startswith("pm path "):
        p = cmd.split()[2]
        if p == PKG: print("package:/data/app/~~x/" + PKG + "-1/base.apk")
    elif cmd.startswith("run-as "):
        for part in cmd.split("&&"):
            runas(part.split()[1:])
    elif cmd.startswith("am force-stop"): (ROOT / "stopped").write_text("1")
    elif cmd.startswith("chmod"): pass
    elif cmd.startswith("rm -f"): p = phone(cmd.split()[2]); p.exists() and p.unlink()
    elif cmd.startswith("dumpsys package"): print("    versionCode=7 minSdk=26 targetSdk=34")
    elif cmd.startswith("ls "): print("")
elif a[0] == "exec-out":
    assert a[1] == "run-as"; runas(a[2:])
elif a[0] == "push":
    dst = phone(a[2]); dst.parent.mkdir(parents=True, exist_ok=True); shutil.copy(a[1], dst)
elif a[0] == "pull":
    shutil.copy(os.environ["FAKE_ADB_APK"], a[2])
else:
    print("fake adb: unsupported " + " ".join(a), file=sys.stderr); sys.exit(1)
