/**
 * Opens the browser's print dialog on an HTML document -- the web's "save as
 * PDF", standing in for mobile's print-to-file and share sheet.
 *
 * Printed from a hidden iframe rather than a new window: the HTML arrives
 * after an await, by which time a popup blocker no longer counts it as the
 * user's click. Sandboxed without scripts; allow-modals is what lets print()
 * run in it.
 */
export async function printDocument(html: string, title: string): Promise<void> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
  const win = frame.contentWindow;
  if (!win) {
    frame.remove();
    throw new Error("Could not open the invoice. Please try again.");
  }
  // "Save as PDF" names the file after the title: "INV-0042.pdf", not a uuid.
  win.document.title = title;
  win.addEventListener("afterprint", () => frame.remove());
  win.focus();
  win.print();
}
