package readonly

import "testing"

func TestVersion(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{
		{"epsilon.26", "epsilon.26", false}, {"epsilon.27", "epsilon.26", false},
		{"epsilon.25", "epsilon.26", true}, {"delta.99", "epsilon.01", true},
		{"2.0.0", "epsilon.01", true}, {"", "epsilon.26", true}, {"1.2.3", "1.2.3.0", true},
	} {
		got, err := NeedsUpdate(c.a, c.b)
		if err != nil || got != c.want {
			t.Fatalf("%+v: %v %v", c, got, err)
		}
	}
	if _, err := NeedsUpdate("epsilon.26", "epsilon.2"); err == nil {
		t.Fatal("invalid target accepted")
	}
}
func TestInventory(t *testing.T) {
	text := Begin + "\nfrontend tm_fwd_demo\n  bind [2001:db8::1]:443\n  default_backend tm_pool_demo\nbackend tm_pool_demo\n  balance source\n  hash-type consistent\n  server path1_mesh_a 10.1.1.1:42 check backup\n" + End
	rules, err := ManagedRules(text)
	if err != nil || len(rules) != 1 || rules[0].ListenIP != "2001:db8::1" || *rules[0].Algorithm != "consistent" || rules[0].Backends[0].Role != "backup" {
		t.Fatalf("%+v %v", rules, err)
	}
	if _, err := ManagedRules(text + "\n" + End); err == nil {
		t.Fatal("duplicate end accepted")
	}
	for _, bad := range []string{Begin, Begin + "\n" + End + "\n" + End, Begin + "\nfrontend tm_fwd_a\n bind\n" + End} {
		if _, err := ManagedRules(bad); err == nil {
			t.Fatalf("invalid input accepted: %q", bad)
		}
	}
}
