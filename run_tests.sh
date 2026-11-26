#!/bin/bash

docker run --rm -v $(pwd):/app -w /app node:22-alpine node --test 'test/*.test.js'
docker run --rm -v $(pwd):/app -w /app python:3.12-slim sh -c \
    "pip install pytest -q --root-user-action=ignore && python -m pytest -q"

