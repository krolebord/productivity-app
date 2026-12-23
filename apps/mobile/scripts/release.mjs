// Releases the mobile app from CI (.github/workflows/deploy.yml). For each platform it publishes an
// over-the-air update if there's a build that can run it; for Android it starts a native build if not.
// `--dry-run` only reports what it would do.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const CHANNEL = "production";
const BUILD_PROFILE = "preview";
const USABLE_BUILD_STATUSES = ["NEW", "IN_QUEUE", "IN_PROGRESS", "FINISHED"];
const MOBILE_PATHS = [
  "apps/mobile",
  "packages/core",
  "patches",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
].map((path) => `:/${path}`);

const dryRun = process.argv.includes("--dry-run");
const message = execFileSync("git", ["log", "-1", "--format=%s"], { encoding: "utf8" }).trim();

function eas(...args) {
  const output = execFileSync("eas", [...args, "--json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(output);
}

function report(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
}

// `eas fingerprint:generate` gives the runtime version EAS builds get; `expo-updates
// runtimeversion:resolve` hashes the Expo config differently and never matches them.
const currentRuntime = (platform) =>
  eas("fingerprint:generate", "--non-interactive", "--platform", platform, "--build-profile", BUILD_PROFILE).hash;

function latestUpdate(platform, ...filters) {
  const { currentPage } = eas(
    ...["update:list", "--non-interactive", "--branch", CHANNEL],
    ...["--platform", platform, "--limit", "1", ...filters],
  );
  if (currentPage.length === 0) return undefined;
  return eas("update:view", currentPage[0].group).find((update) => update.platform === platform);
}

function usableAndroidBuild(runtime) {
  const builds = eas(
    ...["build:list", "--non-interactive", "--platform", "android", "--channel", CHANNEL],
    ...["--runtime-version", runtime, "--limit", "20"],
  );
  return builds.find((build) => USABLE_BUILD_STATUSES.includes(build.status));
}

/** Compares with what was last released, not the last push, so a failed or superseded run isn't lost. */
function changedSince(commit) {
  if (!commit) return true;
  return spawnSync("git", ["diff", "--quiet", commit, "HEAD", "--", ...MOBILE_PATHS]).status !== 0;
}

function publishUpdate(platform) {
  if (!dryRun) {
    eas(
      ...["update", "--non-interactive", "--channel", CHANNEL, "--environment", "production"],
      ...["--platform", platform, "--message", message],
    );
  }
}

function releaseAndroid() {
  const runtime = currentRuntime("android");
  const build = usableAndroidBuild(runtime);
  if (!build) {
    if (dryRun) return report(`Android: would start a native build for runtime ${runtime}`);
    const [started] = eas(
      ...["build", "--non-interactive", "--platform", "android", "--profile", BUILD_PROFILE],
      ...["--no-wait", "--message", message],
    );
    const { slug, ownerAccount } = started.app;
    const url = `https://expo.dev/accounts/${ownerAccount.name}/projects/${slug}/builds/${started.id}`;
    return report(
      `Android: native code changed, so [a new build](${url}) has started. Install it to get this version.`,
    );
  }
  const released = latestUpdate("android", "--runtime-version", runtime) ?? build;
  if (!changedSince(released.gitCommitHash)) return report("Android: nothing to release");
  publishUpdate("android");
  report(`Android: ${dryRun ? "would publish" : "published"} an over-the-air update`);
}

// The iOS app is built outside EAS, so there are no builds to look up: a changed runtime version
// since the last update is the sign that the installed app can't take this one.
function releaseIos() {
  const runtime = currentRuntime("ios");
  const released = latestUpdate("ios");
  if (!changedSince(released?.gitCommitHash)) return report("iOS: nothing to release");
  publishUpdate("ios");
  report(`iOS: ${dryRun ? "would publish" : "published"} an over-the-air update`);
  if (released && released.runtimeVersion !== runtime) {
    report("⚠️ iOS: native code changed since the last update. Build and install the app by hand to get this version.");
  }
}

releaseAndroid();
releaseIos();
