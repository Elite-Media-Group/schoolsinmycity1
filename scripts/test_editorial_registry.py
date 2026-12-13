"""Editorial batches must produce the same registry as direct integration."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from editorial_registry import read_registry


class RegistryTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.base = root / 'content' / 'college-profiles-local.json'
        self.base.parent.mkdir()
        self.base.write_text('{"123456": {"name":"First"}}')
        self.stage = root / 'stage'
        self.editions = root / 'scripts' / 'editions' / self.base.stem
        self.editions.mkdir(parents=True)

    def test_compile_and_consolidate(self):
        original = self.base.read_bytes()
        (self.editions / 'new.json').write_text('{"654321": {"name":"Second"}}')
        rows = read_registry(self.base, self.stage)
        self.assertEqual(self.base.read_bytes(), original)
        self.assertEqual(set(rows), {'123456', '654321'})
        compiled = self.stage / 'content' / self.base.name
        self.assertEqual(json.loads(compiled.read_text()), rows)
        self.base.write_bytes(compiled.read_bytes())
        self.assertEqual(read_registry(self.base), rows)
        with self.assertRaises(ValueError):
            read_registry(self.base, self.base.parent.parent)

    def test_conflicts(self):
        file = self.editions / 'new.json'
        for bad in ['{"123456": {}}', '{"a":1,"a":2}', '[]']:
            file.write_text(bad)
            with self.assertRaises(ValueError):
                read_registry(self.base)
        file.write_text('{"654321": {}}')
        (self.editions / 'other.json').write_bytes(file.read_bytes())
        with self.assertRaises(ValueError):
            read_registry(self.base)
