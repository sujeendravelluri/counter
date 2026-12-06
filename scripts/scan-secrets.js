import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'data', 'coverage']);
const BINARY = new Set(['.woff2', '.png', '.jpg', '.jpeg', '.webp', '.ico', '.zip', '.db']);
const ENV_FILE = /(^|\/)\.env(\..+)?$/;

const RULES = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['live payment key', /\b(?:sk|rk)_live_[0-9a-zA-Z]{10,}\b|\brzp_live_[0-9a-zA-Z]{10,}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['LLM provider key', /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['hard-coded credential', /\b(?:secret|api[_-]?key|token|passwd|password)\b\s*[:=]\s*['"][^'"\s]{12,}['"]/i, { skipTests: true }],
];

function listFiles(root) {
  try {
    const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    if (out) return { files: out.split('\0').filter(Boolean), mode: 'git index' };
  } catch {
    /* not a git checkout: walk the tree instead */
  }
  const files = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
      } else {
        files.push(path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/'));
      }
    }
  })(root);
  return { files, mode: 'working tree' };
}

export function scan(root = ROOT) {
  const { files, mode } = listFiles(root);
  const findings = [];
  const warnings = [];
  const ignored = fs.existsSync(path.join(root, '.gitignore')) ? fs.readFileSync(path.join(root, '.gitignore'), 'utf8') : '';

  for (const file of files) {
    if (ENV_FILE.test(file) && !file.endsWith('.env.example')) {
      if (mode === 'git index' || !/^\.env$/m.test(ignored)) findings.push({ file, rule: 'environment file would be committed', line: 0 });
      else warnings.push(`${file} exists locally and is ignored by git.`);
      continue;
    }
    if (BINARY.has(path.extname(file)) || /(^|\/)(package-lock\.json)$/.test(file)) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(root, file), 'utf8');
    } catch {
      continue;
    }
    text.split('\n').forEach((line, i) => {
      if (line.includes('scan:allow')) return;
      for (const [rule, re, opts] of RULES) {
        if (opts?.skipTests && /^test\//.test(file)) continue;
        if (re.test(line)) findings.push({ file, rule, line: i + 1 });
      }
    });
  }
  return { findings, warnings, mode, scanned: files.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { findings, warnings, mode, scanned } = scan();
  for (const w of warnings) console.warn(`note: ${w}`);
  if (findings.length) {
    for (const f of findings) console.error(`${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}`);
    console.error(`\n${findings.length} possible secret(s) found.`);
    process.exit(1);
  }
  console.log(`No secrets found in ${scanned} files (${mode}).`);
}
