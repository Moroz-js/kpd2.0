// Keep the selection inside the open dialog, including when the browser blocks Clipboard API.
export async function copyCabinetField(field: HTMLInputElement) {
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch {
    field.focus();
    field.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}
