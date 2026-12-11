"""Exercise the documentation CI entry point against a small repository."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class DocumentationLinksTest(unittest.TestCase):
    def test_inline_links_with_and_without_titles(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            script = root / ".github/scripts/check_docs.py"
            script.parent.mkdir(parents=True)
            shutil.copyfile(Path(__file__).with_name(script.name), script)
            (root / "docs").mkdir()
            for name in ("course.md", "research-plan.md", "my report.md"):
                (root / "docs" / name).write_text("# Document\n", encoding="utf-8")

            dependency = root / "client/node_modules/sample"
            dependency.mkdir(parents=True)
            (dependency / "README.md").write_text("[Upstream](missing.md)\n", encoding="utf-8")

            for destination in (
                "docs/course.md",
                'docs/course.md "Report title"',
                "docs/course.md 'Report title'",
                "docs/course.md (Report title)",
                '<docs/my report.md> "Report title"',
            ):
                for missing in (False, True):
                    with self.subTest(destination=destination, missing=missing):
                        target = destination.replace("docs/", "missing/") if missing else destination
                        (root / "README.md").write_text(f"[Report]({target})\n", encoding="utf-8")
                        check = subprocess.run(
                            [sys.executable, str(script)], capture_output=True, text=True
                        )
                        self.assertEqual(check.returncode, int(missing), check.stderr)
                        if missing:
                            self.assertIn("missing missing/", check.stderr)

    def test_mermaid_source_matches_preview(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            script = root / ".github/scripts/check_docs.py"
            script.parent.mkdir(parents=True)
            shutil.copyfile(Path(__file__).with_name(script.name), script)
            (root / "docs").mkdir()
            for path in ("README.md", "docs/course.md", "docs/research-plan.md"):
                (root / path).write_text("# Document\n", encoding="utf-8")

            models = root / "models"
            models.mkdir()
            preview = models / "class-diagram.md"
            preview.write_text(
                "# Class diagram\n\n```mermaid\nclassDiagram\n    class Outfit\n```\n",
                encoding="utf-8",
            )
            source = preview.with_suffix(".mmd")
            for model, expected_exit in (
                ("classDiagram\r\n    class Outfit\r\n", 0),
                ("classDiagram\n    class WardrobeItem\n", 1),
                ("", 1),
            ):
                with self.subTest(model=model):
                    source.write_bytes(model.encode("utf-8"))
                    check = subprocess.run(
                        [sys.executable, str(script)], capture_output=True, text=True
                    )
                    self.assertEqual(check.returncode, expected_exit, check.stderr)
                    if expected_exit:
                        self.assertIn("Mermaid source differs from", check.stderr)


if __name__ == "__main__":
    unittest.main()
