#!/bin/bash
# 3uFPSync Panel - macOS/Linux Installation Wizard
# Run with: bash install.sh

set -e

PLUGIN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="$PLUGIN_DIR/venv"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

print_header() {
    echo -e "\n${BLUE}============================================================${NC}"
    echo -e "${BLUE}  $1${NC}"
    echo -e "${BLUE}============================================================${NC}"
}

print_step() {
    local status=$2
    case $status in
        success) echo -e "  ${GREEN}✅${NC} $1" ;;
        error)   echo -e "  ${RED}❌${NC} $1" ;;
        warning) echo -e "  ${YELLOW}⚠️${NC} $1" ;;
        skip)    echo -e "  ⏭️  $1" ;;
        *)       echo -e "  🔄 $1" ;;
    esac
}

print_header "3uFPSync Panel - Installation Wizard"
echo "Platform: $(uname -s) $(uname -r)"
echo "Plugin directory: $PLUGIN_DIR"

# Step 1: Check Python
print_header "Step 1: Checking Python"
if command -v python3 &> /dev/null; then
    PYTHON_CMD="python3"
elif command -v python &> /dev/null; then
    PYTHON_CMD="python"
else
    print_step "Python not found!" "error"
    echo "Please install Python 3.10+ from https://python.org"
    exit 1
fi

PY_VERSION=$($PYTHON_CMD --version 2>&1)
print_step "Found: $PY_VERSION" "success"

# Check version
PY_MAJOR=$($PYTHON_CMD -c "import sys; print(sys.version_info.major)")
PY_MINOR=$($PYTHON_CMD -c "import sys; print(sys.version_info.minor)")
if [ "$PY_MAJOR" -lt 3 ] || [ "$PY_MAJOR" -eq 3 -a "$PY_MINOR" -lt 10 ]; then
    print_step "Python 3.10+ required, found $PY_MAJOR.$PY_MINOR" "error"
    exit 1
fi

# Step 2: Check pip
print_header "Step 2: Checking pip"
if $PYTHON_CMD -m pip --version &> /dev/null; then
    print_step "pip is available" "success"
else
    print_step "pip not found, installing..." "warning"
    $PYTHON_CMD -m ensurepip --upgrade 2>/dev/null || {
        print_step "ensurepip failed, trying get-pip.py..." "warning"
        curl -sSL https://bootstrap.pypa.io/get-pip.py -o /tmp/get-pip.py
        $PYTHON_CMD /tmp/get-pip.py
    }
    if $PYTHON_CMD -m pip --version &> /dev/null; then
        print_step "pip installed successfully" "success"
    else
        print_step "Failed to install pip" "error"
        exit 1
    fi
fi

# Step 3: Create virtual environment
print_header "Step 3: Virtual Environment"
if [ -d "$VENV_DIR" ]; then
    print_step "Virtual environment already exists" "skip"
else
    print_step "Creating virtual environment..." "info"
    $PYTHON_CMD -m venv "$VENV_DIR"
    if [ $? -eq 0 ]; then
        print_step "Created venv at $VENV_DIR" "success"
    else
        print_step "Failed to create venv, using system Python" "warning"
        VENV_DIR=""
    fi
fi

# Determine Python to use
if [ -n "$VENV_DIR" ] && [ -f "$VENV_DIR/bin/python" ]; then
    VENV_PYTHON="$VENV_DIR/bin/python"
    print_step "Using virtual environment Python: $VENV_PYTHON" "info"
else
    VENV_PYTHON="$PYTHON_CMD"
    print_step "Using system Python: $VENV_PYTHON" "info"
fi

# Step 4: Install Python packages
print_header "Step 4: Installing Python Packages"
print_step "Upgrading pip..." "info"
$VENV_PYTHON -m pip install --upgrade pip --quiet

PACKAGES=("pymobiledevice3==11.77.0" "requests==2.34.2")
FAILED=0

