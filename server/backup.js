'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const {
  APP_ROOT,
  BACKUP_DIR,
  BACKUP_RETENTION_MS,
  BACKUPS_DISABLED,
} = require('./config');

function formatBackupStamp(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function ensureBackupDir() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function pruneOldBackups(now = Date.now()) {
  if (!fs.existsSync(BACKUP_DIR)) return 0;
  let removed = 0;
  for (const name of fs.readdirSync(BACKUP_DIR)) {
    if (!/^database-\d{4}-\d{2}-\d{2}(?:_\d{2}-00-00)?\.(zip|sqlite)$/.test(name)) continue;
    const filePath = path.join(BACKUP_DIR, name);
    const stat = fs.statSync(filePath);
    if (now - stat.mtimeMs <= BACKUP_RETENTION_MS) continue;
    fs.unlinkSync(filePath);
    removed += 1;
  }
  return removed;
}

function runDatabaseBackup() {
  ensureBackupDir();
  const stamp = formatBackupStamp();
  const snapshotPath = path.join(BACKUP_DIR, `database-${stamp}.sqlite`);
  const backupPath = path.join(BACKUP_DIR, `database-${stamp}.zip`);
  if (!fs.existsSync(backupPath)) {
    try {
      db.createBackup(snapshotPath);
      execFileSync('zip', ['-jq', backupPath, snapshotPath], { stdio: 'ignore' });
      console.log(`Created database backup: ${path.relative(APP_ROOT, backupPath)}`);
    } finally {
      if (fs.existsSync(snapshotPath)) fs.unlinkSync(snapshotPath);
    }
  }
  const removed = pruneOldBackups();
  console.log(`Backup retention check complete: removed ${removed} expired database backup(s).`);
}

function runScheduledBackup() {
  try {
    runDatabaseBackup();
  } catch (error) {
    console.error(`Database backup failed: ${error.message || error}`);
  }
}

function scheduleDatabaseBackups() {
  if (BACKUPS_DISABLED) return;
  function nextDay() {
    const now = new Date(), next = new Date(now);
    next.setHours(24, 0, 0, 0);
    const timer = setTimeout(() => { runScheduledBackup(); nextDay(); }, next.getTime() - now.getTime());
    timer.unref();
  }
  nextDay();
}

module.exports = {
  formatBackupStamp,
  pruneOldBackups,
  runDatabaseBackup,
  runScheduledBackup,
  scheduleDatabaseBackups,
};
