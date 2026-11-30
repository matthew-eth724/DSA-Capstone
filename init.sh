#!/bin/bash
# Startup + verification entrypoint. Fails fast: a red step means stop and fix it
# before adding scope.
set -e

echo "=== Harness Initialization ==="

# --- 1. Node version gate (brief requires >= 22.13.0) -------------------------
if ! command -v node >/dev/null 2>&1; then
  echo "FAIL: node not found. Install Node >= 22.13.0 from https://nodejs.org"
  exit 1
fi

node -e '
const [major, minor] = process.versions.node.split(".").map(Number);
const ok = major > 22 || (major === 22 && minor >= 13);
if (!ok) {
  console.error(`FAIL: Node ${process.versions.node} is too old; need >= 22.13.0`);
  process.exit(1);
}
console.log(`ok: Node ${process.versions.node}`);
'

# --- 2. Project manifest ------------------------------------------------------
if [ ! -f package.json ]; then
  echo "FAIL: no package.json in $(pwd)"
  echo "      This project should have zero dependencies, but it does need a manifest"
  echo "      with demo / benchmark / test scripts. Create it before continuing."
  exit 1
fi

echo "=== Syntax check: all project .js files ==="
# node --check is a parse-only gate; it catches the import/syntax errors that a
# stale Node or a bad merge produces, without running anything.
find src scripts test -name '*.js' -type f 2>/dev/null -print0 \
  | xargs -0 -r -n1 node --check
echo "ok: syntax"

echo "=== Tests (node:test) ==="
if node -e "process.exit(require('./package.json').scripts?.test ? 0 : 1)"; then
  npm test
else
  echo "skip: no test script yet (expected before Build 2)"
fi

echo "=== Browser checks (Build 6) ==="
if node -e "process.exit(require('./package.json').scripts?.['check:ui'] ? 0 : 1)"; then
  if command -v google-chrome >/dev/null 2>&1 || command -v chromium >/dev/null 2>&1; then
    npm run --silent check:ui
  else
    echo "skip: no Chrome or Chromium on PATH, so the UI check cannot run"
  fi
else
  echo "skip: no check:ui script yet (expected before Build 6)"
fi

echo "=== Auth browser checks (Build 7) ==="
if node -e "process.exit(require('./package.json').scripts?.['check:auth'] ? 0 : 1)"; then
  if command -v google-chrome >/dev/null 2>&1 || command -v chromium >/dev/null 2>&1; then
    npm run --silent check:auth
  else
    echo "skip: no Chrome or Chromium on PATH"
  fi
else
  echo "skip: no check:auth script yet (expected before Build 7)"
fi

echo "=== Build 8 browser checks ==="
if node -e "process.exit(require('./package.json').scripts?.['check:build8'] ? 0 : 1)"; then
  if command -v google-chrome >/dev/null 2>&1 || command -v chromium >/dev/null 2>&1; then
    npm run --silent check:build8
  else
    echo "skip: no Chrome or Chromium on PATH"
  fi
else
  echo "skip: no check:build8 script yet (expected before Build 8)"
fi

echo "=== Build 9 browser checks ==="
if node -e "process.exit(require('./package.json').scripts?.['check:build9'] ? 0 : 1)"; then
  if command -v google-chrome >/dev/null 2>&1 || command -v chromium >/dev/null 2>&1; then
    npm run --silent check:build9
  else
    echo "skip: no Chrome or Chromium on PATH"
  fi
else
  echo "skip: no check:build9 script yet (expected before Build 9)"
fi

echo "=== Domain demo ==="
if node -e "process.exit(require('./package.json').scripts?.demo ? 0 : 1)"; then
  npm run demo
else
  echo "skip: no demo script yet (expected before Build 1 is complete)"
fi

echo "=== Verification Complete ==="
echo ""
echo "Next steps:"
echo "1. Confirm you are on branch build-N: git rev-parse --abbrev-ref HEAD"
echo "2. Read feature_list.json and find the single in-progress build"
echo "3. Work only that build's done-when list in docs/milestones.md"
echo "4. Re-run ./init.sh and quote its output as evidence before claiming done"
