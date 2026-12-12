import {hydrateSampleStats, initCityMap} from "./landing.js";
import {validateEmail} from "./lib/report-rules.js";
import {loginResident, registerResident, setResidentSession} from "./store/reports-store.js";

const DEMO_CREDENTIALS = {
  id: "authority@city311.demo",
  password: "City311Demo!2026",
};
const REMEMBER_KEY = "city311_demo_authority_id";
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function clearFieldError(input, errorEl) {
  input.closest(".input-frame")?.classList.remove("is-invalid");
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
}

function setFieldError(input, errorEl, message) {
  input.closest(".input-frame")?.classList.add("is-invalid");
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }
}

function wirePasswordToggle(input, button) {
  if (!input || !button) return;
  button.addEventListener("click", () => {
    const showing = input.type === "text";
    input.type = showing ? "password" : "text";
    button.textContent = showing ? "Show" : "Hide";
    button.setAttribute("aria-pressed", String(!showing));
    button.setAttribute("aria-label", showing ? "Show password" : "Hide password");
  });
}

function initRoleTabs() {
  const roleRes = document.getElementById("role-resident");
  const roleAuth = document.getElementById("role-authority");
  const panelRes = document.getElementById("panel-resident");
  const panelAuth = document.getElementById("panel-authority");
  const subSignin = document.getElementById("subtab-signin");
  const subRegister = document.getElementById("subtab-register");
  const formResSignin = document.getElementById("resident-login-form");
  const formResReg = document.getElementById("resident-register-form");

  if (!roleRes || !roleAuth || !panelRes || !panelAuth) return;

  const setRole = role => {
    const isResident = role === "resident";
    roleRes.classList.toggle("is-active", isResident);
    roleRes.setAttribute("aria-selected", String(isResident));
    roleAuth.classList.toggle("is-active", !isResident);
    roleAuth.setAttribute("aria-selected", String(!isResident));
    panelRes.hidden = !isResident;
    panelAuth.hidden = isResident;
  };

  const setSubtab = mode => {
    const isReg = mode === "register";
    subSignin?.classList.toggle("is-active", !isReg);
    subSignin?.setAttribute("aria-selected", String(!isReg));
    subRegister?.classList.toggle("is-active", isReg);
    subRegister?.setAttribute("aria-selected", String(isReg));
    if (formResSignin) formResSignin.hidden = isReg;
    if (formResReg) formResReg.hidden = !isReg;
  };

  const syncFromHash = () => {
    const hash = window.location.hash.toLowerCase();
    if (hash === "#resident" || hash === "#register") {
      setRole("resident");
      if (hash === "#register") setSubtab("register");
    } else {
      setRole("authority");
    }
  };

  roleRes.addEventListener("click", () => {
    setRole("resident");
    if (window.location.hash !== "#resident") {
      window.history.replaceState(null, "", "#resident");
    }
  });
  roleAuth.addEventListener("click", () => {
    setRole("authority");
    if (window.location.hash === "#resident" || window.location.hash === "#register") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  });
  subSignin?.addEventListener("click", () => setSubtab("signin"));
  subRegister?.addEventListener("click", () => setSubtab("register"));
  window.addEventListener("hashchange", syncFromHash);
  syncFromHash();
}

