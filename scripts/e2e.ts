// End-to-end test: starts the whole stack in Docker, runs the smoke test
// (OAuth login + every MCP tool) against it, and always removes the stack again.
//
// Run: bun run e2e
//
// It uses its own compose project and host ports, so it does not touch a stack
// you started with `docker compose up`. Change the ports with E2E_GATEWAY_PORT
// and E2E_WEB_PORT if they are taken on your machine.

import { spawnSync } from "node:child_process";

const projectName = process.env.E2E_PROJECT ?? "hive-mcp-demo-e2e";
const gatewayPort = process.env.E2E_GATEWAY_PORT ?? "24000";
const webPort = process.env.E2E_WEB_PORT ?? "24321";
const gatewayUrl = `http://localhost:${gatewayPort}`;
const webUrl = `http://localhost:${webPort}`;

const composeEnv = {
  ...process.env,
  GATEWAY_PORT: gatewayPort,
  WEB_PORT: webPort,
  MCP_URL: `${gatewayUrl}/mcp`,
  WEB_URL: webUrl,
};

function run(command: string, args: string[], env: NodeJS.ProcessEnv) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", env });
  return result.status === 0;
}

function compose(...args: string[]) {
  return run("docker", ["compose", "-p", projectName, ...args], composeEnv);
}

let passed = false;
try {
  const started = compose("up", "--detach", "--build", "--wait");
  if (started) {
    passed = run("bun", ["scripts/smoke-test.ts"], { ...process.env, GATEWAY_URL: gatewayUrl, WEB_URL: webUrl });
  }
  if (!passed) {
    compose("logs", "--tail", "40");
  }
} finally {
  compose("down", "--volumes", "--remove-orphans");
}

console.log(passed ? "\nE2E PASSED" : "\nE2E FAILED");
process.exit(passed ? 0 : 1);
