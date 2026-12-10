#!/bin/bash
# Copy third-party files from vendor/ (the canonical copies with LICENSEs) into extension/lib/,
# because Chrome's "Load unpacked" cannot read files outside the extension folder.
# tests/run_tests.mjs checks that the copies are byte-identical.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/extension/lib"
cp "$ROOT/vendor/canvas-confetti/confetti.browser.js" "$ROOT/extension/lib/confetti.browser.js"
cp "$ROOT/vendor/canvas-confetti/LICENSE" "$ROOT/extension/lib/LICENSE.canvas-confetti"
cp "$ROOT/vendor/zzfx/zzfx-lazy.js" "$ROOT/extension/lib/zzfx-lazy.js"
cp "$ROOT/vendor/zzfx/LICENSE" "$ROOT/extension/lib/LICENSE.zzfx"
echo "synced vendor -> extension/lib"
