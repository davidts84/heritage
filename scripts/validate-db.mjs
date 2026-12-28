#!/usr/bin/env node
/**
 * Validates data/family-db.json for syntax, referential integrity, and cycle safety.
 * Run: node scripts/validate-db.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(__dirname, '../data/family-db.json');

const errors = [];
const warnings = [];

let db;
try {
  db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
} catch (err) {
  console.error(`FATAL: Could not parse ${dbPath}: ${err.message}`);
  process.exit(1);
}

const VALID_BRANCHES = new Set(['tsedaka', 'ambar', 'samra', 'zimmermann', 'vladykina', 'miller', 'skalnik', 'modern']);
const VALID_STATUSES = new Set(['PROVEN', 'PROBABLE', 'HYPOTHESIS']);

const people = db.people || {};
const snapshots = db.snapshots || {};
const places = db.places || [];
const placeIds = new Set(places.map(p => p.id));

// 1. Validate roots & immediate family strip
for (const [rootKey, pid] of Object.entries((db.meta && db.meta.roots) || {})) {
  if (!people[pid]) errors.push(`meta.roots.${rootKey} points to missing person "${pid}"`);
}
for (const item of (db.meta && db.meta.immediateFamilyStrip) || []) {
  if (!people[item.personId]) {
    errors.push(`meta.immediateFamilyStrip references missing person "${item.personId}"`);
  }
}

// 2. Validate every person & all references
let totalDocs = 0;
for (const [key, p] of Object.entries(people)) {
  if (p.id !== key) errors.push(`Person key "${key}" does not match person.id "${p.id}"`);
  if (!p.name || !p.name.trim()) errors.push(`Person "${key}" is missing a name`);
  if (!VALID_BRANCHES.has(p.branch)) errors.push(`Person "${key}" has invalid branch "${p.branch}"`);
  if (!VALID_STATUSES.has(p.status)) errors.push(`Person "${key}" has invalid status "${p.status}"`);

  if (p.fatherId && !people[p.fatherId]) {
    errors.push(`Person "${key}" fatherId "${p.fatherId}" does not exist`);
  }
  if (p.motherId && !people[p.motherId]) {
    errors.push(`Person "${key}" motherId "${p.motherId}" does not exist`);
  }
  for (const spId of p.spouseIds || []) {
    if (!people[spId]) {
      errors.push(`Person "${key}" spouseId "${spId}" does not exist`);
    } else if (!(people[spId].spouseIds || []).includes(key)) {
      warnings.push(`One-way spouse link: "${key}" -> "${spId}" (app handles this, but adding reverse link is cleaner)`);
    }
  }
  for (const link of p.relatedLinks || []) {
    if (!people[link.personId]) {
      errors.push(`Person "${key}" relatedLink "${link.personId}" does not exist`);
    }
  }
  for (const doc of p.docs || []) {
    totalDocs++;
    if (!doc.title) errors.push(`Person "${key}" has a doc missing a title`);
    if (doc.snapshotId && !snapshots[doc.snapshotId]) {
      errors.push(`Person "${key}" doc "${doc.title}" references missing snapshot "${doc.snapshotId}"`);
    }
  }

  // Ancestry cycle check
  const seen = new Set([key]);
  const stack = [p.fatherId, p.motherId].filter(Boolean);
  while (stack.length) {
    const curr = stack.pop();
    if (seen.has(curr)) {
      errors.push(`Ancestry cycle detected involving "${key}" and "${curr}"`);
      break;
    }
    seen.add(curr);
    const parent = people[curr];
    if (parent) {
      if (parent.fatherId) stack.push(parent.fatherId);
      if (parent.motherId) stack.push(parent.motherId);
    }
  }
}

// 3. Validate migration arcs
for (const arc of db.migrationArcs || []) {
  if (!placeIds.has(arc.from)) errors.push(`migrationArc.from "${arc.from}" not found in places`);
  if (!placeIds.has(arc.to)) errors.push(`migrationArc.to "${arc.to}" not found in places`);
}

// 4. Print report
console.log('Family DB Summary:');
console.log(`  People:         ${Object.keys(people).length}`);
console.log(`  Person Docs:    ${totalDocs}`);
console.log(`  Snapshots:      ${Object.keys(snapshots).length}`);
console.log(`  Artifacts:      ${(db.artifacts || []).length}`);
console.log(`  Timeline:       ${(db.timeline || []).length}`);
console.log(`  Places:         ${places.length}`);
console.log(`  Migration Arcs: ${(db.migrationArcs || []).length}`);

if (warnings.length) {
  console.log(`\nWarnings (${warnings.length}):`);
  warnings.forEach(w => console.log(`  - ${w}`));
}

if (errors.length) {
  console.error(`\nValidation FAILED (${errors.length} error(s)):`);
  errors.forEach(e => console.error(`  ✗ ${e}`));
  process.exit(1);
}

console.log('\n✓ Validation passed with 0 errors.');
