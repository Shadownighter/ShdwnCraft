import subprocess as sp, json,hashlib,io,zipfile,pathlib
root=pathlib.Path('runtime');root.mkdir(exist_ok=True)
def get(url):return sp.check_output(['curl','-fsSL','--retry','2',url])
def extract(data,sha):
 assert hashlib.sha256(data).hexdigest()==sha
 zipfile.ZipFile(io.BytesIO(data)).extractall(root)
extract(get('https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip'),'76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0')
lock=pathlib.Path('wheels.json')
if not lock.exists():
 pkgs=[]
 for name in ['minecraft-launcher-lib/8.0','requests','charset-normalizer','certifi','idna','urllib3']:
  info=json.loads(get('https://pypi.org/pypi/'+name+'/json'))
  file=next(f for f in info['urls'] if f['filename'].endswith('py3-none-any.whl'))
  pkgs.append([file['url'],file['digests']['sha256']])
 lock.write_text(json.dumps(pkgs,indent=2))
for url,sha in json.loads(lock.read_text()):extract(get(url),sha)
(root/'python313._pth').write_text('python313.zip\n.\n../core\n')
