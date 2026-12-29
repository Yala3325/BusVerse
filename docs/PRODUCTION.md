# Combined production build

Use Python 3.12 and Node with npm. Run from the project root in PowerShell.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run test
npm.cmd run build
Set-Location ../backend
.venv312/Scripts/python.exe -m pytest -q
$env:APP_ENV = 'production'
.venv312/Scripts/python.exe -m uvicorn app.production:app --host 127.0.0.1 --port 8001
```

On a fresh machine, create the environment with "uv venv --python 3.12 .venv312" in backend and install both requirements files with "uv pip install --python .venv312/Scripts/python.exe -r requirements.txt -r requirements-ml.txt". Prepare a fresh database with "python -m app.services.gtfs_importer" in the activated environment. This rebuilds GTFS tables, so use an offline staging database for refreshes.

Train offline with "python -m app.ml.train_delay_model --daily ../data" for the local daily archives or "--from-github" for the eight public files. Use a dedicated directory containing only the intended daily files. Use only trusted locally generated joblib bundles. Restart after changing artifacts.

Historical data comes from [reclaimchennai/apsrtc](https://github.com/reclaimchennai/apsrtc) under ODbL 1.0. The local evaluation sampled up to 60,000 non-skipped arrivals per file for November 3–10, 2026. The target is stop delay in minutes. Time features use arrival timestamps during training and observation timestamps during live inference. This is an approximate estimate. Historical test accuracy does not establish future live ETA accuracy.

The combined UI uses the same origin for API requests. Leave VITE_API_BASE_URL unset for this build. Check /ready for GTFS and model readiness and /api/v1/status separately for upstream freshness. /health checks process availability.

Before public release, verify build memory, runtime memory, startup time and response latency under expected traffic on the target host. Configure HTTPS, rate limits, logging and alerting there. Confirm the live feed redistribution terms and attribution. Test WebGL2 on target mobile devices and confirm the 2D fallback. Monitor prediction error against subsequent real arrivals before relying on estimates.
