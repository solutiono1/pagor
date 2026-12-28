import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprintOf, verifyProof, anchorSummary, readCheckedClaim } from './proof-verify.js';

const keyPair = await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
const raw = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', keyPair.publicKey));
const publicKey = typeof btoa === 'function'
  ? btoa(String.fromCharCode(...raw))
  : Buffer.from(raw).toString('base64');
const claim = 'holds at least 3000 for Lender X until 2026-12-31T00:00:00Z';
const signatureBytes = await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, keyPair.privateKey, new TextEncoder().encode(claim));
const signature = typeof btoa === 'function'
  ? btoa(String.fromCharCode(...new Uint8Array(signatureBytes)))
  : Buffer.from(signatureBytes).toString('base64');
const fingerprint = await fingerprintOf(publicKey);

test('valid proof verifies', async () => {
  const proof = { publicKey, signature, claim, signerFingerprint: fingerprint };
  assert.equal(await verifyProof(proof), true);
});

test('tampered claim fails', async () => {
  const proof = { publicKey, signature, claim: claim + ' tampered', signerFingerprint: fingerprint };
  assert.equal(await verifyProof(proof), false);
});

test('fingerprint mismatch fails', async () => {
  const proof = { publicKey, signature, claim, signerFingerprint: '00'.repeat(32) };
  assert.equal(await verifyProof(proof), false);
});

test('anchor text hides the txid until disclosed', () => {
  assert.match(anchorSummary({}), /No on-chain anchor/);
  const hidden = anchorSummary({ anchorCommitment: 'deadbeef' });
  assert.match(hidden, /commits to anchor deadbeef/);
  assert.doesNotMatch(hidden, /abc/);
  const shown = anchorSummary({ anchorCommitment: 'deadbeef', revealed: true, anchor: { txid: 'abc', vout: 1, amount: 100 } });
  assert.match(shown, /abc output 1/);
});

test('facts come only from a real checked claim', () => {
  const claim = 'Pagor checked the Bitcoin Cash chain on 2026-12-28T10:00:00Z. The person making this statement signed with a wallet that held at least 150000000 sats, confirmed. Valid until 2027-01-27T10:00:00Z. Made for: "Lender \\"X\\" é"';
  const facts = readCheckedClaim(claim);
  assert.equal(facts.sats, 150000000);
  assert.equal(facts.subject, 'Lender "X" é');
  assert.equal(facts.expiresAt.toISOString(), '2027-01-27T10:00:00.000Z');
  assert.equal(readCheckedClaim('holds at least 5 for ' + claim + ' until 2027'), null);
  assert.equal(readCheckedClaim(claim + ' extra'), null);
  assert.equal(readCheckedClaim(undefined), null);
});

// Made by the Go server with a throwaway key. Its key contains "_", which only
// appears in URL-safe base64.
test('a statement exactly as the server issues it verifies', async () => {
  const proof = {
    publicKey: '1zBIOuibueeRsMx6Gg9MacLW6oz53iuxogWxnJ_2G64',
    signerFingerprint: 'cd54afb34149dd28537d24f37c905516ad572c1dfa793f191bae5ef58043f93e',
    signature: 'LsLKBbe7iTjJmPsOlkX9vttKRbzoA2S8ZfjRNm8Nv39jcC0xhbecFZ1BD3jJpmiaHxCrb67cD2wa0YwCaOypBQ',
    claim: "Pagor checked the Bitcoin Cash chain on 2026-12-28T05:52:02Z. The person making this statement signed with a wallet that held at least 1000000 sats, confirmed. Valid until 2027-01-27T05:52:02Z. Made for: \"Lender \\\"X\\\" é\""
  };
  assert.equal(await verifyProof(proof), true);
  assert.equal(await verifyProof({ ...proof, claim: proof.claim.replace('1000000', '9000000') }), false);
});
