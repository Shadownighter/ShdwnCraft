"""ShdwnCraft game worker. One request per process; progress via JSON lines."""
import json, sys, os, re, subprocess, time, uuid, hashlib, secrets, contextlib
from pathlib import Path
from urllib.parse import urlencode, urlparse, parse_qs
import minecraft_launcher_lib as mc
import requests
# Bound all provider requests, including calls from the launcher library.
class TimedSession(requests.Session):
    def request(self,*args,**kwargs):
        if kwargs.get('timeout') is None:kwargs['timeout']=(12,60)
        return super().request(*args,**kwargs)
requests.sessions.Session=TimedSession
requests.Session=TimedSession
from minecraft_launcher_lib import microsoft_account as msa
from http.server import HTTPServer,BaseHTTPRequestHandler

if __name__=='__main__':sys.modules['engine']=sys.modules[__name__]
class Problem(Exception): pass

@contextlib.contextmanager
def installer_output():
    # Java installers and loader libraries may write unstructured logs to stdout.
    # Never mix them into the JSON channel used by the Electron parent.
    global protocol
    with os.fdopen(os.dup(sys.stdout.fileno()),'w',encoding='utf8') as saved:
        protocol=saved
        try:
            os.dup2(sys.stderr.fileno(),sys.stdout.fileno())
            with contextlib.redirect_stdout(sys.stderr):yield
        finally:
            os.dup2(saved.fileno(),sys.stdout.fileno());protocol=sys.stdout
protocol=sys.stdout
def event(**payload): print(json.dumps(payload, ensure_ascii=True),flush=True,file=protocol)
def progress(msg): event(progress=msg)
def need(ok,msg):
    if not ok: raise Problem(msg)

def oauth(kind,refresh=''):
    ms=kind=='Microsoft'
    client=os.getenv('SHD_MSA_ID' if ms else 'SHD_ELY_ID')
    secret=os.getenv('SHD_ELY_SECRET')
    need(client and (ms or secret),'Для входа через '+kind+' нужна регистрация приложения. См. Настройки → Подключения.')
    redirect='http://localhost:38643/'
    if not refresh:
        state=secrets.token_urlsafe(32); code=[]
        class Callback(BaseHTTPRequestHandler):
            def log_message(self,*args): pass
            def do_GET(self):
                u=urlparse(self.path);q=parse_qs(u.query)
                if u.path!='/' or self.headers.get('Host')!='localhost:38643' or q.get('state')!=[state]:
                    self.send_error(400);return
                code.append(q.get('code',[''])[0]);self.send_response(200)
                self.send_header('Content-Type','text/plain; charset=utf-8');self.send_header('Cache-Control','no-store');self.end_headers()
                self.wfile.write('Вернитесь в ShdwnCraft. Эту вкладку можно закрыть.'.encode())
        if ms: url,_,verifier=msa.get_secure_login_data(client,redirect,state)
        else: url='https://account.ely.by/oauth2/v1?'+urlencode(dict(client_id=client,redirect_uri=redirect,scope='account_info offline_access',response_type='code',state=state))
        with HTTPServer(('127.0.0.1',38643),Callback) as server:
            server.timeout=1; end=time.monotonic()+180
            progress('Завершите вход в браузере…');event(browser=url)
            while not code and time.monotonic()<end:server.handle_request()
        need(code and code[0],'Вход отменён или истекло время ожидания.')
    if ms:
        if refresh:
            r=requests.post('https://login.microsoftonline.com/consumers/oauth2/v2.0/token',data=dict(client_id=client,grant_type='refresh_token',scope='XboxLive.signin offline_access',refresh_token=refresh),timeout=25)
            need(r.ok,'Повтори вход через Microsoft в разделе «Аккаунты».')
            token=r.json()
        else:
            token=msa.get_authorization_token(client,None,redirect,code[0],verifier)
        need(token.get('access_token'),'Не удалось завершить вход Microsoft.')
        xbox=msa.authenticate_with_xbl(token['access_token'])
        need(xbox.get('Token'),'Проверьте настройку профиля Xbox.')
        xsts=msa.authenticate_with_xsts(xbox['Token'])
        need(xsts.get('Token'),'Xbox не разрешил вход. Проверьте настройки аккаунта.')
        identity=xsts['DisplayClaims']['xui'][0]
        session=msa.authenticate_with_minecraft(identity['uhs'],xsts['Token'])
        need(session.get('access_token'),'Minecraft Services не подтвердил доступ приложения.')
        profile=msa.get_profile(session['access_token'])
        need(profile.get('id') and profile.get('name'),'Нужен игровой профиль Minecraft Java Edition.')
        profile.update(access_token=session['access_token'],refresh_token=token.get('refresh_token',refresh))
        return dict(id=profile['id'],name=profile['name'],refresh=profile['refresh_token'],token=profile['access_token'],xuid=identity.get('xid',''))
    args=dict(client_id=client,client_secret=secret)
    if refresh:args.update(grant_type='refresh_token',refresh_token=refresh,scope='account_info offline_access')
    else:args.update(grant_type='authorization_code',code=code[0],redirect_uri=redirect)
    r=requests.post('https://account.ely.by/api/oauth2/v1/token',data=args,timeout=25);r.raise_for_status();t=r.json()
    r=requests.get('https://account.ely.by/api/account/v1/info',headers={'Authorization':'Bearer '+t['access_token']},timeout=25);r.raise_for_status();a=r.json()
    return dict(id=a['uuid'].replace('-',''),name=a['username'],refresh=t.get('refresh_token',refresh),token=t['access_token'])

