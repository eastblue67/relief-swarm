"""Unit tests for input validation: pure, fast, no app needed."""

from services.validation import (
    ALLOWED_ITEMS,
    MAX_QTY,
    MAX_TOTAL,
    clean_query,
    is_item_id,
    parse_items,
)


def test_parse_merges_duplicates():
    items, errors = parse_items("water:10, water:20")
    assert errors == [] and items == {"water": 30}


def test_parse_rejects_unstocked_item():
    items, errors = parse_items("vaccines:10")
    assert items == {}
    assert any("vaccines" in e and "stocked" in e for e in errors)


def test_parse_bounds_and_total():
    _, e1 = parse_items("water:0")
    _, e2 = parse_items("water:2001")
    _, e3 = parse_items("water:1500, food:600")
    assert any("1-2000" in e for e in e1 + e2)
    assert any("Total units" in e for e in e3)


def test_parse_caps_lines_and_names():
    _, many = parse_items("water:1, food:1, fuel:1, tents:1, clothes:1, medicine:1, blankets:1")
    assert any("At most" in e for e in many)
    _, bad = parse_items("!!!:10")
    assert any("Bad item name" in e for e in bad)


def test_clean_query_truncates_and_strips():
    assert clean_query("  water  ") == "water"
    assert len(clean_query("x" * 500)) == 100
    assert clean_query(None) == ""


def test_item_id_format():
    assert is_item_id("abcdef123456")
    assert not is_item_id("xyz")
    assert not is_item_id("../../etc")
    assert not is_item_id("ABCDEF123456")
    assert not is_item_id("")


def test_allowlist_covers_seed_stock():
    assert {"water", "food", "medicine", "blankets"} <= ALLOWED_ITEMS
    assert MAX_QTY == 2000 and MAX_TOTAL == 2000
