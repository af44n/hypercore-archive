// can a core be written with a key that never goes into hypercore? plain hypercore 11, the same thing
// hypercore-archive wants (README.md, "signing outside")
// run with: node test/outside-signing.js
// the core is made from a manifest that only has the signers public key. blocks go into a named session first, its
// signable() is signed outside (here a keypair the core never sees, in real life a browser extension or a device),
// wrapped like hypercore wraps a signature for a manifest core, and commit() takes it. a reader that only has the key
// checks it. the wrapping uses hypercore/lib/multisig (not exported, hyper-multisig uses it the same way)
const fs = require('fs')
const os = require('os')
const path = require('path')
const b4a = require('b4a')
const crypto = require('hypercore-crypto')
const Hypercore = require('hypercore')
const { assemble } = require('hypercore/lib/multisig')

const results = []
const dirs = []
let finished = false
process.on('beforeExit', () => { if (!finished) { console.log('NOT ok the check stopped before the end'); process.exitCode = 1 } })
main().then(done, err => { console.log('FAILED', err); results.push(false); done() })

async function main () {
  console.log(`hypercore ${require('hypercore/package.json').version}`)
  const outside = crypto.keyPair() // stays outside, the core only gets the public key
  const manifest = { version: 1, quorum: 1, signers: [{ signature: 'ed25519', publicKey: outside.publicKey }] }
  // only the public key goes in, without it hypercore makes a keypair of its own (not a signer of this manifest)
  const core = new Hypercore(tmp(), { manifest, keyPair: { publicKey: outside.publicKey } })
  await core.ready()
  show('1. the core has no secret key, its not writable on its own', !core.writable && !core.keyPair.secretKey)
  const refused = await core.append(b4a.from('a')).then(() => 'appended', err => err.code)
  show(`2. control, a plain append is refused (${refused})`, refused === 'SESSION_NOT_WRITABLE' && core.length === 0)

  const batch = core.session({ name: 'outside' })
  await batch.append([b4a.from('a'), b4a.from('b')])
  const signable = await batch.signable()
  const wrong = crypto.keyPair()
  const bad = await core.commit(batch, { signature: wrap(crypto.sign(signable, wrong.secretKey)) }).then(r => r ? 'committed' : 'null', err => err.code || err.message)
  show(`3. control, a signature from another key is refused (${bad})`, bad === 'INVALID_SIGNATURE' && core.length === 0)
  const good = await core.commit(batch, { signature: wrap(crypto.sign(signable, outside.secretKey)) })
  show('4. signed outside, commit takes it and the core has both blocks', !!good && core.length === 2)
  await batch.close()

  const reader = new Hypercore(tmp(), core.key)
  await reader.ready()
  const s1 = core.replicate(true)
  const s2 = reader.replicate(false)
  s1.pipe(s2).pipe(s1)
  const block = await reader.get(1, { timeout: 10000 }).then(b => b4a.toString(b), err => err.code)
  show(`5. a reader with only the key gets and checks the blocks ("${block}")`, block === 'b')
  s1.destroy(); s2.destroy()
  await reader.close()
  await core.close()
  finished = true
}

// a manifest core with one signer takes the signature wrapped, like Verifier.sign in hypercore lib/verifier.js does
function wrap (signature) { return assemble([{ signer: 0, signature, patch: 0, nodes: null }]) }

function tmp () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-signing-'))
  dirs.push(dir)
  return dir
}

function show (text, ok) {
  results.push(ok)
  console.log(`${ok ? 'ok    ' : 'NOT ok'} ${text}`)
}

function done () {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  process.exit(results.length && results.every(Boolean) ? 0 : 1)
}
