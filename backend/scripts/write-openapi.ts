import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildOpenApiSpec } from '../src/openapi/spec.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const output = path.resolve(here, '../docs/openapi.json')
const serialized = `${JSON.stringify(buildOpenApiSpec(), null, 2)}\n`
const relativeOutput = path.relative(path.dirname(here), output)

if (process.argv.includes('--check')) {
  const existing = await readFile(output, 'utf8').catch(() => null)
  if (existing !== serialized) {
    console.error(`OpenAPI document is out of date: ${relativeOutput}. Run \`npm run openapi\` and commit the result.`)
    process.exitCode = 1
  } else {
    process.stdout.write(`OpenAPI document is in sync (${relativeOutput}).\n`)
  }
} else {
  await mkdir(path.dirname(output), { recursive: true })
  await writeFile(output, serialized, 'utf8')
  process.stdout.write(`OpenAPI document written to ${relativeOutput}\n`)
}
