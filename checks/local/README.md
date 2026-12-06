# checks/local/

Your own checks. Make a folder per stage (`checks/local/pr/`, `checks/local/execute/`, ...) and drop
executables in it; the contract is in [../README.md](../README.md). `hero-factory update` never
changes this folder.

A good source of new checks: the briefing lists review finding classes that keep coming back
(`findings.yaml`). When a reviewer flags the same kind of mistake twice, a check is cheaper.
