interface EmbeddedConfirmInput {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
}

const STYLE_ID = "paseo-embedded-confirm-style";
const DIALOG_CLASS = "paseo-embedded-confirm";
const styles = `
  .paseo-embedded-confirm {
    box-sizing: border-box;
    width: min(420px, calc(100% - 32px));
    padding: 20px;
    border: 1px solid var(--colors-border, ButtonBorder);
    border-radius: 12px;
    background: var(--colors-surface2, Canvas);
    color: var(--colors-foreground, CanvasText);
    font: 14px/1.5 system-ui, sans-serif;
    overflow-wrap: anywhere;
  }
  .paseo-embedded-confirm::backdrop { background: rgb(0 0 0 / 45%); }
  .paseo-embedded-confirm h2 { margin: 0; font-size: 16px; }
  .paseo-embedded-confirm p { margin: 8px 0 16px; white-space: pre-wrap; }
  .paseo-embedded-confirm form {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
  .paseo-embedded-confirm button {
    border: 1px solid var(--colors-border, ButtonBorder);
    border-radius: 8px;
    padding: 5px 12px;
    background: var(--colors-surface1, ButtonFace);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .paseo-embedded-confirm [data-destructive] {
    color: var(--colors-statusDanger, currentColor);
  }
`;

export function isFramedWebView(): boolean {
  return typeof window !== "undefined" && window.parent !== window;
}

export function hasOpenEmbeddedConfirmation(): boolean {
  return document.querySelector(`dialog.${DIALOG_CLASS}[open]`) !== null;
}

// Browser confirmation panels can be suppressed in cross-origin frames, including WKWebView.
export async function confirmInFrame(input: EmbeddedConfirmInput): Promise<boolean> {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = styles;
    document.head.append(style);
  }

  const dialog = document.createElement("dialog");
  dialog.className = DIALOG_CLASS;
  // Unique across the app and its separately bundled plugins.
  const id = `paseo-embedded-confirm-${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;
  const title = document.createElement("h2");
  title.id = `${id}-title`;
  title.textContent = input.title;
  const message = document.createElement("p");
  message.id = `${id}-message`;
  message.textContent = input.message;
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.setAttribute("aria-describedby", message.id);

  const form = document.createElement("form");
  form.method = "dialog";
  const cancel = document.createElement("button");
  cancel.value = "cancel";
  cancel.autofocus = true;
  cancel.textContent = input.cancelLabel;
  const submit = document.createElement("button");
  submit.value = "confirm";
  submit.textContent = input.confirmLabel;
  submit.toggleAttribute("data-destructive", input.destructive === true);
  form.append(cancel, submit);
  dialog.append(title, message, form);

  const closed = new Promise<boolean>((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), {
      once: true,
    });
  });
  document.body.append(dialog);
  try {
    dialog.showModal();
    return await closed;
  } finally {
    dialog.remove();
  }
}
