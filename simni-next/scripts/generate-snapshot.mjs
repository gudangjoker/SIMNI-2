import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

/**
 * GENERATOR SNAPSHOT CODEBASE OTOMATIS
 * 
 * Skrip ini memindai seluruh direktori repositori secara rekursif, membaca setiap
 * berkas source code secara utuh (verbatim), dan menghasilkan berkas SNAPSHOT_CODEBASE.md
 * terkini pada root proyek.
 * 
 * Penggunaan:
 *   npm run snapshot
 *   atau: node scripts/generate-snapshot.mjs
 */

const startTime = Date.now();
const rootDir = process.cwd();
const outputFile = path.join(rootDir, 'SNAPSHOT_CODEBASE.md');
const tempOutputFile = path.join(rootDir, 'SNAPSHOT_CODEBASE.tmp.md');

// Direktori yang diabaikan (cache, build, dependencies, backups)
const IGNORED_DIRS = new Set([
  'node_modules',
  '.next',
  '.git',
  '.turbo',
  'dist',
  'build',
  'coverage',
  '.gemini',
  'simni-next_backup_pra_fase1_20261003_202313'
]);

// Berkas tertentu yang diabaikan (lockfiles besar, temporary files, snapshot itu sendiri)
const IGNORED_FILES = new Set([
  'package-lock.json',
  'tsconfig.tsbuildinfo',
  'SNAPSHOT_CODEBASE.md',
  'SNAPSHOT_CODEBASE.tmp.md'
]);

// Ekstensi binary / media / font yang tidak perlu disertakan sebagai teks
const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.svg',
  '.woff', '.woff2', '.ttf', '.eot', '.jar', '.zip', '.tar', '.gz', '.pdf', '.xlsx', '.xls'
]);

function shouldIgnoreFile(fileName) {
  if (IGNORED_FILES.has(fileName)) return true;
  if (fileName.endsWith('.log')) return true;
  if (fileName.endsWith('.tmp') || fileName.endsWith('.temp')) return true;
  if (fileName.startsWith('.env') && fileName !== '.env.example') return true;
  return false;
}

function getTree(dir, prefix = '') {
  let entries = fs.readdirSync(dir, { withFileTypes: true });
  entries = entries.filter((e) => !IGNORED_DIRS.has(e.name) && !shouldIgnoreFile(e.name));
  entries.sort((a, b) => {
    if (a.isDirectory() === b.isDirectory()) return a.name.localeCompare(b.name);
    return a.isDirectory() ? -1 : 1;
  });

  const lines = [];
  entries.forEach((e, idx) => {
    const isLast = idx === entries.length - 1;
    const branch = isLast ? '└── ' : '├── ';
    const childPrefix = prefix + (isLast ? '    ' : '│   ');
    lines.push(prefix + branch + e.name + (e.isDirectory() ? '/' : ''));
    if (e.isDirectory()) {
      lines.push(...getTree(path.join(dir, e.name), childPrefix));
    }
  });
  return lines;
}

function getAllFiles(dir) {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name) || shouldIgnoreFile(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getAllFiles(fullPath));
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      if (!BINARY_EXTS.has(ext)) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

function getLang(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.ts': return 'typescript';
    case '.tsx': return 'tsx';
    case '.js': return 'javascript';
    case '.mjs': return 'javascript';
    case '.json': return 'json';
    case '.css': return 'css';
    case '.md': return 'markdown';
    case '.html': return 'html';
    case '.yml':
    case '.yaml': return 'yaml';
    case '.sql': return 'sql';
    default: return 'text';
  }
}

function getGitInfo() {
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return { branch, commit };
  } catch {
    return null;
  }
}

console.log('[Snapshot Generator] Memindai repositori...');
const allFiles = getAllFiles(rootDir);
allFiles.sort((a, b) => a.localeCompare(b));

const treeLines = ['simni-next/', ...getTree(rootDir)];
const gitInfo = getGitInfo();
const now = new Date();

// Hitung statistik file & baris kode
let totalLines = 0;
const extensionCount = {};

