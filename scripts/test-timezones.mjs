import { spawnSync } from 'node:child_process';

const zones = ['America/Toronto', 'Pacific/Auckland'];
let failed = false;

for (const zone of zones) {
  console.log(`\nRunning unit tests with TZ=${zone}`);
  const result = spawnSync(process.execPath, ['--test', 'tests/**/*.test.js'], {
    stdio: 'inherit',
    env: { ...process.env, TZ: zone },
  });
  if (result.status !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
