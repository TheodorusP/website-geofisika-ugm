"""Regression checks for missing newer papers in a successful scheduled run."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    'publication_automation_report',
    Path(__file__).resolve().parents[1] / 'automation/publication-feed/report.py')
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)


class PublicationAutomationTests(unittest.TestCase):
    def test_only_newer_ranking_exclusions_are_flagged(self):
        feed = {'as_of': '2026-12-11', 'mode': 'live_fetch',
                'publications': [{'publication_date': '2026-09-17'}]}
        review = [
            {'reason': 'unverified_or_ineligible_ranking', 'publication_date': '2026-11-19'},
            {'reason': 'unverified_or_ineligible_ranking', 'publication_date': '2026-08-01'},
            {'reason': 'unverified_author', 'publication_date': '2026-12-01'},
        ]
        text, blocked = report.summary(feed, review, {'sources': [{'status': 'unavailable_or_unverified'}]})
        self.assertEqual(blocked, 1)
        self.assertIn('Latest publication date: 2026-09-17', text)
        self.assertIn('Ranking sources unavailable or unverified: 1', text)

    def test_empty_display_still_flags_ranking_exclusions(self):
        feed = {'as_of': '2026-12-11', 'mode': 'live_fetch', 'publications': []}
        text, blocked = report.summary(feed, [
            {'reason': 'unverified_or_ineligible_ranking', 'publication_date': '2026-11-19'}], {})
        self.assertEqual(blocked, 1)
        self.assertIn('Latest publication date: None', text)


if __name__ == '__main__':
    unittest.main()
