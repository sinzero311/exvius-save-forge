# Entry point used by PyInstaller (runs the package's __main__).
import multiprocessing
from exvius_editor.__main__ import main

if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
