'use strict';
// Repo-root documents that every redistributed offline package (Slim and Full alike) carries at its top level,
// next to Start-Workbench.cmd: the Apache-2.0 LICENSE, the third-party notices and the security / support policies.
//
// Producer: ruyi-workbench/tools/package-offline.ps1 (the `# Release documents` block; it throws when one is missing).
// Consumers that expect them in the package:
//   acc-offline-installer.static.e2e.js            pins the packager's list to this one (any platform)
//   unit/release-checks.test.js                    runs the real packaging block in PowerShell (Windows); relative links
//                                                  inside these documents may only point at each other (nothing else ships)
//   release-dryrun.js                              A1 Slim / Full key files in the actual ZIP listing
//   release-package-acceptance.js                  both actual ZIPs carry them byte-identical to the candidate
//   lib/offline-package-qualification.cjs          manual stage qualification
const RELEASE_DOCUMENTS = Object.freeze(['LICENSE', 'THIRD-PARTY-NOTICES.md', 'SECURITY.md', 'SUPPORT.md']);

module.exports = { RELEASE_DOCUMENTS };
