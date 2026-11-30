# Question bank builder

Builds `qbank/index.json` for the past-paper generator. Runs on a computer that has the papers; the papers
themselves never go into this repo. The index only holds crop boxes, marks, sub-topic tags and search words.

1. `python3 runall.py PAPERS_ROOT WORK/out` (PAPERS_ROOT has `ol_past_papers/` and `a_level_papers/`, each with `question_papers/` and `marking_schemes/`)
2. `python3 match.py WORK/out` lists parts whose mark scheme row is missing or disagrees
3. `python3 build.py WORK review/checked.json` writes `WORK/out/index.json`; copy it to `qbank/index.json`
4. Hand review: `python3 olist.py WORK ol p1` lists parts with tags; fixes go through `mkreview.py` into `review/checked.json`
