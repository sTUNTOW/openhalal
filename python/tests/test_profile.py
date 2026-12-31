import pytest
from openhalal import check


def test_empty_profile_preserves_default_result():
    assert check("carmine").to_dict() == check("carmine", profile={}).to_dict()


def test_profile_relaxes_carmine_and_preserves_finding():
    result = check("carmine", profile={"carmine": "allowed"})
    assert result.verdict == "no_forbidden"
    assert len(result.reasons) == 1
    reason = result.reasons[0]
    assert reason.level == "allowed"
    assert reason.topic == "carmine"
    assert reason.original_level == "doubtful"
    assert reason.profile_value == "allowed"


def test_profile_cannot_relax_pork():
    profile = {
        "carmine": "allowed",
        "shellfish": "allowed",
        "rennet": "allowed",
        "alcohol_in_flavourings": "allowed",
    }
    result = check("pork", profile=profile)
    assert result.verdict == "haram"
    assert any(r.rule == "pork" and r.level == "haram" for r in result.reasons)


def test_unknown_profile_topic_is_rejected():
    with pytest.raises(ValueError):
        check("carmine", profile={"unknown": "allowed"})


def test_unknown_profile_value_is_rejected():
    with pytest.raises(ValueError):
        check("carmine", profile={"carmine": "maybe"})

def test_profile_relaxes_rennet_and_preserves_finding():
    result = check("rennet", profile={"rennet": "allowed"})
    assert result.verdict == "no_forbidden"
    reason = next(r for r in result.reasons if r.rule == "rennet")
    assert reason.level == "allowed"
    assert reason.topic == "rennet"
    assert reason.original_level == "doubtful"
    assert reason.profile_value == "allowed"


def test_profile_relaxes_alcohol_flavouring_and_preserves_finding():
    result = check(
        "arome_alcool_vanille",
        profile={"alcohol_in_flavourings": "allowed"},
    )
    assert result.verdict == "no_forbidden"
    reason = next(r for r in result.reasons if r.rule == "alcohol-flavouring")
    assert reason.level == "allowed"
    assert reason.topic == "alcohol_in_flavourings"
    assert reason.original_level == "doubtful"
    assert reason.profile_value == "allowed"
