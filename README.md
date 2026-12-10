# 刮刮乐 · OpenReview

*Scratch card for OpenReview. Not made by the OpenReview team. 不是 OpenReview 官方出的。*

A Chrome tool for OpenReview. It covers each reviewer's mark and the final decision, so you can scratch them off one by one, like a lottery ticket.

一个 Chrome 插件：在 OpenReview 上把每位审稿人的分数和最终结果盖住，像刮彩票一样一格一格刮开。

- It runs only on this computer and sends nothing anywhere. 只在本机运行，不联网。
- It only reads the page. It does not sign in and does not change anything on OpenReview. 只读页面，不登录，不改 OpenReview 上的任何东西。

## Install · 安装

Four steps, about 2 minutes: see [the install page](docs/INSTALL.md).

四步，约 2 分钟：见 [安装页](docs/INSTALL.md)。

## What it covers · 盖住什么

**On a paper page** (`openreview.net/forum?id=…`) · 论文页

- Each reviewer's mark, one box per reviewer. 每位审稿人的分数，一人一格。
- The Decision, the chair's review (Meta Review), the conference name with Oral / Poster, and the "Published" date. 录用结果、元评审、带 Oral / Poster 的会议名、Published 日期。
- The card at the bottom right has one box per reviewer, then the Decision box last. 右下角的彩票：每位审稿人一格，最后一格是结果。

**On your Author Console** (`openreview.net/group?id=<venue>/Authors`) · 作者后台

- One row per paper: every review line, the average, and the Decision are covered. 一行一篇：每条分数、平均分、结果那一栏都盖住。
- Press a row to open that paper's card. 点一行，弹出那篇论文的彩票。

**After you reply to reviewers** · rebuttal 之后

- With "Do not hide what you already scratched" on, the tool remembers each mark. If a mark changes later, it is covered again and shows "was 6". 打开「刮过的下次不再遮」后，插件记住每个分数；分数变了会重新盖住，并显示「上次 6」。

**Not covered** · 不盖

- The text of each review, including words like "reject" inside it. 审稿意见正文（里面的 reject 字样）照常显示。

## Which conferences · 支持哪些会议

The tool finds the mark by the field name on the page. 插件按页面上的字段名找分数。

| Conference · 会议 | Field on the page · 页面字段 | Checked how · 怎么核的 |
|---|---|---|
| The usual review form (ICLR and others) · 默认审稿表单（ICLR 等） | Rating | OpenReview's own code + test pages; ICLR 2025 papers we looked at use it · 官方代码 + 测试页；看过的 ICLR 2025 论文都是它 |
| ACL Rolling Review (ARR) | Overall Assessment | OpenReview's own code + test pages · 官方代码 + 测试页 |
| TMLR | Decision Recommendation, Recommendation | OpenReview's own code + test pages · 官方代码 + 测试页 |
| ICML | Overall Recommendation | **Guess, not checked.** 猜的，没核过 |
| Two-round forms · 两轮打分 | Final Rating (with Preliminary Rating) | **Guess, not checked.** 猜的，没核过 |

For any other form, the tool takes the first field that starts with a number. 别的表单：取第一个以数字开头的字段。

## Settings · 设置

Press the tool's icon in the Chrome bar. 点 Chrome 工具栏上的插件图标。

- Turn it on or off. 总开关。
- Hide each reviewer's mark. 遮住每位审稿人的分数。
- The result box opens for scratching after all the marks. 先刮分数，再刮结果。
- Also hide the chair's review. 也遮住元评审。
- Sound. 音效。
- Do not hide what you already scratched. 刮过的下次不再遮。
- A card to try scratching. 一张试刮的彩票。

## Practice page · 练习页

`sim_page/index.html` opens in any browser with no install. It uses six made-up papers (`sim_page/data/papers.example.js`).

`sim_page/index.html` 双击就能用，不用装插件。用的是 6 篇编出来的论文。

Six ways to reveal, set in the address (for a study; no study is run here) · 六种揭晓方式，写在网址后面：

| Address · 网址 | What you get · 效果 |
|---|---|
| `?arm=1` | Show all at once · 一次全显示 |
| `?arm=2` | Rating cards hold no mark · 分数卡刮开是空白 |
| `?arm=3` | Reveal, no sound · 刮开，没声音 |
| `?arm=4` | Good marks first, the bad one last, one by one · 好分在前、坏分最后，按顺序刮 |
| `?arm=5` | Reveal with sound · 刮开，有声音 |
| `?arm=6` | "Show me now" once a card shows one of the two lowest marks · 刮出量表最低两档的分才出「Show me now」 |

