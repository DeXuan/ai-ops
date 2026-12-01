import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from llm import LLMError, extract_json  # noqa: E402


class ExtractJsonTest(unittest.TestCase):
    def test_trailing_comma(self):
        self.assertEqual(extract_json('{"a": 1,}'), {"a": 1})

    def test_fenced_json(self):
        self.assertEqual(extract_json('```json\n{"a": 1}\n```'), {"a": 1})

    def test_first_object_wins(self):
        self.assertEqual(extract_json('{"a": 1}{"b": 2}'), {"a": 1})

    def test_invalid(self):
        with self.assertRaises(LLMError):
            extract_json("not json")


if __name__ == "__main__":
    unittest.main()
