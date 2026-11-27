// what hypercore-archive should be able to do, one scenario each
// run with: npm test, or HYPERCORE=hypercore npm test to try the same on plain hypercore
// index.js is just hypercore for now, so only the first one passes. the api the others use is a guess (see README.md)
//   core.forks()                every tree this core has seen, [{ fork, length, hash }], also ones a peer kept
//   core.get(index, { hash })   a block of the tree with that root hash
// 0. it still works like a normal hypercore
// 1. the writer truncates and appends, the old fork 0 blocks are still there
// 2. forks() knows fork 0 and fork 1
// 3. a new reader can still get a fork 0 block from the writer
// 4. the writer signs other blocks for lengths it signed already, same fork. a reader that had the first version
//    learns the second one too and can read both
// the freeze (hypercore freezes a core that gets 2 valid trees for the same length) isnt in here yet
const fs = require('fs')
const os = require('os')
const path = require('path')
const b4a = require('b4a')
const Hypercore = require(process.env.HYPERCORE || '..')

const results = []
const dirs = []
main().then(done, err => { console.log('FAILED', err); done() })

async function main () {
  console.log(`${process.env.HYPERCORE || 'hypercore-archive (index.js)'}, hypercore ${require('hypercore/package.json').version}`)
  await drop_in()
  await old_fork()
  await same_fork()
}

async function drop_in () {
  const w = await core()
  await w.append(blocks('a b c'))
  const r = await core(w.key)
  link(w, r)
  await r.update({ wait: true })
  const got = text(await r.get(2))
  show(`0. a reader gets block 2 = ${got}, length ${r.length}`, got === 'c' && r.length === 3)
  await close(w, r)
}

async function old_fork () {
  const w = await core()
  await w.append(blocks('a b c d'))
  const hash = hex(await w.treeHash(4))
  await w.truncate(2)
  await w.append(blocks('x'))
  console.log(`   writer: fork 0 length 4 hash ${hash.slice(0, 8)}, then truncate to 2 and append, now fork ${w.fork} length ${w.length}`)
  const kept = await attempt(() => w.get(2, { hash: b4a.from(hash, 'hex'), timeout: 2000 }))
  show(`1. the writer reads block 2 of fork 0: ${kept}`, kept === 'c')
  const forks = await attempt(() => w.forks())
  show(`2. forks() on the writer: ${forks}`, has(forks, 0, 4, hash) && has(forks, w.fork, w.length))
  const r = await core(w.key)
  link(w, r)
  await r.update({ wait: true })
  const remote = await attempt(() => r.get(2, { hash: b4a.from(hash, 'hex'), timeout: 2000 }))
  show(`3. a new reader reads block 2 of fork 0 from the writer: ${remote}`, remote === 'c')
  await close(w, r)
}

async function same_fork () {
  const w = await core()
  await w.append(blocks('a b c d'))
  const r = await core(w.key)
  const links = link(w, r)
  await r.update({ wait: true })
  await r.download({ start: 0, end: 4 }).done()
  const first = hex(await w.treeHash(4))
  unlink(links)
  await w.truncate(1, { fork: 0 })
  await w.append(blocks('p q r s t'))
  const second = hex(await w.treeHash(6))
  console.log(`   writer: fork 0 length 4 hash ${first.slice(0, 8)}, then truncate to 1 with { fork: 0 } and append, now fork ${w.fork} length ${w.length} hash ${second.slice(0, 8)}`)
  link(w, r)
  await Promise.race([r.update({ wait: true }), sleep(3000)]) // plain hypercore just keeps waiting here, so dont wait forever
  const forks = await attempt(() => r.forks())
  const block = await attempt(() => r.get(3, { hash: b4a.from(second, 'hex'), timeout: 2000 }))
  console.log(`   reader after meeting the writer again: length ${r.length} fork ${r.fork} closed ${r.closed}`)
  show(`4. the reader knows both trees (forks() ${forks}) and reads block 3 of the second one: ${block}`, has(forks, 0, 4, first) && has(forks, 0, 6, second) && block === 's' && !r.closed)
  await close(w, r)
}

/***************************************
HELPERS
***************************************/
async function core (key) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hypercore-archive-'))
  dirs.push(dir)
  const c = new Hypercore(dir, key)
  await c.ready()
  return c
}

// the result as text, or the error message, so a missing api doesnt crash the whole thing
async function attempt (fn) {
  try {
    const value = await fn()
    if (b4a.isBuffer(value)) return text(value)
    return JSON.stringify(value, (k, v) => v && v.type === 'Buffer' ? hex(b4a.from(v.data)).slice(0, 8) : v)
  } catch (err) {
    return 'error, ' + err.message
  }
}

function has (forks, fork, length, hash) {
  try {
    return JSON.parse(forks).some(f => f.fork === fork && f.length === length && (!hash || hash.startsWith(f.hash)))
  } catch {
    return false
  }
}

function link (a, b) {
  const s1 = a.replicate(true)
  const s2 = b.replicate(false)
  s1.pipe(s2).pipe(s1)
  s1.on('error', () => {})
  s2.on('error', () => {})
  return [s1, s2]
}

function unlink (streams) { for (const s of streams) s.destroy() }
async function close (...cores) { for (const c of cores) await c.close().catch(() => {}) }
function blocks (words) { return words.split(' ').map(w => b4a.from(w)) }
function text (buf) { return buf === null ? null : b4a.toString(buf) }
function hex (buf) { return b4a.toString(buf, 'hex') }
function sleep (ms) { return new Promise(resolve => setTimeout(resolve, ms)) }

function show (line, ok) {
  results.push(ok)
  console.log(`${ok ? 'ok    ' : 'NOT ok'} ${line}`)
}

function done () {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  const failed = results.filter(ok => !ok).length
  console.log(`${results.length - failed}/${results.length} ok`)
  process.exit(failed ? 1 : 0)
}