for pkg in "${PACKAGES[@]}"; do
    print_step "Installing $pkg..." "info"
    if $VENV_PYTHON -m pip install "$pkg" --quiet; then
        print_step "Installed $pkg" "success"
    else
        print_step "Failed to install $pkg" "error"
        FAILED=1
    fi
done

if [ $FAILED -eq 1 ]; then
    print_step "Some packages failed to install" "error"
    echo "You may need to install manually:"
    for pkg in "${PACKAGES[@]}"; do
        echo "  $VENV_PYTHON -m pip install $pkg"
    done
fi

# Step 5: Check usbmuxd / libimobiledevice
print_header "Step 5: Checking iOS Device Support"

OS=$(uname -s)
USBMUXD_FOUND=0

if [ "$OS" = "Darwin" ]; then
    # macOS
    if command -v usbmuxd &> /dev/null; then
        print_step "usbmuxd found in PATH" "success"
        USBMUXD_FOUND=1
    elif command -v brew &> /dev/null && brew list usbmuxd &> /dev/null; then
        print_step "usbmuxd found via Homebrew" "success"
        USBMUXD_FOUND=1
    elif command -v brew &> /dev/null && brew list libimobiledevice &> /dev/null; then
        print_step "libimobiledevice found via Homebrew" "success"
        USBMUXD_FOUND=1
    else
        print_step "usbmuxd/libimobiledevice not found" "warning"
        echo -e "  ${YELLOW}On macOS, install via Homebrew:${NC}"
        echo "    brew install usbmuxd"
        echo "    # or"
        echo "    brew install libimobiledevice"
    fi
    
elif [ "$OS" = "Linux" ]; then
    # Linux
    if command -v usbmuxd &> /dev/null; then
        print_step "usbmuxd found" "success"
        USBMUXD_FOUND=1
    else
        print_step "usbmuxd not found" "warning"
        echo -e "  ${YELLOW}On Linux, install via package manager:${NC}"
        echo "    Ubuntu/Debian: sudo apt install usbmuxd libimobiledevice6"
        echo "    Fedora:        sudo dnf install usbmuxd libimobiledevice"
        echo "    Arch:          sudo pacman -S usbmuxd libimobiledevice"
    fi
fi

# Step 6: Verify plugin files
print_header "Step 6: Verifying Plugin Files"
if [ -f "$PLUGIN_DIR/run_sync.py" ]; then
    print_step "run_sync.py found" "success"
else
    print_step "run_sync.py missing!" "error"
fi

if [ -d "$PLUGIN_DIR/apps" ]; then
    print_step "apps/ directory exists" "success"
else
    print_step "Creating apps/ directory..." "info"
    mkdir -p "$PLUGIN_DIR/apps"
    print_step "Created apps/ directory" "success"
fi

# Summary
print_header "Installation Summary"
echo "Plugin directory: $PLUGIN_DIR"
echo "Python: $VENV_PYTHON"
if [ -n "$VENV_DIR" ]; then
    echo "Virtual environment: $VENV_DIR"
    echo ""
    echo "To test the setup:"
    echo "  $VENV_PYTHON -m pymobiledevice3 usbmux list"
fi

if [ $USBMUXD_FOUND -eq 0 ]; then
    echo ""
    echo -e "${YELLOW}[IMPORTANT] iOS device support (usbmuxd/libimobiledevice) not detected.${NC}"
    echo -e "${YELLOW}            Install it for device connectivity.${NC}"
fi

echo ""
echo "Next steps:"
echo "  1. Connect your iOS device via USB"
echo "  2. Trust this computer on your iOS device"
echo "  3. Place IPA files in the apps/ directory:"
echo "     $PLUGIN_DIR/apps/"
echo "  4. Open the 3uFPSync tab in DSH right sidebar"
echo "  5. Select device and IPA, click 'Start Sync & Install'"

print_header "Done!"