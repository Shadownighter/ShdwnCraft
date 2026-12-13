from pathlib import Path,PurePosixPath
import re,os,hashlib,json,zipfile,shutil,tempfile,uuid
from urllib.parse import urlsplit,urljoin
import requests
from engine import need,progress,Problem

MR='https://api.modrinth.com/v2/'; CF='https://api.curseforge.com/v1/'; UA='Shadownighter/ShdwnCraft/0.2.0 (personal desktop launcher)'
FOLDERS={'mod':'mods','resourcepack':'resourcepacks','shader':'shaderpacks'}
CLASSES={'mod':6,'modpack':4471,'resourcepack':12,'shader':6552}
LOADERS={'vanilla':0,'forge':1,'fabric':4,'quilt':5,'neoforge':6}
LIMIT=768*1024**2

def api(path,params=None,cf=False):
    headers={'User-Agent':UA}
    if cf:
        key=os.getenv('SHD_CF_KEY');need(key,'Для CurseForge не настроен личный ключ API. Доступен Modrinth. См. Настройки → Подключения.');headers['x-api-key']=key
    r=requests.get((CF if cf else MR)+path,params=params,timeout=30,headers=headers,allow_redirects=False)
    need(r.status_code==200,'Каталог вернул HTTP '+str(r.status_code)+'. Попробуйте позже.')
    return r.json()['data'] if cf else r.json()

def slug(x):
    need(re.fullmatch('[a-zA-Z0-9_-]{1,100}',str(x)),'Неверный идентификатор');return str(x)
def safe(path):
    need(isinstance(path,str) and len(path)<240,'Слишком длинный путь')
    for s in path.split('/'):
        need(s and not re.search(r'[\\:*?"<>|\x00-\x1f]',s) and s[-1] not in ' .' and not re.match(r'^(con|prn|aux|nul|com\d|lpt\d)(\.|$)',s,re.I),'Небезопасный путь в сборке')
    return path

def content_path(path):
    parts=safe(path).split('/');need(len(parts)>=2 and parts[0] in [*FOLDERS.values(),'config','defaultconfigs'],'Недопустимая папка сборки')
    ext=Path(path).suffix.lower();need(ext in (['.jar'] if parts[0]=='mods' else ['.zip'] if parts[0] in ['resourcepacks','shaderpacks'] else ['.json','.json5','.toml','.cfg','.properties','.txt','.yml','.yaml','.conf','.ini','.xml','.snbt']), 'Неподдерживаемый тип файла сборки')
    return path

def download(url,path,hashes):
    alg=next((a for a in ['sha512','sha256','sha1'] if hashes.get(a)),None);need(alg,'Нет контрольной суммы файла');h=hashlib.new(alg)
    path.parent.mkdir(parents=True,exist_ok=True);temp=path.with_name('.'+uuid.uuid4().hex+'.part')
    try:
        for hop in range(4):
            u=urlsplit(url)
            allowed={'cdn.modrinth.com','mediafilez.forgecdn.net','edge.forgecdn.net','media.forgecdn.net','mediafiles.forgecdn.net'}
            need(u.scheme=='https' and u.netloc.lower() in allowed,'Недоступный источник файла. Установите вручную из официального каталога.')
            with requests.get(url,headers={'User-Agent':UA},stream=True,timeout=45,allow_redirects=False) as r:
                if r.status_code in (301,302,303,307,308):
                    need(hop<3 and r.headers.get('Location'),'Слишком много перенаправлений или неверный адрес файла')
                    url=urljoin(url,r.headers['Location']);continue
                need(r.status_code==200,'Скачивание ограничено площадкой или автором. Файл не установлен.')
                with temp.open('xb') as out:
                    for chunk in r.iter_content(131072):
                        need(out.tell()+len(chunk)<=LIMIT,'Слишком большой файл');out.write(chunk);h.update(chunk)
                break
        need(h.hexdigest()==hashes[alg].lower(),'Контрольная сумма не совпала. Файл отклонён.');temp.replace(path)
    finally:temp.unlink(missing_ok=True)

def search(d):
    p=d.get('pack');kind=d['type'];q=d['query'][:100];cat=d.get('category','');page=max(0,min(100,int(d.get('page',0))))
    if d['source']=='cf':
        params=dict(gameId=432,classId=CLASSES[kind],searchFilter=q,pageSize=18,index=18*page,sortField=6,sortOrder='desc')
        if p and kind!='modpack':params['gameVersion']=p['mc']
        if p and kind=='mod':params['modLoaderType']=LOADERS[p['loader']]
        rows=api('mods/search',params,True)
        return [dict(key=str(x['id']),name=x['name'],desc=x['summary'],image=(x.get('logo') or {}).get('thumbnailUrl',''),count=x['downloadCount']) for x in rows]
    facets=[['project_type:'+kind]]
    if cat:facets.append(['categories:'+slug(cat)])
    if p and kind!='modpack':facets.append(['versions:'+p['mc']])
    if p and kind=='mod' and p['loader']!='vanilla':facets.append(['categories:'+p['loader']])
    rows=api('search',dict(query=q,facets=json.dumps(facets),limit=18,offset=18*page))['hits']
    return [dict(key=x['project_id'],name=x['title'],desc=x['description'],image=x.get('icon_url') or '',count=x['downloads']) for x in rows]

