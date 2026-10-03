#!/usr/bin/env bash
set -euo pipefail

node --check functions/index.js
node --check public/app.js
node --check tools/upgrade-build-05.mjs
node tools/check-build.mjs
firebase deploy --only functions,hosting
