"""Tests for the rules schema and regular-expression validation."""

from __future__ import annotations

import copy
import unittest

from scripts.validate_rules import RULES_PATH, SCHEMA_PATH, load_json, validate_document


class ValidateRulesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.rules = load_json(RULES_PATH)
        cls.schema = load_json(SCHEMA_PATH)

    def test_current_rules_are_valid(self) -> None:
        self.assertEqual(validate_document(self.rules, self.schema), [])

    def test_missing_explanation_has_a_clear_path(self) -> None:
        rules = copy.deepcopy(self.rules)
        del rules["rules"][0]["explanation"]

        errors = validate_document(rules, self.schema)

        self.assertIn(
            "$.rules[0]: 'explanation' is a required property",
            errors,
        )

    def test_invalid_regular_expression_has_a_clear_path(self) -> None:
        rules = copy.deepcopy(self.rules)
        rules["exceptions"][0]["pattern"] = "(unclosed"

        errors = validate_document(rules, self.schema)

        self.assertTrue(
            any(
                error.startswith(
                    "$.exceptions[0].pattern: invalid regular expression:"
                )
                for error in errors
            ),
            errors,
        )

    def test_invalid_rewrite_regular_expression_has_a_clear_path(self) -> None:
        rules = copy.deepcopy(self.rules)
        rules["rewrites"][0]["pattern"] = "(unclosed"

        errors = validate_document(rules, self.schema)

        self.assertTrue(
            any(
                error.startswith(
                    "$.rewrites[0].pattern: invalid regular expression:"
                )
                for error in errors
            ),
            errors,
        )


if __name__ == "__main__":
    unittest.main()
