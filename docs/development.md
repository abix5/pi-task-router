# Development

With Node 24+, run `npm ci`, `npm run typecheck`, then `npm test`. The unit
suite alone (`node --experimental-strip-types --test tests/*.test.ts`) needs
no host installation. The full offline suite also uses an installed Pi 1.7.0
CLI (set `PI_TEST_CLI` if not on `PATH`) and a POSIX host with Python 3 and
`tar`. Acceptance tests use temporary homes and fake providers. The package smoke
runs `npm pack --offline` and loads the extracted package in isolated Pi.

## Local installation

From the checkout use `pi -e . --model pi-task-router/auto "review this change"`.
The npm registry release is not verified by the offline suite. Run `npm pack --offline`, then install the tarball without a registry:

```sh
pi install "npm:pi-task-router@file:/absolute/path/to/pi-task-router-0.1.2.tgz"
```

Alternatively install an unpacked directory (keep it in place while installed):

```sh
agent="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
mkdir -p "$agent/local/pi-task-router"
tar -xzf /absolute/path/to/pi-task-router-0.1.2.tgz -C "$agent/local/pi-task-router"
pi install "$agent/local/pi-task-router/package"
```

Restart Pi and follow the [quickstart](../README.md). If first-run creation isn't possible,
copy `examples/task-router.json` from the installed package yourself. On Pi 1.7.0 the npm
package is in `$agent/npm/node_modules/pi-task-router`. Back up any existing active policy first.
