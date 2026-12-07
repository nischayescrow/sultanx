// Client logic for the Investors & partners form: localized validation messages,
// POST to the Google Apps Script web app (docs/google-sheets/SETUP.md), status line.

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

  const showStatus = (state: "ok" | "error") => {
    if (!status) return;
    status.textContent = (state === "ok" ? status.dataset.ok : status.dataset.error) ?? "";
    status.dataset.state = state;
  };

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

    const data = new FormData(form);
    // Honeypot: only bots fill the hidden "website" field. Act as if it worked.
    if (String(data.get("website") ?? "").trim()) {
      showStatus("ok");
      form.reset();
      return;
    }
    data.set("page", location.pathname);

    submit.disabled = true;
    submit.textContent = submit.dataset.sending ?? "";
    status.textContent = "";
    status.dataset.state = "";
    try {
      // Read the raw attribute: form.action falls back to the page URL when it's empty.
      const endpoint = form.getAttribute("action");
      if (!endpoint) throw new Error("No form endpoint set (src/data/contact.ts)");
      // URL-encoded body keeps this a "simple" request, so Apps Script accepts it cross-site.
      const body = new URLSearchParams();
      data.forEach((v, k) => body.append(k, String(v)));
      const res = await fetch(endpoint, { method: "POST", body });
      const out = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!res.ok || !out?.ok) throw new Error(`Form rejected (${res.status})`);
      showStatus("ok");
      form.reset();
      window.dispatchEvent(new CustomEvent(eventName));
    } catch (err) {
      console.error(err);
      showStatus("error");
    } finally {
      submit.disabled = false;
      submit.textContent = submit.dataset.label ?? "";
    }
  });
}
