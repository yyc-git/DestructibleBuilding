export interface PrimarySpecLike {
  kind: string;
  floors: number;
  style: number;
  variant: number;
  design: number;
  partitions: number;
  furniture: number;
}

export interface ParamSnapshot {
  district: string;
  seed: number;
  blocks: number;
  primary: PrimarySpecLike | null;
}

export interface ParamsView {
  getStyle(): string;
  getSeed(): number;
  getPrimarySpec(): PrimarySpecLike | null;
  getBlockCount(): number;
}

export function paramsSnapshot(view: ParamsView): ParamSnapshot {
  const spec = view.getPrimarySpec();
  return {
    district: view.getStyle(),
    seed: view.getSeed(),
    blocks: view.getBlockCount(),
    primary: spec
      ? {
          kind: spec.kind,
          floors: spec.floors,
          style: spec.style,
          variant: spec.variant,
          design: spec.design,
          partitions: spec.partitions,
          furniture: spec.furniture,
        }
      : null,
  };
}

export function formatArenaParams(snapshot: ParamSnapshot): string {
  const p = snapshot.primary;
  if (!p) return "-";
  return `style=${p.style} variant=${p.variant} design=${p.design} partitions=${p.partitions} furniture=${p.furniture}`;
}

export function formatPrimaryParams(snapshot: ParamSnapshot): string {
  const p = snapshot.primary;
  if (!p) return `blocks=${snapshot.blocks}`;
  return `kind=${p.kind || "-"} floors=${p.floors} blocks=${snapshot.blocks}`;
}
