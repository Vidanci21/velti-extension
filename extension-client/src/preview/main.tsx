import React from "react";
import { createRoot } from "react-dom/client";
import "../popup/popup.css";
import { PreviewApp } from "./PreviewApp";

const root = document.getElementById("preview-root");
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <PreviewApp />
    </React.StrictMode>,
  );
}
