@echo off
echo ========================================
echo   Social Travel Booking - Setup Script
echo ========================================

:: ── BACKEND (NestJS) ─────────────────────
echo.
echo [1/2] Cai dat Backend (NestJS)...
cd backend_nest
call npm install
if not exist .env copy .env.example .env
call npm run build
cd ..

:: ── FRONTEND (React) ─────────────────────
echo.
echo [2/2] Cai dat Frontend (React)...
cd frontend_web
call npm install
if not exist .env copy .env.example .env
cd ..

echo.
echo ========================================
echo   Hoan tat! De chay du an, chay:
echo.
echo   start.bat   (khoi dong tat ca cung luc)
echo.
echo   Hoac chay thu cong tung phan:
echo   Backend API : cd backend_nest ^& npm run start:dev
echo   Frontend    : cd frontend_web ^& npm run dev
echo ========================================
pause
