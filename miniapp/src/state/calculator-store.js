import { createInitialState } from "../shared/state/defaults.js";
import { calculatorReducer } from "../shared/state/reducer.js";
import { withMiniappBattleLevelDefaults } from "./battle-level-defaults.js";

// 同族保留配点与技能时，按所选精灵取原生特性和属性。萌化退阶仍由核心
// 用 s6Turn.moe 投影，battleForm 留作本场标记，避免覆盖个人配置。
function battleState(snapshot, state) {
  if (snapshot.meta?.seasonId === "S6") {
    for (const key of ["attacker", "defender"]) {
      const side = state.sides[key];
      const spiritId = side?.battleForm?.spiritId;
      if (spiritId && spiritId !== side.spiritId) {
        state = { ...state, sides: { ...state.sides, [key]: { ...side, spiritId } } };
      }
    }
  }
  return withMiniappBattleLevelDefaults(snapshot, state);
}

export function createCalculatorStore(snapshot, persistedState) {
  const initialState = createInitialState(snapshot);
  let state = battleState(snapshot, persistedState
    ? calculatorReducer(initialState, { type: "state/replace", value: persistedState })
    : initialState);
  const listeners = new Set();
  const applicationListeners = new Set();

  function notify() {
    for (const listener of listeners) {
      listener(state);
    }
  }

  return {
    getState() {
      return state;
    },

    dispatch(action) {
      const before = state;
      if (action.type === "direction/activate") {
        if (!["forward", "reverse"].includes(action.value) || action.value === state.activeDirection) return action;
        state = { ...state, activeDirection: action.value };
      } else {
        state = battleState(snapshot, calculatorReducer(state, action));
      }
      // 跨页代入不经过工作台的 dispatchWithUndo。撤销代入时沿用原始快照引用配对。
      const kind = action.application;
      if (action.type === "state/replace" && (kind === "apply" || kind === "restore")) {
        for (const listener of applicationListeners) {
          listener({ kind, before: kind === "apply" ? before : action.value });
        }
      }
      notify();
      return action;
    },

    subscribeApplication(listener) {
      applicationListeners.add(listener);
      return () => applicationListeners.delete(listener);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    reset() {
      state = withMiniappBattleLevelDefaults(snapshot, createInitialState(snapshot));
      notify();
    },
  };
}