for (const filePath of allFiles) {
  const ext = path.extname(filePath).toLowerCase() || '(no-ext)';
  extensionCount[ext] = (extensionCount[ext] || 0) + 1;
  const content = fs.readFileSync(filePath, 'utf8');
  totalLines += content.split('\n').length;
}

console.log(`[Snapshot Generator] Terdeteksi ${allFiles.length} berkas teks (${totalLines.toLocaleString()} baris kode total).`);
console.log(`[Snapshot Generator] Menulis snapshot ke ${tempOutputFile}...`);

const outStream = fs.createWriteStream(tempOutputFile, { encoding: 'utf8' });

// 1. Header & Metadata Pembaruan
outStream.write('# SNAPSHOT CODEBASE SIMNI-NEXT\n\n');
outStream.write('> **Status Berkas:** Snapshot dinamis terkini dari seluruh kode sumber proyek.\n');
outStream.write('> Dihasilkan secara otomatis oleh `scripts/generate-snapshot.mjs`.\n\n');

outStream.write('### Metadata Snapshot\n');
outStream.write(`- **Tanggal & Waktu Pembuatan:** ${now.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB (${now.toISOString()})\n`);
if (gitInfo) {
  outStream.write(`- **Git Branch:** \`${gitInfo.branch}\` (Commit: \`${gitInfo.commit}\`)\n`);
}
outStream.write(`- **Total Berkas Sumber:** ${allFiles.length} file\n`);
outStream.write(`- **Total Baris Kode:** ${totalLines.toLocaleString()} baris\n`);
outStream.write('- **Distribusi Ekstensi Berkas:**\n');

const sortedExts = Object.entries(extensionCount).sort((a, b) => b[1] - a[1]);
for (const [ext, count] of sortedExts) {
  outStream.write(`  - \`${ext}\`: ${count} file\n`);
}
outStream.write('\n---\n\n');

// 2. Struktur Pohon Direktori
outStream.write('## 1. STRUKTUR FOLDER REPOSITORI\n\n```text\n');
outStream.write(treeLines.join('\n'));
outStream.write('\n```\n\n---\n\n');

// 3. Source Code Lengkap Utuh
outStream.write('## 2. SOURCE CODE LENGKAP TANPA POTONGAN\n\n');

for (const filePath of allFiles) {
  const relPath = path.relative(rootDir, filePath).replace(/\\/g, '/');
  const lang = getLang(filePath);
  const content = fs.readFileSync(filePath, 'utf8');

  outStream.write(`### File: \`${relPath}\`\n\n`);
  outStream.write(`**Path Direktori:** \`${relPath}\`\n\n`);
  outStream.write('```' + lang + '\n');
  outStream.write(content);
  if (!content.endsWith('\n')) outStream.write('\n');
  outStream.write('```\n\n---\n\n');
}

outStream.end(() => {
  // Ganti file lama secara atomik
  try {
    if (fs.existsSync(outputFile)) {
      fs.unlinkSync(outputFile);
    }
    fs.renameSync(tempOutputFile, outputFile);
  } catch (err) {
    // Fallback copy jika rename lintas drive/partisi (jarang terjadi pada root yang sama)
    fs.copyFileSync(tempOutputFile, outputFile);
    fs.unlinkSync(tempOutputFile);
  }

  const durationMs = Date.now() - startTime;
  const stats = fs.statSync(outputFile);
  const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);

  console.log('====================================================');
  console.log('✅ SNAPSHOT CODEBASE BERHASIL DIPERBARUI!');
  console.log(`📁 Lokasi Output: ${outputFile}`);
  console.log(`📄 Total Berkas : ${allFiles.length} file`);
  console.log(`📝 Total Baris  : ${totalLines.toLocaleString()} baris`);
  console.log(`💾 Ukuran Berkas: ${sizeMb} MB (${stats.size.toLocaleString()} bytes)`);
  console.log(`⏱️ Waktu Proses : ${durationMs} ms`);
  console.log('====================================================');
});
