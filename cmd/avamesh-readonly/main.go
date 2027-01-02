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
	case "traffic-interface", "traffic-haproxy", "traffic-tunnels", "traffic-forwards", "traffic-ipsec":
		if len(os.Args) != 2 {
			return fmt.Errorf("unexpected traffic arguments")
		}
		data, err := io.ReadAll(io.LimitReader(os.Stdin, readonly.Limit+1))
		if err != nil || len(data) > readonly.Limit || !utf8.Valid(data) {
			return fmt.Errorf("invalid traffic input")
		}
		switch os.Args[1] {
		case "traffic-interface":
			var input map[string]string
			if err = json.Unmarshal(data, &input); err == nil {
				result, err = readonly.InterfaceCounters(input)
			}
		case "traffic-haproxy":
			var input []readonly.StatsRow
			if err = json.Unmarshal(data, &input); err == nil {
				result = readonly.HAProxyTraffic(input)
			}
		case "traffic-tunnels":
			var input readonly.SampleInput
			if err = json.Unmarshal(data, &input); err == nil {
				result = readonly.TunnelSamples(input)
			}
		case "traffic-forwards":
			var input readonly.ForwardInput
			if err = json.Unmarshal(data, &input); err == nil {
				result = readonly.ForwardSamples(input)
			}
		case "traffic-ipsec":
			var input []readonly.DirectionCounter
			if err = json.Unmarshal(data, &input); err == nil {
				result, err = readonly.SumIPsec(input)
			}
		}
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
