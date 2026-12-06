# hypercore-archive, how it could work (proposal, nothing built yet)

what it guarantees and the api are in [README.md](README.md), the scenarios in `test/scenarios.js`. this is how it could work inside.

## starting from a manifest

- every core is made from a manifest (the `manifest` option of hypercore), one signer or many with a quorum, like hyper-multisig does. the key is the hash of the manifest (`Hypercore.key(manifest)`), so it doesnt matter on which device a core gets created

## signing outside

- the keypair never has to be in corestore or hypercore. hypercore 11 already gives what to sign (`signable(length, fork)`) and takes a signature made outside (`append(blocks, { signature })`)
- so a signer outside (a browser extension, another device, the other signers of a multisig) gets the signable, signs it, and the blocks go in with that signature
- `test/outside-signing.js` shows it on plain hypercore 11. the core only gets the public key, the blocks go into a named session first, its `signable()` gets signed outside, and `commit(session, { signature })` takes it. a signature from another key is refused, a reader with only the key reads the blocks
- 2 things to know. without the public key hypercore makes a keypair of its own, its not a signer of the manifest but the core says its writable. and for a manifest core the signature has to be wrapped like hypercore wraps it (`assemble` from `hypercore/lib/multisig`, not exported, hyper-multisig uses it the same way)

## keeping every tree

- a truncate or a second tree for a length doesnt replace anything. the old blocks and tree nodes stay, stored under their fork and root hash (scenarios 1 and 4)
- a copy that gets a second tree for a length keeps both and keeps serving, where hypercore freezes it (scenario 5)
- after a same fork rewrite the writer drops the old tree nodes it has cached, so a new reader gets proofs of the new tree (scenario 6)

## finding every tree

- `forks()` lists every tree a core knows, `[{ fork, length, hash }]`. peers tell each other theirs over the replication, so a tree only one peer kept can still be found (scenarios 2 and 3)
- `get(index, { hash })` reads a block of one tree, `checkout({ hash })` gives a session on it, so something on top can try a branch and move to another one

## what it doesnt do

- decide which tree is the real one. thats the layer on top, [autocore](https://github.com/af44n/p2p-news-app/blob/8100412ca8f873f2f76e1f6a4b08a19ca57cf2a2/lib/node_modules/autocore/DESIGN.md) for example

## open questions

- how much storage the old trees take, and if they can ever be dropped
