const specDirectory = "tests/e2e";
const specs = [...new Bun.Glob("*.test.ts").scanSync(specDirectory)].sort();
if (!specs.length) throw new Error("No browser test suites found.");

// Each suite owns a browser process and an isolated loopback preview.
for (const spec of specs) {
	const run = Bun.spawn(
		[
			process.execPath,
			"test",
			"--timeout",
			"20000",
			`${specDirectory}/${spec}`,
		],
		{ stdin: "inherit", stdout: "inherit", stderr: "inherit" },
	);
	if ((await run.exited) !== 0) process.exitCode = 1;
}
