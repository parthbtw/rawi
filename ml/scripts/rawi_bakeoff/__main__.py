"""Lets `python -m rawi_bakeoff` run the command line tool."""

import sys

from rawi_bakeoff.cli import main

if __name__ == "__main__":
    sys.exit(main())
