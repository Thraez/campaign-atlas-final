@echo off
setlocal
pushd "%~dp0.."
echo Starting the editor (keep this window open)...
start "" "http://localhost:8080/atlas/edit"
call npm run dev
set ERR=%ERRORLEVEL%
popd
echo.
echo --- exit code: %ERR% ---
pause
exit /b %ERR%
