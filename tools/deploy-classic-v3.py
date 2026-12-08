#!/usr/bin/env python3
"""Authorized Classic-only publication. Run from the complete Git checkout in Cloud Shell.
No database writes, identity changes, function deletions or Light code changes.
Publishes tested merged rules preserving the existing Light access policy.
Requires existing Firebase CLI and gcloud authentication. Backups stay outside Hosting.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request

PROJECT = 'spy-party-b48ad'
HOST = 'https://spy-party-b48ad.web.app'
API = 'https://firebasehosting.googleapis.com/v1beta1/'
SITE = 'projects/' + PROJECT + '/sites/' + PROJECT
TESTED = '2d3bf26518cb2c86d0e0ae2339303e6d6b0f7805'

def run(*args, capture=False):
    return subprocess.check_output(args, text=True).strip() if capture else subprocess.run(args, check=True)

def get(url, authenticated=False):
    headers = {'Cache-Control': 'no-cache'}
    if authenticated:
        headers['Authorization'] = 'Bearer ' + run('gcloud', 'auth', 'print-access-token', capture=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=120) as response:
        return response.read()

def api(path):
    return json.loads(get(API + path, True))

def live_version():
    return api(SITE + '/channels/live')['release']['version']['name']

def safe_relative(path):
    p = Path(path.lstrip('/'))
    if p.is_absolute() or '..' in p.parts or not p.parts:
        raise RuntimeError('Chemin de fichier invalide.')
    return p

def hosting_configuration(original, current):
    # Only the observed two rewrites and headers are accepted; never silently drop settings.
    if set(current) - {'headers', 'rewrites'}:
        raise RuntimeError('Configuration Hosting supplémentaire : contrôle nécessaire avant publication.')
    if current.get('rewrites') != [{'glob': '/event/**', 'path': '/light/index.html'}, {'glob': '**', 'path': '/index.html'}]:
        raise RuntimeError('Redirections Hosting différentes de celles contrôlées.')
    hosting = dict(original)
    hosting['site'] = PROJECT
    hosting['rewrites'] = [{'source': r['glob'], 'destination': r['path']} for r in current['rewrites']]
    hosting['headers'] = [{'source': h['glob'], 'headers': [{'key': k, 'value': v} for k, v in h['headers'].items()]} for h in current.get('headers', [])]
    return hosting

def function_names(source):
    names = sorted(set(re.findall(r'^exports\.([A-Za-z0-9_]+)\s*=', source, re.M)))
    if len(names) != 66 or not {'classicV3Build', 'scanLocation', 'createSession'} <= set(names) or any(n.lower().startswith('light') for n in names):
        raise RuntimeError('Liste des fonctions Classic inattendue.')
    return names

def main():
    root = Path(__file__).resolve().parents[1]
    os.chdir(root)
    run('git', 'merge-base', '--is-ancestor', TESTED, 'HEAD')
    # Helper commits may follow the tested candidate; application bytes must match it.
    run('git', 'diff', '--exit-code', TESTED, '--', 'functions', 'public', 'firebase.json')
    if hashlib.sha256((root/'firestore.rules').read_bytes()).hexdigest() != 'e4167a5e0f0c774da288dcca405febb3bfd48a50f9e39df1091dc7098b0e101d':
        raise RuntimeError('Les règles locales ne correspondent pas aux règles combinées testées.')
    if not (root / 'public/assets/legacy/agency-sis-logo.png').is_file():
        raise RuntimeError('Checkout incomplet : images absentes.')
    names = function_names((root / 'functions/index.js').read_text())
    backup = Path(tempfile.mkdtemp(prefix='spy-classic-before-v3-', dir=Path.home()))
    os.chmod(backup, 0o700)
    print('Sauvegarde privée :', backup, flush=True)
    version = live_version()
    meta = api(version)
    (backup / 'hosting-version.json').write_text(json.dumps(meta, indent=2))
    (backup / 'rollback-hosting.txt').write_text('firebase hosting:clone '+PROJECT+'@'+version.rsplit('/',1)[1]+' '+PROJECT+':live --project '+PROJECT+'\n')
    config = json.loads((root / 'firebase.json').read_text())
    config['hosting'] = hosting_configuration(config['hosting'], meta.get('config', {}))

    # Do not publish a client that depends on rules different from those validated.
    rules_api = 'https://firebaserules.googleapis.com/v1/'
    release = json.loads(get(rules_api+'projects/'+PROJECT+'/releases/cloud.firestore', True))
    ruleset = json.loads(get(rules_api+release['rulesetName'], True))
    (backup / 'firestore-ruleset.json').write_text(json.dumps(ruleset, indent=2))
    deployed_rules = ruleset.get('source', {}).get('files', [])
    normalize = lambda s: s.replace('\r\n', '\n').strip()
    needs_rules_update = len(deployed_rules) != 1 or normalize(deployed_rules[0].get('content', '')) != normalize((root/'firestore.rules').read_text())
    known_ruleset = 'projects/spy-party-b48ad/rulesets/ebe7bb0d-cf23-40ba-94d8-b012b9edd84b'
    if needs_rules_update and release['rulesetName'] != known_ruleset:
        print('ARRÊT AVANT PUBLICATION : les règles Firestore publiées diffèrent des règles testées.')
        print('Copiez le contenu du fichier suivant pour vérifier les différences :', backup/'firestore-ruleset.json')
        return 2

    files = []
    page = ''
    while True:
        data = api(version+'/files?pageSize=1000'+('&pageToken='+urllib.parse.quote(page, safe='') if page else ''))
        files += data.get('files', [])
        page = data.get('nextPageToken')
        if not page:
            break
    paths = [f['path'] for f in files]
    if not {'/light/index.html', '/light/app.js', '/light/style.css'} <= set(paths):
        raise RuntimeError('Fichiers Light attendus absents : aucune publication.')
    preserved = {}
    for path in paths:
        if path.startswith(('/light/', '/assets/', '/vendor/')):
            relative = safe_relative(path)
            payload = get(HOST + urllib.parse.quote('/'+str(relative), safe='/'))
            target = backup / 'public' / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(payload)
            preserved[str(relative)] = hashlib.sha256(payload).hexdigest()
    if live_version() != version:
        raise RuntimeError('Une autre publication a eu lieu pendant la préparation. Relancez après vérification.')
    (backup/'preserved-sha256.json').write_text(json.dumps(preserved, indent=2))

    # Retain exact source archives for all existing Classic functions, once per source object.
    archives = {}
    for region in ('us-central1', 'europe-west1'):
        page = ''
        while True:
            url = 'https://cloudfunctions.googleapis.com/v2/projects/'+PROJECT+'/locations/'+region+'/functions?pageSize=1000'
            data = json.loads(get(url+('&pageToken='+urllib.parse.quote(page, safe='') if page else ''), True))
            for function in data.get('functions', []):
                name = function['name'].rsplit('/', 1)[1]
                if name not in names:
                    continue
                (backup/(name+'-'+region+'.json')).write_text(json.dumps(function, indent=2))
                source = function.get('buildConfig', {}).get('source', {}).get('storageSource')
                if not source or not source.get('bucket') or not source.get('object'):
                    raise RuntimeError('Source de retour arrière indisponible : '+name)
                key = (source['bucket'], source['object'], str(source.get('generation', '')))
                if key not in archives:
                    url = 'https://storage.googleapis.com/storage/v1/b/'+urllib.parse.quote(key[0], safe='')+'/o/'+urllib.parse.quote(key[1], safe='')+'?alt=media'
                    if key[2]:
                        url += '&generation='+urllib.parse.quote(key[2], safe='')
                    archive = 'source-'+str(len(archives)+1)+'.zip'
                    (backup/archive).write_bytes(get(url, True))
                    archives[key] = archive
            page = data.get('nextPageToken')
            if not page:
                break
    (backup/'source-archives.json').write_text(json.dumps([{'source': list(k), 'archive': v} for k,v in archives.items()], indent=2))
    if not archives:
        raise RuntimeError('Aucune source Classic sauvegardée.')
    print('Sources serveur sauvegardées ; Light et les images sont conservés.', flush=True)
    run('npm', 'ci', '--prefix', 'functions', '--ignore-scripts')
    for start in range(0, len(names), 10):
        selection = ','.join('functions:'+n for n in names[start:start+10])
        print('Publication des fonctions Classic', start+1, 'à', min(start+10,len(names)), flush=True)
        run('firebase', 'deploy', '--project', PROJECT, '--only', selection, '--non-interactive')
    if live_version() != version:
        raise RuntimeError('Hosting a changé : fonctions publiées, interface non publiée. Vérifiez la publication concurrente.')
    current_release = json.loads(get(rules_api+'projects/'+PROJECT+'/releases/cloud.firestore', True))
    if current_release['rulesetName'] != release['rulesetName']:
        raise RuntimeError('Règles modifiées par une autre publication : arrêt avant règles et Hosting.')
    if needs_rules_update:
        print('Publication des règles Classic renforcées avec accès Light conservés.', flush=True)
        run('firebase', 'deploy', '--project', PROJECT, '--only', 'firestore:rules', '--non-interactive')
        updated_release = json.loads(get(rules_api+'projects/'+PROJECT+'/releases/cloud.firestore', True))
        updated = json.loads(get(rules_api+updated_release['rulesetName'], True))
        published = updated.get('source', {}).get('files', [])
        if len(published) != 1 or normalize(published[0].get('content', '')) != normalize((root/'firestore.rules').read_text()):
            raise RuntimeError('Règles publiées non confirmées : interface non publiée.')
    for path in preserved:
        target = root/'public'/path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes((backup/'public'/path).read_bytes())
    deploy_config = root/'firebase.classic-v3.deploy.json'
    deploy_config.write_text(json.dumps({'hosting': config['hosting']}, indent=2))
    run('firebase', 'deploy', '--project', PROJECT, '--config', str(deploy_config), '--only', 'hosting', '--non-interactive')
    actual = get(HOST+'/classic-v3.js')
    if actual != (root/'public/classic-v3.js').read_bytes():
        raise RuntimeError('Déploiement signalé terminé, mais client V3 non confirmé en ligne.')
    for path, digest in preserved.items():
        if path.startswith('light/') and hashlib.sha256(get(HOST+'/'+path)).hexdigest() != digest:
            raise RuntimeError('Le contrôle des fichiers Light a échoué : '+path)
    print('CLASSIC V3 PUBLIÉ — client vérifié, fichiers Light inchangés. Sauvegarde :', backup)
    return 0

if __name__ == '__main__':
    try:
        sys.exit(main())
    except (subprocess.CalledProcessError, urllib.error.URLError, RuntimeError, KeyError) as error:
        print('ARRÊT :', str(error), file=sys.stderr)
        sys.exit(1)