function initAuthorityLogin() {
  const form = document.getElementById("login-form");
  const idInput = document.getElementById("authority-id");
  const pwInput = document.getElementById("authority-password");
  const toggleBtn = document.getElementById("toggle-password");
  const rememberCheck = document.getElementById("remember-me");
  const idError = document.getElementById("id-error");
  const pwError = document.getElementById("password-error");
  const authError = document.getElementById("login-error");
  const submitBtn = document.getElementById("login-submit");
  const submitLabel = document.getElementById("submit-label");
  const spinner = submitBtn?.querySelector(".btn-spinner");
  const successBox = document.getElementById("login-success");
  const fillDemoBtn = document.getElementById("fill-demo");

  if (!form || !idInput || !pwInput) return;

  try {
    const savedId = window.localStorage.getItem(REMEMBER_KEY);
    if (savedId) {
      idInput.value = savedId;
      if (rememberCheck) rememberCheck.checked = true;
    }
  } catch {
    // Storage unavailable in restricted browser contexts.
  }

  const clearAuthError = () => {
    if (authError) {
      authError.textContent = "";
      authError.hidden = true;
    }
  };

  idInput.addEventListener("input", () => {
    clearFieldError(idInput, idError);
    clearAuthError();
  });
  pwInput.addEventListener("input", () => {
    clearFieldError(pwInput, pwError);
    clearAuthError();
  });

  wirePasswordToggle(pwInput, toggleBtn);

  if (fillDemoBtn) {
    fillDemoBtn.addEventListener("click", () => {
      idInput.value = DEMO_CREDENTIALS.id;
      pwInput.value = DEMO_CREDENTIALS.password;
      clearFieldError(idInput, idError);
      clearFieldError(pwInput, pwError);
      clearAuthError();
      idInput.focus();
    });
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    clearFieldError(idInput, idError);
    clearFieldError(pwInput, pwError);
    clearAuthError();

    const enteredId = idInput.value.trim();
    const enteredPw = pwInput.value;

    let valid = true;
    if (!enteredId) {
      setFieldError(idInput, idError, "Enter your Authority ID or email address.");
      valid = false;
    }
    if (!enteredPw) {
      setFieldError(pwInput, pwError, "Enter your password.");
      valid = false;
    }
    if (!valid) {
      if (!enteredId) idInput.focus();
      else pwInput.focus();
      return;
    }

    submitBtn.disabled = true;
    if (spinner) spinner.hidden = false;
    if (submitLabel) submitLabel.textContent = "Verifying demo session…";

    const verifyDelay = reducedMotion ? 40 : 380;
    const redirectDelay = reducedMotion ? 60 : 520;

    window.setTimeout(() => {
      const matchesDemo =
        enteredId.toLowerCase() === DEMO_CREDENTIALS.id.toLowerCase() &&
        enteredPw === DEMO_CREDENTIALS.password;

      if (!matchesDemo) {
        submitBtn.disabled = false;
        if (spinner) spinner.hidden = true;
        if (submitLabel) submitLabel.textContent = "Sign In";
        if (authError) {
          authError.textContent =
            "Invalid demo credentials. Check the Demo Access box below or click \"Use demo credentials\".";
          authError.hidden = false;
        }
        pwInput.focus();
        pwInput.select();
        return;
      }

      try {
        if (rememberCheck?.checked) {
          window.localStorage.setItem(REMEMBER_KEY, enteredId);
        } else {
          window.localStorage.removeItem(REMEMBER_KEY);
        }
      } catch {
        // Ignore storage errors cleanly.
      }

      form.hidden = true;
      if (successBox) successBox.hidden = false;
      window.setTimeout(() => {
        window.location.assign("dashboard.html");
      }, redirectDelay);
    }, verifyDelay);
  });
}

