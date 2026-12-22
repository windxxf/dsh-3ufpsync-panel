@echo off
REM 3uFPSync Panel - Windows Installation Wizard
REM Run this as Administrator for best results

chcp 65001 >nul
title 3uFPSync Panel - Installation Wizard

echo ============================================================
echo   3uFPSync Panel - Windows Installation Wizard
echo ============================================================
echo.

REM Get the directory of this script
set "PLUGIN_DIR=%~dp0"
set "PLUGIN_DIR=%PLUGIN_DIR:~0,-1%"

echo Plugin directory: %PLUGIN_DIR%
echo.

REM Check Python
echo [1/6] Checking Python installation...
python --version 2>nul
if errorlevel 1 (
    py --version 2>nul
    if errorlevel 1 (
        echo [ERROR] Python not found!
        echo.
        echo Please install Python 3.10+ from https://python.org
        echo Make sure to check "Add Python to PATH" during installation.
        echo.
        pause
        exit /b 1
    ) else (
        set "PYTHON_CMD=py"
    )
) else (
    set "PYTHON_CMD=python"
)

%PYTHON_CMD% --version
echo [OK] Python found: %PYTHON_CMD%
echo.

REM Check pip
echo [2/6] Checking pip...
%PYTHON_CMD% -m pip --version >nul 2>&1
if errorlevel 1 (
    echo [WARNING] pip not found, attempting to install...
    %PYTHON_CMD% -m ensurepip --upgrade >nul 2>&1
    if errorlevel 1 (
        echo Downloading get-pip.py...
        curl -sSL https://bootstrap.pypa.io/get-pip.py -o "%TEMP%\get-pip.py"
        %PYTHON_CMD% "%TEMP%\get-pip.py"
        if errorlevel 1 (
            echo [ERROR] Failed to install pip automatically.
            echo Please install pip manually: https://pip.pypa.io/en/stable/installation/
            pause
            exit /b 1
        )
    )
    echo [OK] pip installed
) else (
    echo [OK] pip is available
)
echo.

REM Create virtual environment
echo [3/6] Creating virtual environment...
set "VENV_DIR=%PLUGIN_DIR%\venv"
if exist "%VENV_DIR%" (
    echo [SKIP] Virtual environment already exists
) else (
    %PYTHON_CMD% -m venv "%VENV_DIR%"
    if errorlevel 1 (
        echo [ERROR] Failed to create virtual environment
        echo Falling back to system Python...
        set "USE_VENV=0"
    ) else (
        echo [OK] Virtual environment created at %VENV_DIR%
        set "USE_VENV=1"
    )
)
echo.

REM Determine Python to use
if "%USE_VENV%"=="1" (
    set "VENV_PYTHON=%VENV_DIR%\Scripts\python.exe"
    echo [INFO] Using virtual environment Python: %VENV_PYTHON%
) else (
    set "VENV_PYTHON=%PYTHON_CMD%"
    echo [INFO] Using system Python: %VENV_PYTHON%
)
echo.

REM Install Python packages
echo [4/6] Installing Python packages...
echo.
echo Installing pymobiledevice3==11.77.0...
"%VENV_PYTHON%" -m pip install pymobiledevice3==11.77.0 --quiet
if errorlevel 1 (
    echo [ERROR] Failed to install pymobiledevice3
    set "INSTALL_FAILED=1"
) else (
    echo [OK] pymobiledevice3 installed
)

echo Installing requests==2.34.2...
"%VENV_PYTHON%" -m pip install requests==2.34.2 --quiet
if errorlevel 1 (
    echo [ERROR] Failed to install requests
    set "INSTALL_FAILED=1"
) else (
    echo [OK] requests installed
)
echo.

if "%INSTALL_FAILED%"=="1" (
    echo [ERROR] Some packages failed to install.
    echo You may need to run manually:
    echo   %VENV_PYTHON% -m pip install pymobiledevice3==11.77.0 requests==2.34.2
    echo.
) else (
    echo [OK] All Python packages installed successfully
)
echo.

REM Check usbmuxd / iOS device support
echo [5/6] Checking iOS device support...
echo.
echo On Windows, iOS device communication requires one of:
echo   1. iTunes (from Microsoft Store recommended)
echo   2. Apple Mobile Device Support (standalone installer)
echo   3. libimobiledevice for Windows
echo.
echo Download iTunes: https://apps.microsoft.com/detail/9PB2MZ1ZMB1S
echo libimobiledevice Windows: https://github.com/libimobiledevice/libimobiledevice
echo.

REM Check common iTunes installation paths
set "FOUND_USBMUXD=0"
if exist "%ProgramFiles%\Common Files\Apple\Mobile Device Support\usbmuxd.exe" (
    echo [OK] Found usbmuxd in iTunes installation
    set "FOUND_USBMUXD=1"
) else if exist "%ProgramFiles(x86)%\Common Files\Apple\Mobile Device Support\usbmuxd.exe" (
    echo [OK] Found usbmuxd in iTunes installation (x86)
    set "FOUND_USBMUXD=1"
) else if exist "%ProgramFiles%\usbmuxd\usbmuxd.exe" (
    echo [OK] Found usbmuxd in standalone installation
    set "FOUND_USBMUXD=1"
) else (
    echo [WARNING] usbmuxd not found in common locations
    echo          Install iTunes or Apple Mobile Device Support for device connectivity
)

echo.

REM Verify plugin files
echo [6/6] Verifying plugin files...
if exist "%PLUGIN_DIR%\run_sync.py" (
    echo [OK] run_sync.py found
) else (
    echo [ERROR] run_sync.py missing from plugin directory
)
echo.

REM Summary
echo ============================================================
echo   Installation Summary
echo ============================================================
echo Plugin directory: %PLUGIN_DIR%
echo Python: %VENV_PYTHON%
if "%USE_VENV%"=="1" (
    echo Virtual environment: %VENV_DIR%
)
echo.

if "%FOUND_USBMUXD%"=="0" (
    echo [IMPORTANT] iTunes/Apple Mobile Device Support not detected.
    echo             Install it for iOS device connectivity.
    echo.
)

echo Next steps:
echo   1. Connect your iOS device via USB
echo   2. Trust this computer on your iOS device
echo   3. Place IPA files in the "apps\" folder:
echo      %PLUGIN_DIR%\apps\
echo   4. Open the 3uFPSync tab in DSH right sidebar
echo   5. Select device and IPA, click "Start Sync & Install"
echo.
echo ============================================================
echo   Done!
echo ============================================================
echo.
pause