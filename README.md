# hypercore-archive
hypercore with an extension to keep and replicate all fork branches too

a drop in for `hypercore`, it calls `require('hypercore')` and extends it, so it can be used anywhere a hypercore is used. a hypercore patch only if it cant work without one, and then an upstream PR, but only once the tests here pass for every scenario. **not built yet**, `index.js` is plain hypercore for now and `npm test` shows whats missing

## what it should guarantee

- **nothing a writer ever signed gets lost.** hypercore keeps only the current fork. after a truncate the old blocks are gone from storage, and a peer only gets blocks of the fork it is on (`_getProof` in hypercore `lib/replicator.js`). so a writer whose key gets stolen or misused can make the history unreadable, a removed autobase indexer that truncates its own input core (fork 1) breaks every new peer that wants to apply from genesis (p2p-news-app `docs/removed-indexer-check.js`). here every tree stays readable and replicates under its root hash
- **a second tree for the same length doesnt break the core.** a writer can also sign other blocks for lengths it signed already on the same fork (`truncate(1, { fork: 0 })`). hypercore then either never takes the new tree (a reader with the first one just stays where it is, scenario 4) or freezes the core and closes it when it gets both (`checkConflict` in `lib/core.js`). here both are kept, each under its own root hash
- **anyone can find every tree.** a peer can ask which forks, lengths and root hashes exist, so something on top (like an autobase successor whose prologue has one of the root hashes) can pick the right one and replicate it
- what it does **not** do, decide which tree is the right one. thats for the layer on top. it also doesnt make a misused key safe, it only keeps the evidence

<details><summary>the idea</summary>

if fork 0 had length 50 and fork 1 truncated to 20 and added 5, u could replicate fork 0 with range 20 to 50 and fork 1 with 20 to 25 and it would be fine. if an attacker signs block 15 on fork 0 again with other data, fork 0 + block 15 exists twice with different root hashes, a successor core can store both under their root hash and u could replicate either. the replication protocol gets lookups to learn about all forks, lengths and root hashes that exist ([worklog-57 thread](https://discord.com/channels/859134561018839060/1572639110693388403/1575558369459306576))

</details>

## api (proposal)

```js
const Hypercore = require('hypercore-archive')   // same constructor and options as hypercore
const core = new Hypercore(dir, key)
await core.forks()                // every tree this core has seen, [{ fork, length, hash }], also the ones a peer kept
await core.get(2, { hash })       // block 2 of the tree with that root hash, from storage or from a peer that has it
```

everything else is plain hypercore

## the scenarios

`npm test` runs `test/scenarios.js` against `index.js`, `HYPERCORE=hypercore npm test` runs it on plain hypercore (11.40.3). right now both look the same, only the first one works

0. it still works like a normal hypercore
1. the writer truncates and appends, the old fork 0 blocks are still there. on hypercore `get(2)` just gives the new block
2. `forks()` knows about fork 0 and fork 1. hypercore has nothing like it
3. a new reader can still get a fork 0 block from the writer. on hypercore it gets the new block
4. the writer signs other blocks for lengths it signed already, same fork. the reader that had the first version learns the second one and can read both. on hypercore the reader just stays where it was, `update({ wait: true })` keeps waiting and theres no error

the freeze isnt a scenario yet. with 2 peers it didnt happen, with autobase and more peers it did (p2p-news-app `docs/same-fork-check.js`). hypercore only checks for it on a proof the other side sends without being asked (`request === 0` with an upgrade from 0, `_handleData` in `lib/replicator.js`), i still have to find out when that gets sent
