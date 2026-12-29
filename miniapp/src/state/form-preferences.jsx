import { createContext, useContext, useEffect, useState } from "react";

const STORAGE_KEY = "rock-calculator.miniapp.form-preferences.v1";
const FormPreferences = createContext(null);

function readPreferences(storage) {
  const value = storage.get(STORAGE_KEY);
  if (typeof value?.attacker !== "boolean" || typeof value?.defender !== "boolean") return null;
  return { attacker: value.attacker, defender: value.defender };
}

export function FormPreferenceProvider({ storage, onError, children }) {
  const [preferences, setPreferences] = useState(() => {
    try { return readPreferences(storage); } catch { return undefined; }
  });
  useEffect(() => {
    if (preferences === undefined) onError("切形态偏好读取失败");
  }, []);
  function apply(next) {
    try {
      if (next) storage.set(STORAGE_KEY, next);
      else storage.remove(STORAGE_KEY);
      const saved = readPreferences(storage);
      if (saved?.attacker !== next?.attacker || saved?.defender !== next?.defender) {
        throw new Error("形态偏好读回不符");
      }
      setPreferences(next);
    } catch {
      onError(next ? "切形态偏好保存失败" : "切形态偏好清除失败");
    }
  }
  return (
    <FormPreferences.Provider value={{
      preferences,
      toggle: () => apply(preferences ? null : { attacker: false, defender: false }),
      remember: (side, value) => {
        if (preferences) apply({ ...preferences, [side]: value });
      },
    }}>
      {children}
    </FormPreferences.Provider>
  );
}

export function useFormPreferences() {
  return useContext(FormPreferences);
}
