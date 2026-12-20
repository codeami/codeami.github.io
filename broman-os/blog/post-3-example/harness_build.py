"""Read harness.toml and write one rules file per app. Needs Python 3.11 or newer.
Run:  python3 harness_build.py          build
      python3 harness_build.py --check  exit 1 if any built file is out of date
"""
import pathlib
import sys
import tomllib

here = pathlib.Path(__file__).resolve().parent
cfg = tomllib.loads((here / "harness.toml").read_text())
rules = (here / cfg["rules"]).read_text().rstrip("\n")
extra = "\n\n## Built from harness.toml (do not edit by hand)\n"
extra += "Rooms: " + ", ".join(r + "/" for r in cfg["rooms"]) + "\n"
extra += "Ask me before you: " + ", ".join(cfg["ask_first"]["acts"]) + "\n"
text = rules + extra

stale = 0
for app, filename in cfg["targets"].items():
    out = here / "build" / app / filename
    if "--check" in sys.argv:
        if not out.exists() or out.read_text() != text:
            print("out of date:", out.relative_to(here))
            stale += 1
    else:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text)
        print("wrote", out.relative_to(here))
sys.exit(1 if stale else 0)
