import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const scanRoots = ['src', 'backend/src', 'backend/scripts', 'backend/migrations', 'e2e', '.github']
const scanFiles = [
  '.env.example',
  'package.json',
  'backend/.env.example',
  'backend/docker-compose.yml',
  'backend/drizzle.config.ts',
  'backend/package.json',
  'vite.config.ts',
  'vitest.config.ts',
  'playwright.config.ts',
]
const skipDirectories = new Set(['node_modules', 'dist', 'test-results', '.git'])
const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.json', '.sql', '.yml', '.yaml', '.md', '.example'])

const rules = [
  { name: 'live-stripe-key', pattern: /(?:sk|pk)_live_[A-Za-z0-9]{16,}/ },
  { name: 'google-api-key', pattern: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'aws-access-key-id', pattern: /AKIA[0-9A-Z]{16}/ },
  { name: 'github-personal-token', pattern: /ghp_[A-Za-z0-9]{36}/ },
  { name: 'slack-token', pattern: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'private-key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  {
    name: 'database-url-with-password',
    pattern: /postgres(?:ql)?:\/\/[^:\s]+:(?!change-me|replace-with|placeholder|example|test)[^@\s]+@/i,
  },
  { name: 'hardcoded-password-literal', pattern: /\bpassword\s*[:=]\s*['"][A-Za-z0-9!@#$%^&*()_+=:;,.<>?|~-]{8,}['"]/i },
]

async function collectFiles() {
  const files = []

  for (const relativeRoot of scanRoots) {
    const absoluteRoot = path.join(root, relativeRoot)
    let entries
    try {
      entries = await readdir(absoluteRoot, { withFileTypes: true })
    } catch {
      continue
    }

    const pending = [...entries.map((entry) => ({ entry, directory: absoluteRoot }))]
    while (pending.length > 0) {
      const { entry, directory } = pending.pop()
      const absolutePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (!skipDirectories.has(entry.name)) {
          const children = await readdir(absolutePath, { withFileTypes: true })
          pending.push(...children.map((child) => ({ entry: child, directory: absolutePath })))
        }
        continue
      }
      if (sourceExtensions.has(path.extname(entry.name))) {
        files.push(absolutePath)
      }
    }
  }

  for (const relativeFile of scanFiles) {
    files.push(path.join(root, relativeFile))
  }

  return [...new Set(files)]
}

const findings = []
for (const file of await collectFiles()) {
  let content
  try {
    content = await readFile(file, 'utf8')
  } catch {
    continue
  }

  for (const [index, line] of content.split(/\r?\n/).entries()) {
    for (const rule of rules) {
      if (rule.pattern.test(line)) {
        findings.push({
          file: path.relative(root, file).replaceAll('\\', '/'),
          line: index + 1,
          rule: rule.name,
        })
      }
    }
  }
}

function addHistoryFindings() {
  const historyFlag = process.argv.includes('--history') || process.argv.includes('--all')
  if (!historyFlag) {
    console.log('Git history scan not requested.')
    return
  }

  if (!existsSync(path.join(root, '.git'))) {
    console.log('Git history scan SKIPPED (no .git metadata); history is not evidenced.')
    return
  }

  const result = spawnSync(
    'git',
    ['-C', root, 'log', '--all', '-p', '--no-color', '--no-ext-diff'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  if (result.status !== 0 || result.error) {
    findings.push({ file: 'git-history', line: 0, rule: 'git-history-scan-unavailable' })
    return
  }

  for (const [index, line] of (result.stdout ?? '').split(/\r?\n/).entries()) {
    for (const rule of rules) {
      if (rule.pattern.test(line)) {
        findings.push({ file: 'git-history', line: index + 1, rule: `history:${rule.name}` })
      }
    }
  }
}

addHistoryFindings()

if (findings.length > 0) {
  console.error('Secret scan failed:')
  for (const finding of findings) {
    console.error(`- ${finding.file}:${finding.line} (${finding.rule})`)
  }
  process.exitCode = 1
} else {
  console.log(`Secret scan passed (${rules.length} rules).`)
}