def cf_file(project,fileid=None,kind=None,p=None):
    project=int(project)
    if fileid:f=api(f'mods/{project}/files/{int(fileid)}',cf=True)
    else:
        params={'pageSize':25}
        if kind!='modpack':params['gameVersion']=p['mc']
        if kind=='mod':params['modLoaderType']=LOADERS[p['loader']]
        rows=api(f'mods/{project}/files',params,True);need(rows,'Нет совместимых файлов');f=next((i for i in rows if i['releaseType']==1),rows[0])
    need(f.get('downloadUrl'),'Автор запретил загрузку через сторонние лаунчеры.')
    return dict(name=f['fileName'],url=f['downloadUrl'],hashes={'sha1':next((i['value'] for i in f['hashes'] if i['algo']==1),None)},ref={'cf':project,'file':f['id']},deps=[dict(cf=x['modId']) for x in f.get('dependencies',[]) if x['relationType']==3])

def mr_file(project,version=None,kind=None,p=None):
    if version:v=api('version/'+slug(version))
    else:
        params={}
        if kind!='modpack':params['game_versions']=json.dumps([p['mc']])
        if kind=='mod':params['loaders']=json.dumps([p['loader']])
        rows=api('project/'+slug(project)+'/version',params);need(rows,'Нет совместимых файлов');v=next((i for i in rows if i['version_type']=='release'),rows[0])
    if kind=='mod':need(p['loader'] in v['loaders'] and p['mc'] in v['game_versions'],'Несовместимая зависимость')
    files=v['files'];f=next((i for i in files if i['primary']),files[0]);return dict(name=f['filename'],url=f['url'],hashes=f['hashes'],ref={'mr':v['project_id'],'version':v['id']},deps=[dict(mr=x['project_id'],version=x['version_id']) for x in v['dependencies'] if x['dependency_type']=='required' and (x.get('project_id') or x.get('version_id'))])

def getfile(ref,kind,p):
    if 'cf' in ref:return cf_file(ref['cf'],ref.get('file'),kind,p)
    return mr_file(ref['mr'],ref.get('version'),kind,p)

def records(folder):
    f=folder/'.shdwn.json';return json.loads(f.read_text(encoding='utf8')) if f.exists() else {}
def save(folder,refs):
    tmp=folder/'.shdwn.tmp';tmp.write_text(json.dumps(refs,ensure_ascii=False),encoding='utf8');tmp.replace(folder/'.shdwn.json')

def install_content(folder,ref,kind,p):
    need(kind!='mod' or p['loader']!='vanilla','Выберите сборку с загрузчиком модов.')
    refs=records(folder);queue=[ref];seen=set();todo={};old=[];sub=folder/FOLDERS[kind]
    def regular(path):
        need(not path.is_symlink() and not getattr(path,'is_junction',lambda:False)(),'Ссылки в папке сборки не поддерживаются')
        return path
    regular(folder);regular(sub);sub.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder.parent) as work:
        while queue:
            f=getfile(queue.pop(0),kind,p);r=f['ref'];provider='cf' if 'cf' in r else 'mr';key=(provider,r[provider])
            if key in seen:continue
            seen.add(key);need(len(seen)<=100,'Слишком много зависимостей')
            need('/' not in f['name'],'Неожиданное имя');path=content_path(FOLDERS[kind]+'/'+f['name'])
            need(path.casefold() not in todo,'Два проекта используют одно имя файла')
            disabled=False;owned=set()
            for rel,known in list(refs.items()):
                if known.get(provider)!=key[1]:continue
                need(Path(content_path(rel)).parent.as_posix()==FOLDERS[kind],'Проверьте тип обновляемого файла')
                refs.pop(rel)
                for suffix in ('','.disabled'):
                    src=regular(folder/(rel+suffix))
                    if src.exists():
                        need(src.is_file() and not owned,'Найдено несколько копий. Проверьте файлы сборки.')
                        old.append(src);owned.add(src);disabled=bool(suffix)
            for suffix in ('','.disabled'):
                dest=regular(folder/(path+suffix))
                need(not dest.exists() or dest in owned,'Файл уже добавлен из другого источника: '+f['name'])
            progress('Загрузка · '+f['name']);temp=Path(work)/path
            download(f['url'],temp,f['hashes']);todo[path.casefold()]=(temp,folder/(path+('.disabled' if disabled else '')))
            refs[path]=r
            if kind=='mod':queue.extend(f['deps'])
        recovery=Path(tempfile.mkdtemp(prefix='.rollback-',dir=folder.parent));moved=[];written=[]
        try:
            for n,src in enumerate(old):
                backup=recovery/str(n);src.replace(backup);moved.append((src,backup))
            for temp,target in todo.values():
                need(not target.exists(),'Файл уже существует');temp.rename(target);written.append(target)
            save(folder,refs)
        except Exception:
            for target in reversed(written):target.unlink(missing_ok=True)
            for src,backup in reversed(moved):backup.replace(src)
            recovery.rmdir();raise
        shutil.rmtree(recovery,ignore_errors=True)
    return 'Установлено файлов: '+str(len(todo))

