import json


def unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate editorial record key")
    return result


def read_registry(path, output=None):
    """Combine reviewed batches by exact federal ID. Never modify the input files.

    For large files the integrator can store additions in
    scripts/editions/<registry-stem>/<batch>.json alongside the build scripts.
    The source registry stays authoritative. Identical rows may be folded into
    the base file later, but a conflicting row or two overlapping batches fail.
    The staged site only needs the consolidated registry at its usual URL.
    """
    def load(file):
        rows = json.loads(file.read_text(encoding='utf8'), object_pairs_hook=unique_keys)
        if not isinstance(rows, dict):
            raise ValueError(f'Expected an object in {file}')
        return rows

    rows = load(path)
    editions = path.parent.parent / 'scripts' / 'editions' / path.stem
    seen = set()
    for file in sorted(editions.glob('*.json')):
        for key, value in load(file).items():
            if key in seen or (key in rows and rows[key] != value):
                raise ValueError(f'Conflicting editorial ID {key} in {file}')
            seen.add(key)
            rows[key] = value
    if output is not None:
        dest = output / 'content' / path.name
        if dest.resolve() == path.resolve():
            raise ValueError("Build into a separate output directory")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(rows, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
    return rows
