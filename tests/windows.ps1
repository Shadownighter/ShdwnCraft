# Run only in a clean test VM, with the setup file built by this project.
param(
  [Parameter(Mandatory=$true)][string]$Setup,
  [string]$InstallDir = ""
)
$ErrorActionPreference = 'Stop'
$Setup = (Resolve-Path -LiteralPath $Setup).Path
$manifest = Get-Content -LiteralPath (Join-Path (Split-Path $Setup) 'latest.yml')
if ($manifest -notcontains ('path: ' + (Split-Path -Leaf $Setup))) {throw 'Unexpected setup name'}
$stream = [System.IO.File]::OpenRead($Setup)
try {
  $sha = [System.Security.Cryptography.SHA512]::Create()
  try { $encoded = [Convert]::ToBase64String($sha.ComputeHash($stream)) } finally { $sha.Dispose() }
} finally { $stream.Dispose() }
if ($manifest -cnotcontains ('sha512: ' + $encoded) -or $manifest -cnotcontains ('    sha512: ' + $encoded)) {throw 'Update checksum mismatch'}
$dir = if ($InstallDir) { $InstallDir } else { Join-Path $env:TEMP ('ShdwnCraft Тест ' + [guid]::NewGuid().ToString('N').Substring(0,8)) }
$install = Start-Process -FilePath $Setup -ArgumentList "/S /D=$dir" -PassThru -Wait
if ($install.ExitCode -ne 0) { throw "Installer failed: $($install.ExitCode)" }
foreach($path in @('ShdwnCraft.exe','resources\app.asar','resources\runtime\python.exe','resources\core\engine.py','resources\core\catalog.py','resources\app-update.yml')) {
  if (!(Test-Path (Join-Path $dir $path))) { throw "Missing $path" }
}
$worker = Join-Path $dir 'resources\core\engine.py'
$python = Join-Path $dir 'resources\runtime\python.exe'
$fixture = Join-Path $env:TEMP ('shd-check-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $fixture | Out-Null
try {
  $request = @{cmd='export';root=$fixture;pack=@{id='demo';mc='1.21.1';name='Демо';loader='vanilla';build=''};path=(Join-Path $fixture 'test.shdwn')}
  $response = ($request | ConvertTo-Json -Compress) | & $python -I -B $worker | ConvertFrom-Json
  if (!$response.result) {throw 'Packaged worker failed'}
  $inspectReq = @{cmd='inspectArchive';root=$fixture;path=$request.path}
  $inspected = ($inspectReq | ConvertTo-Json -Compress) | & $python -I -B $worker | ConvertFrom-Json
  if ($inspected.result.format -ne 'shdwn') {throw 'Packaged inspectArchive failed'}
  $roundTrip = @{cmd='import';root=$fixture;newId='roundtrip';path=$request.path}
  $imported = ($roundTrip | ConvertTo-Json -Compress) | & $python -I -B $worker | ConvertFrom-Json
  if ($imported.result.name -ne 'Демо') {throw 'Packaged import failed'}
  $prevNoTray = $env:SHD_TEST_NO_TRAY
  $env:SHD_TEST_NO_TRAY = '1'
  $ui = Start-Process -FilePath (Join-Path $dir 'ShdwnCraft.exe') -ArgumentList "--user-data-dir=`"$fixture`"" -PassThru
  try {
    for($i=0;$i -lt 30;$i++) { Start-Sleep 1; $ui.Refresh(); if($ui.MainWindowTitle -eq 'ShdwnCraft'){break} }
    if ($ui.MainWindowTitle -ne 'ShdwnCraft') { throw 'Main window did not open' }
  } finally {
    if(!$ui.HasExited) { [void]$ui.CloseMainWindow();[void]$ui.WaitForExit(10000) }
    if($null -eq $prevNoTray) { Remove-Item Env:SHD_TEST_NO_TRAY -ErrorAction SilentlyContinue } else { $env:SHD_TEST_NO_TRAY = $prevNoTray }
  }
} finally {
  $uninstaller=Join-Path $dir 'Uninstall ShdwnCraft.exe'
  if (Test-Path $uninstaller) { $un = Start-Process $uninstaller -ArgumentList '/S' -Wait -PassThru; if($un.ExitCode -ne 0){throw 'Uninstall failed'} }
  Remove-Item $fixture -Recurse -Force -ErrorAction SilentlyContinue
}
if (Test-Path (Join-Path $dir 'ShdwnCraft.exe')) {throw 'Uninstall incomplete'}
Write-Output "windows.ps1 PASS ($dir)"
