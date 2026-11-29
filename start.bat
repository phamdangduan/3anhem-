@echo off
title Social Travel Booking - Start All Services (NestJS + React)
echo ============================================
echo   Social Travel Booking - Khoi dong Server
echo ============================================
echo.

:: ── BACKEND API (NestJS + Outbox Worker) ──────
echo [1/2] Khoi dong NestJS Backend API (http://localhost:8000)...
start "NestJS Backend API" cmd /k "cd /d %~dp0backend_nest && npm run start:dev"

:: Doi 2 giay de backend khoi dong truoc
timeout /t 2 /nobreak > nul

:: ── FRONTEND WEB ──────────────────────────────
echo [2/2] Khoi dong Frontend Web (http://localhost:5173)...
start "Frontend Web" cmd /k "cd /d %~dp0frontend_web && npm run dev"

echo.
echo ============================================
echo   Tat ca services da duoc khoi dong!
echo.
echo   Backend API (NestJS) : http://localhost:8000
echo   WebSocket (Soketi)   : ws://localhost:8080
echo   Frontend Web         : http://localhost:5173
echo ============================================
echo.
echo Dong cua so nay se KHONG tat cac server.
pause
