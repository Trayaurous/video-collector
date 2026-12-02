#!/bin/zsh -l
cd -- "$(dirname -- "$0")" || exit 1
node tools/publisher.mjs
