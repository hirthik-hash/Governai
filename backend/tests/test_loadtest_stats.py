# backend/tests/test_loadtest_stats.py

"""Phase 7: the load-test tool's arithmetic and parsing (the scenarios themselves need a live server)."""

import pytest

from perf.loadtest import markdown_table, parse_sizes, percentile, summarize


def test_percentile_uses_the_nearest_rank():
    values = [float(n) for n in range(1, 11)]

    assert percentile(values, 0.50) == 5.0
    assert percentile(values, 0.95) == 10.0
    assert percentile(values, 0.99) == 10.0
    assert percentile(values, 0.10) == 1.0


def test_percentile_of_nothing_is_zero():
    assert percentile([], 0.95) == 0.0


def test_percentile_of_one_value_is_that_value():
    assert percentile([7.0], 0.01) == 7.0
    assert percentile([7.0], 0.99) == 7.0


def test_summarize_reports_counts_rate_and_percentiles():
    stats = summarize([40.0, 10.0, 30.0, 20.0], errors=1, seconds=2.0)

    assert (stats.count, stats.errors) == (4, 1)
    assert stats.per_second == 2.0
    assert (stats.p50, stats.maximum) == (20.0, 40.0)


def test_summarize_with_no_successes_does_not_divide_by_zero():
    stats = summarize([], errors=3, seconds=0.0)

    assert (stats.count, stats.errors, stats.per_second, stats.p50, stats.maximum) == (0, 3, 0.0, 0.0, 0.0)


def test_markdown_table_layout():
    assert markdown_table(["a", "b"], [["1", "2"]]) == "| a | b |\n|---|---|\n| 1 | 2 |"


def test_parse_sizes_accepts_a_comma_separated_increasing_list():
    assert parse_sizes("250, 1000,2500") == [250, 1000, 2500]


@pytest.mark.parametrize("text", ["5,1", "0,5", "a,b", "5,5", ""])
def test_parse_sizes_rejects_anything_else(text):
    with pytest.raises(ValueError):
        parse_sizes(text)