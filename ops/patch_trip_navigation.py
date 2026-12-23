#!/usr/bin/env python3
"""Make the Trip item a direct link in a staged VEETEE Nuxt release."""

import argparse
from pathlib import Path
import re


TRIP_ITEM = re.compile(
    r'(?P<link>\bname\s*:\s*[\w$]+\("nav\.trip"\)\s*,\s*href\s*:\s*"/trip")'
    r'(?:\s*,\s*children\s*:\s*[\w$]+\.value)?(?=\s*\})'
)


def patch(source):
    matches = list(TRIP_ITEM.finditer(source))
    if len(matches) != 1:
        raise ValueError(f"Expected one Trip navigation item, found {len(matches)}")
    return TRIP_ITEM.sub(r"\g<link>", source, count=1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("headers", type=Path, nargs="+", help="Staged SSR and client header chunks")
    arguments = parser.parse_args()

    # Validate every input before writing any staged chunk.
    changes = {}
    for path in arguments.headers:
        source = path.read_text(encoding="utf-8")
        updated = patch(source)
        if updated != source:
            changes[path] = updated

    for path, updated in changes.items():
        path.write_text(updated, encoding="utf-8")
        print(f"Trip link patched in {path.name}")


if __name__ == "__main__":
    main()
