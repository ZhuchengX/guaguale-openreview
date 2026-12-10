# For people who change the code

## How it finds each reviewer's mark

| Form | Field on the page | Checked how |
|---|---|---|
| The usual review form (ICLR and others) | Rating | OpenReview's own code and test pages |
| ACL Rolling Review | Overall Assessment | OpenReview's own code and test pages |
| TMLR | Decision Recommendation, Recommendation | OpenReview's own code and test pages |
| ICML | Overall Recommendation | One real ICML 2025 paper |
| Two-round forms | Final Rating (with Preliminary Rating) | Not checked |

On any other form it takes the first field that starts with a number.

## Practice page

`sim_page/index.html` opens in any browser with no install. It uses six made-up papers (`sim_page/data/papers.example.js`). Put a real list in `sim_page/data/papers.js` (made by `tools/build_papers.py`) to use real papers; that file is not kept in git.

Six ways to reveal, set in the address (for a study; no study is run here):

| Address | What you get |
|---|---|
| `?arm=1` | Show all at once |
| `?arm=2` | Rating cards hold no mark |
| `?arm=3` | Reveal, no sound |
| `?arm=4` | Good marks first, the bad one last, one by one |
| `?arm=5` | Reveal with sound |
| `?arm=6` | "Show me now" once a card shows one of the two lowest marks (`low=0,2` to set them) |

Records stay in the browser. The saved file has the arm, the order the cards were shown in, and when "Show me now" came up and was pressed.

## Tests

```bash
tests/run_all.sh
```

About 5 minutes, 151 checks. They load the real tool in Chrome for Testing and serve hand-made copies of OpenReview pages; they never visit the real site. They need `puppeteer-core` and Chrome for Testing: set `ORSC_PPTR_DIR` and `ORSC_CHROME`, or write them in `tests/local.paths.json` (not kept in git).

## Words

```bash
node tools/export_english.mjs --check
```

Checks every English word a person sees against a list of about 2,000 common words. Extra words and the reason for each are in `tools/english_allow.txt`. The word list itself is not in this code.

## Name

```bash
node tools/set_name.mjs "刮刮乐 · OpenReview" "Scratch card for OpenReview"
```

## Before you share changes

```bash
python3 -I tools/scan_secrets.py --require-denylist
```

Looks for keys, paths on your computer and personal names. Put your own names in `tools/scan_denylist.local.txt` (not kept in git). It must find nothing.

## Borrowed code

| From | How we use it | License |
|---|---|---|
| [canvas-confetti](https://github.com/catdad/canvas-confetti) | Copied as is | ISC |
| [ZzFX](https://github.com/KilledByAPixel/ZzFX) | Copied, two lines changed | MIT |
| [ScratchCard](https://github.com/Masth0/ScratchCard), [scratch-it](https://github.com/Porcupine021/scratch-it) | The way to scratch and count the opened area | MIT / Unlicense |
| [PeerLens](https://github.com/tangw-seu/PeerLens) | The rule for finding the Decision reply | MIT |
| [openreview-web](https://github.com/openreview/openreview-web) | Read its page structure only; no code copied | AGPL-3.0 |
| [openreview-py](https://github.com/openreview/openreview-py) | Read its review form field names | MIT |
| [Spoiler Slayer](https://github.com/brettp/spoiler-slayer) | The idea of hiding first, showing later | MIT |

Copies and their licenses are in `vendor/` and `extension/lib/`. The card looks like a common US scratch ticket; it has no lottery sign, name or mark.
