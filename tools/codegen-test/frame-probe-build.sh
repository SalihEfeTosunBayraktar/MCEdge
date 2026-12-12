#!/bin/bash
# Q384: compile the frame counter on every engine (Gradle build of a copy of examples/hello with --frames).
# usage: MCEDGE_TOOLCHAINS=<toolchains> bash tools/codegen-test/frame-probe-build.sh   (heavy: five Gradle builds)
cd "$(dirname "$0")/../.."
: "${MCEDGE_TOOLCHAINS:?set MCEDGE_TOOLCHAINS}"
W="$TEMP/mcedge-frames5"
rm -rf "$W"; mkdir -p "$W"; cp -r examples/hello "$W/hello"; rm -rf "$W/hello/out"
for e in forge-1.16.5 neoforge-1.21.5 fabric-1.21.5 neoforge-26.3 fabric-26.3; do
  node src/cli.ts build "$W/hello" --target $e --frames > "$W/$e.log" 2>&1
  rc=$?
  cls=$(find "$W/hello/out/$e/build" -name '*FrameProbe.class' 2>/dev/null | head -1)
  probe=$(find "$W/hello/out/$e/src" -path '*probe*' -name '*.java' 2>/dev/null | wc -l)
  echo "$e rc=$rc class=${cls:+yes} scenarioProbeSources=$probe"
done
