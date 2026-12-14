@echo off
rem Starts a tiny web server in this folder and opens Margot's world from a
rem web address, so the browser can remember mic permission (and so the
rem shared/ scripts can load properly). Keep this window open while you play.
cd /d "%~dp0"
echo Starting the game... keep this window open while you play. Close it when you finish.
start "" http://localhost:8000/worlds/margot/index.html
py -m http.server 8000 2>nul || python -m http.server 8000
echo.
echo Python was not found. Install "Python" from the Microsoft Store, then double-click this file again.
pause
