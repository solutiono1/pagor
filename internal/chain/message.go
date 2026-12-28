package chain

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"fmt"

	"github.com/btcsuite/btcd/btcutil"
	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
)

// messageHash is the standard Bitcoin signed-message digest. Its fixed prefix
// means a message signature can never double as a transaction signature.
func messageHash(message string) []byte {
	const magic = "\x18Bitcoin Signed Message:\n"
	data := []byte(magic)
	if n := len(message); n < 253 {
		data = append(data, byte(n))
	} else {
		data = append(data, 253)
		data = binary.LittleEndian.AppendUint16(data, uint16(n))
	}
	data = append(data, message...)
	first := sha256.Sum256(data)
	second := sha256.Sum256(first[:])
	return second[:]
}

// VerifyMessage reports whether signature is a valid signature of message by
// the key behind a mainnet P2PKH address.
func VerifyMessage(address, message, signature string) error {
	if len(message) > 65535 {
		return fmt.Errorf("message too long")
	}
	raw, err := base64.StdEncoding.DecodeString(signature)
	if err != nil || len(raw) != 65 {
		return fmt.Errorf("malformed signature")
	}
	pub, compressed, err := ecdsa.RecoverCompact(raw, messageHash(message))
	if err != nil {
		return fmt.Errorf("signature does not verify")
	}
	key := pub.SerializeCompressed()
	if !compressed {
		key = pub.SerializeUncompressed()
	}
	var hash [20]byte
	copy(hash[:], btcutil.Hash160(key))
	for _, tokenAware := range []bool{false, true} {
		if encoded, err := EncodeCashaddr(hash, tokenAware); err == nil && encoded == address {
			return nil
		}
	}
	return fmt.Errorf("signature is from a different wallet")
}
