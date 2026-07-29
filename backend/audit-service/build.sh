#!/bin/bash

# Build script for audit-service Lambda
# Compiles TypeScript and creates deployment bundle

set -e

echo "🔨 Building audit-service Lambda..."

# Navigate to audit-service directory
cd "$(dirname "$0")"

# Clean previous build
echo "🧹 Cleaning previous build..."
rm -rf dist

# Install dependencies if needed
if [ ! -d "node_modules" ]; then
  echo "📦 Installing dependencies..."
  npm install
fi

# Type check
echo "🔍 Type checking..."
npm run type-check

# Build with esbuild
echo "📦 Building with esbuild..."
npm run build

# Verify build
if [ -f "dist/index.js" ]; then
  echo "✅ Build successful!"
  echo "📊 Bundle size:"
  du -h dist/index.js
else
  echo "❌ Build failed!"
  exit 1
fi

echo "✨ Done! Lambda bundle ready at dist/index.js"
