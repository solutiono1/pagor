package chain

import (
	"fmt"
	"strings"
)

const cashCharset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"

var cashGen = [5]uint64{0x98f2bc8e61, 0x79b76d99e2, 0xf33e5fb3c4, 0xae2eabe2a8, 0x1e4f43e470}

func polymod(values []byte) uint64 {
	c := uint64(1)
	for _, v := range values {
		c0 := c >> 35
		c = ((c & 0x07ffffffff) << 5) ^ uint64(v)
		for i, g := range cashGen {
			if (c0>>uint(i))&1 == 1 {
				c ^= g
			}
		}
	}
	return c
}

func prefixExpand(prefix string) []byte {
	out := make([]byte, 0, len(prefix)+1)
	for i := 0; i < len(prefix); i++ {
		out = append(out, prefix[i]&31)
	}
	return append(out, 0)
}

func convertBits(data []byte, from, to uint, pad bool) ([]byte, error) {
	var acc uint32
	var bits uint
	out := []byte{}
	maxv := uint32(1<<to) - 1
	for _, v := range data {
		if uint32(v)>>from != 0 {
			return nil, fmt.Errorf("invalid data for %d-bit conversion", from)
		}
		acc = (acc << from) | uint32(v)
		bits += from
		for bits >= to {
			bits -= to
			out = append(out, byte((acc>>bits)&maxv))
		}
	}
	if pad {
		if bits > 0 {
			out = append(out, byte((acc<<(to-bits))&maxv))
		}
	} else if bits >= from || ((acc<<(to-bits))&maxv) != 0 {
		return nil, fmt.Errorf("invalid padding")
	}
	return out, nil
}

// EncodeCashaddr builds a mainnet P2PKH cashaddr from a 20-byte pubkey hash.
// version 0 = P2PKH; token-aware addresses use version 8 prefix bits variant.
func EncodeCashaddr(hash20 [20]byte, tokenAware bool) (string, error) {
	return EncodeCashaddrForNetwork(hash20, "bitcoincash", tokenAware)
}

// EncodeCashaddrForNetwork builds a P2PKH cashaddr for an explicit network prefix.
func EncodeCashaddrForNetwork(hash20 [20]byte, prefix string, tokenAware bool) (string, error) {
	version := byte(0)
	if tokenAware {
		version = 16 // 0x10 -> first 5-bit group = 2 ('z'), token-aware P2PKH
	}
	withVersion := append([]byte{version}, hash20[:]...)
	data5, err := convertBits(withVersion, 8, 5, true)
	if err != nil {
		return "", err
	}
	payload := append([]byte{}, data5...)
	expanded := append(prefixExpand(prefix), payload...)
	expanded = append(expanded, make([]byte, 8)...)
	mod := polymod(expanded) ^ 1
	for i := 0; i < 8; i++ {
		payload = append(payload, byte((mod>>uint(5*(7-i)))&31))
	}
	addr := prefix + ":"
	for _, v := range payload {
		if int(v) >= len(cashCharset) {
			return "", fmt.Errorf("bad charset index")
		}
		addr += string(cashCharset[v])
	}
	return addr, nil
}

// ValidCashaddr checks the network prefix, character set, checksum, and
// payload structure of a standard CashAddress. It does not require the
// address to be P2PKH, but it does require the decoded payload to be a
// well-formed version byte followed by a hash of the length that version
// byte declares (per the CashAddr spec). The checksum alone is not enough:
// a payload with zero data symbols (only the 8 checksum symbols) satisfies
// the checksum equation trivially and would otherwise pass as "valid" while
// encoding no usable hash at all.
func ValidCashaddr(address string) bool {
	parts := strings.SplitN(strings.TrimSpace(address), ":", 2)
	if len(parts) != 2 {
		return false
	}
	prefix, payload := parts[0], parts[1]
	if prefix != "bitcoincash" && prefix != "bchtest" {
		return false
	}
	if len(payload) < 8 {
		return false
	}
	values := make([]byte, len(payload))
	for i := 0; i < len(payload); i++ {
		index := strings.IndexByte(cashCharset, payload[i])
		if index < 0 {
			return false
		}
		values[i] = byte(index)
	}
	expanded := append(prefixExpand(prefix), values...)
	if polymod(expanded) != 1 {
		return false
	}
	decoded, err := convertBits(values[:len(values)-8], 5, 8, false)
	if err != nil || len(decoded) == 0 {
		return false
	}
	version := decoded[0]
	if version&0x80 != 0 {
		return false
	}
	var hashLen int
	switch version & 0x07 {
	case 0:
		hashLen = 20
	case 1:
		hashLen = 24
	case 2:
		hashLen = 28
	case 3:
		hashLen = 32
	case 4:
		hashLen = 40
	case 5:
		hashLen = 48
	case 6:
		hashLen = 56
	case 7:
		hashLen = 64
	}
	return len(decoded) == 1+hashLen
}
