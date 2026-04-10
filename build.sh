#!/bin/bash
# WordSnap Chrome Extension — Release Build Script
# Usage: chmod +x build.sh && ./build.sh

set -e

EXT_DIR="$(cd "$(dirname "$0")/extension" && pwd)"
OUTPUT_DIR="$(dirname "$0")/releases"
VERSION=$(grep '"version"' "$EXT_DIR/manifest.json" | head -1 | sed 's/.*": "//;s/".*//')

mkdir -p "$OUTPUT_DIR"

echo "============================================"
echo "  📦 Building WordSnap v${VERSION}"
echo "============================================"
echo ""

cd "$EXT_DIR"

echo "📋 Including:"
echo "   ✅ manifest.json (v${VERSION})"
echo "   ✅ popup.html"
echo "   ✅ src/content/"
echo "   ✅ src/background/"
echo "   ✅ public/icons/"
echo ""
echo "📋 Excluding:"
echo "   ❌ *.map (source maps)"
echo "   ❌ node_modules/"
echo "   ❌ .DS_Store"
echo ""

zip -r "$OUTPUT_DIR/wordsnap-v${VERSION}.zip" \
  manifest.json \
  popup.html \
  src/ \
  public/ \
  -x "*.map" "node_modules/*" "*.DS_Store"

echo ""
echo "============================================"
echo "  ✅ Package created successfully!"
echo "  📍 $OUTPUT_DIR/wordsnap-v${VERSION}.zip"
echo "============================================"
ls -lh "$OUTPUT_DIR/wordsnap-v${VERSION}.zip"
