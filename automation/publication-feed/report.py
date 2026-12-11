"""Expose successful collection separately from ranking/display coverage in Actions."""
from collections import Counter
from pathlib import Path
import json
import os


def summary(feed, review, ranking_report):
    papers = feed['publications']
    latest = max((paper['publication_date'] for paper in papers), default='')
    reasons = Counter(item['reason'] for item in review)
    blocked = [item for item in review
               if item['reason'] == 'unverified_or_ineligible_ranking'
               and item.get('publication_date') and item['publication_date'] > latest]
    unavailable = sum(source['status'] != 'verified'
                      for source in ranking_report.get('sources', []))
    lines = ['## Publication update', '',
             f"Collection date: {feed['as_of']} ({feed['mode']}).", '',
             f"Displayed: {len(papers)} journal publications. Latest publication date: {latest or 'None'}.", '',
             f'Excluded: {len(review)} records. Newer records awaiting ranking evidence: {len(blocked)}.', '',
             f'Ranking sources unavailable or unverified: {unavailable}.', '']
    lines.extend(f'- {reason}: {count}' for reason, count in sorted(reasons.items()))
    lines.extend(['', 'See widgets/publication-feed/review.json and ranking-review.json for details.'])
    return '\n'.join(lines) + '\n', len(blocked)


def main():
    root = Path(__file__).resolve().parents[2] / 'widgets/publication-feed'
    read = lambda name: json.loads((root / name).read_text(encoding='utf-8'))
    text, blocked = summary(read('publications.json'), read('review.json'), read('ranking-review.json'))
    print(text)
    if blocked:
        print(f'::warning::{blocked} newer journal records await verified ranking evidence; see run summary.')
    destination = os.environ.get('GITHUB_STEP_SUMMARY')
    if destination:
        with open(destination, 'a', encoding='utf-8') as handle:
            handle.write(text)


if __name__ == '__main__':
    main()
