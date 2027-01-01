import {
  beginWalkHold,
  createPlayerState,
  createSkillState,
  playerSpecial,
  playerToggleStep,
  setExpression,
  tickPlayer,
  walkStop,
} from "../src/ik";

const DT = 1 / 60;

describe("ik-skills P2 纯层适配", () => {
  test("walkStop 将 session 置 released 且当前 walk 周期 quiet，停步后不再产生 walk hit", () => {
    let state = beginWalkHold(createSkillState({ h: 200, yaw: 0 }), { direction: { x: 0, z: -1 } });
    const player = createPlayerState({ yaw: state.yaw });
    for (let i = 0; i < 20; i += 1) {
      state = tickPlayer(state, player, DT).state;
    }
    expect(state.walk).not.toBeNull();
    const stopped = walkStop(state);
    expect(stopped.session?.released).toBe(true);
    expect(stopped.walk?.quiet).toBe(true);
    let hits = 0;
    let cur = stopped;
    for (let i = 0; i < 180; i += 1) {
      const out = tickPlayer(cur, player, DT);
      cur = out.state;
      hits += out.events.filter((e) => e.kind === "walk").length;
    }
    expect(hits).toBe(0);
    expect(cur.walk).toBeNull();
  });

  test("反向：停步不置 quiet 时同周期会产生 1 条 walk hit", () => {
    let state = beginWalkHold(createSkillState({ h: 200, yaw: 0 }), { direction: { x: 0, z: -1 } });
    const player = createPlayerState({ yaw: state.yaw });
    for (let i = 0; i < 20; i += 1) {
      state = tickPlayer(state, player, DT).state;
    }
    expect(state.walk).not.toBeNull();
    const rawStop = {
      ...state,
      session: state.session ? { ...state.session, released: true } : null,
      walk: state.walk ? { ...state.walk } : null,
    };
    let hits = 0;
    let cur = rawStop;
    for (let i = 0; i < 180; i += 1) {
      const out = tickPlayer(cur, player, DT);
      cur = out.state;
      hits += out.events.filter((e) => e.kind === "walk").length;
    }
    expect(hits).toBe(1);
    expect(cur.walk).toBeNull();
  });

  test("G 模式 Shift 拖脚不产生 grind hit；Control 碾压产生 grind hit 且 radius=h*0.153", () => {
    const base = createSkillState({ h: 200, yaw: 0 });
    const shiftPlayer = createPlayerState({ yaw: base.yaw });
    let shift = playerToggleStep(base, shiftPlayer).state;
    shiftPlayer.keys.add("ShiftLeft");
    let shiftHits = 0;
    for (let i = 0; i < 40; i += 1) {
      const out = tickPlayer(shift, shiftPlayer, DT);
      shift = out.state;
      shiftHits += out.events.filter((e) => e.kind === "grind").length;
    }
    expect(shiftPlayer.step).toBe(true);
    expect(shiftHits).toBe(0);
    expect(shift.dragActive).toBe(true);

    const ctrlPlayer = createPlayerState({ yaw: base.yaw });
    let ctrl = playerToggleStep(base, ctrlPlayer).state;
    ctrlPlayer.keys.add("ControlLeft");
    const grindEvents: Array<{ d?: number }> = [];
    for (let i = 0; i < 40; i += 1) {
      const out = tickPlayer(ctrl, ctrlPlayer, DT);
      ctrl = out.state;
      for (const ev of out.events) if (ev.kind === "grind") grindEvents.push(ev as { d?: number });
    }
    const radius = (grindEvents[0] as { radius?: number } | undefined)?.radius;
    expect(grindEvents.length).toBeGreaterThan(0);
    expect(radius).toBeCloseTo(200 * 0.153, 6);
  });

  test("playerSpecial(2) 三连踏参数与 setExpression 预设权重", () => {
    const state = createSkillState({ h: 200, yaw: 0 });
    const player = createPlayerState({ yaw: state.yaw });
    const r = playerSpecial(state, player, 2);
    expect(r.started).toBe(true);
    expect(r.state.action?.special).toBe(2);
    expect(r.state.action?.power).toBeCloseTo(0.45, 6);
    expect(r.state.action?.repeat).toBe(2);
    expect(setExpression(state.expression, "smile", 1, 0)).toBe(true);
    expect(state.expression.target[1]).toBe(1);
    expect(setExpression(state.expression, "blush", 1, 0)).toBe(true);
    expect(state.expression.target[1]).toBe(0);
    expect(state.expression.target[2]).toBe(1);
  });
});
