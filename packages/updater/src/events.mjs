// SPDX-License-Identifier: GPL-3.0-only
// The event stream feeds the progress window. Transaction journals remain mandatory.
export function progressReporter(write) {
  let warned = false;
  return (event) => {
    try {
      write(event);
    } catch {
      if (!warned) {
        warned = true;
        process.emitWarning('Capri update progress could not be recorded.');
      }
    }
  };
}

export function updateFailureDetails(error, failedPhase) {
  const rollback = ['restored', 'incomplete'].includes(error?.rollback)
    ? error.rollback
    : undefined;
  let exitCode;
  let code = 'UPDATE_FAILED';
  for (let failure = error, depth = 0; failure && depth < 5; failure = failure.cause, depth++) {
    if (Number.isSafeInteger(failure.exitCode)) exitCode ??= failure.exitCode;
    const reason = /\bCS1668\b/u.test(failure.outputTail ?? failure.message ?? '')
      ? 'UPDATE_COMPILER_LIB'
      : {
          EBUSY: 'UPDATE_FILE_BUSY',
          EACCES: 'UPDATE_ACCESS_DENIED',
          EPERM: 'UPDATE_ACCESS_DENIED',
          ENOSPC: 'UPDATE_DISK_FULL',
          ENOENT: 'UPDATE_FILE_MISSING',
          UPDATE_INSTALLER_REQUIRED: 'UPDATE_INSTALLER_REQUIRED',
          UPDATE_LAUNCHER_HARDLINK: 'UPDATE_LAUNCHER_HARDLINK',
        }[failure.code];
    if (typeof reason === 'string') {
      code = reason;
      break;
    }
  }
  return { failedPhase, code, exitCode, rollback };
}
