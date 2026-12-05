#!/bin/sh
# One-time setup on your Debian VPS/VM (run as root from the deploy/ folder).
set -eu
here=$(cd "$(dirname "$0")" && pwd)

install -d -o root -g root -m 755 /etc/netflix-code-hub
install -o root -g root -m 644 "$here/compose.yml" /etc/netflix-code-hub/compose.yml

if [ ! -e /etc/netflix-code-hub/env ]; then
	session_secret=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
	api_secret=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
	(
		umask 077
		set -C
		cat > /etc/netflix-code-hub/env <<EOF
PORT=4060
HOST=0.0.0.0
ACCESS_PIN=2468
SESSION_SECRET=$session_secret
APPS_SCRIPT_URL=
APPS_SCRIPT_SECRET=$api_secret
SITE_TITLE=Netflix Family Hub
COOKIE_SECURE=true
EOF
	)
	echo "Created /etc/netflix-code-hub/env — edit ACCESS_PIN and APPS_SCRIPT_URL, and copy APPS_SCRIPT_SECRET into Google Apps Script."
fi

chown root:root /etc/netflix-code-hub/env
chmod 600 /etc/netflix-code-hub/env

install -o root -g root -m 755 "$here/netflix-hub-up" /usr/local/bin/netflix-hub-up

# Allow the GitHub Actions deploy user to run the atomic deploy wrapper
if id deploy >/dev/null 2>&1; then
	echo 'deploy ALL=(root) NOPASSWD: /usr/local/bin/netflix-hub-up ""' > /etc/sudoers.d/netflix-hub
	chmod 440 /etc/sudoers.d/netflix-hub
	visudo -cf /etc/sudoers.d/netflix-hub >/dev/null
fi

echo "Setup complete. Next:"
echo "  1. Edit /etc/netflix-code-hub/env (set APPS_SCRIPT_URL and your friend ACCESS_PIN)"
echo "  2. Add deploy/Caddyfile.snippet to /etc/caddy/Caddyfile and run: systemctl reload caddy"
