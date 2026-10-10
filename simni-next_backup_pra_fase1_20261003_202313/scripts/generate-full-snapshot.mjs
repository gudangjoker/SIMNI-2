import fs from 'fs';
import path from 'path';

const ROOT_DIR = process.cwd();
const OUTPUT_FILE = path.join(ROOT_DIR, 'SNAPSHOT_CODEBASE.md');

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.next',
  '.git',
  '.turbo',
  '.idea',
  '.vscode'
]);

const EXCLUDED_FILES = new Set([
  'SNAPSHOT_CODEBASE.md',
  '.DS_Store'
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico',
  '.xlsx', '.xls', '.pdf', '.woff', '.woff2', '.ttf', '.eot',
  '.tsbuildinfo', '.zip', '.tar', '.gz'
]);

function getLanguage(ext, filename) {
  if (filename.startsWith('.env')) return 'shell';
  if (filename === '.gitignore' || filename === '.npmignore') return 'text';
  switch (ext.toLowerCase()) {
    case '.ts': return 'typescript';
    case '.tsx': return 'tsx';
    case '.js':
    case '.mjs':
    case '.cjs': return 'javascript';
    case '.jsx': return 'jsx';
    case '.json': return 'json';
    case '.css': return 'css';
    case '.scss': return 'scss';
    case '.html': return 'html';
    case '.md': return 'markdown';
    case '.svg': return 'xml';
    case '.yml':
    case '.yaml': return 'yaml';
    case '.sh': return 'bash';
    default: return 'text';
  }
}

function getAllFiles(dir, base = '') {
  let results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  // Sort: directories first, then files alphabetically
  entries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = base ? `${base}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      results.push({ type: 'dir', name: entry.name, relPath, fullPath });
      results = results.concat(getAllFiles(fullPath, relPath));
    } else {
      if (EXCLUDED_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name);
      const isBinary = BINARY_EXTENSIONS.has(ext.toLowerCase());
      results.push({ type: 'file', name: entry.name, relPath, fullPath, ext, isBinary });
    }
  }

  return results;
}

function generateAsciiTree(dir, prefix = '', isRoot = true) {
  let lines = [];
  if (isRoot) {
    lines.push('simni-next/');
  }

  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => !EXCLUDED_DIRS.has(e.name) && !EXCLUDED_FILES.has(e.name))
    .sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });

  entries.forEach((entry, idx) => {
    const isLast = idx === entries.length - 1;
    const branch = isLast ? '└── ' : '├── ';
    const nextPrefix = prefix + (isLast ? '    ' : '│   ');

    lines.push(`${prefix}${branch}${entry.name}${entry.isDirectory() ? '/' : ''}`);

    if (entry.isDirectory()) {
      const subLines = generateAsciiTree(path.join(dir, entry.name), nextPrefix, false);
      lines = lines.concat(subLines);
    }
  });

  return lines;
}

async function main() {
  console.log('🚀 Memulai pembuatan snapshot codebase lengkap...');
  const startTime = Date.now();

  const allItems = getAllFiles(ROOT_DIR);
  const fileItems = allItems.filter(i => i.type === 'file');

  console.log(`📁 Ditemukan total ${fileItems.length} berkas yang akan dimasukkan ke dalam snapshot.`);

  const treeLines = generateAsciiTree(ROOT_DIR);
  const treeText = treeLines.join('\n');

  const nowIso = new Date().toISOString();

  let md = '';
  md += '# 📦 SNAPSHOT SOURCE CODE LENGKAP PROYEK SIMNI-NEXT\n\n';
  md += `**Root Directory:** \`${ROOT_DIR}\`\n`;
  md += `**Waktu Pembuatan Snapshot:** \`${nowIso}\`\n`;
  md += `**Total File Tercakup:** \`${fileItems.length} file\`\n`;
  md += `**Status Arsitektur:** \`Master Implementation & Remediation Plan (Fase 0 - 7 Complete)\`\n\n`;
  md += '---\n\n';
  md += '## 🌳 1. Struktur Folder & Hirarki Direktori Proyek\n\n';
  md += '```text\n';
  md += treeText;
  md += '\n```\n\n';
  md += '---\n\n';
  md += '## 📄 2. Kode Lengkap Seluruh Berkas Sumber (Tanpa Potongan / Tanpa Ringkasan)\n\n';

  let count = 0;
  for (const file of fileItems) {
    count++;
    if (count % 25 === 0 || count === fileItems.length) {
      console.log(`  -> Memproses file ${count}/${fileItems.length}: ${file.relPath}`);
    }

    md += `### ${file.name}\n`;
    md += `**Path Direktori:** \`${file.relPath}\`\n\n`;

    if (file.isBinary) {
      const stats = fs.statSync(file.fullPath);
      md += `> [!NOTE]\n`;
      md += `> Berkas ini merupakan data biner (${file.ext}). Ukuran: ${stats.size} bytes.\n\n`;
    } else {
      try {
        const content = fs.readFileSync(file.fullPath, 'utf8');
        const lang = getLanguage(file.ext, file.name);
        md += '```' + lang + '\n';
        md += content;
        if (!content.endsWith('\n')) {
          md += '\n';
        }
        md += '```\n\n';
      } catch (err) {
        md += `> [!WARNING]\n`;
        md += `> Gagal membaca isi berkas sebagai teks: ${err.message}\n\n`;
      }
    }

    md += '---\n\n';
  }

  console.log(`💾 Menulis snapshot ke ${OUTPUT_FILE}...`);
  fs.writeFileSync(OUTPUT_FILE, md, 'utf8');

  const totalLines = md.split('\n').length;
  const sizeMb = (Buffer.byteLength(md, 'utf8') / (1024 * 1024)).toFixed(2);
  const duration = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log(`✨ Snapshot selesai dalam ${duration}s!`);
  console.log(`📊 Statistik Snapshot:`);
  console.log(`   - Total Berkas : ${fileItems.length} file`);
  console.log(`   - Total Baris  : ${totalLines.toLocaleString()} baris`);
  console.log(`   - Ukuran File  : ${sizeMb} MB`);
}

main().catch(err => {
  console.error('Error fatal generating snapshot:', err);
  process.exit(1);
});
