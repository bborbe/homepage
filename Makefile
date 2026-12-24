PORT ?= 8000
VENV ?= .venv
PYTHON := $(VENV)/bin/python

.PHONY: help run test check browser setup shots repos cities

help:
	@echo "make run      serve the site on http://127.0.0.1:$(PORT) (PORT=8001 for another port)"
	@echo "make test     everything CI runs: make check, then make browser"
	@echo "make check    fast checks without a browser"
	@echo "make browser  the browser test (SOFTWARE=1 to do without the GPU)"
	@echo "make shots    take the pictures for README.md and link previews again"
	@echo "make cities   apply content/cities.json to the last fetched list, without network"
	@echo "make repos    fetch the list of repositories from GitHub again (needs gh and jq)"

run:
	python3 tools/serve.py --port $(PORT)

test: check browser

check:
	python3 tools/check.py

browser: setup
	$(PYTHON) tools/browser_test.py $(ONLY)

# Playwright and its Chromium, for tests and pictures only
setup: $(VENV)/installed

$(VENV)/installed: tools/requirements.txt
	python3 -m venv $(VENV)
	$(PYTHON) -m pip install --quiet --disable-pip-version-check -r tools/requirements.txt
	$(PYTHON) -m playwright install --no-shell chromium
	touch $@

shots: setup
	$(PYTHON) tools/shot.py docs/screenshot.jpg
	$(PYTHON) tools/shot.py site/og.jpg --size 1200x630 --hide ".foot, #caption"

repos:
	tools/update-repos.sh

cities:
	tools/update-repos.sh --offline
