import json
from pathlib import Path

import pytest

from openhalal import check

CASES = json.loads((Path(__file__).resolve().parents[2] / "tests" / "cases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_case(case):
    r = check(case.get("ingredients", ""), case.get("labels", []), case.get("additives", []), case.get("tags", []))
    assert r.verdict == case["expect"], r.to_dict()
    if "reasons" in case:
        assert len(r.reasons) == case["reasons"], r.to_dict()
