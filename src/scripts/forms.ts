// Shared client logic for the pre-registration and contact forms:
// localized validation messages, JSON POST, status line. Step 4 adds Turnstile.

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function fieldError(el: Field): string {
  if (el.validity.valueMissing) return el.dataset.msgRequired ?? "";
  if (el.validity.typeMismatch) return el.dataset.msgInvalid ?? "";
  return el.validationMessage;
}

export function wireForm(form: HTMLFormElement, eventName: string) {
  if (form.dataset.wired) return;
  form.dataset.wired = "1";
  const status = form.querySelector<HTMLElement>("[data-status]");
  const submit = form.querySelector<HTMLButtonElement>("button[type=submit]");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fields = Array.from(form.querySelectorAll<Field>("input, select, textarea")).filter(
      (f) => f.willValidate,
    );
    fields.forEach((f) => f.setCustomValidity(""));
    const bad = fields.find((f) => !f.checkValidity());
    if (bad) {
      bad.setCustomValidity(fieldError(bad));
      bad.reportValidity();
      const clear = () => bad.setCustomValidity("");
      bad.addEventListener("input", clear, { once: true });
      bad.addEventListener("change", clear, { once: true });
      return;
    }
    if (!submit || !status) return;

    submit.disabled = true;
    submit.textContent = submit.dataset.sending ?? "";
    status.textContent = "";
    status.dataset.state = "";
    try {
      const res = await fetch(form.action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      if (!res.ok) throw new Error(String(res.status));
      status.textContent = status.dataset.ok ?? "";
      status.dataset.state = "ok";
      form.reset();
      form.querySelectorAll<HTMLInputElement>("[data-utm]").forEach(fillUtm);
      window.dispatchEvent(new CustomEvent(eventName));
    } catch {
      status.textContent = status.dataset.error ?? "";
      status.dataset.state = "error";
    } finally {
      submit.disabled = false;
      submit.textContent = submit.dataset.label ?? "";
    }
  });
}

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign"];

/** Keep UTM tags from the landing URL for the whole visit (brief §5.4). */
export function rememberUtm() {
  try {
    const params = new URLSearchParams(location.search);
    UTM_KEYS.forEach((k) => {
      const v = params.get(k);
      if (v) sessionStorage.setItem(k, v.slice(0, 120));
    });
  } catch {}
}

export function fillUtm(input: HTMLInputElement) {
  try {
    input.value = sessionStorage.getItem(input.dataset.utm ?? "") ?? "";
  } catch {}
}
