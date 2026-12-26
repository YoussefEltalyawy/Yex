import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Shell } from "./app/Shell";
import { initBackend, isTauri } from "./lib/backend";
import { prefetchFirstScreen, queryClient } from "./lib/query";
import "./styles/index.css";
import { applyArabicScale } from "./lib/arabicFont";
import { initCalmMotion } from "./lib/calm-motion";
import { followWindow } from "./lib/draw-loop";

applyArabicScale();
initCalmMotion();
if (isTauri) void import("@tauri-apps/api/core").then(({ invoke }) => followWindow(() => invoke<boolean>("window_in_front")));

initBackend(prefetchFirstScreen)
  .then(() =>
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <Shell />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
  .catch((e) => {
    document.body.innerHTML = `<pre style="padding:24px;font:13px system-ui;color:#c33">YEX failed to start:\n${String(e)}</pre>`;
  });
