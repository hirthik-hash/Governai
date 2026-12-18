# backend/check_imports.py

"""
Imports every module of the application, to prove the runtime dependency list is complete (Phase 8).

Run it after installing ONLY requirements.txt (the Docker image does exactly that):

    python check_imports.py

Exit code 0 means every module imported; 1 lists the ones that did not. The tests and the load-test tool are
skipped, because they need the development tools.
"""

import importlib
import pkgutil
import sys

SKIP_TOP_LEVEL = {"tests", "perf", "venv", "main", "cli", "check_imports"}


def main() -> int:
    problems: list[tuple[str, str]] = []
    checked = 0

    def on_error(name: str) -> None:
        problems.append((name, "could not be searched for submodules"))

    for module in pkgutil.walk_packages(path=["."], onerror=on_error):
        if module.name.split(".")[0] in SKIP_TOP_LEVEL:
            continue
        try:
            importlib.import_module(module.name)
            checked += 1
        except Exception as error:   # any failure at all matters here
            problems.append((module.name, f"{type(error).__name__}: {error}"))

    print(f"Imported {checked} modules; {len(problems)} problem(s).")
    for name, reason in problems:
        print(f"  {name}: {reason}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())