import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'

const [, , command, stage] = process.argv
if (!/^pr-[1-9]\d*$/.test(stage)) throw new Error('Expected a stage such as pr-42')

const key = process.env.BINGO_PREVIEW_SECRET
if (!key || key.length < 32) throw new Error('Set BINGO_PREVIEW_SECRET to a long random value')
delete process.env.BINGO_PREVIEW_SECRET

const derive = (purpose) => createHmac('sha256', key).update(`${stage}/${purpose}`).digest('hex')
const credentials = {
  BINGO_CALLER_PIN: String(parseInt(derive('caller').slice(0, 12), 16) % 100000000).padStart(8, '0'),
  BINGO_INVITE_CODE: derive('invite').slice(0, 12),
  BINGO_ADMIN_KEY: derive('admin'),
  BINGO_SESSION_SECRET: derive('session'),
}

if (command === 'deploy' && process.env.GITHUB_ACTIONS === 'true') {
  for (const value of Object.values(credentials)) console.log(`::add-mask::${value}`)
  execFileSync('pnpm', ['exec', 'alchemy', 'deploy', '--stage', stage, '--yes'], {
    env: { ...process.env, ...credentials },
    stdio: 'inherit',
  })
} else if (command === 'access' && !process.env.CI && process.stdout.isTTY) {
  console.log('Room code:', credentials.BINGO_INVITE_CODE)
  console.log('Admin key:', credentials.BINGO_ADMIN_KEY)
  console.log('Caller PIN:', credentials.BINGO_CALLER_PIN)
} else {
  throw new Error('Use deploy in GitHub Actions or access in a private local terminal')
}
