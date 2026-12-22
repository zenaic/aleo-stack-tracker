(function (global) {
  let hideTimer = null;
  let peekTimer = null;
  let unlockedNow = false;

  function prefs() {
    return global.ASTStore.privacy();
  }

  function apply() {
    const current = prefs();
    const body = document.body;
    body.classList.toggle("privacy", !!current.blur);
    body.classList.toggle("hide-amounts", false);
    body.classList.toggle("hide-money", false);
    body.classList.toggle("hide-wallet", !!current.blur);
    body.classList.toggle("hide-log", false);
    body.classList.toggle("hide-charts", false);
    document.querySelectorAll("[data-privacy-toggle]").forEach((btn) => {
      btn.setAttribute("aria-pressed", current.blur ? "true" : "false");
      btn.setAttribute("aria-label", current.blur ? "Show wallet address" : "Blur wallet address");
      btn.classList.toggle("on", !!current.blur);
    });
    const blurToggle = document.getElementById("blurToggle");
    if (blurToggle) blurToggle.checked = !!current.blur;
  }

  function setBlur(on) {
    global.ASTStore.savePrivacy({ blur: !!on });
    apply();
  }

  function toggleBlur() {
    setBlur(!prefs().blur);
  }

  async function hashPin(pin, salt) {
    const text = salt + ":" + pin;
    if (global.crypto && crypto.subtle && global.isSecureContext) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  }

  function unlocked() {
    return unlockedNow;
  }

  function setUnlocked(on) {
    unlockedNow = !!on;
  }

  function lockScreen() {
    return document.getElementById("lockScreen");
  }

  function showLock(show) {
    const screen = lockScreen();
    if (!screen) return;
    screen.hidden = !show;
    document.body.classList.toggle("locked", !!show);
    if (show) {
      const input = document.getElementById("lockPin");
      if (input) {
        input.value = "";
        input.focus();
      }
    }
  }

  function needsLock() {
    return !!prefs().pinHash && !unlocked();
  }

  async function unlock(pin) {
    const current = prefs();
    if (!current.pinHash) {
      setUnlocked(true);
      showLock(false);
      return true;
    }
    const hashed = await hashPin(String(pin || ""), current.pinSalt);
    if (hashed !== current.pinHash) return false;
    setUnlocked(true);
    showLock(false);
    return true;
  }

  async function setPin(pin) {
    const clean = String(pin || "").trim();
    if (!/^[0-9]{4,8}$/.test(clean)) throw new Error("PIN must be 4 to 8 digits");
    const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const pinHash = await hashPin(clean, salt);
    global.ASTStore.savePrivacy({ pinHash, pinSalt: salt });
    setUnlocked(true);
    showLock(false);
  }

  function clearPin() {
    global.ASTStore.savePrivacy({ pinHash: "", pinSalt: "" });
    setUnlocked(true);
    showLock(false);
  }

  function lockNow() {
    if (!prefs().pinHash) return;
    setUnlocked(false);
    showLock(true);
  }

  function bindLock() {
    const form = document.getElementById("lockForm");
    const msg = document.getElementById("lockMsg");
    if (form) {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const input = document.getElementById("lockPin");
        const ok = await unlock(input ? input.value : "");
        if (msg) msg.textContent = ok ? "" : "That PIN does not match.";
        if (!ok && input) input.value = "";
      });
    }
    document.querySelectorAll("[data-privacy-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => toggleBlur());
    });
    document.addEventListener("click", (event) => {
      if (!document.body.classList.contains("privacy")) return;
      const target = event.target.closest(".priv-wallet");
      if (!target) return;
      target.classList.add("peek");
      clearTimeout(peekTimer);
      peekTimer = setTimeout(() => target.classList.remove("peek"), 4000);
    });
    document.addEventListener("visibilitychange", () => {
      if (!prefs().pinHash) return;
      if (document.visibilityState === "hidden") {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(lockNow, 60000);
      } else {
        clearTimeout(hideTimer);
        if (needsLock()) showLock(true);
      }
    });
    apply();
    if (needsLock()) showLock(true);
  }

  global.ASTPrivacy = {
    apply,
    setBlur,
    toggleBlur,
    setPin,
    clearPin,
    lockNow,
    bindLock,
    hashPin
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindLock);
  } else {
    bindLock();
  }
})(window);
