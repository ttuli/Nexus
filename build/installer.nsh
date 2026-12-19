; Nexus 安装 / 卸载程序的自定义步骤。
; electron-builder 打包时把本文件插进它生成的 NSIS 脚本（electron-builder.json5 的 nsis.include），
; 可用的宏、变量见 node_modules/app-builder-lib/templates/nsis，卸载流程在其中的 uninstaller.nsh。

; 自动更新缓存的目录名，取自 electron-builder 定义的 APP_INSTALLER_STORE_FILE（形如 nexus-updater\installer.exe），
; 与客户端 app-update.yml 的 updaterCacheDirName 同源，不写死
!ifdef APP_INSTALLER_STORE_FILE
  !searchparse /noerrors "${APP_INSTALLER_STORE_FILE}" "" UPDATER_CACHE_DIR "\"
!endif

; 自动更新 / 覆盖升级（带 --updated，即 ${isUpdated} 为真）时保留安装目录下的 db 聊天数据库子目录：
; electron-builder 默认卸载步骤会对整个 $INSTDIR 执行 RMDir /r，若不跳过 db 会把固定在安装目录下的聊天记录清掉。
; 更新流程中 un.onInit 已先确认应用完全退出（数据库连接已关闭），此处仅清理旧版程序文件与其它子目录；
; 用户主动卸载客户端（非更新）时则正常完整移除 $INSTDIR。
!macro customRemoveFiles
  ${if} ${isUpdated}
    FindFirst $R1 $R2 "$INSTDIR\*.*"
    nexus_clean_loop:
      StrCmp $R2 "" nexus_clean_done
      StrCmp $R2 "." nexus_clean_next
      StrCmp $R2 ".." nexus_clean_next
      StrCmp $R2 "db" nexus_clean_next

      IfFileExists "$INSTDIR\$R2\*.*" nexus_clean_dir nexus_clean_file
      nexus_clean_dir:
        RMDir /r "$INSTDIR\$R2"
        Goto nexus_clean_next
      nexus_clean_file:
        Delete "$INSTDIR\$R2"

      nexus_clean_next:
        FindNext $R1 $R2
        Goto nexus_clean_loop
    nexus_clean_done:
      FindClose $R1
  ${else}
    RMDir /r $INSTDIR
  ${endIf}
!macroend

; 卸载时删除自动更新缓存 %LOCALAPPDATA%\nexus-updater（当前版本安装包副本、下载的更新包），约 90~180 MB。
; 安装新版本（自动更新、手动重装都一样）时会先静默卸载旧版本，并总带 --updated（isUpdated 为真）：
; 那时缓存里可能正是要装的安装包，不能删，只在用户真正卸载时删。
; 缓存总在当前用户的 LOCALAPPDATA 下，「为所有用户安装」时临时切到当前用户上下文，与模板删除 AppData 的写法一致
!macro customUnInstall
  !ifdef UPDATER_CACHE_DIR
    ${ifNot} ${isUpdated}
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}
      RMDir /r "$LOCALAPPDATA\${UPDATER_CACHE_DIR}"
      ${if} $installMode == "all"
        SetShellVarContext all
      ${endif}
    ${endIf}
  !endif
!macroend

; 自动更新（带 --updated）时沿用已安装版本的安装范围并跳过「选择安装选项」页：
; assistedInstaller.nsh 中的 PAGE_INSTALL_MODE 没有使用 skipPageIfUpdated，
; 而 electron-updater 的 quitAndInstall 不会传入 --allusers / --currentuser，
; 不在此处显式置位会导致更新弹窗停在安装选项页等待手动点击。
; .onInit 中的 initMultiUser 已根据注册表将 $installMode 设为 "all" 或 "CurrentUser"。
!macro customInstallMode
  ${if} ${isUpdated}
    ${if} $installMode == "all"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  ${endIf}
!macroend

; 非静默更新的完成页处理（由 assistedInstaller.nsh 在 !ifndef BUILD_UNINSTALLER 内通过 !ifmacrodef customFinishPage 插入）：
; 非静默模式下，模板不会处理 --force-run（见 installSection.nsh），必须在这里自己启动应用并跳过完成页；
; 更新场景（带 --updated，即 ${isUpdated} 为真）时直接以 --updated 启动新版应用并 Abort 跳过完成页；
; 手动安装时保持原完成页，带「运行 Nexus」勾选框。
; 不直接调用模板的 !insertmacro StartApp，因为其中包含 Var /GLOBAL startAppArgs，重复插入会导致变量重复声明报错。
!macro customFinishPage
  Function nexusFinishPre
    ${if} ${isUpdated}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
      Abort
    ${endif}
  FunctionEnd

  Function nexusStartApp
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_PRE nexusFinishPre
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION nexusStartApp
  !insertmacro MUI_PAGE_FINISH
!macroend
