package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"tunnelmgr/internal/readonly"
	"unicode/utf8"
)

func run() error {
	if len(os.Args) < 2 {
		return fmt.Errorf("usage: avamesh-readonly haproxy-inventory | version-compare INSTALLED TARGET")
	}
	var result any
	switch os.Args[1] {
	case "haproxy-inventory":
		if len(os.Args) != 2 {
			return fmt.Errorf("unexpected arguments")
		}
		data, err := io.ReadAll(io.LimitReader(os.Stdin, readonly.Limit+1))
		if err != nil || len(data) > readonly.Limit || !utf8.Valid(data) {
			return fmt.Errorf("invalid inventory input")
		}
		result, err = readonly.ManagedRules(string(data))
		if err != nil {
			return err
		}
	case "version-compare":
		if len(os.Args) != 4 {
			return fmt.Errorf("expected installed and target versions")
		}
		changed, err := readonly.NeedsUpdate(os.Args[2], os.Args[3])
		if err != nil {
			return err
		}
		result = changed
	default:
		return fmt.Errorf("unknown read-only operation")
	}
	return json.NewEncoder(os.Stdout).Encode(result)
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
