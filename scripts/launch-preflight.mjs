import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

/** @type {{ name: string, command: string, args: string[] }[]} */
const steps = [
  { name: 'Working-tree secret scan', command: 'npm', args: ['run', 'security:scan'] },
  { name: 'OpenAPI contract sync', command: 'npm', args: ['--prefix', 'backend', 'run', 'openapi:check'] },
  { name: 'Backend typecheck', command: 'npm', args: ['--prefix', 'backend', 'run', 'typecheck'] },
  { name: 'Backend lint', command: 'npm', args: ['--prefix', 'backend', 'run', 'lint'] },
  { name: 'Frontend lint', command: 'npm', args: ['run', 'lint'] },
  { name: 'Frontend CSP regression', command: 'npm', args: ['run', 'test', '--', 'tests/frontendCsp.test.ts'] },
  { name: 'Frontend typecheck and build', command: 'npm', args: ['run', 'build'] },
  { name: 'Built frontend CSP check', command: process.execPath, args: ['scripts/check-built-csp.mjs'] },
]

const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
const useNpmCli = existsSync(npmCli)
let failed = false

for (const step of steps) {
  console.log(`\n=== ${step.name} ===`)
  const isNpm = step.command === 'npm'
  const command = isNpm && useNpmCli ? process.execPath : step.command
  const args = isNpm && useNpmCli ? [npmCli, ...step.args] : step.args
  const result = spawnSync(command, args, { stdio: 'inherit', shell: !useNpmCli })
  if (result.error || result.status !== 0) {
    failed = true
    console.error(`${step.name} FAILED`)
  }
}

if (failed) {
  console.error('\nLaunch preflight FAILED. See the failing step above.')
  process.exitCode = 1
} else {
  console.log('\nLaunch preflight passed for local checks only.')
  console.log('This does NOT verify infrastructure, delivery, backups, restore, or production readiness.')
}
