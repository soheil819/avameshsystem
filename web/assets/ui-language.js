// web/src/shared/language/locales/en.ts
var en = {
  code: "en",
  name: "English",
  direction: "ltr",
  messages: {
    "nav.overview": "Overview",
    "nav.traffic": "Traffic usage",
    "nav.tunnels": "Tunnels",
    "nav.forwards": "Port forwarding",
    "nav.proxy-lines": "Proxy lines",
    "nav.mesh": "Mesh map",
    "nav.servers": "Servers",
    "nav.accounts": "Panel administrators",
    "nav.settings": "Settings",
    "mesh.apply.started": "Request accepted. Progress for each server and link will appear here\u2026",
    "mesh.apply.progress": "Mesh apply is running. Current step: {phase}\u2026",
    "mesh.apply.lost": "The operation state is missing on the server; its worker stopped. Refresh the page and retry after checking the Mesh state.",
    "mesh.apply.phase.queued": "Queued",
    "mesh.apply.phase.waiting_for_lock": "Waiting for the Mesh status refresh or previous operation to finish",
    "mesh.apply.phase.starting": "Starting",
    "mesh.apply.phase.launch_failed": "Could not start the worker",
    "mesh.apply.phase.worker_stopped": "Worker stopped",
    "mesh.apply.phase.completed": "Completed",
    "mesh.apply.phase.failed": "Failed",
    "mesh.apply.phase.check_topology": "Checking tunnel health and Mesh topology",
    "mesh.apply.phase.sync_server": "Syncing the tunnel manager on {server}",
    "mesh.apply.phase.recheck_topology": "Rechecking topology after server sync",
    "mesh.apply.phase.validate_profiles": "Validating Mesh profiles on every server before applying changes",
    "mesh.apply.phase.validate_profiles_server": "Validating Mesh profiles on {server}",
    "mesh.apply.phase.read_profiles": "Reading network profiles from {server}",
    "mesh.apply.phase.prepare_ipsec": "Creating and preparing IPsec tunnels",
    "mesh.apply.phase.prepare_ipsec_server": "Preparing IPsec links on {server}",
    "mesh.apply.phase.load_ipsec_peers": "Loading IPsec configurations on both tunnel endpoints",
    "mesh.apply.phase.load_ipsec_peers_server": "Loading IPsec configurations on {server}",
    "mesh.apply.phase.activate_ipsec": "Activating IPsec links on both tunnel endpoints",
    "mesh.apply.phase.activate_ipsec_link": "Activating link {link} on {server}",
    "mesh.apply.phase.start_bgp": "Starting BGP and BFD on the servers",
    "mesh.apply.phase.start_bgp_server": "Starting BGP/BFD on {server}",
    "mesh.apply.phase.wait_bgp": "Waiting for BGP/BFD peers to establish",
    "mesh.apply.phase.apply_routes": "Applying Mesh routes after BGP/BFD validation",
    "mesh.apply.phase.apply_routes_server": "Applying Mesh routes on {server}",
    "mesh.apply.phase.verify_routes": "Verifying that routes are installed in the kernel",
    "mesh.apply.phase.wireguard_commit_routes": "Applying and verifying updated Mesh routes",
    "mesh.apply.phase.cleanup_old": "Removing old Mesh profiles",
    "mesh.apply.phase.final_check": "Checking Mesh status on all servers",
    "mesh.status.phase.queued": "Mesh status read queued",
    "mesh.status.phase.starting": "Starting Mesh status read",
    "mesh.status.phase.waiting_for_lock": "Waiting for the current Mesh operation to finish",
    "mesh.status.phase.check_topology": "Checking Mesh topology",
    "mesh.status.phase.wireguard_probe": "Testing WireGuard Mesh links and routes",
    "mesh.status.phase.list_profiles": "Reading profiles on {server}",
    "mesh.status.phase.read_profile": "Reading profile {profile} from {server}",
    "mesh.status.phase.completed": "Mesh status read completed",
    "mesh.status.phase.failed": "Mesh status read failed",
    "mesh.status.phase.launch_failed": "Could not start the Mesh status read",
    "mesh.status.phase.worker_stopped": "Mesh status worker stopped",
    "mesh.plan.phase.queued": "Mesh preview queued",
    "mesh.plan.phase.starting": "Starting Mesh preview",
    "mesh.plan.phase.waiting_for_lock": "Waiting for the current Mesh operation to finish",
    "mesh.plan.phase.check_inventory": "Checking tunnel and server inventory",
    "mesh.plan.phase.read_network": "Reading networks on {server}",
    "mesh.plan.phase.list_profiles": "Reading Mesh profile list on {server}",
    "mesh.plan.phase.read_profile": "Reading profile {profile} from {server}",
    "mesh.plan.phase.completed": "Mesh preview is ready",
    "mesh.plan.phase.failed": "Mesh preview failed",
    "mesh.plan.phase.launch_failed": "Could not start the Mesh preview worker",
    "mesh.plan.phase.worker_stopped": "Mesh preview worker stopped",
    "mesh.delete.progress": "Mesh cleanup is running. Current step: {phase}\u2026",
    "mesh.delete.phase.queued": "Mesh cleanup queued",
    "mesh.delete.phase.starting": "Starting Mesh cleanup",
    "mesh.delete.phase.waiting_for_lock": "Waiting for the current Mesh operation to finish",
    "mesh.delete.phase.check_inventory": "Checking Mesh profiles on servers",
    "mesh.delete.phase.list_profiles": "Reading profiles on {server}",
    "mesh.delete.phase.inspect_routes": "Checking route dependencies on {server}",
    "mesh.delete.phase.sync_server": "Syncing the tunnel manager on {server}",
    "mesh.delete.phase.delete_profile": "Deleting profile {profile} from {server}",
    "mesh.delete.phase.verify_server": "Verifying cleanup on {server}",
    "mesh.delete.phase.completed": "Mesh cleanup completed",
    "mesh.delete.phase.failed": "Mesh cleanup failed",
    "mesh.delete.phase.launch_failed": "Could not start the Mesh cleanup worker",
    "mesh.delete.phase.worker_stopped": "Mesh cleanup worker stopped",
    "theme.layout": "Panel appearance",
    "theme.layoutHint": "All three themes use your selected accent.",
    "theme.layout.classic": "Neon",
    "theme.layout.atlas": "Atlas",
    "theme.layout.glass": "Glass",
    "theme.saveFailed": "Could not save your theme. Try again.",
    "subtitle.overview": "Live status of tunnels and network nodes",
    "subtitle.traffic": "Traffic totals by server, tunnel and forward",
    "subtitle.tunnels": "Tunnel health and operations",
    "subtitle.mesh": "Network nodes and connections",
    "subtitle.servers": "Register, connect and provision servers",
    "subtitle.accounts": "Panel accounts and access",
    "subtitle.forwards": "Forward and balance TCP traffic across tunnels",
    "subtitle.proxy-lines": "Proxy lines and forwarding rules",
    "subtitle.assistant": "Discuss and review proposed changes",
    "subtitle.settings": "Appearance, domain, TLS, updates and account security",
    "nav.monitor": "Monitoring",
    "nav.infrastructure": "Infrastructure",
    "nav.management": "Administration",
    "nav.assistant": "AvaMesh assistant",
    "connection.starting": "Connecting\u2026",
    "connection.syncing": "Syncing\u2026",
    "connection.live": "Live tunnel monitoring active",
    "connection.retrying": "Live tunnel connection lost. Retrying\u2026",
    "connection.polling": "Live resources \xB7 Tunnel status every 10 seconds",
    "connection.failed": "Connection failed",
    "panel.refreshHint": "Refresh status and data without updating the panel",
    "panel.refresh": "Refresh data",
    "panel.logout": "Sign out",
    "overview.geo": "Live GeoIP",
    "overview.globe": "Infrastructure map",
    "overview.mesh": "Mesh map \u2192",
    "overview.rotate": "Drag to rotate the globe",
    "overview.live": "Live network status",
    "overview.control": "AvaMesh control",
    "overview.monitor": "Monitor link health and server resources.",
    "overview.download": "Core download",
    "overview.upload": "Core upload",
    "overview.online": "servers online",
    "overview.up": "tunnels up",
    "overview.tunnels": "Tunnels",
    "overview.registered": "Registered links",
    "overview.active": "Active tunnels",
    "overview.health": "Health checks",
    "overview.servers": "Servers",
    "overview.includesCore": "Includes panel host",
    "overview.onlineServers": "Online servers",
    "overview.manageServers": "Manage servers",
    "overview.manageTunnels": "Manage tunnels",
    "overview.topology": "Topology",
    "overview.network": "Network at a glance",
    "overview.openMesh": "Open mesh map \u2192",
    "overview.recent": "Recent activity",
    "overview.latest": "Tunnel status",
    "overview.all": "All tunnels \u2192",
    "overview.tunnel": "Tunnel",
    "overview.type": "Type",
    "overview.server": "Server",
    "overview.status": "Status",
    "overview.ping": "Ping",
    "overview.interval": "Live \xB7 Every 2 seconds",
    "overview.resources": "Server resources",
    "overview.metrics": "CPU, memory, swap and disk by node",
    "overview.legend.ok": "Tunnel up",
    "overview.legend.bad": "Tunnel down",
    "overview.legend.unknown": "Unknown",
    "theme.title": "Panel color theme",
    "theme.description": "Choose an accent color. The background, text, and layout stay consistent.",
    "theme.count": "{count} themes",
    "theme.reset": "Reset to base theme",
    "theme.teal": "Teal",
    "theme.blue": "Blue",
    "theme.mint": "Mint",
    "theme.amber": "Amber",
    "theme.coral": "Coral",
    "theme.rose": "Rose",
    "theme.violet": "Violet",
    "theme.ice": "Ice",
    "language.title": "Panel language",
    "language.description": "Choose the language used by the panel.",
    "language.option.fa": "\u067E\u0627\u0631\u0633\u06CC",
    "language.option.en": "English"
  }
};
var en_default = en;

