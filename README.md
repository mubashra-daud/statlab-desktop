# StatLab R: Desktop Statistics Application

Comprehensive cross-platform desktop statistical analysis and interactive visualization software built with **Next.js**, **Vite**, **Electron**, and a **100% native R statistical backend**.

## Download for Windows (.exe)

Download the pre-built Windows x64 executables directly from [GitHub Releases](https://github.com/mubashra-daud/statlab-desktop/releases/latest):

- **Windows Setup Installer (`StatLab-R-Setup-1.1.0-x64.exe`)**: Standard installer with custom install folder, Desktop/Start Menu shortcuts, and uninstaller.
- **Windows Portable Executable (`StatLab-R-Portable-1.1.0-x64.exe`)**: Single-file standalone `.exe` that runs immediately with no installation required.

> **Prerequisite for R backend calculations:** Install R (`winget install RProject.R`) if not already present, then click **Auto-Detect R** in the top-right status menu. Zero extra CRAN packages are required.

## Architecture

- **Renderer UI (`Next.js 15` + React + Tailwind CSS + Apache ECharts)**:
  - High-density Canvas plotting (`large: true`, progressive streaming, interactive zoom/pan, 2x PNG export) capable of rendering 50,000 to 100,000+ observations smoothly.
  - Windowed data grid with live search, sorting, type profiling, and built-in benchmark datasets (including a 50,000-row Quantitative Market Telemetry dataset).
- **Desktop Shell & Main/Preload Bundling (`Vite` + `Electron`)**:
  - `vite.config.electron.ts` compiles `electron/main.ts` and `electron/preload.ts` to `dist-electron/*.cjs`.
  - Context-isolated IPC bridge (`window.statlab`) with custom `app://` static protocol for production builds.
- **100% Native R Statistical Engine (`r-engine/statlab_engine.R` + `r-engine/json_codec.R`)**:
  - Zero external CRAN packages required: pure base-R `stats` & custom IEEE 754 JSON codec (automatically accelerated when `data.table` and `jsonlite` are installed).
  - Auto-discovers `Rscript` on Windows, macOS, and Linux, or allows selecting a custom `Rscript` binary in Settings.
  - Every test and model generates an audit-ready, exportable `.R` script.

## Statistical Procedures Included

1. **Descriptive & Distribution Profiling**: Mean, SD, SEM, 95% CI, Median, IQR, MAD, Quantiles, Skewness, Excess Kurtosis, Histogram + Kernel Density (`stats::density`), Shapiro-Wilk normality.
2. **Hypothesis Testing**:
   - Two-Sample Welch's / Student's t-Test (`stats::t.test`) + Cohen's d & Hedges' g
   - Wilcoxon Rank-Sum / Mann-Whitney U (`stats::wilcox.test`) + Hodges-Lehmann shift & Rank-Biserial r
   - One-Way ANOVA (`stats::aov`) + Tukey HSD post-hoc (`stats::TukeyHSD`) + Bartlett's homogeneity test + $\eta^2$ / $\omega^2$
   - Chi-Square Test of Independence (`stats::chisq.test`) + Cramér's V + Standardized Pearson Residuals Heatmap
   - Normality & Q-Q Diagnostics (`shapiro.test`, `ks.test`, `qqnorm` with 95% confidence envelope)
3. **Correlation & Multivariate Modeling**:
   - Pearson / Spearman / Kendall Correlation Heatmap with exact pairwise `cor.test()` p-values
   - Multiple Linear Regression (`stats::lm`) with 95% CI, VIF multicollinearity diagnostics, AIC/BIC, and full 4-panel visual diagnostics (Actual vs Fitted, Residuals vs Fitted + LOWESS, Standardized Residual Q-Q, Scale-Location)
   - Binary Logistic Regression (`stats::glm(family = binomial)`) with Odds Ratios + 95% CI, ROC Curve + AUC, and Confusion Matrix
   - Principal Component Analysis (`stats::prcomp`) with Scree Plot, PC1/PC2 Biplot, and Loadings table
4. **Interactive R Script Console**: Run custom R scripts directly against the active `df` data frame.

## Running Locally

```bash
# Install dependencies
npm install

# Run Next.js + Vite Electron watch + Electron desktop window in dev mode
npm run dev

# Build production Next.js static export + Vite Electron bundles
npm run build

# Launch production desktop application
npm run start:electron

# Typecheck both Next.js renderer and Electron main/preload
npm run typecheck

# Build Windows .exe deliverables (NSIS installer + standalone portable .exe) into release/
npm run package:win

# Or build individually:
npm run package:win:portable   # Single-file portable StatLab R .exe (no install required)
npm run package:win:installer  # Standard Windows NSIS Setup .exe installer
```

## Installing R (if not yet installed)

- **Windows**: `winget install RProject.R`
- **macOS**: `brew install r`
- **Linux**: `sudo apt install r-base`
- Optional acceleration for 500K+ row CSVs: `Rscript -e 'install.packages(c("data.table", "jsonlite"))'`
