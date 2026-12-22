#!/usr/bin/env python3
"""
3uFPSync Panel - Setup/Installation Wizard
Automatically installs Python dependencies for both macOS and Windows
"""

import sys
import subprocess
import platform
import os
import shutil
from pathlib import Path

REQUIRED_PACKAGES = [
    "pymobiledevice3==11.77.0",
    "requests==2.34.2"
]

REQUIRED_PYTHON_VERSION = (3, 10)


def print_header(title: str):
    print("\n" + "=" * 60)
    print(f"  {title}")
    print("=" * 60)


def print_step(step: str, status: str = "info"):
    icons = {"info": "🔄", "success": "✅", "error": "❌", "warning": "⚠️", "skip": "⏭️"}
    print(f"  {icons.get(status, '•')} {step}")


def run_command(cmd: list, cwd: str = None, capture: bool = True) -> tuple:
    """Run command and return (success, stdout, stderr)"""
    try:
        result = subprocess.run(
            cmd,
            cwd=cwd,
            capture_output=capture,
            text=True,
            timeout=120
        )
        return result.returncode == 0, result.stdout, result.stderr
    except subprocess.TimeoutExpired:
        return False, "", "Command timed out"
    except Exception as e:
        return False, "", str(e)


def check_python() -> tuple:
    """Check Python version and availability"""
    version = sys.version_info[:2]
    if version >= REQUIRED_PYTHON_VERSION:
        return True, f"Python {version[0]}.{version[1]}"
    return False, f"Python {version[0]}.{version[1]} (requires {REQUIRED_PYTHON_VERSION[0]}.{REQUIRED_PYTHON_VERSION[1]}+)"


def check_pip() -> bool:
    """Check if pip is available"""
    success, _, _ = run_command([sys.executable, "-m", "pip", "--version"])
    return success


def install_pip() -> bool:
    """Try to install pip"""
    print_step("Installing pip...", "info")
    
    # Try ensurepip first
    success, _, _ = run_command([sys.executable, "-m", "ensurepip", "--upgrade"])
    if success:
        return True
        
    # Try get-pip.py on Windows
    if platform.system() == "Windows":
        import urllib.request
        try:
            get_pip_url = "https://bootstrap.pypa.io/get-pip.py"
            get_pip_path = Path(os.environ.get("TEMP", ".")) / "get-pip.py"
            urllib.request.urlretrieve(get_pip_url, get_pip_path)
            success, _, _ = run_command([sys.executable, str(get_pip_path)])
            return success
        except:
            pass
            
    return False


def install_packages(packages: list) -> tuple:
    """Install Python packages via pip"""
    failed = []
    for pkg in packages:
        print_step(f"Installing {pkg}...", "info")
        success, stdout, stderr = run_command([
            sys.executable, "-m", "pip", "install", "--only-binary", ":all:", pkg, "--quiet"
        ])
        if success:
            print_step(f"Installed {pkg}", "success")
        else:
            print_step(f"Failed to install {pkg}: {stderr}", "error")
            failed.append(pkg)
    return len(failed) == 0, failed


def check_usbmuxd() -> bool:
    """Check if usbmuxd is available (required for iOS device communication)"""
    system = platform.system()
    
    if system == "Darwin":  # macOS
        # macOS ships usbmuxd inside MobileDevice.framework and exposes /var/run/usbmuxd
        candidates = [
            shutil.which("usbmuxd"),
            "/usr/local/bin/usbmuxd",
            "/opt/homebrew/bin/usbmuxd",
            "/System/Library/PrivateFrameworks/MobileDevice.framework/Versions/A/Resources/usbmuxd",
            "/var/run/usbmuxd",
        ]
        return any(path and os.path.exists(path) for path in candidates)
        
    elif system == "Windows":
        # On Windows, usbmuxd is typically installed with iTunes or via libimobiledevice
        # Check common locations
        program_files = os.environ.get("ProgramFiles", "C:\\Program Files")
        common_paths = [
            os.path.join(program_files, "Common Files", "Apple", "Mobile Device Support", "usbmuxd.exe"),
            os.path.join(program_files, "usbmuxd", "usbmuxd.exe"),
        ]
        for path in common_paths:
            if os.path.exists(path):
                return True
        return False
        
    elif system == "Linux":
        success, _, _ = run_command(["which", "usbmuxd"])
        return success
        
    return False


def install_usbmuxd() -> bool:
    """Guide user to install usbmuxd"""
    system = platform.system()
    
    if system == "Darwin":
        print_step("On macOS, install usbmuxd via Homebrew:", "info")
        print("    brew install usbmuxd")
        print_step("Or install libimobiledevice:", "info")
        print("    brew install libimobiledevice")
        return False  # Can't auto-install without user permission
        
    elif system == "Windows":
        print_step("On Windows, install one of the following:", "info")
        print("  1. iTunes (Microsoft Store version recommended)")
        print("  2. Apple Mobile Device Support (standalone)")
        print("  3. libimobiledevice for Windows")
        print("  See: https://github.com/libimobiledevice/libimobiledevice")
        return False
        
    elif system == "Linux":
        print_step("On Linux, install via package manager:", "info")
        print("  Ubuntu/Debian: sudo apt install usbmuxd libimobiledevice6")
        print("  Fedora: sudo dnf install usbmuxd libimobiledevice")
        print("  Arch: sudo pacman -S usbmuxd libimobiledevice")
        return False
        
    return False