def unpack(archive,folder):
    refs={};skipped=0
    with zipfile.ZipFile(archive) as z:
        names=z.namelist();need(len(names)<20000 and sum(i.file_size for i in z.infolist())<=2*1024**3,'Архив превышает лимит')
        def manifest(n):
            need(n in names and z.getinfo(n).file_size<8*1024**2,'Неизвестный формат сборки');return json.loads(z.read(n))
        if 'modrinth.index.json' in names:
            data=manifest('modrinth.index.json');deps=data['dependencies'];game=deps['minecraft'];loader='vanilla';build=''
            for l in LOADERS:
                k=l+'-loader' if l in ['fabric','quilt'] else l
                if k in deps:loader=l;build=deps[k]
            files=[x for x in data['files'] if x.get('env',{}).get('client','required')=='required'];prefixes=['overrides/','client-overrides/'];fmt='mr'
        elif 'manifest.json' in names:
            data=manifest('manifest.json');m=data['minecraft'];game=m['version'];entry=next((x['id'] for x in m['modLoaders'] if x.get('primary')),'vanilla');loader,_,build=entry.partition('-');files=[x for x in data['files'] if x.get('required',True)];prefixes=[safe(data.get('overrides','overrides'))+'/'];fmt='cf'
        else:
            data=manifest('shdwn.json');game=data['mc'];loader=data['loader'];build=data['build'];files=data['files'];prefixes=[];fmt='own'
        need(loader in LOADERS and all(isinstance(i,str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9+_.-]{0,90}',i) and '..' not in i for i in [game,build or 'auto']),'Проверьте версию и загрузчик сборки')
        need(len(files)<=1500,'Слишком много файлов')
        for i,x in enumerate(files):
            progress(f'Сборка · {i+1} / {len(files)}')
            if fmt=='mr' or fmt=='own' and 'path' in x and 'downloads' in x:
                path=content_path(x['path']);download(x['downloads'][0],folder/path,x['hashes']);refs[path]={k:x[k] for k in ['path','downloads','hashes']}
            else:
                if fmt=='cf':
                    f=cf_file(x['projectID'],x['fileID']);kind={'.jar':'mod','.zip':'resourcepack'}.get(Path(f['name']).suffix);need(kind,'Неподдерживаемый файл CurseForge')
                else:
                    kind=x['type'];ref=x['ref'];need(('mr' in ref and 'version' in ref) or ('cf' in ref and 'file' in ref),'Не задана версия');f=getfile(ref,kind,{'mc':game,'loader':loader})
                need('/' not in f['name'],'Некорректное имя файла');path=content_path(FOLDERS[kind]+'/'+f['name']);download(f['url'],folder/path,f['hashes']);refs[path]=f['ref']
            if fmt=='own' and x.get('disabled'):(folder/path).rename(folder/(path+'.disabled'))
        for prefix in prefixes:
            for n in names:
                if not n.startswith(prefix) or n.endswith('/'):continue
                rel=safe(n[len(prefix):]);target=folder/rel
                if rel!='options.txt':
                    try:content_path(rel)
                    except Problem:skipped+=1;continue
                target.parent.mkdir(exist_ok=True,parents=True)
                with z.open(n) as src,target.open('wb') as out:shutil.copyfileobj(src,out)
    save(folder,refs);return dict(name=str(data['name'])[:60] or game,mc=game,loader=loader,build=build,skipped=skipped)

def export_pack(folder,out,p):
    refs=records(folder);files=[];skip=0
    for kind,sub in FOLDERS.items():
        for file in (folder/sub).glob('*'):
            if not file.is_file():continue
            rel=file.relative_to(folder).as_posix().removesuffix('.disabled');r=refs.get(rel)
            if not r:skip+=1;continue
            files.append(dict(**(r if 'downloads' in r else {'ref':r,'type':kind}),disabled=file.suffix=='.disabled'))
    data={k:p[k] for k in ['name','mc','loader','build']};data['files']=files
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:z.writestr('shdwn.json',json.dumps(data))
    return f'Экспортировано ссылок: {len(files)} · Без источника: {skip}. Личные настройки и миры не включены.'

def process(d):
    cmd=d['cmd'];p=d.get('pack');root=Path(d['root']);base=root/'instances';base.mkdir(exist_ok=True,parents=True)
    if cmd=='search':return search(d)
    if cmd=='export':return export_pack(base/p['id'],d['path'],p)
    with tempfile.TemporaryDirectory(dir=base) as work:
        if cmd=='install':
            ref={d['source']:slug(d['key'])};kind=d['type']
            if kind!='modpack':return install_content(base/p['id'],ref,kind,p)
            f=getfile(ref,kind,p);archive=Path(work)/'bundle.zip';download(f['url'],archive,f['hashes'])
        else:archive=d['path']
        folder=Path(work)/'new';folder.mkdir();result=unpack(archive,folder);folder.rename(base/d['newId']);return result
