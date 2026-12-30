#!/usr/bin/env bash
set -euo pipefail
p=spy-party-b48ad
n=361954515401
g(){ gcloud --quiet --project="$p" "$@"; }
[[ "$(g projects describe "$p" --format='value(projectNumber)')" == "$n" ]] || { echo "Projet inattendu"; exit 1; }
d=$(mktemp -d)
cd "$d"
base=https://raw.githubusercontent.com/gkerckhofs-a11y/spyparty/7247e3ab3728daf899840f98521c128f50ba4bf4
mkdir -p public/light
curl -fsS "$base/public/light/app.js" -o public/light/app.js
curl -fsS "$base/tools/publish-light-wait.py" -o publish.py
sha256sum -c <<'HASH'
f8edc8c3319bfa9ace9491144659cd804f09adaa0abb6e46d6c61e6614a93ea8  publish.py
5022309e1a629051cfd23238b31a4ac1a9beec0ecbd173666b0b83eb22c7b4e4  public/light/app.js
HASH
check_live(){
 curl -fsS "https://$p.web.app/light/app.js" -o live.js && cmp -s live.js public/light/app.js
}
if ! check_live; then
 python3 -u publish.py
fi
for i in 1 2 3 4 5; do check_live && break; sleep 4; done
check_live || { echo 'Publication à vérifier'; exit 1; }
echo 'Nouvel An - fichier Light en ligne OK'
pool=spy-light-gh
sa=spy-light-release
email="$sa@$p.iam.gserviceaccount.com"
role=spyLightHostingRelease
g services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com firebasehosting.googleapis.com
condition="assertion.repository_id=='1403058482' && assertion.repository_owner_id=='331737602' && assertion.actor_id=='331737602' && assertion.ref=='refs/heads/feature/spy-party-light' && assertion.event_name=='push' && assertion.workflow_ref=='gkerckhofs-a11y/spyparty/.github/workflows/light-publish.yml@refs/heads/feature/spy-party-light'"
g iam workload-identity-pools create "$pool" --location=global --display-name=SpyLightGitHub
g iam workload-identity-pools providers create-oidc github --location=global --workload-identity-pool="$pool" --issuer-uri=https://token.actions.githubusercontent.com --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' --attribute-condition="$condition"
g iam service-accounts create "$sa" --display-name=SpyLightRelease
g iam roles create "$role" --title=SpyLightHostingRelease --permissions=firebasehosting.sites.get,firebasehosting.sites.update --stage=GA
retry_iam(){
 for i in 1 2 3 4; do g "$@" && return 0; sleep 10; done
 return 1
}
retry_iam iam service-accounts add-iam-policy-binding "$email" --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/$n/locations/global/workloadIdentityPools/$pool/attribute.repository_id/1403058482" --format=none
retry_iam projects add-iam-policy-binding "$p" --role="projects/$p/roles/$role" --member="serviceAccount:$email" --condition=None --format=none
echo 'Spy Party Light - IAM OK'
