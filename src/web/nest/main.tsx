import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { NestView } from "./NestView";
import "@xyflow/react/dist/style.css";
import "./tokens.css";
import "./nest.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <NestView />
  </StrictMode>,
);
