// Tests of the one-click update's parts that need no Docker (lib.mjs).
// node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { demuxLogs, gitHead, hostPath, planOf, refOf, runSpec, runView, splitImage, updateScript, versionsOf } from "./lib.mjs";

test("published versions come from the v… tags, newest first; anything else is left out", () => {
  const tags = [{ name: "v2026.12.06" }, { name: "v2026.12.10" }, { name: "v2026.12.06.3" }, { name: "beta" }, { name: "v2026.12.06.3" }, { name: "v1.0" }];
  assert.deepEqual(versionsOf(tags), ["2026.12.10", "2026.12.06.3", "2026.12.06"]);
  assert.deepEqual(versionsOf(null), []);
});

test("the latest comes from main, an older version from its tag; nothing else is accepted", () => {
  assert.equal(refOf(null), "refs/heads/main");
  assert.equal(refOf("2026.12.06.3"), "refs/tags/v2026.12.06.3");
  assert.throws(() => refOf("main; rm -rf /"));
  assert.equal(refOf("programs"), "none");
  const programs = runSpec(planOf(labels), "docker:cli", "programs");
  assert.equal(runView({ State: { Running: true }, Config: { Labels: programs.Labels } }, "").target, "programs");
  assert.match(updateScript(), /if \[ "\$KINO_REF" = "none" \]; then\n {2}:\nelif/);
  const spec = runSpec(planOf(labels), "docker:cli", "2026.12.06.3");
  assert.ok(spec.Env.includes("KINO_REF=refs/tags/v2026.12.06.3"));
  assert.equal(runView({ State: { Running: true }, Config: { Labels: spec.Labels } }, "").target, "2026.12.06.3");
});

test("a git copy's branch and commit are read from its .git folder", () => {
  const sha = "a".repeat(40);
  const files = { HEAD: "ref: refs/heads/main\n", "refs/heads/main": `${sha}\n` };
  assert.deepEqual(gitHead((n) => files[n] ?? null), { branch: "main", commit: "aaaaaaa" });
  const packed = { HEAD: "ref: refs/heads/main\n", "packed-refs": `# pack\n${"b".repeat(40)} refs/heads/main\n` };
  assert.deepEqual(gitHead((n) => packed[n] ?? null), { branch: "main", commit: "bbbbbbb" });
  assert.deepEqual(gitHead((n) => (n === "HEAD" ? `${"c".repeat(40)}\n` : null)), { branch: null, commit: "ccccccc" });
  assert.equal(gitHead(() => null), null);
  assert.equal(gitHead((n) => (n === "HEAD" ? "ref: refs/heads/../secret\n" : `${"d".repeat(40)}\n`)), null);
});

test("splitImage separates repository and tag, keeping registry ports intact", () => {
  assert.deepEqual(splitImage("docker:cli"), { name: "docker", tag: "cli" });
  assert.deepEqual(splitImage("docker"), { name: "docker", tag: "latest" });
  assert.deepEqual(splitImage("localhost:5000/docker:cli"), { name: "localhost:5000/docker", tag: "cli" });
  assert.deepEqual(splitImage("localhost:5000/docker"), { name: "localhost:5000/docker", tag: "latest" });
});

const labels = {
  "com.docker.compose.project": "kino",
  "com.docker.compose.project.working_dir": "C:\\Claude\\Projets\\Kino\\docker",
  "com.docker.compose.project.config_files": "C:\\Claude\\Projets\\Kino\\docker\\compose.yaml,C:\\Claude\\Projets\\Kino\\docker\\compose.downloads.yaml",
};

test("a Windows folder is reached through Docker Desktop's host mount; a Linux one stays as it is", () => {
  assert.equal(hostPath("C:\\Kino\\docker"), "/run/desktop/mnt/host/c/Kino/docker");
  assert.equal(hostPath("D:/Media/"), "/run/desktop/mnt/host/d/Media");
  assert.equal(hostPath("/volume1/kino/docker"), "/volume1/kino/docker");
  assert.throws(() => hostPath("kino/docker"));
});

test("the plan follows how Kino was started: its project, folder and every compose file", () => {
  assert.deepEqual(planOf(labels), {
    project: "kino",
    root: "/run/desktop/mnt/host/c/Claude/Projets/Kino",
    files: ["/run/desktop/mnt/host/c/Claude/Projets/Kino/docker/compose.yaml", "/run/desktop/mnt/host/c/Claude/Projets/Kino/docker/compose.downloads.yaml"],
  });
  assert.deepEqual(planOf({ ...labels, "com.docker.compose.project.working_dir": "/srv/kino/docker", "com.docker.compose.project.config_files": "" }).files, ["/srv/kino/docker/compose.yaml"]);
  assert.throws(() => planOf({}));
  assert.throws(() => planOf({ ...labels, "com.docker.compose.project": "Kino; rm" }));
});

