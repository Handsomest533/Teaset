@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || goto :badPath
title 整理好的傀儡 - 更新离线版
echo.
echo 正在打包《整理好的傀儡》，请稍候……
echo 读取已保存的 data\游戏配置.xlsx
echo.

if not exist "data\游戏配置.xlsx" (
    echo 找不到 data\游戏配置.xlsx，请检查工作簿的文件名和位置。
    goto :failed
)
where node.exe >nul 2>&1 || goto :noNode
where npm.cmd >nul 2>&1 || goto :noNode
if not exist "node_modules\" (
    echo 首次打包，正在安装项目依赖，可能需要联网……
    call npm.cmd ci --no-audit --no-fund
    if errorlevel 1 goto :failed
)

rem npm prebuild validates the workbook before Vite writes any HTML.
call npm.cmd run build
if errorlevel 1 goto :failed
if not exist "整理好的傀儡.html" goto :failed
echo.
echo [打包成功] 离线版已更新
echo "%CD%\整理好的傀儡.html"
echo 打开或刷新游戏，重新开局即可使用新卡。
popd
pause
exit /b 0

:noNode
echo 未找到 Node.js 或 npm，请安装 Node.js 24 后再双击打包。
:failed
echo.
echo [打包失败] 请查看上方报错，修正后重新双击打包。
popd
pause
exit /b 1

:badPath
echo 无法进入项目文件夹，请将此脚本放在项目根目录。
pause
exit /b 1
