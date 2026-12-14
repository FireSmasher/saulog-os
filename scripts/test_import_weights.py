"""python3 scripts/test_import_weights.py (no network)"""
import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("iw", Path(__file__).with_name("import-weights.py"))
iw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(iw)


def row(date, time, kg):
    return {"date": date, "time": time, "kg": kg, "source": "t"}


class Plan(unittest.TestCase):
    def test_same_rows_again_add_nothing(self):
        new, notes = iw.plan([row("2026-12-01", "08:00", 92.1)], [row("2026-12-01", "08:00:00", 92.1)])
        self.assertEqual((new, notes), ([], []))

    def test_same_day_and_kg_without_a_time_is_flagged_not_doubled(self):
        for have, want in (("", "08:05"), ("08:05:00", "")):
            new, notes = iw.plan([row("2026-12-01", want, 92.1)], [row("2026-12-01", have, 92.1)])
            self.assertEqual(new, [])
            self.assertEqual(len(notes), 1)

    def test_other_kg_for_the_same_moment_is_told(self):
        new, notes = iw.plan([row("2026-12-01", "08:00", 92.4)], [row("2026-12-01", "08:00:00", 92.1)])
        self.assertEqual(new, [])
        self.assertIn("92.4", notes[0])
        self.assertIn("92.1", notes[0])

    def test_other_kg_twice_in_the_file_is_told(self):
        with tempfile.NamedTemporaryFile("w", suffix=".tsv") as f:
            f.write("date\ttime\tkg\tsource\n2026-12-01\t08:00\t92.1\tt\n2026-12-01\t08:00\t92.4\tt\n")
            f.flush()
            rows, bad = iw.parse(f.name)
        new, notes = iw.plan(rows, [])
        self.assertEqual([r["kg"] for r in new], [92.1])
        self.assertEqual(len(notes), 1)

    def test_two_real_weigh_ins_on_a_day_stay(self):
        new, notes = iw.plan([row("2026-12-01", "20:00", 92.1)], [row("2026-12-01", "08:00:00", 92.1)])
        self.assertEqual((len(new), notes), (1, []))


if __name__ == "__main__":
    unittest.main()
