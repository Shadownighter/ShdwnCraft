const rendererCommands = new Set([
  "account", "auth", "backup", "backupCleanupApply", "backupCleanupPreview",
  "capturePlayerDefaults", "catalogChanges", "catalogCompatibility", "checkUpdates", "cleanCache",
  "clearBackground", "clearConsole", "clearPackCover", "clearQueue", "clone",
  "confirmImport", "consoleBuffer", "copyAndOpenAuth", "copyCrashReport", "copyPackPrefs",
  "copyScreenshot", "createShortcut", "defaultSteve", "deleteBackup", "deletePack",
  "deleteScreenshot", "deleteWorld", "detectExternalLaunchers", "dropFiles", "enqueue",
  "enqueueBatch", "export", "exportDiagnostics", "featuredModpacks", "files",
  "catalog:pause-download", "catalog:resume-download",
  "forget", "getCatalogProjectDetails", "hasModRollback", "import", "importExternalLauncher",
  "inspectArchivePath", "inspectImport", "inspectMods", "install", "installOptimization",
  "loaderVersions", "manualFile", "modVersions", "offline", "open",
  "openUrl", "openWorld", "optimizationPreset", "pack", "pickBackground",
  "pickDataDir", "pickExternalLauncherDir", "pickJava", "pickPackCover", "pickPackIcon",
  "play", "projectInfo", "refreshSkins", "removeQueueItem", "reorderPacks",
  "reorderProfiles", "repair", "resetDataDir", "restore", "restoreList",
  "retryQueue", "revealScreenshot", "rollbackMods", "saveSettings", "screenshots",
  "search", "select", "setDataDir", "setHighPerfGpu", "setScreenshotAsCover",
  "skin", "state", "storageInfo", "switchModVersion", "theme",
  "toggle", "toggleFavoritePack", "toggleFavoriteProject", "trash", "updateCheck",
  "updateDownload", "updateInstall", "updateMods", "updateStatus", "versions",
  "wardrobeAddByNick", "wardrobeAddFile", "wardrobeDelete", "wardrobeList", "wardrobeSaveCurrent",
  "gameSkin", "wardrobeWear", "worldSeed", "worlds",
]);

export function isRendererCommand(command: unknown): command is string {
  return typeof command === "string" && rendererCommands.has(command);
}
