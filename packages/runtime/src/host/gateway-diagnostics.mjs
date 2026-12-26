// SPDX-License-Identifier: GPL-3.0-only
import { BoundedDiagnosticLog } from '../diagnostic-log.mjs';
import { privateLogRecord } from '../privacy-log.mjs';

const startupErrors = [
  [
    /\bSQLITE_(?:CORRUPT|NOTADB)\b|database disk image is malformed|file is not a database/i,
    'SQLITE_CORRUPT',
  ],
  [/\bSQLITE_(?:BUSY|LOCKED)\b|database is locked/i, 'SQLITE_BUSY'],
  [/\bEADDRINUSE\b|address already in use/i, 'EADDRINUSE'],
  [/\bENOSPC\b|\bSQLITE_FULL\b/i, 'ENOSPC'],
  [/\b(?:EACCES|EPERM|SQLITE_READONLY)\b/i, 'EACCES'],
  [/\b(?:ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)\b/i, 'ERR_MODULE_NOT_FOUND'],
  [/\bERR_DLOPEN_FAILED\b/i, 'ERR_DLOPEN_FAILED'],
];

export function gatewayDiagnostics(file, { now = Date.now } = {}) {
  const log = new BoundedDiagnosticLog(file, {
    record: (value) => privateLogRecord(JSON.stringify(value)),
    maximumBytes: 24 * 1024,
  });
  const deadline = now() + 10 * 60_000;
  const seen = new Set();
  const record = (stage, fields) =>
    log.write({
      event: 'gateway-startup',
      stage,
      time: new Date(now()).toISOString(),
      ...fields,
    });

  return {
    record,
    flush: () => log.flush(),
    observe(stream) {
      let tail = '';
      const check = (line) => {
        const failure = startupErrors.find(([pattern]) => pattern.test(line));
        if (!failure || seen.has(failure[1])) return;
        const code = failure[1];
        seen.add(code);
        record('gateway-child-output', { code });
      };
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        if (now() >= deadline || seen.size === startupErrors.length) {
          tail = '';
          return;
        }
        const lines = (tail + chunk).split('\n');
        tail = lines.pop().slice(-2048);
        for (const line of lines) check(line);
      });
      stream.on('end', () => {
        if (tail && now() < deadline) check(tail);
      });
    },
  };
}