function initResidentAuth() {
  const loginForm = document.getElementById("resident-login-form");
  const loginEmail = document.getElementById("res-login-email");
  const loginPw = document.getElementById("res-login-pw");
  const loginToggle = document.getElementById("res-login-toggle");
  const loginEmailErr = document.getElementById("res-login-email-error");
  const loginPwErr = document.getElementById("res-login-pw-error");
  const loginAlert = document.getElementById("res-login-error");
  const loginSubmit = document.getElementById("res-login-submit");
  const loginLabel = document.getElementById("res-login-label");

  const regForm = document.getElementById("resident-register-form");
  const regName = document.getElementById("res-reg-name");
  const regEmail = document.getElementById("res-reg-email");
  const regPw = document.getElementById("res-reg-pw");
  const regConfirm = document.getElementById("res-reg-confirm");
  const regToggle = document.getElementById("res-reg-toggle");
  const regNameErr = document.getElementById("res-reg-name-error");
  const regEmailErr = document.getElementById("res-reg-email-error");
  const regPwErr = document.getElementById("res-reg-pw-error");
  const regConfirmErr = document.getElementById("res-reg-confirm-error");
  const regAlert = document.getElementById("res-reg-error");
  const regSubmit = document.getElementById("res-reg-submit");
  const regLabel = document.getElementById("res-reg-label");

  const successBox = document.getElementById("res-success");
  const successTitle = document.getElementById("res-success-title");
  const subtabBar = document.querySelector(".subtab-bar");

  wirePasswordToggle(loginPw, loginToggle);
  wirePasswordToggle(regPw, regToggle);

  const finishResidentSignIn = (session, titleText) => {
    setResidentSession(session);
    if (loginForm) loginForm.hidden = true;
    if (regForm) regForm.hidden = true;
    if (subtabBar) subtabBar.hidden = true;
    if (successTitle) successTitle.textContent = titleText;
    if (successBox) successBox.hidden = false;
    window.setTimeout(() => {
      window.location.assign("resident.html");
    }, reducedMotion ? 50 : 420);
  };

  if (loginForm && loginEmail && loginPw) {
    const clearAlert = () => {
      if (loginAlert) {
        loginAlert.textContent = "";
        loginAlert.hidden = true;
      }
    };
    loginEmail.addEventListener("input", () => { clearFieldError(loginEmail, loginEmailErr); clearAlert(); });
    loginPw.addEventListener("input", () => { clearFieldError(loginPw, loginPwErr); clearAlert(); });

    loginForm.addEventListener("submit", async event => {
      event.preventDefault();
      clearFieldError(loginEmail, loginEmailErr);
      clearFieldError(loginPw, loginPwErr);
      clearAlert();

      const emailErr = validateEmail(loginEmail.value);
      let ok = true;
      if (emailErr) {
        setFieldError(loginEmail, loginEmailErr, emailErr);
        ok = false;
      }
      if (!loginPw.value) {
        setFieldError(loginPw, loginPwErr, "Enter your password.");
        ok = false;
      }
      if (!ok) {
        (emailErr ? loginEmail : loginPw).focus();
        return;
      }

      const spinner = loginSubmit?.querySelector(".btn-spinner");
      loginSubmit.disabled = true;
      if (spinner) spinner.hidden = false;
      if (loginLabel) loginLabel.textContent = "Signing in…";

      try {
        const session = await loginResident({
          email: loginEmail.value.trim(),
          password: loginPw.value,
        });
        finishResidentSignIn(session, `Welcome back, ${session.name}`);
      } catch (error) {
        loginSubmit.disabled = false;
        if (spinner) spinner.hidden = true;
        if (loginLabel) loginLabel.textContent = "Sign In as Resident";
        if (loginAlert) {
          loginAlert.textContent = error?.message || "Invalid email or password.";
          loginAlert.hidden = false;
        }
        loginPw.focus();
        loginPw.select();
      }
    });
  }

  if (regForm && regName && regEmail && regPw && regConfirm) {
    const clearRegAlert = () => {
      if (regAlert) {
        regAlert.textContent = "";
        regAlert.hidden = true;
      }
    };
    regName.addEventListener("input", () => { clearFieldError(regName, regNameErr); clearRegAlert(); });
    regEmail.addEventListener("input", () => { clearFieldError(regEmail, regEmailErr); clearRegAlert(); });
    regPw.addEventListener("input", () => { clearFieldError(regPw, regPwErr); clearRegAlert(); });
    regConfirm.addEventListener("input", () => { clearFieldError(regConfirm, regConfirmErr); clearRegAlert(); });

    regForm.addEventListener("submit", async event => {
      event.preventDefault();
      clearFieldError(regName, regNameErr);
      clearFieldError(regEmail, regEmailErr);
      clearFieldError(regPw, regPwErr);
      clearFieldError(regConfirm, regConfirmErr);
      clearRegAlert();

      const spinner = regSubmit?.querySelector(".btn-spinner");
      regSubmit.disabled = true;
      if (spinner) spinner.hidden = false;
      if (regLabel) regLabel.textContent = "Creating account…";

      try {
        const session = await registerResident({
          name: regName.value,
          email: regEmail.value,
          password: regPw.value,
          confirmPassword: regConfirm.value,
        });
        finishResidentSignIn(session, `Account created for ${session.name}`);
      } catch (error) {
        regSubmit.disabled = false;
        if (spinner) spinner.hidden = true;
        if (regLabel) regLabel.textContent = "Create Resident Account";
        const fields = error?.fields || {};
        let firstInvalid = null;
        if (fields.name) { setFieldError(regName, regNameErr, fields.name); firstInvalid ||= regName; }
        if (fields.email) { setFieldError(regEmail, regEmailErr, fields.email); firstInvalid ||= regEmail; }
        if (fields.password) { setFieldError(regPw, regPwErr, fields.password); firstInvalid ||= regPw; }
        if (fields.confirmPassword) {
          setFieldError(regConfirm, regConfirmErr, fields.confirmPassword);
          firstInvalid ||= regConfirm;
        }
        if (regAlert && (!Object.keys(fields).length || !firstInvalid)) {
          regAlert.textContent = error?.message || "Could not register account.";
          regAlert.hidden = false;
        }
        firstInvalid?.focus();
      }
    });
  }
}

initCityMap();
hydrateSampleStats();
initRoleTabs();
initAuthorityLogin();
initResidentAuth();
