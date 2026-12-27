#!/bin/sh
# Prepare the private directory from which Pi supervises a parent on macOS.
# Safe to rerun for an upgrade or a route change: the identity and the pairings stay.
set -eu
umask 077
usage='Usage: setup-parent-macos.sh PARENT_BINARY SHA256SUMS RELEASE_BASE_URL ROUTE [STATE_DIR]'
[ "$#" -ge 4 ] && [ "$#" -le 5 ] || { echo "$usage" >&2; exit 2; }
binary=$1 sums=$2 base=$3 route=$4
# Follow the plugin's directory(): PI_HYDRA_DIR, else this subdirectory of the Pi's data.
dir=${5:-${PI_HYDRA_DIR:-$HOME/Library/Application Support/Pi/pis/default/hydra}}
fail() { echo "Hydra: $*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || fail 'This script is for macOS. See README.md for Linux.'
case $dir in /*) :;; *) fail 'STATE_DIR must be an absolute path.';; esac
# Refuse here what the plugin refuses later, before a rerun replaces working settings.
# setup-parent-macos.test.ts compares these patterns with validRoute and parseReleaseBase.
matches() { [ "$(printf %s "$1" | wc -l)" -eq 0 ] && printf '%s\n' "$1" | grep -Eq "^($2)\$"; }
label='[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?'
port=':([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])'
origin="https://$label(\\.$label)*($port)?"
# The supervisor refuses a direct IPv4 route, which needs a fixed parent port.
matches "$route" "public|auto|(auto\\+)?$origin|http://127\\.0\\.0\\.1$port" ||
	fail 'ROUTE must be public, auto, or an https:// relay origin without a path or trailing slash.'
# A trailing slash usually means that the release tag is missing.
matches "$base" "$origin(/[a-zA-Z0-9._-]+)+" || fail 'RELEASE_BASE_URL must be an https:// URL that ends with the release tag.'
hash_of() { awk -v file="pi-roam-hydra-linux-$1.tar.gz" '$2 == file {print $1}' "$sums"; }
x64=$(hash_of x64) arm64=$(hash_of arm64)
[ "${#x64}" = 64 ] && [ "${#arm64}" = 64 ] || fail "$sums does not list both Linux archives."
# macOS limits a socket path to 103 bytes.
[ "$(printf %s "$dir/connect" | wc -c)" -le 103 ] || fail 'STATE_DIR is too long for its Unix socket.'
version=$("$binary" --version) || fail "Cannot run $binary."

mkdir -p "$(dirname "$dir")"
[ -d "$dir" ] || mkdir -m 700 "$dir"
[ ! -L "$dir" ] && [ "$(stat -f '%u %Lp' "$dir")" = "$(id -u) 700" ] || fail "$dir must be your own directory with mode 700."
# The plugin locks this directory through a descriptor, which an older lockf cannot do.
/usr/bin/lockf -s -t 5 3 3<"$dir" || fail 'Cannot lock the directory. This macOS version may be too old for Hydra.'
if [ -f "$dir/key" ] && ! /usr/bin/lockf -ks -t 0 "$dir/key" true; then
	fail 'The parent is running. Turn off the Hydra plugin or stop Pi first.'
fi

# Rename each file into place, so an interrupted run leaves no partial file.
put() { chmod "$2" "$dir/.setup.tmp"; mv -f "$dir/.setup.tmp" "$dir/$1"; }
cp "$binary" "$dir/.setup.tmp"; put pi-roam-hydra 700
printf '%s %s %s %s\n' "$route" "$base" "$x64" "$arm64" > "$dir/.setup.tmp"; put distribution 600
# This checksum opts in to supervision, so write it last.
shasum -a 256 "$dir/pi-roam-hydra" | cut -d' ' -f1 > "$dir/.setup.tmp"; put supervise.sha256 600
echo "Ready: $version in $dir (route: $route). Turn on the rcarmo.hydra plugin to start it."
