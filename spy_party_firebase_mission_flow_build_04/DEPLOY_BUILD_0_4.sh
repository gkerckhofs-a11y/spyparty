#!/usr/bin/env bash
set -euo pipefail

node --check functions/index.js
node --check public/app.js
node tools/check-build.mjs
firebase deploy --only functions,hosting
