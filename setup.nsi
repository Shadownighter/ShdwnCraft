Unicode true
!include MUI2.nsh
!include x64.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!ifndef Source
!define Source "release\win-unpacked"
!endif
!ifndef Version
!define Version "1.3.0"
!endif
VIProductVersion "${Version}.0"
VIAddVersionKey "ProductName" "ShdwnCraft"
VIAddVersionKey "FileDescription" "ShdwnCraft Setup"
VIAddVersionKey "ProductVersion" "${Version}"
VIAddVersionKey "FileVersion" "${Version}"
VIAddVersionKey "LegalCopyright" "Shadownighter"
!define AppKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\ShdwnCraftPersonal"
Name "ShdwnCraft ${Version}"
OutFile "ShdwnCraft-Setup-${Version}.exe"
InstallDir "$LOCALAPPDATA\Programs\ShdwnCraft"
InstallDirRegKey HKCU "${AppKey}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
SetCompress auto
!define MUI_ICON "assets\mark.ico"
!define MUI_UNICON "assets\mark.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "English"
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "ShdwnCraft requires Windows x64."
    Abort
  ${EndIf}
FunctionEnd
Section "ShdwnCraft"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "${Source}\*"
  WriteUninstaller "$INSTDIR\Uninstall ShdwnCraft.exe"
  CreateShortcut "$SMPROGRAMS\ShdwnCraft.lnk" "$INSTDIR\ShdwnCraft.exe"
  CreateShortcut "$DESKTOP\ShdwnCraft.lnk" "$INSTDIR\ShdwnCraft.exe"
  WriteRegStr HKCU "${AppKey}" "DisplayName" "ShdwnCraft"
  WriteRegStr HKCU "${AppKey}" "DisplayIcon" "$INSTDIR\ShdwnCraft.exe"
  WriteRegStr HKCU "${AppKey}" "DisplayVersion" "${Version}"
  WriteRegStr HKCU "${AppKey}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${AppKey}" "Publisher" "Shadownighter"
  WriteRegStr HKCU "${AppKey}" "UninstallString" '"$INSTDIR\Uninstall ShdwnCraft.exe"'
  WriteRegDWORD HKCU "${AppKey}" "NoModify" 1
  WriteRegDWORD HKCU "${AppKey}" "NoRepair" 1
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "--force-run" $1
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\ShdwnCraft.exe"'
  ${EndIf}
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\ShdwnCraft.lnk"
  Delete "$DESKTOP\ShdwnCraft.lnk"
  DeleteRegKey HKCU "${AppKey}"
  !include "uninstall-files.nsh"
  RMDir "$INSTDIR"
SectionEnd
