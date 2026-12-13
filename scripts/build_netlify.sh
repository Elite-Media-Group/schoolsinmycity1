#!/usr/bin/env bash
set -euo pipefail
RUNNER_TEMP=$(mktemp -d "$PWD/.school-build.XXXXXXXX")
trap 'rm -rf "$RUNNER_TEMP"' EXIT
if [[ -e dist && ( ! -f dist/school-commons/index.html || ! -f dist/sitemap.xml ) ]]; then
  echo "Unrecognized dist folder" >&2
  exit 1
fi
retry_data() {
  local attempt
  for attempt in 1 2 3; do
    if "$@"; then return 0; fi
    echo "Source fetch failed on attempt $attempt; retrying after a short delay" >&2
    sleep $((attempt * 10))
  done
  return 1
}
mkdir -p "$RUNNER_TEMP/site" "$RUNNER_TEMP/inventory" "$RUNNER_TEMP/delivery"
python3 - "$RUNNER_TEMP/site" <<'PY'
from pathlib import Path
import shutil,sys
for src in Path.cwd().iterdir():
    if src.name.startswith('.') or src.name in {'scripts','netlify.toml','PROGRESS.md','node_modules','dist','README.md'}:
        continue
    dest = Path(sys.argv[1])/src.name
    (shutil.copytree if src.is_dir() else shutil.copy2)(src,dest)
PY
echo 'Reading Census places'
retry_data python3 scripts/cities.py --output "$RUNNER_TEMP/inventory/cities.json"
echo 'Reading NCES schools'
retry_data python3 scripts/k12_directory.py --output "$RUNNER_TEMP/inventory/k12.json"
archive="$RUNNER_TEMP/inventory/HD2024.zip"
for base in https://nces.ed.gov/ipeds/datacenter/data https://nces.ed.gov/ipeds/data/zip; do
  if curl --fail --silent --show-error --location --retry 3 --max-time 300 "$base/HD2024.zip" -o "$archive" && unzip -tq "$archive"; then
    break
  fi
  rm -f "$archive"
done
test -s "$archive"
python3 scripts/colleges.py --archive "$archive" --root . --out "$RUNNER_TEMP/site"
python3 scripts/render_directory.py --root . --output "$RUNNER_TEMP/site" \
  --cities "$RUNNER_TEMP/inventory/cities.json" --schools "$RUNNER_TEMP/inventory/k12.json" \
  --colleges "$RUNNER_TEMP/site/content/college_inventory_nationwide.json"
python3 scripts/school_commons.py --site "$RUNNER_TEMP/site" --registry content/school-commons.json
# Install the site's Google tag after all static and directory pages have been rendered.
# Fail rather than publish missing or duplicate tags; future pages inherit this automatically.
python3 - "$RUNNER_TEMP/site" <<'PY'
from pathlib import Path
import re
import sys

root = Path(sys.argv[1])
tag_id = b"GTM-KGQJJ7XG"
snippet = b"""\n<!-- Google tag -->
<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-KGQJJ7XG"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>
"""
head = re.compile(rb"<head(?:\s[^>]*)?>", re.I)
loader = re.compile(rb"googletagmanager\.com/(?:gtm|gtag)\.js", re.I)
count = 0
for page in root.rglob("*"):
    if not page.is_file() or page.suffix.lower() not in {".html", ".htm"}:
        continue
    data = page.read_bytes()
    match = head.search(data)
    if not match:
        if re.search(rb"<!doctype\s+html|<html(?:\s|>)", data, re.I):
            raise SystemExit(f"Missing HTML head: {page.relative_to(root)}")
        continue  # Non-document HTML fragment.
    existing = loader.findall(data)
    if existing:
        if len(existing) != 1 or not data[match.end():].startswith(snippet):
            raise SystemExit(f"Unexpected Google tag configuration: {page.relative_to(root)}")
    else:
        if tag_id in data:
            raise SystemExit(f"Unexpected existing tag ID: {page.relative_to(root)}")
        data = data[:match.end()] + snippet + data[match.end():]
        page.write_bytes(data)
    if data.count(tag_id) != 1 or len(loader.findall(data)) != 1:
        raise SystemExit(f"Google tag verification failed: {page.relative_to(root)}")
    count += 1
if not count:
    raise SystemExit("No HTML documents found for Google tag installation")
print(f"Verified Google tag GTM-KGQJJ7XG on {count:,} HTML documents")
PY
python3 scripts/verify_directory.py --site "$RUNNER_TEMP/site" \
  --cities "$RUNNER_TEMP/inventory/cities.json" --schools "$RUNNER_TEMP/inventory/k12.json" \
  --report "$RUNNER_TEMP/delivery/coverage.json"
test -s "$RUNNER_TEMP/site/school-commons/index.html"
# Keep the last verified site intact until the replacement passes validation.
if [[ -e dist ]]; then mv dist "$RUNNER_TEMP/previous-dist"; fi
if ! mv "$RUNNER_TEMP/site" dist; then
  if [[ -e "$RUNNER_TEMP/previous-dist" ]]; then mv "$RUNNER_TEMP/previous-dist" dist; fi
  exit 1
fi
