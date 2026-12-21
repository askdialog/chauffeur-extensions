import { registerExtension } from "@chauffeur/core/extensions/sdk";
import { AgentContext } from "./components/AgentContext";
import { LinearMap } from "./components/LinearMap";
import { setHost } from "./state/map";
import { startWatcher } from "./state/watcher";
import "./extension.css";

registerExtension("linear_map", (host) => {
  setHost(host);
  // Auto-starts and the project agents' answers run while the app is open, the map shown or not.
  startWatcher();
  return { global: LinearMap, workspace: AgentContext };
});
