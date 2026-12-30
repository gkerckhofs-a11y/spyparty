# One-time bootstrap for the owner of spy-party-b48ad. No private key.
$ErrorActionPreference = 'Stop'
$project = 'spy-party-b48ad'
$number = '361954515401'
$pool = 'spy-light-gh'
$service = 'spy-light-release'
$email = "$service@$project.iam.gserviceaccount.com"
$role = 'spyLightHostingRelease'
$cli = (Get-Command gcloud.cmd -ErrorAction SilentlyContinue).Source
if (!$cli) {
  $sdk = Join-Path $env:LOCALAPPDATA 'SpyPartyTools'
  $cli = Join-Path $sdk 'google-cloud-sdk\bin\gcloud.cmd'
  if (!(Test-Path $cli)) {
    New-Item -ItemType Directory -Force -Path $sdk | Out-Null
    $zip = Join-Path $sdk 'google-cloud-cli.zip'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://dl.google.com/dl/cloudsdk/channels/rapid/downloads/google-cloud-sdk-596.0.2-windows-x86_64-bundled-python.zip' -OutFile $zip
    if ((Get-FileHash -Algorithm SHA256 $zip).Hash -ne '5be7c23d6554e82eb2544e19760243b1805edfcadbbd878bda958c0a571b1e1c') { throw 'Google SDK checksum mismatch' }
    Expand-Archive -LiteralPath $zip -DestinationPath $sdk -Force
  }
}
function Invoke-SpyGoogle {
  & $cli @args "--project=$project" --quiet
  if ($LASTEXITCODE -ne 0) { throw 'Google Cloud command failed. Stop.' }
}
Invoke-SpyGoogle auth login --launch-browser
if ((Invoke-SpyGoogle projects describe $project '--format=value(projectNumber)') -ne $number) { throw 'Unexpected project' }
Invoke-SpyGoogle services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com firebasehosting.googleapis.com
$condition = "assertion.repository_id=='1403058482' && assertion.repository_owner_id=='331737602' && assertion.actor_id=='331737602' && assertion.ref=='refs/heads/feature/spy-party-light' && assertion.event_name=='push' && assertion.workflow_ref=='gkerckhofs-a11y/spyparty/.github/workflows/light-publish.yml@refs/heads/feature/spy-party-light'"
Invoke-SpyGoogle iam workload-identity-pools create $pool --location=global --display-name=SpyLightGitHub
$flags = Join-Path $env:TEMP ("spy-" + [guid]::NewGuid().ToString() + ".json")
@{'--attribute-condition'=$condition} | ConvertTo-Json | Set-Content -Encoding ASCII -Path $flags
Invoke-SpyGoogle iam workload-identity-pools providers create-oidc github --location=global "--workload-identity-pool=$pool" --issuer-uri=https://token.actions.githubusercontent.com '--attribute-mapping=google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' "--flags-file=$flags"
Remove-Item -LiteralPath $flags
Invoke-SpyGoogle iam service-accounts create $service --display-name=SpyLightRelease
Invoke-SpyGoogle iam roles create $role --title=SpyLightHostingRelease '--permissions=firebasehosting.sites.get,firebasehosting.sites.update' --stage=GA
Start-Sleep -Seconds 15
Invoke-SpyGoogle iam service-accounts add-iam-policy-binding $email --role=roles/iam.workloadIdentityUser "--member=principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/1403058482" --format=none
Invoke-SpyGoogle projects add-iam-policy-binding $project "--role=projects/$project/roles/$role" "--member=serviceAccount:$email" --condition=None --format=none
Write-Host 'Spy Party Light - IAM OK'
