#!/bin/sh
# THE SAMPLE CHECK: copy this to write your own. Any language works; this one is plain sh.
#
# The contract (see checks/README.md):
#   called as:  <check> --stage <stage> --task <work dir> --base <git ref> -- <paths...>
#   prints:     a YAML list of findings (nothing, or [], means clean)
#   exits:      0 when it ran; anything else counts as a failure of the check itself
#
# This one fails on leftover merge-conflict markers in the files the change touched.

while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done   # skip --stage/--task/--base
[ "$#" -gt 0 ] && shift                                     # drop the "--"

for path in "$@"; do
  [ -f "$path" ] || continue                                # deleted files are fine
  grep -nE '^(<<<<<<<|>>>>>>>)( |$)|^=======$' "$path" 2>/dev/null | while IFS=: read -r line text; do
    printf -- '- check: pr/no-merge-markers\n  file: "%s"\n  line: %s\n  class: merge-marker\n  message: a merge-conflict marker was left in\n  severity: fail\n' "$path" "$line"
  done
done
exit 0
