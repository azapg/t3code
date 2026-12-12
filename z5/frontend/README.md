# Z5 custom frontend

This build targets T3 Code Desktop `0.1.16-nightly.20261211.6081` (upstream `a24bb3dee8a3b8af863e6ad610e0fb999738b82f`). It includes Z5’s model picker, effort slider, sidebar filters and Gemini usage display. T3 Code supplies the desktop shell, window controls and server.

The local build lives in `dist/`. To reproduce it in a clean checkout of that upstream commit, apply `frontend.patch` from the repository root with `git apply`, run `vp i`, then run `vp build` in `apps/web`. The output is `apps/web/dist/`.
