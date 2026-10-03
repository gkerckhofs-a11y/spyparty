#!/usr/bin/env bash
set -euo pipefail
cd ~/SPY_PARTY/spy_party_firebase_v01
GOOGLE_CLOUD_PROJECT=spy-party-b48ad \
GCLOUD_PROJECT=spy-party-b48ad \
node tools/apply-agent-identities-firestore-v083.mjs --apply
