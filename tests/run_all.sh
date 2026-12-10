#!/bin/bash
# One command for all tests. Add --shots to refresh screenshots in tests/out/.
cd "$(dirname "$0")/.." || exit 1
rc=0
node tests/test_vendor.mjs || rc=1
node tests/test_sim.mjs "$@" || rc=1
node tests/test_arms.mjs || rc=1
node tests/test_extension.mjs "$@" || rc=1
echo; [ $rc = 0 ] && echo "ALL TESTS PASSED" || echo "SOME TESTS FAILED"
exit $rc
