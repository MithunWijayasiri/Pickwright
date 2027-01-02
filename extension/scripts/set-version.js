#!/usr/bin/env node
// Sync a release version into extension/package.json, extension/src/manifest.json, and root package-lock.json.
// Usage: node extension/scripts/set-version.js <version>   (a leading "v" is stripped)
const fs = require('fs');
const path = require('path');

function normalizeVersion(raw) {
  const version = raw.replace(/^v/, '');
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Invalid version "${raw}" — expected semver like 1.2.3`);
  }
  return version;
}

// Root workspace lockfile (lockfileVersion 3) tracks the extension version under packages.extension.
function setVersion(version, { packageJsonPath, manifestJsonPath, packageLockJsonPath }) {
  const lockJson = JSON.parse(fs.readFileSync(packageLockJsonPath, 'utf8'));
  if (!lockJson.packages || !lockJson.packages.extension) {
    throw new Error(`Missing packages.extension entry in ${packageLockJsonPath}`);
  }

  const updates = [packageJsonPath, manifestJsonPath].map((file) => {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    json.version = version;
    return [file, json];
  });

  lockJson.packages.extension.version = version;
  for (const [file, json] of [...updates, [packageLockJsonPath, lockJson]]) {
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  }
}

module.exports = { normalizeVersion, setVersion };

if (require.main === module) {
  const raw = process.argv[2];
  if (!raw) {
    console.error('Usage: node scripts/set-version.js <version>');
    process.exit(1);
  }

  let version;
  try {
    version = normalizeVersion(raw);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  const files = {
    packageJsonPath: path.resolve(__dirname, '../package.json'),
    manifestJsonPath: path.resolve(__dirname, '../src/manifest.json'),
    packageLockJsonPath: path.resolve(__dirname, '../../package-lock.json'),
  };

  setVersion(version, files);
  console.log(`Updated extension/package.json → ${version}`);
  console.log(`Updated extension/src/manifest.json → ${version}`);
  console.log(`Updated package-lock.json → ${version}`);
}
