import { useEffect, useState } from "react";
import { createServerStorage, serverStorageKey } from "../state/server-storage.js";

const choices = new Set(["include", "priority", "exclude"]);

// Keep old priority stars. Legacy exclusions no longer hide catalog entries.
export function isCandidate(choice) {
  return choice === "include" || choice === "priority";
}

function read(serverId, key) {
  const store = createServerStorage(serverId);
  const saved = JSON.parse(store.getItem(key) ?? "{}");
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new TypeError();
  return Object.fromEntries(Object.entries(saved).filter(([, value]) => choices.has(value)));
}

// These preferences describe the player's own candidate pool, independently
// of the six saved members, favorites, and game data for the other servers.
export function useTeamCandidates(serverId, season) {
  const key = "rock-calculator.team-candidates." + (season || "default");
  const [state, setState] = useState(null);
  const same = state?.key === key && state.serverId === serverId;
  const preferences = same ? state.preferences : {};
  useEffect(() => {
    const load = () => {
      try { setState({ serverId, key, preferences: read(serverId, key) }); }
      catch { setState({ serverId, key, preferences: {}, temporary: true }); }
    };
    const update = event => {
      if (!event.key || event.key === serverStorageKey(serverId, key)) load();
    };
    load();
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [serverId, key]);
  function change(id, choice) {
    const apply = current => {
      const next = { ...current };
      if (isCandidate(choice)) next[id] = "include";
      else delete next[id];
      return next;
    };
    try {
      const next = apply(read(serverId, key));
      createServerStorage(serverId).setItem(key, JSON.stringify(next));
      setState({ serverId, key, preferences: next });
    } catch {
      setState({ serverId, key, preferences: apply(preferences), temporary: true });
    }
  }
  return { preferences, change, temporary: same && state.temporary };
}
