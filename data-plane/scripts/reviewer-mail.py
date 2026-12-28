#!/usr/bin/env python3
"""Owner-only reviewer mail spool. Invoke from the exact SMTP envelope route."""
import hashlib
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from email import policy
from email.parser import BytesParser
from pathlib import Path


def main():
    envelope, spool = sys.argv[1:]
    if envelope.lower() != "reviews@quizgate.app":
        return 67
    raw = sys.stdin.buffer.read(256 * 1024 + 1)
    if not raw or len(raw) > 256 * 1024:
        return 65
    message = BytesParser(policy=policy.default).parsebytes(raw)
    addresses = getattr(message["From"], "addresses", ())
    if len(addresses) != 1 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", addresses[0].addr_spec):
        return 65
    sender = addresses[0].addr_spec.lower()
    part = message.get_body(preferencelist=("plain",))
    plain = part.get_content() if part else ""
    identifier = str(message.get("Message-ID", "")).strip().encode() or raw
    digest = hashlib.sha256(sender.encode() + b"\0" + identifier).hexdigest()
    directory = Path(spool)
    if directory.stat().st_mode & 0o077:
        return 75
    record = {
        "to": envelope.lower(), "from": sender, "subject": str(message.get("Subject", ""))[:200],
        "message": plain[:8000], "receivedAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
    }
    with tempfile.NamedTemporaryFile(dir=directory, mode="w", encoding="utf-8") as temporary:
        json.dump(record, temporary)
        temporary.flush()
        try:
            os.link(temporary.name, directory / f"{digest}.json")
        except FileExistsError:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
