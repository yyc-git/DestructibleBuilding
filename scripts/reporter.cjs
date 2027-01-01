#!/usr/bin/env node
/** reporter：一行汇总，方便 bot 直接读 "X passed, 0 failed, 0 skipped"。 */
class SummaryReporter {
  onRunComplete(_contexts, results) {
    const passed = results.numPassedTests || 0;
    const failed = results.numFailedTests || 0;
    const skipped = results.numPendingTests || 0;
    process.stdout.write(
      `Tests: ${passed} passed, ${failed} failed, ${skipped} skipped\n`
    );
  }
}

module.exports = SummaryReporter;
