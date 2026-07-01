import { spawn } from "node:child_process";

const processes = [
  ["server", "npm", ["run", "server"]],
  ["client", "npm", ["run", "client"]]
];

const children = processes.map(([name, command, args]) => {
  const child = spawn(command, args, {
    stdio: "inherit",
    shell: true
  });

  child.on("exit", (code) => {
    if (code) {
      console.error(`${name} exited with code ${code}`);
      process.exitCode = code;
    }
  });

  return child;
});

process.on("SIGINT", () => {
  children.forEach((child) => child.kill("SIGINT"));
  process.exit();
});
