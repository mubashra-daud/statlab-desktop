# Sample Datasets — Provenance & Attribution

The CSV files in `sample-data/` are publicly available scientific and statistical benchmark datasets included for local testing and demonstration of StatLab R.

| File | Original Source / Citation | License / Terms |
| :--- | :--- | :--- |
| `penguins.csv` | Horst AM, Hill AP, Gorman KB (2020). *palmerpenguins: Palmer Archipelago (Antarctica) penguin data.* Data collected by Dr. Kristen Gorman & Palmer Station, Antarctica LTER (via `mwaskom/seaborn-data`). | CC0 1.0 Universal (Public Domain Dedication) |
| `diamonds_54k.csv` | Wickham H (2016). `ggplot2::diamonds` dataset (via `mwaskom/seaborn-data`). | MIT License (`ggplot2`) / BSD-3-Clause (`seaborn-data`) |
| `titanic.csv` | Historical RMS Titanic passenger manifest compiled from Encyclopedia Titanica / Vanderbilt Biostatistics (via `mwaskom/seaborn-data`). | Public historical facts / BSD-3-Clause (`seaborn-data`) |
| `r_iris.csv` | Fisher, R. A. (1936) & Anderson, E. (1935). Exported from base R `datasets::iris`. | Public Domain scientific dataset |
| `r_mtcars.csv` | Henderson and Velleman (1981), *Building multiple regression models interactively*, Biometrics 37:391–411. Exported from base R `datasets::mtcars`. | Public scientific dataset |
| `r_quakes_1k.csv` | Dr. John Woodhouse, Dept. of Geophysics, Harvard University. Exported from base R `datasets::quakes`. | Public scientific dataset |
| `r_airquality.csv` | New York State Department of Conservation & National Weather Service (1973). Exported from base R `datasets::airquality`. | Public government data |

## Third-Party Runtime & Library Notices

- **R Runtime**: StatLab R invokes a separately user-installed `Rscript` executable over OS process IPC and does **not** bundle R binaries. R is licensed under GPL-2 / GPL-3 (https://www.r-project.org/Licenses/).
- **Apache ECharts**: Licensed under Apache-2.0.
- **Electron & Chromium**: Packaged desktop binaries include Electron's `LICENSE` and `LICENSES.chromium.html`.
- **Next.js / React / Tailwind CSS / Vite / Lucide**: Licensed under MIT / ISC.