// web/src/shared/language/locales/fa.ts
var fa = {
  code: "fa",
  name: "\u067E\u0627\u0631\u0633\u06CC",
  direction: "rtl",
  messages: {
    "nav.overview": "\u0646\u0645\u0627\u06CC \u06A9\u0644\u06CC",
    "nav.traffic": "\u0645\u0635\u0631\u0641 \u062A\u0631\u0627\u0641\u06CC\u06A9",
    "nav.tunnels": "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
    "nav.forwards": "\u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F",
    "nav.proxy-lines": "\u062E\u0637\u0648\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC",
    "nav.mesh": "\u0646\u0642\u0634\u0647 Mesh",
    "nav.servers": "\u0633\u0631\u0648\u0631\u0647\u0627",
    "nav.accounts": "\u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644",
    "nav.settings": "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A",
    "mesh.apply.started": "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062B\u0628\u062A \u0634\u062F\u061B \u067E\u06CC\u0634\u0631\u0641\u062A \u0647\u0631 \u0633\u0631\u0648\u0631 \u0648 \u0644\u06CC\u0646\u06A9 \u0647\u0645\u06CC\u0646\u200C\u062C\u0627 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F\u2026",
    "mesh.apply.progress": "\u0627\u0639\u0645\u0627\u0644 Mesh \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u0633\u062A. \u0645\u0631\u062D\u0644\u0647\u0654 \u062C\u0627\u0631\u06CC: {phase}\u2026",
    "mesh.apply.lost": "\u0648\u0636\u0639\u06CC\u062A \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A\u061B worker \u0645\u062A\u0648\u0642\u0641 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0635\u0641\u062D\u0647 \u0631\u0627 \u062A\u0627\u0632\u0647 \u06A9\u0646 \u0648 \u067E\u0633 \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.",
    "mesh.apply.phase.queued": "\u062F\u0631 \u0635\u0641 \u0627\u062C\u0631\u0627",
    "mesh.apply.phase.waiting_for_lock": "\u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0627\u06CC \u067E\u0627\u06CC\u0627\u0646 \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh \u06CC\u0627 \u0639\u0645\u0644\u06CC\u0627\u062A \u0642\u0628\u0644\u06CC",
    "mesh.apply.phase.starting": "\u0634\u0631\u0648\u0639 \u0627\u062C\u0631\u0627",
    "mesh.apply.phase.launch_failed": "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC worker \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.apply.phase.worker_stopped": "worker \u0627\u062C\u0631\u0627 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F",
    "mesh.apply.phase.completed": "\u06A9\u0627\u0645\u0644 \u0634\u062F",
    "mesh.apply.phase.failed": "\u0627\u062C\u0631\u0627 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.apply.phase.check_topology": "\u0628\u0631\u0631\u0633\u06CC \u0633\u0644\u0627\u0645\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC Mesh",
    "mesh.apply.phase.sync_server": "\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u062F\u06CC\u0631 \u062A\u0648\u0646\u0644 \u0631\u0648\u06CC {server}",
    "mesh.apply.phase.recheck_topology": "\u0628\u0627\u0632\u0628\u06CC\u0646\u06CC \u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC \u067E\u0633 \u0627\u0632 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0633\u0631\u0648\u0631\u0647\u0627",
    "mesh.apply.phase.validate_profiles": "\u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC Mesh \u0631\u0648\u06CC \u0647\u0645\u0647\u0654 \u0633\u0631\u0648\u0631\u0647\u0627 \u067E\u06CC\u0634 \u0627\u0632 \u0627\u0639\u0645\u0627\u0644 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A",
    "mesh.apply.phase.validate_profiles_server": "\u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC Mesh \u0631\u0648\u06CC {server}",
    "mesh.apply.phase.read_profiles": "\u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647 \u0627\u0632 {server}",
    "mesh.apply.phase.prepare_ipsec": "\u0633\u0627\u062E\u062A \u0648 \u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u062A\u0648\u0646\u0644\u200C\u0647\u0627\u06CC IPsec",
    "mesh.apply.phase.prepare_ipsec_server": "\u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC IPsec \u0631\u0648\u06CC {server}",
    "mesh.apply.phase.load_ipsec_peers": "\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u062A\u0646\u0638\u06CC\u0645\u0627\u062A IPsec \u062F\u0631 \u0647\u0631 \u062F\u0648 \u0633\u0631 \u062A\u0648\u0646\u0644",
    "mesh.apply.phase.load_ipsec_peers_server": "\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u062A\u0646\u0638\u06CC\u0645\u0627\u062A IPsec \u0631\u0648\u06CC {server}",
    "mesh.apply.phase.activate_ipsec": "\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC IPsec \u0631\u0648\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631 \u062A\u0648\u0646\u0644",
    "mesh.apply.phase.activate_ipsec_link": "\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0644\u06CC\u0646\u06A9 {link} \u0631\u0648\u06CC {server}",
    "mesh.apply.phase.start_bgp": "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC BGP \u0648 BFD \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627",
    "mesh.apply.phase.start_bgp_server": "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC BGP/BFD \u0631\u0648\u06CC {server}",
    "mesh.apply.phase.wait_bgp": "\u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0627\u06CC \u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0647\u0645\u0633\u0627\u06CC\u06AF\u06CC\u200C\u0647\u0627\u06CC BGP/BFD",
    "mesh.apply.phase.apply_routes": "\u0627\u0639\u0645\u0627\u0644 route\u0647\u0627\u06CC Mesh \u067E\u0633 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F BGP/BFD",
    "mesh.apply.phase.apply_routes_server": "\u0627\u0639\u0645\u0627\u0644 route\u0647\u0627\u06CC Mesh \u0631\u0648\u06CC {server}",
    "mesh.apply.phase.verify_routes": "\u0628\u0631\u0631\u0633\u06CC \u0646\u0635\u0628 route\u0647\u0627 \u062F\u0631 \u06A9\u0631\u0646\u0644",
    "mesh.apply.phase.wireguard_commit_routes": "\u0627\u0639\u0645\u0627\u0644 \u0648 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0628\u0647\u200C\u0631\u0648\u0632\u0634\u062F\u0647\u0654 Mesh",
    "mesh.apply.phase.cleanup_old": "\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC Mesh \u0642\u062F\u06CC\u0645\u06CC",
    "mesh.apply.phase.final_check": "\u062A\u0623\u06CC\u06CC\u062F \u0646\u0647\u0627\u06CC\u06CC \u0648\u0636\u0639\u06CC\u062A Mesh \u0631\u0648\u06CC \u0647\u0645\u0647\u0654 \u0633\u0631\u0648\u0631\u0647\u0627",
    "mesh.status.phase.queued": "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh \u062F\u0631 \u0635\u0641 \u0627\u062C\u0631\u0627\u0633\u062A",
    "mesh.status.phase.starting": "\u0634\u0631\u0648\u0639 \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh",
    "mesh.status.phase.waiting_for_lock": "\u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0627\u06CC \u067E\u0627\u06CC\u0627\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A Mesh \u062C\u0627\u0631\u06CC",
    "mesh.status.phase.check_topology": "\u0628\u0631\u0631\u0633\u06CC \u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC Mesh",
    "mesh.status.phase.wireguard_probe": "\u0622\u0632\u0645\u0648\u0646 \u0645\u0633\u06CC\u0631\u0647\u0627 \u0648 \u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC WireGuard \u0645\u0634",
    "mesh.status.phase.list_profiles": "\u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0647\u0631\u0633\u062A \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC {server}",
    "mesh.status.phase.read_profile": "\u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 {profile} \u0627\u0632 {server}",
    "mesh.status.phase.completed": "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh \u06A9\u0627\u0645\u0644 \u0634\u062F",
    "mesh.status.phase.failed": "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.status.phase.launch_failed": "\u0634\u0631\u0648\u0639 \u06A9\u0627\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.status.phase.worker_stopped": "\u06A9\u0627\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh \u0645\u062A\u0648\u0642\u0641 \u0634\u062F",
    "mesh.plan.phase.queued": "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u062F\u0631 \u0635\u0641 \u0627\u062C\u0631\u0627\u0633\u062A",
    "mesh.plan.phase.starting": "\u0634\u0631\u0648\u0639 \u0633\u0627\u062E\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh",
    "mesh.plan.phase.waiting_for_lock": "\u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0627\u06CC \u067E\u0627\u06CC\u0627\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A Mesh \u062C\u0627\u0631\u06CC",
    "mesh.plan.phase.check_inventory": "\u0628\u0631\u0631\u0633\u06CC \u0641\u0647\u0631\u0633\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u0633\u0631\u0648\u0631\u0647\u0627",
    "mesh.plan.phase.read_network": "\u062E\u0648\u0627\u0646\u062F\u0646 \u0634\u0628\u06A9\u0647\u200C\u0647\u0627\u06CC {server}",
    "mesh.plan.phase.list_profiles": "\u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0647\u0631\u0633\u062A \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC Mesh \u0631\u0648\u06CC {server}",
    "mesh.plan.phase.read_profile": "\u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 {profile} \u0627\u0632 {server}",
    "mesh.plan.phase.completed": "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u0622\u0645\u0627\u062F\u0647 \u0634\u062F",
    "mesh.plan.phase.failed": "\u0633\u0627\u062E\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.plan.phase.launch_failed": "\u0634\u0631\u0648\u0639 \u06A9\u0627\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.plan.phase.worker_stopped": "\u06A9\u0627\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u0645\u062A\u0648\u0642\u0641 \u0634\u062F",
    "mesh.delete.progress": "\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC Mesh \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u0633\u062A. \u0645\u0631\u062D\u0644\u0647\u0654 \u062C\u0627\u0631\u06CC: {phase}\u2026",
    "mesh.delete.phase.queued": "\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC Mesh \u062F\u0631 \u0635\u0641 \u0627\u062C\u0631\u0627\u0633\u062A",
    "mesh.delete.phase.starting": "\u0634\u0631\u0648\u0639 \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC Mesh",
    "mesh.delete.phase.waiting_for_lock": "\u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0627\u06CC \u067E\u0627\u06CC\u0627\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A Mesh \u062C\u0627\u0631\u06CC",
    "mesh.delete.phase.check_inventory": "\u0628\u0631\u0631\u0633\u06CC \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC Mesh \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627",
    "mesh.delete.phase.list_profiles": "\u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC {server}",
    "mesh.delete.phase.inspect_routes": "\u0628\u0631\u0631\u0633\u06CC \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC \u0645\u0633\u06CC\u0631\u0647\u0627 \u0631\u0648\u06CC {server}",
    "mesh.delete.phase.sync_server": "\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u062F\u06CC\u0631 \u062A\u0648\u0646\u0644 \u0631\u0648\u06CC {server}",
    "mesh.delete.phase.delete_profile": "\u062D\u0630\u0641 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 {profile} \u0627\u0632 {server}",
    "mesh.delete.phase.verify_server": "\u0628\u0631\u0631\u0633\u06CC \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0631\u0648\u06CC {server}",
    "mesh.delete.phase.completed": "\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC Mesh \u06A9\u0627\u0645\u0644 \u0634\u062F",
    "mesh.delete.phase.failed": "\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.delete.phase.launch_failed": "\u0634\u0631\u0648\u0639 \u06A9\u0627\u0631 \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F",
    "mesh.delete.phase.worker_stopped": "\u06A9\u0627\u0631 \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC Mesh \u0645\u062A\u0648\u0642\u0641 \u0634\u062F",
    "theme.layout": "\u0638\u0627\u0647\u0631 \u067E\u0646\u0644",
    "theme.layoutHint": "\u0647\u0631 \u0633\u0647 \u062A\u0645 \u0628\u0627 \u0631\u0646\u06AF \u062A\u0623\u06A9\u06CC\u062F\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0634\u0645\u0627 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u0646\u062F.",
    "theme.layout.classic": "\u0646\u0626\u0648\u0646",
    "theme.layout.atlas": "\u0627\u0637\u0644\u0633",
    "theme.layout.glass": "\u0634\u06CC\u0634\u0647\u200C\u0627\u06CC",
    "theme.saveFailed": "\u0630\u062E\u06CC\u0631\u0647\u0654 \u062A\u0645 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u061B \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.",
    "subtitle.overview": "\u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u06AF\u0631\u0647\u200C\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647",
    "subtitle.traffic": "\u0645\u0635\u0631\u0641 \u062A\u062C\u0645\u0639\u06CC \u0633\u0631\u0648\u0631\u0647\u0627\u060C \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 Port Forward\u0647\u0627",
    "subtitle.tunnels": "\u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u0633\u0644\u0627\u0645\u062A \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627",
    "subtitle.mesh": "\u0646\u0645\u0627\u06CC\u0634 \u06AF\u0631\u0627\u0641\u06CC\u06A9\u06CC \u06AF\u0631\u0647\u200C\u0647\u0627 \u0648 \u067E\u06CC\u0648\u0646\u062F\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647",
    "subtitle.servers": "\u062B\u0628\u062A\u060C \u0627\u062A\u0635\u0627\u0644 \u0648 \u0646\u0635\u0628 \u067E\u0646\u0644 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627",
    "subtitle.accounts": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u0648 \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u0647\u0627\u06CC \u067E\u0646\u0644",
    "subtitle.forwards": "\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0648 \u062A\u0648\u0632\u06CC\u0639 TCP \u0631\u0648\u06CC \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u062A\u0648\u0646\u0644\u06CC",
    "subtitle.proxy-lines": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062E\u0637\u0648\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0622\u0646\u200C\u0647\u0627",
    "subtitle.assistant": "\u06AF\u0641\u062A\u06AF\u0648 \u0648 \u0628\u0631\u0631\u0633\u06CC \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC",
    "subtitle.settings": "\u062F\u0627\u0645\u0646\u0647\u060C \u06AF\u0648\u0627\u0647\u06CC TLS\u060C \u0631\u0628\u0627\u062A\u060C \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0648 \u0627\u0645\u0646\u06CC\u062A \u062D\u0633\u0627\u0628",
    "nav.monitor": "\u067E\u0627\u06CC\u0634 \u0648 \u0646\u0642\u0634\u0647",
    "nav.infrastructure": "\u0632\u06CC\u0631\u0633\u0627\u062E\u062A \u0634\u0628\u06A9\u0647",
    "nav.management": "\u0633\u0631\u0648\u06CC\u0633 \u0648 \u0645\u062F\u06CC\u0631\u06CC\u062A",
    "nav.assistant": "\u062F\u0633\u062A\u06CC\u0627\u0631 \u0622\u0648\u0627\u0645\u0634",
    "connection.starting": "\u062F\u0631 \u062D\u0627\u0644 \u0627\u062A\u0635\u0627\u0644\u2026",
    "connection.syncing": "\u062F\u0631 \u062D\u0627\u0644 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC\u2026",
    "connection.live": "\u067E\u0627\u06CC\u0634 \u0632\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A",
    "connection.retrying": "\u0627\u062A\u0635\u0627\u0644 \u0632\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644 \u0642\u0637\u0639 \u0634\u062F\u061B \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\u2026",
    "connection.polling": "\u067E\u0627\u06CC\u0634 \u0641\u0639\u0627\u0644 \xB7 \u0645\u0646\u0627\u0628\u0639 \u0632\u0646\u062F\u0647\u060C \u0648\u0636\u0639\u06CC\u062A \u062A\u0648\u0646\u0644 \u0647\u0631 \u06F1\u06F0 \u062B\u0627\u0646\u06CC\u0647",
    "connection.failed": "\u0627\u062A\u0635\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642",
    "panel.refreshHint": "\u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u0648\u0636\u0639\u06CC\u062A \u0648 \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u061B \u0646\u0633\u062E\u0647\u0654 \u067E\u0646\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F",
    "panel.refresh": "\u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u062F\u0627\u062F\u0647\u200C\u0647\u0627",
    "panel.logout": "\u062E\u0631\u0648\u062C",
    "overview.geo": "\u0645\u0648\u0642\u0639\u06CC\u062A GeoIP \u0632\u0646\u062F\u0647",
    "overview.globe": "\u0646\u0642\u0634\u0647\u0654 \u062C\u0647\u0627\u0646\u06CC \u0632\u06CC\u0631\u0633\u0627\u062E\u062A",
    "overview.mesh": "\u0646\u0642\u0634\u0647 Mesh \u2190",
    "overview.rotate": "\u0628\u0631\u0627\u06CC \u0686\u0631\u062E\u0634 \u0627\u0641\u0642\u06CC \u0648 \u0639\u0645\u0648\u062F\u06CC\u060C \u06A9\u0631\u0647 \u0631\u0627 \u0628\u0647 \u0647\u0631 \u062C\u0647\u062A \u0628\u06A9\u0634",
    "overview.live": "\u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u0654 \u0634\u0628\u06A9\u0647",
    "overview.control": "\u0645\u0631\u06A9\u0632 \u06A9\u0646\u062A\u0631\u0644 \u0622\u0648\u0627\u0645\u0634",
    "overview.monitor": "\u0633\u0644\u0627\u0645\u062A \u0644\u06CC\u0646\u06A9\u200C\u0647\u0627 \u0648 \u0645\u0646\u0627\u0628\u0639 \u0647\u0631 \u0633\u0631\u0648\u0631 \u0631\u0627 \u0632\u0646\u062F\u0647 \u062F\u0646\u0628\u0627\u0644 \u06A9\u0646.",
    "overview.download": "\u062F\u0627\u0646\u0644\u0648\u062F \u0645\u0631\u06A9\u0632\u06CC",
    "overview.upload": "\u0622\u067E\u0644\u0648\u062F \u0645\u0631\u06A9\u0632\u06CC",
    "overview.online": "\u0633\u0631\u0648\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646",
    "overview.up": "\u062A\u0648\u0646\u0644 \u0628\u0631\u0642\u0631\u0627\u0631",
    "overview.tunnels": "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
    "overview.registered": "\u0644\u06CC\u0646\u06A9 \u062B\u0628\u062A\u200C\u0634\u062F\u0647",
    "overview.active": "\u062A\u0648\u0646\u0644\u200C\u0647\u0627\u06CC \u0628\u0631\u0642\u0631\u0627\u0631",
    "overview.health": "\u067E\u0627\u06CC\u0634 \u0633\u0644\u0627\u0645\u062A",
    "overview.servers": "\u0633\u0631\u0648\u0631\u0647\u0627",
    "overview.includesCore": "\u0634\u0627\u0645\u0644 \u0645\u06CC\u0632\u0628\u0627\u0646 \u067E\u0646\u0644",
    "overview.onlineServers": "\u0633\u0631\u0648\u0631\u0647\u0627\u06CC \u0622\u0646\u0644\u0627\u06CC\u0646",
    "overview.manageServers": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0633\u0631\u0648\u0631\u0647\u0627",
    "overview.manageTunnels": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627",
    "overview.topology": "\u0646\u0645\u0627\u06CC \u06A9\u0644\u06CC \u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC",
    "overview.network": "\u0634\u0628\u06A9\u0647 \u062F\u0631 \u06CC\u06A9 \u0646\u06AF\u0627\u0647",
    "overview.openMesh": "\u0628\u0627\u0632 \u06A9\u0631\u062F\u0646 \u0646\u0642\u0634\u0647 Mesh \u2190",
    "overview.recent": "\u0641\u0639\u0627\u0644\u06CC\u062A \u0627\u062E\u06CC\u0631",
    "overview.latest": "\u0622\u062E\u0631\u06CC\u0646 \u0648\u0636\u0639\u06CC\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627",
    "overview.all": "\u0631\u0641\u062A\u0646 \u0628\u0647 \u0641\u0647\u0631\u0633\u062A \u06A9\u0627\u0645\u0644 \u2190",
    "overview.tunnel": "\u062A\u0648\u0646\u0644",
    "overview.type": "\u0646\u0648\u0639",
    "overview.server": "\u0633\u0631\u0648\u0631",
    "overview.status": "\u0648\u0636\u0639\u06CC\u062A",
    "overview.ping": "\u067E\u06CC\u0646\u06AF",
    "overview.interval": "\u0632\u0646\u062F\u0647 \xB7 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0647\u0631 \u06F2 \u062B\u0627\u0646\u06CC\u0647",
    "overview.resources": "\u0645\u0635\u0631\u0641 \u0645\u0646\u0627\u0628\u0639 \u0633\u0631\u0648\u0631\u0647\u0627",
    "overview.metrics": "\u067E\u0631\u062F\u0627\u0632\u0646\u062F\u0647\u060C \u062D\u0627\u0641\u0638\u0647\u060C Swap \u0648 \u0641\u0636\u0627\u06CC \u062F\u06CC\u0633\u06A9 \u062F\u0631 \u0647\u0631 \u06AF\u0631\u0647",
    "overview.legend.ok": "\u062A\u0648\u0646\u0644 \u0628\u0631\u0642\u0631\u0627\u0631",
    "overview.legend.bad": "\u062A\u0648\u0646\u0644 \u0642\u0637\u0639",
    "overview.legend.unknown": "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635",
    "theme.title": "\u062A\u0645 \u0631\u0646\u06AF\u06CC \u067E\u0646\u0644",
    "theme.description": "\u06CC\u06A9 \u0631\u0646\u06AF \u062A\u0623\u06A9\u06CC\u062F\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u061B \u0632\u0645\u06CC\u0646\u0647\u060C \u0645\u062A\u0646 \u0648 \u0686\u06CC\u062F\u0645\u0627\u0646 \u067E\u0646\u0644 \u062B\u0627\u0628\u062A \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F.",
    "theme.count": "{count} \u062A\u0645",
    "theme.reset": "\u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0631\u0646\u06AF \u067E\u0627\u06CC\u0647",
    "theme.teal": "\u0641\u06CC\u0631\u0648\u0632\u0647\u200C\u0627\u06CC",
    "theme.blue": "\u0622\u0628\u06CC",
    "theme.mint": "\u0633\u0628\u0632 \u0646\u0639\u0646\u0627\u06CC\u06CC",
    "theme.amber": "\u06A9\u0647\u0631\u0628\u0627\u06CC\u06CC",
    "theme.coral": "\u0645\u0631\u062C\u0627\u0646\u06CC",
    "theme.rose": "\u0631\u0632",
    "theme.violet": "\u0628\u0646\u0641\u0634",
    "theme.ice": "\u06CC\u062E\u06CC",
    "language.title": "\u0632\u0628\u0627\u0646 \u067E\u0646\u0644",
    "language.description": "\u0632\u0628\u0627\u0646 \u0646\u0645\u0627\u06CC\u0634 \u067E\u0646\u0644 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.",
    "language.option.fa": "\u067E\u0627\u0631\u0633\u06CC",
    "language.option.en": "English"
  }
};
var fa_default = fa;

