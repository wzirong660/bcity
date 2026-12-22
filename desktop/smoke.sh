#!/bin/bash
cd "$(dirname "$0")"
BCITY_SMOKE=1 ./node_modules/.bin/electron . --no-sandbox 2>&1 | tail -20
