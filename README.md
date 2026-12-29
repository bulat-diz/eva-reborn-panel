# EVA REBORN — static Control Center (GitHub Pages)

This folder is a **frontend-only** copy of EVA Control Center 2.0.1. It contains no backend, no EVA configuration, no memory, no API keys, no station address and no passcodes.

## Use

Open the published GitHub Pages address, then enter the local panel address, for example:

```text
http://<station-address>:8787
```

and press **Check connection**. The static page stores only the panel address in the browser; it never stores passcodes or API keys.

GitHub Pages is served over HTTPS and cannot call an HTTP local API: the browser blocks mixed-content requests. The page shows the local-panel fallback link instead of trying to bypass that protection. For full control open the local panel address directly on the home LAN.

## Standalone file

`eva-control.html` is the same interface with CSS/JS inlined. It can be opened from `file://`; browser CORS/`file://` policies may still block calls to the local API, so the local panel URL is the reliable path.

## Secrets

Do not add device configuration, DeepSeek or other API keys, memory exports, logs, backups, ADB keys, Xray configuration or subscription URLs to this repository. The DeepSeek key is entered only through the station's USB-console script and is stored separately on the device.

## Publication status

Not published yet. This environment had no git/gh and no GitHub authorization; the folder and its zip are ready for publication with a GitHub account that can push and enable Pages. Static files may be published from the repository root (`.nojekyll` is included).

## Files

- `index.html`, `assets/`, `manifest.webmanifest`, `sw.js` — static PWA interface
- `eva-control.html` — standalone build
- `LICENSE` — MIT
- `.nojekyll` — GitHub Pages
