package readonly

import (
	"fmt"
	"net/netip"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

const Begin = "# BEGIN TUNNELMGR FORWARDS"
const End = "# END TUNNELMGR FORWARDS"
const Limit = 2000000

var ruleID = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,47}$`)
var pathID = regexp.MustCompile(`^path[0-9]+_((?:mesh_)?[a-z0-9][a-z0-9_-]{0,47})$`)

type Backend struct {
	RuntimeID string `json:"runtime_id"`
	Address   string `json:"address"`
	Port      int    `json:"port"`
	Role      string `json:"role"`
}
type Rule struct {
	ID         string    `json:"id"`
	ListenIP   string    `json:"listen_ip"`
	ListenPort int       `json:"listen_port"`
	Algorithm  *string   `json:"algorithm"`
	Backends   []Backend `json:"backends"`
}
type section struct {
	ip         string
	port       int
	pool       string
	algorithm  *string
	consistent bool
	backends   []Backend
	frontend   bool
}

func bad() error { return fmt.Errorf("invalid managed HAProxy inventory") }
func endpoint(s string) (string, int, error) {
	i := strings.LastIndexByte(s, ':')
	if i < 0 {
		return "", 0, bad()
	}
	addr, err := netip.ParseAddr(strings.Trim(s[:i], "[]"))
	if err != nil {
		return "", 0, bad()
	}
	ip := addr.String()
	n, err := strconv.Atoi(s[i+1:])
	if err != nil || n < 1 || n > 65535 {
		return "", 0, bad()
	}
	return ip, n, nil
}

// ManagedRules interprets only AvaMesh's managed config block, without I/O.
func ManagedRules(text string) ([]Rule, error) {
	if len(text) > Limit {
		return nil, bad()
	}
	// Python splitlines also recognizes these additional line separators.
	text = strings.NewReplacer("\r\n", "\n", "\r", "\n", "\v", "\n", "\f", "\n", "\x1c", "\n", "\x1d", "\n", "\x1e", "\n", "\u0085", "\n", "\u2028", "\n", "\u2029", "\n").Replace(text)
	lines := strings.Split(text, "\n")
	start, stop := -1, -1
	for i, line := range lines {
		switch strings.TrimSpace(line) {
		case Begin:
			if start >= 0 {
				return nil, bad()
			}
			start = i
		case End:
			if stop >= 0 {
				return nil, bad()
			}
			stop = i
		}
	}
	result := []Rule{}
	if start < 0 && stop < 0 {
		return result, nil
	}
	if start < 0 || stop <= start {
		return nil, bad()
	}
	front, pools := map[string]*section{}, map[string]*section{}
	var current *section
	for _, line := range lines[start+1 : stop] {
		w := strings.Fields(line)
		if len(w) == 0 || strings.HasPrefix(w[0], "#") {
			continue
		}
		leading, _ := utf8First(line)
		if !unicode.IsSpace(leading) {
			current = nil
			if w[0] == "defaults" {
				continue
			}
			isFront := w[0] == "frontend"
			prefix, target := "tm_pool_", pools
			if isFront {
				prefix, target = "tm_fwd_", front
			}
			if (!isFront && w[0] != "backend") || len(w) != 2 || !strings.HasPrefix(w[1], prefix) {
				return nil, bad()
			}
			id := strings.TrimPrefix(w[1], prefix)
			if !ruleID.MatchString(id) || target[id] != nil || len(target) >= 100 {
				return nil, bad()
			}
			current = &section{frontend: isFront}
			target[id] = current
			continue
		}
		if current == nil {
			continue
		}
		switch w[0] {
		case "bind":
			if current.port != 0 {
				continue
			}
			if len(w) < 2 {
				return nil, bad()
			}
			ip, port, err := endpoint(w[1])
			if err != nil {
				return nil, err
			}
			current.ip, current.port = ip, port
		case "default_backend":
			if len(w) < 2 {
				return nil, bad()
			}
			current.pool = w[1]
		case "balance":
			if len(w) < 2 {
				return nil, bad()
			}
			v := w[1]
			current.algorithm = &v
		case "hash-type":
			if len(w) > 1 && w[1] == "consistent" {
				current.consistent = true
			}
		case "server":
			if current.frontend || len(w) < 3 || len(current.backends) >= 32 {
				return nil, bad()
			}
			m := pathID.FindStringSubmatch(w[1])
			if m == nil {
				return nil, bad()
			}
			ip, port, err := endpoint(w[2])
			if err != nil {
				return nil, err
			}
			role := "primary"
			for _, v := range w[3:] {
				if v == "backup" {
					role = "backup"
				}
			}
			current.backends = append(current.backends, Backend{m[1], ip, port, role})
		}
	}
	if len(front) != len(pools) {
		return nil, bad()
	}
	for id, f := range front {
		p := pools[id]
		if p == nil || f.pool != "tm_pool_"+id || f.port == 0 || len(p.backends) == 0 {
			return nil, bad()
		}
		algo := p.algorithm
		if p.consistent && algo != nil && *algo == "source" {
			v := "consistent"
			algo = &v
		}
		result = append(result, Rule{id, f.ip, f.port, algo, p.backends})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].ID < result[j].ID })
	return result, nil
}
func utf8First(s string) (rune, bool) {
	for _, r := range s {
		return r, true
	}
	return 0, false
}
