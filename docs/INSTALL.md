# Install in 4 steps · 四步装好

Load the tool into your own Chrome; then OpenReview hides each mark and the result until you scratch them.
把插件装进你自己的 Chrome，之后 OpenReview 上的每个分数和结果都要刮开才看到。

Why it matters: the tool is not in the Chrome Web Store, so you load it yourself. It takes about 2 minutes.
为什么重要：插件没上 Chrome 应用商店，要自己装，约 2 分钟。

0. Get this repository: press the green **Code** button on GitHub, then **Download ZIP**, and unzip it. Or use `git clone`.
   在 GitHub 上点绿色的 **Code** → **Download ZIP**，解压；或用 `git clone`。

1. Open `chrome://extensions` in Chrome. Turn on **Developer mode** (top right).
   打开 `chrome://extensions`，右上角打开「开发者模式」。
2. Press **Load unpacked** and pick the `extension` folder of this repository.
   点「加载已解压的扩展程序」，选本仓库里的 `extension` 文件夹。
   Already installed? Press the round arrow on the card of this tool instead.
   已经装过的：在这个插件的卡片上点刷新箭头。
3. Open a paper on OpenReview. The Decision and each reviewer's Rating are hidden; scratch the card at the bottom right.
   打开 OpenReview 上的一篇论文：录用结果和每位审稿人的分数被盖住，刮右下角的彩票。

## Please check these · 请点开这几页看看

| Page · 页面 | What to look for · 看什么 |
|---|---|
| [ICLR 2025 paper](https://openreview.net/forum?id=1CLzLXSFNn) | Each "Rating" line is covered; the card has one box per reviewer, then the Decision. 每个 Rating 都盖住，彩票每位审稿人一格，最后是录用结果。 |
| [ICML 2025 paper](https://openreview.net/forum?id=26JsumCG0z) | Same, for ICML's own mark field (we guessed its name "Overall Recommendation"). 同上；ICML 的分数字段名是我们猜的，要看对不对。 |
| Your Author Console · 你的作者后台 (e.g. `openreview.net/group?id=<venue>/Authors`) | One row per paper: review lines, averages, Decision column covered; press one to open that paper's card. 一行一篇：分数、平均分、结果都盖住，点一下弹出那篇的彩票。 |

The tool only reads the page. It sends nothing anywhere. 插件只读页面，不联网。