test("the update container mounts only Docker and the Kino folder, and keeps .env out of the copy", () => {
  const spec = runSpec(planOf(labels), "docker:cli");
  assert.deepEqual(spec.HostConfig.Binds, ["/var/run/docker.sock:/var/run/docker.sock", "/run/desktop/mnt/host/c/Claude/Projets/Kino:/run/desktop/mnt/host/c/Claude/Projets/Kino"]);
  assert.ok(spec.Env.includes("COMPOSE_PROJECT_NAME=kino"));
  assert.ok(spec.Env.some((e) => e.startsWith("COMPOSE_FILE=") && e.split(":").length === 2));
  const script = updateScript();
  assert.match(script, /status --porcelain --untracked-files=no\)" \] \|\| fail modified/);
  assert.doesNotMatch(script, /\.env/);
  assert.match(script, /kino-web\|kino-ratings/);
  assert.match(script, /app-version\.json/);
  assert.match(script, /prototype\/tv\/kino-tv\.apk/);
  assert.match(script, /prototype\/tv\/version\.json/);
});

test("updating the programs keeps each one that changes before it starts again", () => {
  const radarr = { key: "radarr", imageId: `sha256:${"1".repeat(64)}`, image: "lscr.io/linuxserver/radarr:latest", services: ["radarr"], dataVolume: "kino_kino-radarr" };
  const spec = runSpec(planOf(labels), "docker:cli", "programs", [radarr], new Date("2026-12-14T11:45:27Z"));
  assert.ok(spec.Env.includes(`KINO_PROGRAMS=radarr ${radarr.imageId} lscr.io/linuxserver/radarr:latest radarr kino_kino-radarr`));
  assert.ok(spec.Env.includes("KINO_STAMP=20261214-114527"));
  assert.ok(spec.Env.includes("KINO_RUN_IMAGE=docker:cli"));
  const script = updateScript();
  assert.ok(script.indexOf("step pull") < script.indexOf("step save") && script.indexOf("step save") < script.indexOf("step start"));
  assert.match(script, /forget_old/);
  assert.match(runSpec(planOf(labels), "docker:cli").Env.find((e) => e.startsWith("KINO_PROGRAMS=")), /^KINO_PROGRAMS=$/);
});

test("a program's own job is read back like an update", () => {
  const view = runView({ State: { Running: false, ExitCode: 0 }, Config: { Labels: { "kino.version": "program:radarr:rollback" } } }, "KINO_STEP save\nKINO_STEP rollback\nKINO_DONE\n");
  assert.deepEqual([view.state, view.target], ["done", "program:radarr:rollback"]);
  const same = runView({ State: { Running: false, ExitCode: 0 }, Config: { Labels: { "kino.version": "program:radarr:update" } } }, "KINO_STEP pull\nKINO_SAME\nKINO_DONE\n");
  assert.equal(same.same, true);
  assert.equal(runView({ State: { Running: false, ExitCode: 1 }, Config: { Labels: { "kino.version": "program:x;y:update" } } }, "KINO_FAIL save\n").target, "latest");
  assert.equal(runView({ State: { Running: false, ExitCode: 1 } }, "KINO_STEP save\nKINO_FAIL missing\n").reason, "missing");
});

test("the run's state is read from its container and log", () => {
  assert.equal(runView(null, "").state, "idle");
  const running = runView({ State: { Running: true, StartedAt: "2026-12-06T10:00:00Z" } }, "KINO_STEP files\nKINO_STEP pull\n");
  assert.deepEqual([running.state, running.step, running.finishedAt], ["running", "pull", null]);
  const done = runView({ State: { Running: false, ExitCode: 0, FinishedAt: "2026-12-06T10:05:00Z" } }, "KINO_STEP restart\nKINO_DONE\n");
  assert.deepEqual([done.state, done.finishedAt], ["done", "2026-12-06T10:05:00Z"]);
  assert.equal(runView({ State: { Running: false, ExitCode: 1 } }, "KINO_STEP files\nKINO_FAIL modified\n").reason, "modified");
  assert.equal(runView({ State: { Running: false, ExitCode: 137 } }, "KINO_STEP pull\n").reason, "unknown");
});

test("Docker's framed log stream is read as text", () => {
  const frame = (type, text) => {
    const body = Buffer.from(text);
    const head = Buffer.alloc(8);
    head[0] = type;
    head.writeUInt32BE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  assert.equal(demuxLogs(Buffer.concat([frame(1, "KINO_STEP files\n"), frame(2, "warning\n")])), "KINO_STEP files\nwarning\n");
  assert.equal(demuxLogs(Buffer.from("plain\n")), "plain\n");
});
