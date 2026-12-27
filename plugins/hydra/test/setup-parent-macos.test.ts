import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { validRoute } from "../invite.ts";
import { parseReleaseBase } from "../release-download.ts";

const script = fileURLToPath(new URL("../../../tools/hydra/setup-parent-macos.sh", import.meta.url));
const skip = process.platform !== "darwin";
const base = "https://releases.example/download/v1";

async function fixture(t: TestContext) {
	// The state path must fit a macOS socket path, and TMPDIR there is long.
	const dir = await mkdtemp("/tmp/hydra-setup-");
	t.after(() => rm(dir, { recursive: true, force: true }));
	const binary = join(dir, "parent");
	const sums = join(dir, "SHA256SUMS");
	await writeFile(binary, "#!/bin/sh\necho fixture 1\n", { mode: 0o700 });
	await writeFile(
		sums,
		`${"a".repeat(64)}  pi-roam-hydra-linux-x64.tar.gz\n${"b".repeat(64)}  pi-roam-hydra-linux-arm64.tar.gz\n`,
	);
	const run = (url: string, route: string, args: string[] = [], env: Record<string, string> = {}) =>
		spawnSync("/bin/sh", [script, binary, sums, url, route, ...args], {
			env: { PATH: "/usr/bin:/bin", HOME: join(dir, "home"), ...env },
			encoding: "utf8",
		});
	return { dir, binary, run };
}

it("fills the directory that the plugin reads, and keeps an identity on a rerun", { skip }, async (t) => {
	const { dir, binary, run } = await fixture(t);
	const state = join(dir, "from-env");
	const first = run(base, "public", [], { PI_HYDRA_DIR: state });
	assert.equal(first.status, 0, first.stderr);
	assert.deepEqual((await readdir(state)).sort(), ["distribution", "pi-roam-hydra", "supervise.sha256"]);
	assert.equal((await stat(state)).mode & 0o777, 0o700);
	assert.equal(
		await readFile(join(state, "distribution"), "utf8"),
		`public ${base} ${"a".repeat(64)} ${"b".repeat(64)}\n`,
	);
	assert.deepEqual(await readFile(join(state, "pi-roam-hydra")), await readFile(binary));
	await writeFile(join(state, "key"), "identity", { mode: 0o600 });
	assert.equal(run(base, "auto", [state]).status, 0);
	assert.equal(await readFile(join(state, "key"), "utf8"), "identity");
	assert.match(await readFile(join(state, "distribution"), "utf8"), /^auto /);

	const home = run(base, "public");
	assert.equal(home.status, 0, home.stderr);
	assert.ok(await stat(join(dir, "home/Library/Application Support/Pi/pis/default/hydra/distribution")));
});

it("accepts only settings that the plugin accepts, and writes nothing otherwise", { skip }, async (t) => {
	const { dir, run } = await fixture(t);
	const state = join(dir, "s");
	const label = "a".repeat(63);
	for (const route of [
		"public",
		"auto",
		"https://relay.example.org",
		"https://r.example:8443",
		"https://r.example:65535",
		"auto+https://r.example",
		`https://${label}.example`,
		"http://127.0.0.1:3340",
	]) {
		assert.ok(validRoute(route), route);
		assert.equal(run(base, route, [state]).status, 0, route);
	}
	const before = await readFile(join(state, "distribution"), "utf8");
	for (const route of [
		"",
		"publics",
		"https://",
		"https://r.example/",
		"https://r.example/path",
		"https://u@r.example",
		"https://r..example",
		"https://-r.example",
		"https://r-.example",
		`https://${label}a.example`,
		"https://r.example:0",
		"https://r.example:65536",
		"auto+public",
		"auto+http://127.0.0.1:3340",
		"http://r.example:80",
		"https://r.example?q",
		"public x",
		"public\nauto",
	]) {
		assert.ok(!validRoute(route), route);
		assert.notEqual(run(base, route, [state]).status, 0, route);
	}
	// Valid for an externally run parent, but not for managed supervision.
	assert.notEqual(run(base, "192.0.2.1:42860", [state]).status, 0);
	assert.ok(parseReleaseBase(base));
	for (const url of [
		"",
		"http://bad url",
		"http://releases.example/v1",
		"https://releases.example/v1?q",
		"https://releases.example/a b",
	]) {
		assert.ok(!parseReleaseBase(url), url);
		assert.notEqual(run(url, "public", [state]).status, 0, url);
	}
	// The plugin trims a trailing slash. Here it means that the tag was empty.
	assert.notEqual(run("https://releases.example/download/", "public", [state]).status, 0);
	assert.equal(await readFile(join(state, "distribution"), "utf8"), before);
});