def create_venv(plugin_dir: Path) -> bool:
    """Create virtual environment in plugin directory"""
    venv_path = plugin_dir / "venv"
    
    if venv_path.exists():
        print_step(f"Virtual environment already exists at {venv_path}", "skip")
        return True
        
    print_step("Creating virtual environment...", "info")
    success, _, stderr = run_command([sys.executable, "-m", "venv", str(venv_path)])
    if success:
        print_step(f"Created venv at {venv_path}", "success")
        return True
    else:
        print_step(f"Failed to create venv: {stderr}", "error")
        return False


def get_venv_python(plugin_dir: Path) -> str:
    """Get Python executable from virtual environment"""
    venv_path = plugin_dir / "venv"
    system = platform.system()
    
    if system == "Windows":
        return str(venv_path / "Scripts" / "python.exe")
    else:
        return str(venv_path / "bin" / "python")


def install_in_venv(plugin_dir: Path, packages: list) -> tuple:
    """Install packages in virtual environment"""
    python = get_venv_python(plugin_dir)
    
    if not os.path.exists(python):
        return False, ["Virtual environment not found"]
        
    # Upgrade pip first
    run_command([python, "-m", "pip", "install", "--upgrade", "pip", "--quiet"])
    
    # Install packages
    return install_packages(packages)


def copy_run_script(plugin_dir: Path):
    """Ensure run_sync.py exists"""
    script_path = plugin_dir / "run_sync.py"
    if not script_path.exists():
        print_step("run_sync.py not found in plugin directory", "warning")


def main():
    print_header("3uFPSync Panel - Installation Wizard")
    print("This wizard will set up the required dependencies for 3uFPSync.")
    print(f"Platform: {platform.system()} {platform.release()}")
    print(f"Python: {sys.version}")
    
    plugin_dir = Path(__file__).parent.absolute()
    print(f"Plugin directory: {plugin_dir}")
    
    # Step 1: Check Python
    print_header("Step 1: Checking Python")
    py_ok, py_msg = check_python()
    if py_ok:
        print_step(f"Python version OK: {py_msg}", "success")
    else:
        print_step(f"Python version issue: {py_msg}", "error")
        print("\nPlease install Python 3.10+ from https://python.org")
        return 1
    
    # Step 2: Check pip
    print_header("Step 2: Checking pip")
    if check_pip():
        print_step("pip is available", "success")
    else:
        print_step("pip not found, attempting to install...", "warning")
        if install_pip():
            print_step("pip installed successfully", "success")
        else:
            print_step("Failed to install pip automatically", "error")
            print("Please install pip manually: https://pip.pypa.io/en/stable/installation/")
            return 1
    
    # Step 3: Ask about virtual environment
    print_header("Step 3: Virtual Environment")
    use_venv = True  # Default to using venv for isolation
    
    if use_venv:
        print_step("Using virtual environment (recommended)", "info")
        if not create_venv(plugin_dir):
            print_step("Failed to create venv, falling back to system Python", "warning")
            use_venv = False
    
    # Step 4: Install Python packages
    print_header("Step 4: Installing Python Packages")
    if use_venv:
        success, failed = install_in_venv(plugin_dir, REQUIRED_PACKAGES)
    else:
        success, failed = install_packages(REQUIRED_PACKAGES)
        
    if not success:
        print_step(f"Some packages failed to install: {failed}", "error")
        print("You may need to install them manually:")
        for pkg in failed:
            print(f"  pip install {pkg}")
    else:
        print_step("All Python packages installed successfully", "success")
    
    # Step 5: Check usbmuxd
    print_header("Step 5: Checking iOS Device Support (usbmuxd)")
    if check_usbmuxd():
        print_step("usbmuxd/libimobiledevice found", "success")
    else:
        print_step("usbmuxd/libimobiledevice not found", "warning")
        install_usbmuxd()
        print("\nNote: iOS device communication requires usbmuxd/libimobiledevice.")
        print("Please install it and restart the plugin.")
    
    # Step 6: Verify run_sync.py
    print_header("Step 6: Verifying Plugin Files")
    copy_run_script(plugin_dir)
    
    script_path = plugin_dir / "run_sync.py"
    if script_path.exists():
        print_step("run_sync.py found", "success")
    else:
        print_step("run_sync.py missing", "error")
    
    # Summary
    print_header("Installation Summary")
    print(f"Plugin directory: {plugin_dir}")
    print(f"Python: {sys.executable}")
    if use_venv:
        venv_python = get_venv_python(plugin_dir)
        print(f"Virtual env Python: {venv_python}")
        print(f"\nTo use the plugin, ensure DSH uses the venv Python:")
        print(f"  {venv_python} -m pymobiledevice3 usbmux list")
    print("\nNext steps:")
    print("  1. Connect your iOS device via USB")
    print("  2. Trust the computer on your iOS device")
    print("  3. Place IPA files in the 'apps/' directory")
    print("  4. Open the 3uFPSync tab in DSH right sidebar")
    print("  5. Select device and IPA, then click 'Start Sync & Install'")
    
    print_header("Done!")
    return 0


if __name__ == "__main__":
    sys.exit(main())