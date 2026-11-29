import { EtlBatchName } from './etl-config';
import { runPreflightChecks } from './etl-preflight.service';
import { runFullEtl, runSyncCountersOnly } from './etl-runner.service';
import {
  LedgerVerificationMode,
  verifyEtlMigration,
  verifyFinancialLedger,
} from './etl-verify.service';

function readFlagValue(args: string[], prefix: string): string | undefined {
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
  const [, , command, ...rest] = process.argv;
  const mongoUri = readFlagValue(rest, '--mongo-uri=');
  const failAtBatch = readFlagValue(rest, '--fail-at-batch=') as EtlBatchName | undefined;
  const checkpointPath = readFlagValue(rest, '--checkpoint=');
  const resume = rest.includes('--resume');
  const requireMongoBackup = rest.includes('--require-mongo-backup');

  switch (command) {
    case 'preflight': {
      const report = await runPreflightChecks({ mongoUri, requireMongoBackup });
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.ok ? 0 : 1;
      break;
    }
    case 'full': {
      const result = await runFullEtl({
        mongoUri,
        resume,
        failAtBatch,
        checkpointPath,
      });
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = 0;
      break;
    }
    case 'sync-counters': {
      const summary = await runSyncCountersOnly(mongoUri);
      console.log(JSON.stringify(summary, null, 2));
      process.exitCode = 0;
      break;
    }
    case 'verify': {
      const report = await verifyEtlMigration({ mongoUri });
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.ok ? 0 : 1;
      break;
    }
    case 'verify-ledger': {
      const rawMode = readFlagValue(rest, '--mode=') ?? 'migration';
      if (rawMode !== 'migration' && rawMode !== 'runtime') {
        throw new Error(`Invalid --mode="${rawMode}". Allowed: migration, runtime.`);
      }
      const mode: LedgerVerificationMode = rawMode;
      const report = await verifyFinancialLedger({ mongoUri, mode });
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.ok ? 0 : 1;
      break;
    }
    default: {
      console.error(
        'Usage: ts-node src/etl/cli.ts <preflight|full|sync-counters|verify|verify-ledger> [--resume] [--fail-at-batch=<name>] [--mongo-uri=<uri>] [--mode=migration|runtime] [--require-mongo-backup]',
      );
      process.exitCode = 2;
    }
  }
}

void main().catch((err) => {
  console.error('[ETL_FATAL]', err instanceof Error ? err.stack || err.message : err);
  process.exit(1);
});