// web/src/shared/language/registry.ts
var locales = /* @__PURE__ */ new Map();
function registerLocale(locale) {
  if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(locale.code)) {
    throw new Error(`Invalid locale code: ${locale.code}`);
  }
  locales.set(locale.code, locale);
}
registerLocale(fa_default);
registerLocale(en_default);
function getLocale(code) {
  return locales.get(code);
}
function listLocales() {
  return [...locales.values()];
}
function translate(locale, key, values = {}) {
  const template = locale.messages[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name) => Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match);
}

// web/src/shared/language/runtime.ts
var storageKey = "avatun.locale";
var activeCode = "fa";
function applyCatalog(root = document) {
  const locale = getLocale(activeCode);
  if (!locale) return;
  const elements = root instanceof HTMLElement ? [root, ...root.querySelectorAll("[data-i18n], [data-i18n-placeholder], [data-i18n-title]")] : [...root.querySelectorAll("[data-i18n], [data-i18n-placeholder], [data-i18n-title]")];
  for (const element of elements) {
    if (!element.matches("[data-i18n]")) continue;
    const text = translate(locale, element.dataset.i18n || "");
    if (element.textContent !== text) element.textContent = text;
  }
  for (const element of elements.filter((item) => item instanceof HTMLInputElement || item instanceof HTMLTextAreaElement).filter((item) => item.hasAttribute("data-i18n-placeholder"))) {
    const text = translate(locale, element.dataset.i18nPlaceholder || "");
    if (element.placeholder !== text) element.placeholder = text;
  }
  for (const element of elements.filter((item) => item.hasAttribute("data-i18n-title"))) {
    const text = translate(locale, element.dataset.i18nTitle || "");
    if (element.title !== text) element.title = text;
  }
}
function setLocale(code) {
  const locale = getLocale(code);
  if (!locale) return;
  activeCode = locale.code;
  document.documentElement.lang = locale.code;
  document.documentElement.dir = locale.direction;
  try {
    localStorage.setItem(storageKey, locale.code);
  } catch {
  }
  applyCatalog();
  document.dispatchEvent(new CustomEvent("avatun:localechange", { detail: locale.code }));
}
function currentLocale() {
  return activeCode;
}
function t(key, values) {
  const locale = getLocale(activeCode);
  return locale ? translate(locale, key, values) : key;
}
var settings = document.querySelector('[data-page-view="settings"]');
if (settings) {
  const card = document.createElement("section");
  card.className = "card language-card";
  card.innerHTML = '<h2 data-i18n="language.title"></h2><p class="help" data-i18n="language.description"></p><label class="field"><span data-i18n="language.title"></span><select id="uiLanguage"></select></label>';
  const select = card.querySelector("#uiLanguage");
  for (const locale of listLocales()) {
    const option = document.createElement("option");
    option.value = locale.code;
    option.textContent = locale.name;
    select.append(option);
  }
  select.addEventListener("change", () => setLocale(select.value));
  settings.prepend(card);
}
try {
  const stored = localStorage.getItem(storageKey);
  if (stored && getLocale(stored)) activeCode = stored;
} catch {
}
if (settings) settings.querySelector("#uiLanguage").value = activeCode;
setLocale(activeCode);
new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof HTMLElement) {
        applyCatalog(node);
        if (node.matches("[data-i18n]")) node.textContent = t(node.dataset.i18n || "");
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true });
window.avatunLanguage = { current: currentLocale, t, set: setLocale };
