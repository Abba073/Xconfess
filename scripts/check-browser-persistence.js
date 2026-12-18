#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'xconfess-frontend');
const ALLOWLIST_PATH = path.join(FRONTEND, 'browser-persistence-allowlist.json');
const SOURCE_DIRS = ['app', 'components', 'lib', 'public'];
const API_PATTERN = /\b(?:localStorage|sessionStorage)\.(?:setItem|removeItem|getItem)\b|indexedDB\.open\s*\(|caches\.open\s*\(/;

function filesUnder(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', 'tests', '__tests__'].includes(entry.name)) return [];
      return filesUnder(absolute);
    }
    return /\.(?:js|jsx|ts|tsx|mjs|cjs)$/.test(entry.name) ? [absolute] : [];
  });
}

function scan(root = FRONTEND) {
  const findings = [];
  for (const directory of SOURCE_DIRS) {
    for (const file of filesUnder(path.join(root, directory))) {
      const contents = fs.readFileSync(file, 'utf8');
      if (API_PATTERN.test(contents)) findings.push(path.relative(root, file).replace(/\\/g, '/'));
    }
  }
  return [...new Set(findings)].sort();
}

function main(argv = process.argv.slice(2)) {
  const findings = scan();
  let allowlist;
  try {
    allowlist = JSON.parse(fs.readFileSync(ALLOWLIST_PATH, 'utf8'));
  } catch (error) {
    console.error(`Cannot read browser persistence allowlist: ${error.message}`);
    return 1;
  }
  const approved = new Map((allowlist.approved || []).map((item) => [item.path, item]));
  let failed = false;
  for (const finding of findings) {
    if (!approved.has(finding)) {
      console.error(`FAIL: unreviewed browser persistence API use: ${finding}`);
      failed = true;
    } else if (!approved.get(finding).reason) {
      console.error(`FAIL: allowlist entry lacks a review reason: ${finding}`);
      failed = true;
    }
  }
  for (const stale of [...approved.keys()].filter((entry) => !findings.includes(entry))) {
    console.error(`FAIL: stale browser persistence allowlist entry: ${stale}`);
    failed = true;
  }
  if (failed) return 1;
  console.log(`Browser persistence policy valid: ${findings.length} reviewed uses.`);
  return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = { API_PATTERN, scan };
