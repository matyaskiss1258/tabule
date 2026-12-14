@echo off
rem ============================================================
rem  Tabule na kiosku (Windows)
rem  Spustí Chrome celoobrazovkově a dovolí zvuk bez kliknutí.
rem  Upravte TABULE na svou stanici a režim; CHROME jen když
rem  máte prohlížeč jinde než v Program Files.
rem ============================================================
set "TABULE=https://tabule-two.vercel.app/tabule/?key=3444&mode=dep&kiosk=1"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"

start "" "%CHROME%" --kiosk --autoplay-policy=no-user-gesture-required --no-first-run --disable-infobars --disable-session-crashed-bubble "%TABULE%"
