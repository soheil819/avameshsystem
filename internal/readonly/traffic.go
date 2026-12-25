package readonly

import (
	"encoding/json"
	"fmt"
	"math/big"
	"regexp"
	"sort"
	"strings"
)

var trafficID = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,47}$`)
var statsPath = regexp.MustCompile(`^path[0-9]+_(.+)$`)

// Parse integer snapshots exactly, without float conversion or overflow.
func natural(raw string) (*big.Int, bool) {
	s := strings.TrimSpace(raw)
	n, ok := new(big.Int).SetString(s, 10)
	if !ok {
		return nil, false
	}
	if n.Sign() < 0 {
		n.SetInt64(0)
	}
	return n, true
}
func number(n *big.Int) json.Number { return json.Number(n.String()) }

func InterfaceCounters(raw map[string]string) (map[string]json.Number, error) {
	keys := []string{"rx_packets", "tx_packets", "rx_bytes", "tx_bytes"}
	out := map[string]json.Number{}
	if len(raw) != len(keys) {
		return nil, fmt.Errorf("invalid interface counter fields")
	}
	for _, key := range keys {
		n, ok := natural(raw[key])
		if !ok {
			return nil, fmt.Errorf("invalid counter")
		}
		out[key] = number(n)
	}
	return out, nil
}

// StatsRow is limited to the five non-secret fields required by the panel.
type StatsRow struct {
	Pxname string `json:"pxname"`
	Svname string `json:"svname"`
	Status string `json:"status"`
	Bin    string `json:"bin"`
	Bout   string `json:"bout"`
}
type ForwardCounters struct {
	BytesIn  json.Number `json:"bytes_in"`
	BytesOut json.Number `json:"bytes_out"`
}
type HAStats struct {
	Paths     map[string]map[string]string `json:"paths"`
	Forwards  map[string]ForwardCounters   `json:"forwards"`
	Listeners map[string]string            `json:"listeners"`
}

func HAProxyTraffic(rows []StatsRow) HAStats {
	out := HAStats{map[string]map[string]string{}, map[string]ForwardCounters{}, map[string]string{}}
	for _, r := range rows {
		if strings.HasPrefix(r.Pxname, "tm_fwd_") && r.Svname == "FRONTEND" {
			id := strings.TrimPrefix(r.Pxname, "tm_fwd_")
			out.Listeners[id] = r.Status
			a, ok1 := natural(r.Bin)
			b, ok2 := natural(r.Bout)
			if ok1 && ok2 {
				out.Forwards[id] = ForwardCounters{number(a), number(b)}
			}
			continue
		}
		if !strings.HasPrefix(r.Pxname, "tm_pool_") || r.Svname == "FRONTEND" || r.Svname == "BACKEND" {
			continue
		}
		m := statsPath.FindStringSubmatch(r.Svname)
		if m == nil {
			continue
		}
		id := strings.TrimPrefix(r.Pxname, "tm_pool_")
		if out.Paths[id] == nil {
			out.Paths[id] = map[string]string{}
		}
		out.Paths[id][m[1]] = r.Status
	}
	return out
}

type RawCounters struct {
	Rx json.Number `json:"rx_bytes"`
	Tx json.Number `json:"tx_bytes"`
}
type SampleInput struct {
	Now       int64                             `json:"now"`
	Owners    map[string]string                 `json:"owners"`
	Endpoints map[string]map[string]RawCounters `json:"endpoints"`
}

func TunnelSamples(in SampleInput) [][]any {
	out := [][]any{}
	ids := make([]string, 0, len(in.Endpoints))
	for id := range in.Endpoints {
		ids = append(ids, id)
	}
	// Match reference order by sorting both results at the integration boundary.
	sort.Strings(ids)
	for _, id := range ids {
		src := in.Endpoints[id]
		owner := in.Owners[id]
		if owner == "" {
			if _, ok := src["local"]; ok {
				owner = "local"
			} else {
				for name := range src {
					if owner == "" || name < owner {
						owner = name
					}
				}
			}
		}
		raw, ok := src[owner]
		if !ok {
			continue
		}
		rx, ok1 := natural(raw.Rx.String())
		tx, ok2 := natural(raw.Tx.String())
		if !ok1 || !ok2 || !rx.IsInt64() || !tx.IsInt64() {
			continue
		}
		out = append(out, []any{"tunnel", id, owner, rx.Int64(), tx.Int64(), rx.Int64(), tx.Int64(), in.Now})
	}
	return out
}

type ForwardSample struct {
	Server string      `json:"server_id"`
	ID     string      `json:"id"`
	Rx     json.Number `json:"bytes_in"`
	Tx     json.Number `json:"bytes_out"`
}
type ForwardInput struct {
	Now  int64           `json:"now"`
	Rows []ForwardSample `json:"rows"`
}

func ForwardSamples(in ForwardInput) [][]any {
	out := [][]any{}
	for _, r := range in.Rows {
		if !trafficID.MatchString(r.ID) {
			continue
		}
		rx, ok1 := natural(r.Rx.String())
		tx, ok2 := natural(r.Tx.String())
		if !ok1 || !ok2 || !rx.IsInt64() || !tx.IsInt64() {
			continue
		}
		out = append(out, []any{"forward:" + r.Server, r.ID, r.Server, rx.Int64(), tx.Int64(), rx.Int64(), tx.Int64(), in.Now})
	}
	return out
}

type DirectionCounter struct {
	Direction string      `json:"direction"`
	Bytes     json.Number `json:"bytes"`
}
type IPsecTraffic struct {
	RX      json.Number `json:"rx_bytes"`
	TX      json.Number `json:"tx_bytes"`
	Matches int         `json:"matched_states"`
}

func SumIPsec(rows []DirectionCounter) (IPsecTraffic, error) {
	rx, tx := new(big.Int), new(big.Int)
	matches := 0
	for _, row := range rows {
		n, ok := natural(row.Bytes.String())
		if !ok {
			return IPsecTraffic{}, fmt.Errorf("invalid IPsec counter")
		}
		switch row.Direction {
		case "rx":
			rx.Add(rx, n)
		case "tx":
			tx.Add(tx, n)
		default:
			return IPsecTraffic{}, fmt.Errorf("invalid IPsec direction")
		}
		matches++
	}
	return IPsecTraffic{number(rx), number(tx), matches}, nil
}
