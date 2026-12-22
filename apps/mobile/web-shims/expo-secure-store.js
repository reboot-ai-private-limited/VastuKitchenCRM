// Browser stand-in for expo-secure-store, used only when the app runs on the web for testing.
const store = typeof localStorage === 'undefined' ? new Map() : null;
const get = (k) => (store ? (store.get(k) ?? null) : localStorage.getItem(k));
const set = (k, v) => (store ? void store.set(k, v) : localStorage.setItem(k, v));
const del = (k) => (store ? void store.delete(k) : localStorage.removeItem(k));
module.exports = {
  getItemAsync: async (k) => get(k),
  setItemAsync: async (k, v) => set(k, v),
  deleteItemAsync: async (k) => del(k),
  isAvailableAsync: async () => true,
};
