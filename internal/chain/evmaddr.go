package chain

import "regexp"

var evmAddressPattern = regexp.MustCompile(`^0x[0-9a-fA-F]{40}$`)

// ValidEvmAddress checks that an address is a well-formed 20-byte EVM
// address (0x followed by 40 hex characters). It does not verify an
// EIP-55 checksum, since Pagor's own EVM kit does not produce one.
func ValidEvmAddress(address string) bool {
	return evmAddressPattern.MatchString(address)
}