Records stay in the browser; the saved file has the arm, the order the cards were shown in, and when "Show me now" came up and was pressed. 记录存在浏览器里，导出里有臂、卡片顺序、「Show me now」第几步出现、点没点、什么时候点。

## Tests · 测试

```bash
tests/run_all.sh
```

About 5 minutes. 151 checks: 13 on borrowed files, 46 on the practice page, 23 on the six ways to reveal, 69 on the tool. The tests load the real tool in Chrome for Testing and serve hand-made copies of OpenReview pages. They never visit the real site.

约 5 分钟，共 151 项：第三方文件 13、练习页 46、六种揭晓方式 23、插件 69。测试在 Chrome for Testing 里装上真插件，用手写的 OpenReview 假页面，不访问真网站。

The tests need `puppeteer-core` and Chrome for Testing. Tell them where these are with `ORSC_PPTR_DIR` and `ORSC_CHROME`, or in `tests/local.paths.json` (not kept in git):

测试要 `puppeteer-core` 和 Chrome for Testing。用环境变量 `ORSC_PPTR_DIR`、`ORSC_CHROME` 指位置，或写进 `tests/local.paths.json`（不进 git）：

```json
{ "pptrDir": "/path/to/a/folder/package.json", "chrome": "/path/to/chrome" }
```

`pptrDir` is a `package.json` that sits next to a `node_modules` folder with `puppeteer-core` in it. `pptrDir` 指一个 `package.json`，它旁边的 `node_modules` 里装了 `puppeteer-core`。

## Change the name · 改名字

```bash
node tools/set_name.mjs "刮刮乐 · OpenReview" "Scratch card for OpenReview"
```

The first is the name, shown as is; the second is one plain English line under it. This changes the tool, the settings page and `manifest.json`. 第一个是名字（原样显示），第二个是名字下面一行英文；一条命令改掉插件、设置页和 `manifest.json`。

## Before you share this · 发出去之前

```bash
python3 -I tools/scan_secrets.py --require-denylist
```

It looks for keys, paths on this computer and personal names in every file git can see. Put your own names in `tools/scan_denylist.local.txt` (not kept in git). It must find nothing.

扫 git 能看到的每个文件，找密钥、本机路径和人名。自己的名字写进 `tools/scan_denylist.local.txt`（不进 git）。必须是 0 条。

## What we borrowed · 复用了谁

| From · 来源 | How we use it · 怎么用 | License · 许可 |
|---|---|---|
| [canvas-confetti](https://github.com/catdad/canvas-confetti) | Copied as is · 原样拷来 | ISC |
| [ZzFX](https://github.com/KilledByAPixel/ZzFX) | Copied, two lines changed · 拷来改两行 | MIT |
| [ScratchCard](https://github.com/Masth0/ScratchCard), [scratch-it](https://github.com/Porcupine021/scratch-it) | The way to scratch and count opened area · 刮开写法、算刮开比例 | MIT / Unlicense |
| [PeerLens](https://github.com/tangw-seu/PeerLens) | The rule for finding the Decision reply · 认「Decision」回复的规则 | MIT |
| [openreview-web](https://github.com/openreview/openreview-web) | Read its page structure only; no code copied · 只读页面结构，没拷代码 | AGPL-3.0 |
| [openreview-py](https://github.com/openreview/openreview-py) | Read its review form field names · 读审稿表单字段名 | MIT |
| [Spoiler Slayer](https://github.com/brettp/spoiler-slayer) | The idea of hiding first, showing later · 先遮后放的做法 | MIT |

Copies and their licenses are in `vendor/`. 原件和许可在 `vendor/`。

The card looks like a common US scratch ticket. It has no lottery sign, name or mark. 票面照美国常见刮刮卡的版式，不放任何彩票标志、名称或商标。

## Not done yet · 还没做

- Not yet tried on the real OpenReview site (it blocks test browsers). 还没在真 OpenReview 上试过（它拦测试浏览器）。
- The ICML and two-round field names are guesses. ICML 和两轮打分的字段名是猜的。
- A mark that changed before you first installed the tool is not shown as changed. 装插件之前就变过的分数，看不出变过。

## License · 许可

Our own code: MIT (see `LICENSE`). Files in `vendor/` and `extension/lib/` keep their own licenses.

我们自己写的代码用 MIT（见 `LICENSE`）；`vendor/` 和 `extension/lib/` 里的第三方文件照它们自己的许可。
