package readonly

import (
	"fmt"
	"math/big"
	"regexp"
	"strings"
)

var phases = strings.Fields("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega")
var phasePattern = regexp.MustCompile(`^([a-z]+)\.([0-9]{2})$`)
var releasePattern = regexp.MustCompile(`^[0-9]+(\.[0-9]+){2,3}$`)

func versionKey(s string) []*big.Int {
	if m := phasePattern.FindStringSubmatch(s); m != nil {
		for i, phase := range phases {
			if phase == m[1] {
				n, _ := new(big.Int).SetString(m[2], 10)
				return []*big.Int{big.NewInt(1), big.NewInt(int64(i)), n}
			}
		}
	}
	if !releasePattern.MatchString(s) {
		return nil
	}
	result := []*big.Int{big.NewInt(0)}
	for _, part := range strings.Split(s, ".") {
		n, _ := new(big.Int).SetString(part, 10)
		result = append(result, n)
	}
	return result
}

// NeedsUpdate is a pure comparison, not permission to install an update.
func NeedsUpdate(installed, target string) (bool, error) {
	a, b := versionKey(installed), versionKey(target)
	if b == nil {
		return false, fmt.Errorf("target Mesh manager version is invalid")
	}
	if a == nil {
		return true, nil
	}
	for i := 0; i < len(a) && i < len(b); i++ {
		if c := a[i].Cmp(b[i]); c != 0 {
			return c < 0, nil
		}
	}
	return len(a) < len(b), nil
}
