"""Entry point of the frozen engine (`auxiox-split-engine`), built by engine.spec."""

import multiprocessing
import sys

if __name__ == "__main__":
    # First thing: separation workers (and multiprocessing's resource tracker) are started by
    # re-running this executable, and freeze_support() is what turns those runs into workers.
    multiprocessing.freeze_support()

    from auxiox_split_engine.__main__ import main

    sys.exit(main())
