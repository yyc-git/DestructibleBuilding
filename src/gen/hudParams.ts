import {
  formatArenaParams,
  formatPrimaryParams,
  paramsSnapshot,
  type ParamSnapshot,
  type ParamsView,
} from "./params";

export interface ParamsHudDoc {
  getElementById(id: string): { textContent: string | null } | null;
}

/** Write the four parameter HUD spans from the current view (main-thread wiring, testable with fake DOM). */
export function updateParamsHud(doc: ParamsHudDoc, view: ParamsView): ParamSnapshot {
  const snap = paramsSnapshot(view);
  const write = (id: string, value: string): void => {
    const el = doc.getElementById(id);
    if (!el) throw new Error(`missing HUD element #${id}`);
    el.textContent = value;
  };
  write("hud-district", snap.district);
  write("hud-seed", `${snap.seed}`);
  write("hud-arena-params", formatArenaParams(snap));
  write("hud-primary-params", formatPrimaryParams(snap));
  return snap;
}
