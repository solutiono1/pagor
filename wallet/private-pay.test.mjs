import test from 'node:test';
import assert from 'node:assert/strict';
import { binToHex, createVirtualMachineBCH, decodeTransaction, hexToBin, secp256k1 } from '@bitauth/libauth';
import { p2pkhBytecode } from './p2pkh.js';
import { buildPayroll, collectPieces, decodePayCode, findPieces, isPayCode, payCodeFromPrivateKey, planPayroll, transactionId } from './private-pay.js';

const key = (n) => new Uint8Array(32).fill(n);
const pub = (k) => secp256k1.derivePublicKeyCompressed(k);
const payer = key(9);
const [ada, bob, cyd, stranger] = [key(1), key(2), key(3), key(4)];
const coin = (n, value) => ({ tx_hash: String(n).padStart(64, '0'), tx_pos: 0, value });
const rows = [
  { payCode: payCodeFromPrivateKey(ada), amount: 1230000 },
  { payCode: payCodeFromPrivateKey(bob), amount: 450000 },
  { payCode: payCodeFromPrivateKey(cyd), amount: 777001 }
];
const build = (extra = {}) => buildPayroll({ rows, utxos: [coin(1, 2000000), coin(2, 1500000)], privateKey: payer, publicKey: pub(payer), ...extra });
const vmAccepts = (rawTx, sourceOutputs) => createVirtualMachineBCH().verify({ transaction: decodeTransaction(hexToBin(rawTx)), sourceOutputs });

test('pay codes round trip and catch typos', () => {
  const code = payCodeFromPrivateKey(ada);
  assert.deepEqual(decodePayCode(' ' + code.toUpperCase() + ' '), pub(ada));
  const typo = code.slice(0, 20) + (code[20] === 'a' ? 'b' : 'a') + code.slice(21);
  assert.throws(() => decodePayCode(typo), /typo/);
  assert.throws(() => decodePayCode(code.slice(0, -1)), /complete/);
  assert.equal(isPayCode('bitcoincash:qq'), false);
});

test('each person finds exactly their own pay and nobody else can find any', () => {
  const run = build();
  assert.equal(findPieces(run.rawTx, ada).total, 1230000n);
  assert.equal(findPieces(run.rawTx, bob).total, 450000n);
  assert.equal(findPieces(run.rawTx, cyd).total, 780000n, 'rounded up, never down');
  assert.equal(findPieces(run.rawTx, stranger).pieces.length, 0);
  assert.equal(findPieces(run.rawTx, payer).pieces.length, 0);
  const seen = [ada, bob, cyd].flatMap((k) => findPieces(run.rawTx, k).pieces.map((p) => p.vout));
  assert.equal(new Set(seen).size, run.pieces);
});

test('the public transaction shows no pay code, known address or salary-sized output', () => {
  const run = build();
  const outputs = decodeTransaction(hexToBin(run.rawTx)).outputs;
  for (const person of [ada, bob, cyd]) {
    assert.equal(run.rawTx.includes(binToHex(pub(person))), false);
    assert.equal(outputs.some((o) => binToHex(o.lockingBytecode) === binToHex(p2pkhBytecode(pub(person)))), false);
  }
  for (const amount of [1230000n, 450000n, 780000n]) assert.equal(outputs.some((o) => o.valueSatoshis === amount), false);
  assert.equal(new Set(outputs.map((o) => binToHex(o.lockingBytecode))).size, outputs.length, 'no address is reused');
});

test('two runs to the same people share no addresses', () => {
  const scripts = (run) => decodeTransaction(hexToBin(run.rawTx)).outputs.slice(0, run.pieces).map((o) => binToHex(o.lockingBytecode));
  const first = new Set(scripts(build()));
  assert.equal(scripts(build()).some((s) => first.has(s)), false);
});

test('the BCH VM accepts the payroll and the collection', () => {
  const run = build();
  assert.equal(vmAccepts(run.rawTx, run.sourceOutputs), true);
  const spent = run.sourceOutputs.reduce((s, o) => s + o.valueSatoshis, 0n);
  const made = decodeTransaction(hexToBin(run.rawTx)).outputs.reduce((s, o) => s + o.valueSatoshis, 0n);
  assert.equal(spent - made, run.fee);
  assert.ok(run.fee >= BigInt(run.rawTx.length / 2), 'meets the 1 sat/byte relay minimum');
  assert.ok(run.fee < BigInt(run.rawTx.length / 2) * 2n);

  const moved = collectPieces({ rawTx: run.rawTx, privateKey: ada, lockingBytecode: p2pkhBytecode(pub(ada)) });
  assert.equal(vmAccepts(moved.rawTx, moved.sourceOutputs), true);
  assert.ok(moved.fee >= BigInt(moved.rawTx.length / 2));
  assert.equal(moved.received + moved.fee, 1230000n);
  assert.throws(() => collectPieces({ rawTx: run.rawTx, privateKey: stranger, lockingBytecode: p2pkhBytecode(pub(stranger)) }), /Nothing/);
});

test('no piece is larger than the lowest paid person could receive', () => {
  const plan = planPayroll([50000000, 3000000, 12000000]);
  assert.equal(plan.sharedSizes, true);
  assert.ok(plan.pieces.flat().every((size) => size <= 2000000n));
  plan.pieces.forEach((list, i) => assert.equal(list.reduce((a, b) => a + b, 0n), plan.rounded[i]));
});

test('very uneven pay raises the piece size instead of the transaction size', () => {
  const plan = planPayroll([10000, 900000000000]);
  assert.equal(plan.sharedSizes, false);
  assert.ok(plan.pieces.flat().length <= 400);
  assert.throws(() => planPayroll(Array(401).fill(10000)), /Too many/);
});

test('the largest possible run stays under the relay size limit', () => {
  const many = Array.from({ length: 400 }, () => ({ payCode: rows[0].payCode, amount: 10000 }));
  const run = buildPayroll({ rows: many, utxos: [coin(1, 10000000)], privateKey: payer, publicKey: pub(payer) });
  assert.ok(run.rawTx.length / 2 < 100000);
  assert.ok(run.fee >= BigInt(run.rawTx.length / 2));
  assert.equal(findPieces(run.rawTx, ada).pieces.length, 400);
  const moved = collectPieces({ rawTx: run.rawTx, privateKey: ada, lockingBytecode: p2pkhBytecode(pub(ada)) });
  assert.ok(moved.rawTx.length / 2 < 100000);
});

test('a rebuilt run conflicts with the first attempt, and shortfalls are refused', () => {
  const first = build();
  const second = build({ utxos: [coin(1, 2000000), coin(2, 1500000), coin(3, 9000000)], mustSpend: first.spent });
  const inputs = decodeTransaction(hexToBin(second.rawTx)).inputs.map((i) => binToHex(i.outpointTransactionHash.slice().reverse()));
  assert.ok(inputs.includes(first.spent.tx_hash));
  assert.throws(() => build({ mustSpend: coin(8, 1) }), /not available/);
  assert.throws(() => build({ utxos: [coin(1, 2000000)] }), /Not enough/);
  assert.equal(transactionId(first.rawTx), first.txid);
});
