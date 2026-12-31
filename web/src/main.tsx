import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { connect } from "./data/env";
import { store } from "./data/store";
import { installTapSound } from "./ui/feedback";
import { installPress } from "./ui/press";
import { applyTheme, storedTheme } from "./ui/theme";
import "./ui/tokens.css";
import "./ui/ui.css";
import "./ui/press.css";
import "./app/app.css";

applyTheme(storedTheme());
installPress();
installTapSound();
connect(store);
void store.load();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