def offline(name):
    need(re.fullmatch('[a-zA-Z0-9_]{3,16}',name),'Недопустимый ник')
    digest=hashlib.md5(('OfflinePlayer:'+name).encode()).digest()
    return dict(id=uuid.UUID(bytes=digest,version=3).hex,name=name,token='0')

def game(d):
    p=d['pack'];root=Path(d['root']);base=root/'game';folder=root/'instances'/p['id'];folder.mkdir(exist_ok=True,parents=True)
    v=p['mc'];loader=p['loader'];marker=root/'installs'/(p['id']+'.json');spec=[v,loader,p['build']]
    info=json.loads(marker.read_text()) if marker.exists() else {}
    ready=info.get('spec')==spec and (base/'versions'/v/(v+'.jar')).is_file() and (base/'versions'/info['version']/(info['version']+'.json')).is_file()
    last=[0];mx=[0]
    def report(i):
        if time.monotonic()-last[0]>.5:
            progress('Подготовка файлов · '+str(i)+' / '+str(mx[0]));last[0]=time.monotonic()
    cb={'setMax':lambda x:mx.__setitem__(0,x),'setProgress':report}
    install=not ready or d['cmd']=='repair'
    if install:
        progress('Проверка Minecraft '+v+' и Java…')
        if not (base/'versions'/v/(v+'.json')).exists():
            r=requests.get('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',timeout=30);r.raise_for_status()
            row=next((x for x in r.json()['versions'] if x['id']==v and x['type'] in ['release','snapshot']),None)
            need(row,'Версия не найдена у Mojang')
            mc.install.do_version_install(v,str(base),cb,url=row['url'],sha1=row['sha1'])
        else:mc.install.install_minecraft_version(v,str(base),callback=cb)
        need((base/'versions'/v/(v+'.jar')).is_file(),'Загрузка клиента не завершена. Повторите проверку.')
    runtime=mc.runtime.get_version_runtime_information(v,str(base)) or {'name':'jre-legacy','javaMajorVersion':8}
    java=p['java'] or mc.runtime.get_executable_path(runtime['name'],str(base))
    if not java:
        mc.runtime.install_jvm_runtime(runtime['name'],str(base),callback=cb);java=mc.runtime.get_executable_path(runtime['name'],str(base))
    need(java and Path(java).is_file(),'Java не найдена. Укажите java.exe в настройках сборки.')
    if p['java']:
        s=subprocess.run([java,'-version'],capture_output=True,timeout=15).stderr.decode(errors='ignore')
        major=re.search(r'version "(?:1\.)?(\d+)',s)
        need(major and int(major[1])>=runtime['javaMajorVersion'],'Нужна Java '+str(runtime['javaMajorVersion'])+' или новее.')
    if install:
        version=v
        if loader!='vanilla':
            progress('Установка '+loader+'…');mod=mc.mod_loader.get_mod_loader(loader)
            build=p['build'] or (info.get('build') if ready else None) or mod.get_latest_loader_version(v)
            need(build in mod.get_loader_versions(v,False),'Нет совместимой версии '+loader+' для '+v)
            with installer_output():
                version=mod.install(v,str(base),loader_version=build,callback=cb,java=str(java))
        marker.parent.mkdir(exist_ok=True);temp=marker.with_suffix('.tmp');temp.write_text(json.dumps(dict(spec=spec,version=version,build=build if loader!='vanilla' else '')));temp.replace(marker)
    else:version=info['version']
    if d['cmd']=='repair':return 'Проверка файлов завершена'
    user=d['user'];kind=user['kind']
    if kind=='Локальный':ident=offline(user['name'])
    else:
        progress('Проверка профиля…');ident=oauth(kind,d['refresh']);need(ident['id']==user['id'].split(':')[-1],'Профиль изменился. Войдите снова.')
        event(rotate=ident['refresh'])
    options={'username':ident['name'],'uuid':ident['id'],'token':ident['token'],'gameDirectory':str(folder),'executablePath':str(java),'jvmArguments':['-Xmx'+str(d['ram'])+'M'],'launcherName':'ShdwnCraft','launcherVersion':'0.2.0','enableLoggingConfig':True}
    # Third-party identity is for local play only until provider-specific game support is enabled.
    if kind=='Ely.by':options['token']='0'
    cmd=mc.command.get_minecraft_command(version,str(base),options)
    client=os.getenv('SHD_MSA_ID','') if kind=='Microsoft' else ''
    cmd=[{'${clientid}':client,'${auth_xuid}':str(ident.get('xuid',''))}.get(x,x) for x in cmd]
    progress('Запуск · '+p['name'])
    clean={k:v for k,v in os.environ.items() if not k.upper().startswith('SHD_')}
    with subprocess.Popen(cmd,cwd=folder,env=clean,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) as proc:
        event(playing=True);rc=proc.wait()
    need(rc==0,'Minecraft завершился с кодом '+str(rc)+'. Откройте папку сборки → logs/latest.log.')
    return 'Игра закрыта'

def main(d):
    if d['cmd']=='auth':
        a=oauth(d['kind']);a.pop('token');return a
    if d['cmd'] in ['play','repair']:return game(d)
    from catalog import process
    return process(d)
if __name__=='__main__':
    try:event(result=main(json.loads(sys.stdin.buffer.readline())))
    except Problem as e:event(error=str(e))
    except requests.Timeout:event(error='Сервер не ответил вовремя. Повторите операцию.')
    except requests.RequestException:event(error='Сбой соединения с сервисом. Проверьте сеть и повторите операцию.')
    except subprocess.CalledProcessError as e:event(error='Установщик загрузчика вернул код '+str(e.returncode)+'. Проверьте выбранную Java и версию загрузчика.')
    except Exception as e:event(error='Не удалось завершить операцию ('+type(e).__name__+'). Проверьте сеть, совместимость, права доступа и настройки профиля.')
