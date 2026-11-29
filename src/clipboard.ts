// Copy to the clipboard, shared by the copy and share buttons of the reader.

// navigator.clipboard only exists in secure contexts (not on a LAN address
// during development, for instance): fall back to the copy command on a
// selected, invisible textarea.
function copyWithSelection(text: string) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } finally {
    textarea.remove();
  }
}

// Copies `text`, throwing when neither way works
export async function copyText(text: string) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  } else if (!copyWithSelection(text)) {
    throw new Error("Copy command refused");
  }
}
