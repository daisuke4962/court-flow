// Printing. In the desktop app the page is made into a PDF and opened in the PDF viewer (Electron
// has no print preview); in a browser it is the browser's own print, with its preview.
type Desktop = { print: (name: string) => Promise<void> };

/** Prints the page; the promise ends once the PDF is made (desktop) or the print dialog is closed. */
export async function printPage(name: string): Promise<void> {
  const desktop = (window as unknown as { courtFlowDesktop?: Desktop }).courtFlowDesktop;
  if (desktop) await desktop.print(name);
  else window.print();
}
