# Run Hydra on a Mac

Use this guide to run Pi Roam on a Mac and add remote Linux hosts that Pi Roam cannot reach over SSH. You do not need a separate Linux server.

## When to use it

Some remote machines accept connections only through a VPN and several manual steps, such as an extra sign-in or a jump host. You can work on them by hand, but Pi Roam cannot use them directly. Its **SSH host** machine type must connect and reconnect without you.

Hydra reverses the direction. The remote host dials out to a small program called the parent, which runs beside Pi Roam. Both sides can sit behind NAT and neither needs an open port. The upstream parent runs only on Linux. This fork also runs it on macOS, so one Mac can hold Pi Roam and the parent.

If `ssh your-host` works from the Mac without manual steps, use **SSH host** instead. It needs nothing on the remote host.

**Check that your network’s rules allow this first.** The link stays up when you disconnect the VPN, and people with access to the machine in Pi Roam can use the host without the VPN’s sign-in steps. With the `public` route, traffic can pass through public relays. It is encrypted end to end, but relay operators can see endpoint IDs, IP addresses, timing and traffic volume. To use your own relay, see [route selection](README.md#choose-how-the-machine-finds-the-parent).

## What you need

- **Mac:** Pi Roam, stable [Rust](https://rustup.rs) and the Xcode command line tools (`xcode-select --install`). Hydra was tested on an Apple silicon Mac with macOS 26.7.
- **Remote host:** x86-64 or ARM64 Linux with glibc 2.34 or later, systemd 250 or later, root access for the installation, and outbound DNS and HTTPS. See the [full requirements](installation.md#host-requirements).

## 1. Build the parent

No release contains a macOS parent, so build it from this fork:

```sh
git clone https://github.com/pxaws/pi-roam-plugins
cd pi-roam-plugins
cargo build --release --locked --manifest-path tools/hydra/Cargo.toml
```

## 2. Prepare the parent

Remote hosts install the official Linux archives from the upstream release. `SHA256SUMS` pins those archives. From the repository root, run:

```sh
version=$(plutil -extract version raw plugins/hydra/plugin.json)
base=https://github.com/rcarmo/pi-roam-plugins/releases/download/pi-roam-hydra-v$version
curl -fL -o /tmp/hydra-SHA256SUMS "$base/SHA256SUMS"
tools/hydra/setup-parent-macos.sh tools/hydra/target/release/pi-roam-hydra /tmp/hydra-SHA256SUMS "$base" public
```

The script ends with `Ready:` and the directory it filled. That is `PI_HYDRA_DIR` if it is set, or the `hydra` subdirectory of the default Pi’s data directory. For another Pi, give its directory as the last argument. The directory holds the parent’s private key. Do not share or publish it.

## 3. Install the plugin

Install the plugin from this fork. The upstream plugin does not start on macOS.

If you already added the upstream repository, remove it first. Pi Roam refuses two sources that contain the same plugins. This fork contains all of the upstream plugins, and their data stays:

```sh
pi-roam plugin remove git:github.com/rcarmo/pi-roam-plugins
```

Then install the fork:

```sh
pi-roam plugin install git:github.com/pxaws/pi-roam-plugins --yes
pi-roam plugin on rcarmo.hydra
```

You can also enter `git:github.com/pxaws/pi-roam-plugins` in the **Plugins** view under **Add plugin**, then turn on **Hydra**. Pi Roam starts the parent, restarts it after a crash and stops it with the plugin.

## 4. Add a remote host

1. In Pi Roam, create a **Hydra machine** in the project that will use it.
2. Choose **Create installation command**, then **Copy installation command**. The command works once and expires after ten minutes.
3. Connect to the remote host the usual way, with the VPN and manual steps. Run the command in a private root shell with history off.
4. Check **Link status** in the machine’s settings. Both **Connected · Direct** and **Connected · Relay** are valid.
5. Select the machine in a session and run `id -un` in its terminal. Expect `pi-hydra`, or the account you selected.

You can now disconnect the VPN. See [Pair a machine](../../plugins/hydra/README.md#pair-a-machine) for account and access choices.

## Upgrade or change the route

Turn off the plugin, pull this fork and repeat steps 1 and 2. To change the route, replace `public` in the last command. Then update the plugin source and turn it on:

```sh
pi-roam plugin off rcarmo.hydra
# Repeat steps 1 and 2 here.
pi-roam plugin update git:github.com/pxaws/pi-roam-plugins
pi-roam plugin on rcarmo.hydra
```

The parent’s identity and pairings stay. Hosts keep the route they were paired with, so [change the route](installation.md#change-the-route) on each host too.

## Remove

On each remote host, [uninstall Hydra](installation.md#upgrade-roll-back-or-uninstall). In Pi Roam, delete the machine to revoke its access, then turn off the plugin.

## Troubleshooting

- **`The parent is running`:** turn off the Hydra plugin before you run the setup script.
- **`Cannot lock the directory`:** this macOS version’s `lockf` cannot lock an open descriptor, which the plugin needs.
- **The machine goes offline while the Mac sleeps:** the link needs the Mac to be awake. The remote host keeps trying to reconnect.
- **The host does not pair:** run `journalctl -u pi-hydra.service` on it, then see [Retry enrolment](installation.md#retry-enrolment).
