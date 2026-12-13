import sys,unittest,tempfile,pathlib,json
sys.path[:0]=['runtime','core']
from unittest.mock import patch,Mock
import engine,catalog
from pathlib import Path
class Integrations(unittest.TestCase):
 def test_microsoft_flow_with_fixture(self):
  # No network and no real user data. Only verify provider interfaces.
  with patch.dict(engine.os.environ,{'SHD_MSA_ID':'test-id'}),patch.object(engine.requests,'post') as refresh,patch.object(engine.msa,'authenticate_with_xbl',return_value={'Token':'fixture'}),patch.object(engine.msa,'authenticate_with_xsts',return_value={'Token':'example','DisplayClaims':{'xui':[{'uhs':'example','xid':'1'}]}}),patch.object(engine.msa,'authenticate_with_minecraft',return_value={'access_token':'example'}),patch.object(engine.msa,'get_profile',return_value={'id':'abc','name':'Tester'}):
   refresh.return_value.json.return_value={'access_token':'fixture','refresh_token':'new-fixture'}
   result=engine.oauth('Microsoft','fixture');self.assertEqual(result['name'],'Tester');self.assertEqual(result['refresh'],'new-fixture')
   self.assertEqual(refresh.call_args.args[0],'https://login.microsoftonline.com/consumers/oauth2/v2.0/token')
 def test_ely_profile_fixture(self):
  with patch.dict(engine.os.environ,{'SHD_ELY_ID':'example','SHD_ELY_SECRET':'example'}),patch.object(engine.requests,'post') as refresh,patch.object(engine.requests,'get') as who:
   refresh.return_value.json.return_value={'access_token':'fixture'};who.return_value.json.return_value={'username':'Demo','uuid':'1234-5678'}
   result=engine.oauth('Ely.by','fixture');self.assertEqual(result['id'],'12345678');self.assertEqual(result['refresh'],'fixture')
 def test_cf_file(self):
  with patch.object(catalog,'api',return_value=[{'fileName':'example.jar','releaseType':1,'downloadUrl':'https://mediafilez.forgecdn.net/example.jar','id':2,'hashes':[{'algo':1,'value':'demo'}],'dependencies':[{'relationType':3,'modId':3}]}]) as api:
   f=catalog.cf_file(123,None,'mod',{'mc':'1.21.1','loader':'fabric'});self.assertEqual(f['deps'],[{'cf':3}]);self.assertEqual(api.call_args.args[1]['modLoaderType'],4)
 def test_redirect(self):
  import hashlib
  from unittest.mock import MagicMock
  def response(status,dest=''):
   result=MagicMock();result.__enter__.return_value=result;result.status_code=status;result.headers={'Location':dest};result.iter_content.return_value=[b'abc'];return result
  with tempfile.TemporaryDirectory() as tmp:
   out=Path(tmp)/'result.jar';url='https://edge.forgecdn.net/file';hashes={'sha512':hashlib.sha512(b'abc').hexdigest()}
   with patch.object(catalog.requests,'get',side_effect=[response(302,'https://mediafilez.forgecdn.net/file'),response(200)]):
    catalog.download(url,out,hashes);self.assertEqual(out.read_bytes(),b'abc')
   with patch.object(catalog.requests,'get',return_value=response(302,'https://example.org/file')) as get:
    with self.assertRaises(engine.Problem):catalog.download(url,out,hashes)
    self.assertEqual(get.call_count,1)
   with patch.object(catalog.requests,'get',return_value=response(200)):
    with self.assertRaises(engine.Problem):catalog.download(url,out,{'sha512':'wrong'})
    self.assertEqual(out.read_bytes(),b'abc');self.assertEqual(len(list(Path(tmp).iterdir())),1)
 def test_install_transaction(self):
  file={'name':'new.jar','ref':{'mr':'test','version':'new'},'deps':[],'url':'fixture','hashes':{}}
  def staging(url,path,hashes):path.parent.mkdir(exist_ok=True);path.write_bytes(b'new')
  with tempfile.TemporaryDirectory() as tmp,patch.object(catalog,'getfile',return_value=file),patch.object(catalog,'download',side_effect=staging),patch.object(catalog,'progress'):
   folder=Path(tmp)/'pack';mods=folder/'mods';mods.mkdir(parents=True);old=mods/'old.jar.disabled';old.write_bytes(b'old');new=mods/'new.jar';refs={'mods/old.jar':{'mr':'test','version':'old'}};catalog.save(folder,refs)
   def install():catalog.install_content(folder,{'mr':'test'},'mod',{'loader':'fabric'})
   new.write_bytes(b'local')
   with self.assertRaises(engine.Problem):install()
   self.assertEqual(new.read_bytes(),b'local');new.unlink()
   with patch.object(catalog,'save',side_effect=OSError('fixture')):
    with self.assertRaises(OSError):install()
   self.assertEqual(old.read_bytes(),b'old');self.assertEqual(catalog.records(folder),refs);self.assertEqual(list(mods.iterdir()),[old])
   install();self.assertFalse(old.exists());self.assertEqual((mods/'new.jar.disabled').read_bytes(),b'new');self.assertEqual(catalog.records(folder),{'mods/new.jar':file['ref']})
if __name__=='__main__':unittest.main()
